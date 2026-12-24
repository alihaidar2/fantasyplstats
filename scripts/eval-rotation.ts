// Did starting whichever of two cheap players had the easier fixture gain
// points? The test behind docs/rotation.md. No network.
//
//   npx tsx scripts/eval-rotation.ts --data <folder> [--seasons] [--json]
//
// <folder> holds one folder per season (2018-19 ...) with fixtures.csv,
// players_raw.csv and gws/merged_gw.csv, as in the public
// vaastav/Fantasy-Premier-League archive's data folder.
//
// Each season is cut into 6-gameweek stretches starting at gameweeks 7, 13,
// 19, 25 and 31. At each start everything is decided from earlier matches:
// who is a regular, his price, who is "the better one" (points a match so
// far), the clubs' strengths and the plan of who starts when. The rules are
// the page's own (src/lib/stats/rotation.ts).

import { readFileSync } from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";
import { fitTeamModel, fixtureExpectation, type PlayedMatch } from "../src/lib/stats/projections";
import { isRegular, pickStarts, rankRotations, type RotationFixture, type RotationMeasure } from "../src/lib/stats/rotation";

const SEASONS = ["2018-19", "2019-20", "2020-21", "2021-22", "2022-23", "2023-24", "2024-25", "2025-26"];
const STARTS = [7, 13, 19, 25, 31];
const LENGTH = 6;
/** The cheapest a squad place costs, tenths of £1m: what a second player who never plays would cost. */
const FLOOR = 40;
const TOP_PAIRS = 10;
const RESAMPLES = 4000;

/** Rows of a CSV as records, quotes and line breaks inside them included. */
function readCsv(file: string): Record<string, string>[] {
  const text = readFileSync(file, "utf8");
  const rows: string[][] = [[]];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') cell += text[++i];
      else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === "," || c === "\n") {
      rows[rows.length - 1].push(cell.replace(/\r$/, ""));
      cell = "";
      if (c === "\n") rows.push([]);
    } else cell += c;
  }
  if (cell) rows[rows.length - 1].push(cell);
  const [head, ...body] = rows;
  return body.filter((r) => r.length === head.length).map((r) => Object.fromEntries(head.map((h, i) => [h, r[i]])));
}

interface Match {
  id: number;
  gw: number;
  home: number;
  away: number;
  homeDifficulty: number;
  awayDifficulty: number;
  homeGoals: number;
  awayGoals: number;
  kickoff: number;
}
interface Row {
  gw: number;
  minutes: number;
  points: number;
  price: number;
  club: number;
}
interface Season {
  matches: Match[];
  xg: Map<string, number>;
  /** Position (1 to 4) and matches, oldest first, by player. */
  players: Map<number, { position: number; rows: Row[] }>;
}

function loadSeason(dir: string): Season {
  // 2019-20 stopped at gameweek 29 and went on as 39 to 47.
  const gwOf = (n: number) => (n >= 39 ? n - 9 : n);
  const matches = readCsv(path.join(dir, "fixtures.csv"))
    .filter((f) => f.event !== "" && f.team_h_score !== "")
    .map((f): Match => ({
      id: Number(f.id),
      gw: gwOf(Number(f.event)),
      home: Number(f.team_h),
      away: Number(f.team_a),
      homeDifficulty: Number(f.team_h_difficulty),
      awayDifficulty: Number(f.team_a_difficulty),
      homeGoals: Number(f.team_h_score),
      awayGoals: Number(f.team_a_score),
      kickoff: Date.parse(f.kickoff_time),
    }));
  const byId = new Map(matches.map((m) => [m.id, m]));
  const positions = new Map(readCsv(path.join(dir, "players_raw.csv")).map((p) => [Number(p.id), Number(p.element_type)]));
  const xg = new Map<string, number>();
  const players: Season["players"] = new Map();
  const seen = new Set<string>();
  for (const r of readCsv(path.join(dir, "gws", "merged_gw.csv"))) {
    const id = Number(r.element);
    const match = byId.get(Number(r.fixture));
    const position = positions.get(id);
    if (!match || !position || position > 4 || seen.has(`${id}:${match.id}`)) continue;
    seen.add(`${id}:${match.id}`);
    const club = r.was_home === "True" ? match.home : match.away;
    if (r.expected_goals !== undefined) xg.set(`${match.id}:${club}`, (xg.get(`${match.id}:${club}`) ?? 0) + Number(r.expected_goals));
    if (!players.has(id)) players.set(id, { position, rows: [] });
    players.get(id)!.rows.push({ gw: match.gw, minutes: Number(r.minutes), points: Number(r.total_points), price: Number(r.value), club });
  }
  for (const p of players.values()) p.rows.sort((a, b) => a.gw - b.gw);
  return { matches, xg, players };
}

interface Candidate {
  club: number;
  price: number;
  /** Points a match so far this season. */
  record: number;
  /** Points and minutes in each gameweek of the stretch. */
  points: number[];
  played: boolean[];
}

/** One stretch: the sums of each figure over its pairs and gameweeks, and what the money's worth is fitted from. */
interface Stretch {
  season: string;
  label: string;
  figures: Record<string, number>;
  pairs: number;
  price: { sxy: number; sxx: number };
}

const mean = (list: readonly number[]) => list.reduce((a, b) => a + b, 0) / list.length;

function playStretch(label: string, season: Season, from: number, position: number, cap: number, topOnly: boolean): Stretch | null {
  const gameweeks = Array.from({ length: LENGTH }, (_, i) => from + i);
  const start = Math.min(...season.matches.filter((m) => m.gw === from).map((m) => m.kickoff));
  const past: PlayedMatch[] = season.matches
    .filter((m) => m.gw < from)
    .map((m) => ({ ...m, homeXg: season.xg.get(`${m.id}:${m.home}`) || null, awayXg: season.xg.get(`${m.id}:${m.away}`) || null }));
  const model = fitTeamModel(past, { now: start });

  const clubs = [...new Set(season.matches.flatMap((m) => [m.home, m.away]))].sort((a, b) => a - b);
  const weeks = clubs.map((club) =>
    gameweeks.map((gw) =>
      season.matches
        .filter((m) => m.gw === gw && (m.home === club || m.away === club))
        .map((m): RotationFixture => {
          const home = m.home === club;
          const e = fixtureExpectation(model, m.home, m.away);
          return {
            opponent: String(home ? m.away : m.home),
            home,
            difficulty: home ? m.homeDifficulty : m.awayDifficulty,
            cleanSheet: Math.round(100 * (home ? e.homeCleanSheet : e.awayCleanSheet)),
          };
        }),
    ),
  );

  const candidatesFor = (wanted: (p: number) => boolean) =>
    [...season.players.values()].flatMap(({ position: p, rows }) => {
      if (!wanted(p)) return [];
      const before = rows.filter((r) => r.gw < from);
      if (!isRegular(before.map((r) => r.minutes))) return [];
      const now = rows.find((r) => r.gw === from) ?? before[before.length - 1];
      const inWeek = gameweeks.map((gw) => rows.filter((r) => r.gw === gw));
      return [
        {
          position: p,
          club: clubs.indexOf(now.club),
          price: now.price,
          record: mean(before.map((r) => r.points)),
          points: inWeek.map((w) => w.reduce((sum, r) => sum + r.points, 0)),
          played: inWeek.map((w) => w.some((r) => r.minutes > 0)),
        },
      ];
    });

  // What £1m buys: points a gameweek against price among outfield regulars, within each position.
  const price = { sxy: 0, sxx: 0 };
  for (const p of [2, 3, 4]) {
    const group = candidatesFor((x) => x === p);
    if (!group.length) continue;
    const x = mean(group.map((c) => c.price / 10));
    const y = mean(group.map((c) => mean(c.points)));
    for (const c of group) {
      price.sxy += (c.price / 10 - x) * (mean(c.points) - y);
      price.sxx += (c.price / 10 - x) ** 2;
    }
  }

  const all: Candidate[] = candidatesFor((p) => p === position);
  const cheap = all.filter((c) => c.price <= cap);
  const listed = topOnly
    ? new Set(rankRotations(weeks, { by: "cs", among: [...new Set(cheap.map((c) => c.club))].sort((a, b) => a - b) }).slice(0, TOP_PAIRS).map((r) => r.clubs.join("-")))
    : null;

  const sums: Record<string, number> = {};
  const add = (key: string, value: number) => (sums[key] = (sums[key] ?? 0) + value);
  let pairs = 0;
  for (let i = 0; i < cheap.length; i++) {
    for (let j = i + 1; j < cheap.length; j++) {
      const pair = [cheap[i], cheap[j]];
      if (pair[0].club === pair[1].club) continue;
      if (listed && !listed.has([pair[0].club, pair[1].club].sort((a, b) => a - b).join("-"))) continue;
      pairs++;
      // FPL's automatic substitution: if the one started doesn't play, the other counts.
      const withCover = (s: number, gw: number) => (pair[s].played[gw] ? pair[s].points[gw] : pair[1 - s].points[gw]);
      const better = pair[0].record > pair[1].record || (pair[0].record === pair[1].record && pair[0].price >= pair[1].price) ? 0 : 1;
      const dearer = pair[0].price >= pair[1].price ? 0 : 1;
      // Never less than the dearer of the two costs (a few players fall to £3.9m).
      const budget = Math.max(pair[0].price + pair[1].price - FLOOR, pair[0].price, pair[1].price);
      const single = all.filter((c) => c.price <= budget).sort((a, b) => b.record - a.record || b.price - a.price)[0];
      const perWeek = (f: (gw: number) => number) => mean(gameweeks.map((_, gw) => f(gw)));
      const rotated = {} as Record<RotationMeasure, number>;
      for (const by of ["cs", "fdr"] as const) {
        const starts = pickStarts(pair.map((p) => weeks[p.club]), by);
        rotated[by] = perWeek((gw) => withCover(starts[gw] ?? 0, gw));
        // Gameweeks in which both clubs have exactly one match: no doubles or blanks, whose dates weren't always known this early.
        const ordinary = gameweeks.flatMap((_, gw) => (pair.every((p) => weeks[p.club][gw].length === 1) ? [gw] : []));
        add(`${by}.ordinary`, ordinary.reduce((sum, gw) => sum + withCover(starts[gw] ?? 0, gw) - withCover(better, gw), 0));
        if (by === "cs") add("ordinaryWeeks", ordinary.length);
        add(`${by}.differs`, perWeek((gw) => ((starts[gw] ?? better) === better ? 0 : 1)));
      }
      add("cs", rotated.cs);
      add("fdr", rotated.fdr);
      add("better", perWeek((gw) => withCover(better, gw)));
      add("dearer", perWeek((gw) => withCover(dearer, gw)));
      add("either", perWeek((gw) => (withCover(0, gw) + withCover(1, gw)) / 2));
      add("betterNoCover", perWeek((gw) => pair[better].points[gw]));
      add("single", perWeek((gw) => single.points[gw]));
      add("extra", Math.max(0, pair[1 - better].price - FLOOR) / 10);
    }
  }
  if (!pairs) return null;
  return { season: label.slice(0, 7), label, figures: Object.fromEntries(Object.entries(sums).map(([k, v]) => [k, v / pairs])), pairs, price };
}

/** mulberry32, so the intervals are the same on every run. */
function random(seed: number) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type Statistic = (stretches: readonly Stretch[]) => number;
const average = (key: string): Statistic => (list) => mean(list.map((s) => s.figures[key]));
const minus = (a: string, b: string): Statistic => (list) => average(a)(list) - average(b)(list);
/** Points a gameweek that £1m more buys. */
const worth: Statistic = (list) => list.reduce((n, s) => n + s.price.sxy, 0) / list.reduce((n, s) => n + s.price.sxx, 0);

const STATISTICS: Record<string, Statistic> = {
  "rotate by clean sheet chance, points a gameweek": average("cs"),
  "rotate by FPL difficulty": average("fdr"),
  "always the better one": average("better"),
  "clean sheet chance minus always the better one": minus("cs", "better"),
  "FPL difficulty minus always the better one": minus("fdr", "better"),
  "clean sheet chance minus always the dearer one": minus("cs", "dearer"),
  "clean sheet chance minus either at random": minus("cs", "either"),
  "FPL difficulty minus either at random": minus("fdr", "either"),
  "ordinary gameweeks only: clean sheet chance minus always the better one": (l) => average("cs.ordinary")(l) / average("ordinaryWeeks")(l),
  "ordinary gameweeks only: FPL difficulty minus always the better one": (l) => average("fdr.ordinary")(l) / average("ordinaryWeeks")(l),
  "clean sheet chance minus FPL difficulty": minus("cs", "fdr"),
  "weeks the plan leaves the better one out (cs)": average("cs.differs"),
  "extra money in the second player, £m": average("extra"),
  "points a gameweek £1m buys": worth,
  "what the second player adds by standing in when the better one doesn't play": minus("better", "betterNoCover"),
  "after the money, the choice alone: clean sheet chance": (l) => minus("cs", "better")(l) - worth(l) * average("extra")(l),
  "after the money, the choice alone: FPL difficulty": (l) => minus("fdr", "better")(l) - worth(l) * average("extra")(l),
  "after the money: clean sheet chance minus the better one alone": (l) => minus("cs", "betterNoCover")(l) - worth(l) * average("extra")(l),
  "after the money: FPL difficulty minus the better one alone": (l) => minus("fdr", "betterNoCover")(l) - worth(l) * average("extra")(l),
  "same money: clean sheet chance minus one dearer player": minus("cs", "single"),
  "same money: FPL difficulty minus one dearer player": minus("fdr", "single"),
};

/** The figure with its 95% interval, from resampling whole stretches, or whole seasons as a check. */
function interval(stretches: readonly Stretch[], statistic: Statistic, bySeason = false): [value: number, low: number, high: number] {
  const next = random(20261224);
  const groups = bySeason ? [...new Set(stretches.map((s) => s.season))].map((name) => stretches.filter((s) => s.season === name)) : stretches.map((s) => [s]);
  const draws = Array.from({ length: RESAMPLES }, () => statistic(groups.flatMap(() => groups[Math.floor(next() * groups.length)]))).sort((a, b) => a - b);
  return [statistic(stretches), draws[Math.floor(0.025 * RESAMPLES)], draws[Math.ceil(0.975 * RESAMPLES) - 1]];
}

function main() {
  const { values } = parseArgs({ options: { data: { type: "string" }, json: { type: "boolean", default: false }, seasons: { type: "boolean", default: false } } });
  if (!values.data) throw new Error("Pass --data <folder of seasons>.");
  const seasons = SEASONS.map((name) => [name, loadSeason(path.join(values.data!, name))] as const);
  const out: Record<string, unknown> = {};
  for (const [name, position, cap, topOnly] of [
    ["Goalkeepers up to £5.0m, every pair", 1, 50, false],
    ["Defenders up to £4.5m, every pair", 2, 45, false],
    ["Goalkeepers up to £5.0m, the ten pairs of clubs the page would list first", 1, 50, true],
    ["Defenders up to £4.5m, the ten pairs of clubs the page would list first", 2, 45, true],
    ["Goalkeepers up to £4.5m, every pair", 1, 45, false],
    ["Defenders up to £5.0m, every pair", 2, 50, false],
  ] as const) {
    const stretches = seasons.flatMap(([label, season]) => STARTS.flatMap((from) => playStretch(`${label} GW${from}`, season, from, position, cap, topOnly) ?? []));
    const rows = Object.fromEntries(Object.entries(STATISTICS).map(([key, statistic]) => [key, interval(stretches, statistic, values.seasons)]));
    out[name] = { stretches: stretches.length, pairs: stretches.reduce((n, s) => n + s.pairs, 0), rows };
    if (values.json) continue;
    console.log(`\n${name}: ${stretches.length} stretches, ${stretches.reduce((n, s) => n + s.pairs, 0)} pairs`);
    for (const [key, [value, low, high]] of Object.entries(rows)) console.log(`  ${key.padEnd(76)} ${value.toFixed(2)} (${low.toFixed(2)} to ${high.toFixed(2)})`);
  }
  if (values.json) console.log(JSON.stringify(out, null, 1));
}

main();
