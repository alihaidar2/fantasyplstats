// "Who to cheer for", checked by brute force. For every line the box could
// show, in made-up leagues on a recorded gameweek wound back to different
// moments, the event is added to FPL's answers (the goal to the scorer, the
// clean sheet to the club's players), the answers go through the live feed as
// they do on the page, and the gaps and the visitor's place are read off the
// live table before and after. The line's figures and every sentence made
// from them must say exactly that. Nothing here uses the cheer code's own
// arithmetic: the table's points are liveTeams' on projectedPoints.

import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import type { EventLive, Fixture } from "../src/lib/fpl";
import { gameweekFacts } from "../src/lib/stats/auto-subs";
import { decodeHistories, type TeamHistoryFile } from "../src/lib/stats/league-history";
import { cheerFor, cheerLines, cheerSubject, liveLeague, placeWords, swingBrief, swingWords, type CheerLine, type LeagueSeasons } from "../src/lib/stats/league-live";
import { projectedPoints } from "../src/lib/stats/live";
import { packLiveFeed, unpackLiveFeed } from "../src/lib/stats/live-feed";
import { CLEAN_SHEET_POINTS, GOAL_POINTS } from "../src/lib/stats/projections/constants";
import type { RivalPick, RivalTeam } from "../src/lib/stats/rivals";
import type { PositionId } from "../src/lib/stats/tools";
import { ordinal } from "../src/lib/stats/words";
import { sampleGameweek, type Sample, type Stage } from "./live-sample";

const GW = 4;
const bootstrap = JSON.parse(readFileSync(path.join(__dirname, "fixtures", "gameweeks", "bootstrap-static.json"), "utf8")) as {
  elements: { id: number; element_type: number; team: number }[];
};
const byId = new Map(bootstrap.elements.map((e) => [e.id, e]));
const position = (id: number) => byId.get(id)?.element_type as PositionId | undefined;
const club = (id: number) => byId.get(id)?.team;

/** The same numbers every run. */
function random(seed: number) {
  let state = seed;
  return () => {
    state = (state * 1664525 + 1013904223) % 4294967296;
    return state / 4294967296;
  };
}

const up = (n: number): Stage[] => Array<Stage>(n).fill("upcoming");
const done = (n: number): Stage[] => Array<Stage>(n).fill("confirmed");
/** Moments of a gameweek: before the first kick-off, on the first day, between match days, and on the last. */
const MOMENTS: Record<string, Stage[]> = {
  "before kick-off": up(10),
  "the first match in play": ["live", ...up(9)],
  "one over, one at full time, one in play": ["confirmed", "full-time", "live", ...up(7)],
  "between match days": [...done(4), ...up(6)],
  "the last day": [...done(8), "live", "upcoming"],
};

const CHIPS = [null, null, null, null, "3xc", "bboost", "freehit", "wildcard"];

/** A league of `size` legal teams. Captains, vice-captains, benches and chips vary, and some players never left their club's bench. */
function makeLeague(size: number, sample: Sample, next: () => number) {
  const played = new Set(sample.live.elements.filter((e) => e.stats.minutes > 0).map((e) => e.id));
  const pick = <T,>(from: readonly T[]) => from[Math.floor(next() * from.length)];
  // A small pool, so teams share players: from every club in turn, so each match has some, those who played first, and then some who never did, so there are armbands to pass on and substitutes to bring on.
  const pool = (pos: number, n: number) => {
    const all = bootstrap.elements.filter((e) => e.element_type === pos);
    const turn = (e: (typeof all)[number]) => all.filter((o) => o.team === e.team && (Number(played.has(o.id)) > Number(played.has(e.id)) || (played.has(o.id) === played.has(e.id) && o.id < e.id))).length;
    const absent = all.filter((e) => !played.has(e.id)).filter((_, i) => i % 9 === 0).slice(0, Math.ceil(n / 4));
    return [...new Set([...[...all].sort((a, b) => turn(a) - turn(b) || a.team - b.team).slice(0, n), ...absent].map((e) => e.id))];
  };
  const pools = { 1: pool(1, 22), 2: pool(2, 30), 3: pool(3, 30), 4: pool(4, 22) };
  const some = (pos: 1 | 2 | 3 | 4, n: number) => {
    const chosen = new Set<number>();
    while (chosen.size < n) chosen.add(pick(pools[pos]));
    return [...chosen];
  };
  const teams = Array.from({ length: size }, (_, i): RivalTeam => {
    const [g, d, m, f] = [some(1, 2), some(2, 5), some(3, 5), some(4, 3)];
    const [backs, mids, forwards] = pick([[3, 4, 3], [3, 5, 2], [4, 4, 2], [4, 3, 3], [5, 3, 2], [5, 4, 1], [4, 5, 1]]);
    const eleven = [g[0], ...d.slice(0, backs), ...m.slice(0, mids), ...f.slice(0, forwards)];
    const bench = [g[1], ...[...d.slice(backs), ...m.slice(mids), ...f.slice(forwards)].sort(() => next() - 0.5)];
    const chip = pick(CHIPS);
    const captain = pick(eleven);
    const vice = pick(eleven.filter((id) => id !== captain));
    return {
      entry: i + 1,
      team: `T${i + 1}`,
      rank: i + 1,
      total: 0,
      chip,
      cost: pick([0, 0, 0, 4, 8]),
      vice,
      picks: [...eleven.map((id): RivalPick => [id, id === captain ? (chip === "3xc" ? 3 : 2) : 1]), ...bench.map((id): RivalPick => [id, chip === "bboost" ? 1 : 0])],
    };
  });
  const files = teams.map((t): TeamHistoryFile => ({ entry: t.entry, weeks: [[GW - 1, 0, 0, 500 + Math.floor(next() * 40), 0, 0, null]], chips: [] }));
  const seasons: LeagueSeasons = { teams: [...decodeHistories({ teams: files }).values()].map((history) => ({ history })), from: 1 };
  const [you, ...rivals] = teams;
  return { answer: { gameweek: GW, you, rivals }, seasons };
}

/** FPL's answers as the page gets them: packed into the live feed and unpacked again. */
function table(sample: Sample, answer: ReturnType<typeof makeLeague>["answer"], seasons: LeagueSeasons | null) {
  const data = unpackLiveFeed({ ...packLiveFeed({ ...sample, fetchedAt: 0 }), sentAt: 0 });
  const facts = gameweekFacts(data, club);
  return { facts, league: liveLeague(answer, projectedPoints(data), facts, position, seasons) };
}

type Mutable<T> = { -readonly [K in keyof T]: T[K] };

/** The sample with something more having happened to one player in his club's open match. */
function withEvent(sample: Sample, id: number, change: (stats: Mutable<EventLive["elements"][number]["stats"]>) => { name: string; points: number }, minutes: number, scored: boolean): Sample {
  const next = structuredClone(sample);
  const open = (f: Fixture) => !f.finished && !f.finished_provisional;
  const match = next.fixtures.find((f) => open(f) && (f.team_h === club(id) || f.team_a === club(id)))!;
  expect(match, `an open match for player ${id}`).toBeDefined();
  if (!match.started) Object.assign(match, { started: true, minutes: Math.max(1, minutes), team_h_score: 0, team_a_score: 0 });
  if (scored) {
    if (match.team_h === club(id)) match.team_h_score = (match.team_h_score ?? 0) + 1;
    else match.team_a_score = (match.team_a_score ?? 0) + 1;
  }
  let player = next.live.elements.find((e) => e.id === id);
  if (!player) {
    const like = structuredClone(next.live.elements[0]);
    for (const key of Object.keys(like.stats) as (keyof typeof like.stats)[]) (like.stats as Record<string, unknown>)[key] = typeof like.stats[key] === "number" ? 0 : like.stats[key];
    player = { ...like, id, explain: [] };
    next.live.elements.push(player);
  }
  const { name, points } = change(player.stats);
  player.stats.total_points += points;
  let lines = player.explain.find((x) => x.fixture === match.id);
  if (!lines) {
    lines = { fixture: match.id, stats: [] };
    player.explain.push(lines);
  }
  const before = lines.stats.find((l) => l.identifier === "minutes")?.value ?? 0;
  if (before < minutes) {
    player.stats.minutes += minutes - before;
    lines.stats = [...lines.stats.filter((l) => l.identifier !== "minutes"), { identifier: "minutes", value: minutes, points: 0 }];
  }
  lines.stats.push({ identifier: name, value: 1, points });
  return next;
}

const goal = (sample: Sample, id: number) =>
  withEvent(sample, id, (stats) => (stats.goals_scored++, { name: "goals_scored", points: GOAL_POINTS[position(id)!] }), 1, true);

/** The club keeps its clean sheet, and each of the line's players plays the 60 minutes it takes. */
const cleanSheet = (sample: Sample, ids: readonly number[]) =>
  ids.reduce((s, id) => withEvent(s, id, (stats) => (stats.clean_sheets++, { name: "clean_sheets", points: CLEAN_SHEET_POINTS[position(id)!] }), 60, false), sample);

interface Said {
  /** Rivals named with a figure. */
  named: Map<string, number>;
  /** "5 on 3 rivals", "the other 4". */
  counted: { points: number; teams: number }[];
  /** "from 2 to 16 against 12 rivals, most against T3": every rival moved that way, the smallest and biggest amounts, and who by the biggest. */
  ranges: { sign: number; low: number; high: number; teams: number; most: string[] }[];
  nothing: boolean;
}

/** What a sentence says each rival's gap moves by: named rivals exactly, counted ones by how many, and a range by its ends. */
function read(sentence: string, subject: string): Said {
  expect(sentence.startsWith(`${subject} `), sentence).toBe(true);
  expect(sentence.endsWith("."), sentence).toBe(true);
  const said: Said = { named: new Map(), counted: [], ranges: [], nothing: false };
  const body = sentence.slice(subject.length + 1, -1);
  if (body === "changes nothing for you") return { ...said, nothing: true };
  let sign = 0;
  let size = 0;
  let most: string[] | null = null;
  const token =
    /(gains you nothing on|costs you nothing against|changes nothing against|gains you|costs you)|from (\d+) to (\d+) (?:on|against) (\d+) (?:rivals|more)|(most (?:on|against))|(\d+) (?:on|against)|the other (\d+)|(\d+) (?:rivals|more)|(T\d+)|([,;]|and)/gy;
  let found: RegExpExecArray | null;
  let at = 0;
  while ((found = token.exec(body))) {
    at = token.lastIndex;
    const [, verb, low, high, all, mostOf, amount, others, count, team, separator] = found;
    if (verb) {
      sign = verb === "gains you" ? 1 : verb === "costs you" ? -1 : 0;
      size = 0;
      most = null;
    } else if (low) {
      most = [];
      said.ranges.push({ sign, low: Number(low), high: Number(high), teams: Number(all), most });
    } else if (mostOf) expect(most, `"most" after a range in: ${sentence}`).toEqual([]);
    else if (amount) size = Number(amount);
    else if (others) said.counted.push({ points: 0, teams: Number(others) });
    else if (count) said.counted.push({ points: sign * size, teams: Number(count) });
    else if (team) {
      if (most) most.push(team);
      else {
        expect(said.named.has(team), `${team} twice in: ${sentence}`).toBe(false);
        said.named.set(team, sign * size);
      }
    } else if (separator === ";") most = null;
    if (body[at] === " ") token.lastIndex = ++at;
  }
  expect(at, `all of the sentence is understood: ${sentence}`).toBe(body.length);
  return said;
}

/** Whether what was read is what happened: every rival accounted for once, with the right figure. */
function expectSaid(said: Said, moved: ReadonlyMap<string, number>, sentence: string) {
  if (said.nothing) return expect([...moved.values()].every((v) => v === 0), sentence).toBe(true);
  for (const [team, points] of said.named) expect(points, `${team} in: ${sentence}`).toBe(moved.get(team));
  let rest = [...moved].filter(([team]) => !said.named.has(team));
  for (const range of said.ranges) {
    const side = rest.filter(([, points]) => Math.sign(points) === range.sign);
    const sizes = side.map(([, points]) => Math.abs(points));
    expect(side.length, `rivals in the range in: ${sentence}`).toBe(range.teams);
    expect([Math.min(...sizes), Math.max(...sizes)], `the range's ends in: ${sentence}`).toEqual([range.low, range.high]);
    expect(new Set(sizes).size, `a range is for more than two amounts: ${sentence}`).toBeGreaterThan(2);
    // "Most" names everyone moved by the biggest amount, or nobody.
    if (range.most.length) expect([...range.most].sort(), `most in: ${sentence}`).toEqual(side.filter(([, points]) => Math.abs(points) === range.high).map(([team]) => team).sort());
    rest = rest.filter(([, points]) => Math.sign(points) !== range.sign);
  }
  const left = rest.map(([, points]) => points);
  const tally = new Map<number, number>();
  for (const group of said.counted) tally.set(group.points, (tally.get(group.points) ?? 0) + group.teams);
  for (const [points, teams] of tally) expect(left.filter((p) => p === points).length, `rivals moved by ${points} in: ${sentence}`).toBe(teams);
  expect([...tally.values()].reduce((a, b) => a + b, 0), `every rival is accounted for in: ${sentence}`).toBe(left.length);
}

/** The picture's short form: "+4 on T2, −5 on 3 rivals", "+2 to +8 on 9 rivals". */
function readBrief(brief: string, moved: ReadonlyMap<string, number>) {
  const nonzero = [...moved].filter(([, points]) => points !== 0);
  if (brief === "no change") return expect(nonzero).toEqual([]);
  let accounted = 0;
  for (const part of brief.split(", ")) {
    const range = /^([+−])(\d+) to \1(\d+) on (\d+) rivals?$/.exec(part);
    if (range) {
      const sign = range[1] === "+" ? 1 : -1;
      const sizes = nonzero.filter(([, p]) => Math.sign(p) === sign).map(([, p]) => Math.abs(p));
      expect(sizes.length, brief).toBe(Number(range[4]));
      expect([Math.min(...sizes), Math.max(...sizes)], brief).toEqual([Number(range[2]), Number(range[3])]);
      expect(new Set(sizes).size, brief).toBeGreaterThan(2);
      accounted += sizes.length;
      continue;
    }
    const found = /^([+−])(\d+) on (?:(\d+) rivals?|(T\d+)(?: and (T\d+))?)$/.exec(part);
    expect(found, brief).not.toBeNull();
    const points = (found![1] === "+" ? 1 : -1) * Number(found![2]);
    if (found![3]) {
      expect(nonzero.filter(([, p]) => p === points).length, brief).toBe(Number(found![3]));
      accounted += Number(found![3]);
    }
    for (const team of [found![4], found![5]].filter(Boolean)) {
      expect(moved.get(team), brief).toBe(points);
      accounted++;
    }
  }
  expect(accounted, brief).toBe(nonzero.length);
}

describe("who to cheer for, against brute force", () => {
  let checked = { goals: 0, sheets: 0, places: 0, sentences: 0, ranges: 0 };
  const sizes = [2, 5, 14, 20];

  for (const [moment, stages] of Object.entries(MOMENTS)) {
    it(`says what the live table then shows: ${moment}`, () => {
      const sample = sampleGameweek(GW, stages);
      for (const [n, size] of sizes.entries()) {
        const next = random(1000 * (n + 1) + stages.length + moment.length);
        // Twice with every team's season, once without any.
        for (const withSeasons of [true, true, false]) {
          const { answer, seasons: read_ } = makeLeague(size, sample, next);
          const seasons = withSeasons ? read_ : null;
          const now = table(sample, answer, seasons);
          const { lines, left } = cheerLines(answer, now.facts, position, club, now.league);
          expect(left).toBeGreaterThan(0);
          const pointsOf = (league: typeof now.league, entry: number, yours: boolean) => league.rows.find((r) => r.entry === entry && r.yours === yours)!.points;
          const gap = (league: typeof now.league, entry: number) => pointsOf(league, answer.you.entry, true) - pointsOf(league, entry, false);

          for (const line of lines) {
            const after = table(line.kind === "goal" ? goal(sample, line.players[0]) : cleanSheet(sample, line.players), answer, seasons);
            const moved = new Map(answer.rivals.map((r) => [r.team, gap(after.league, r.entry) - gap(now.league, r.entry)]));
            // The figures.
            expect(line.swings.map((s) => [s.team, s.points]), `${line.key}, ${moment}, ${size} teams`).toEqual([...moved]);
            expect(line.total).toBe([...moved.values()].reduce((a, b) => a + b, 0));
            // The place.
            const mine = (league: typeof now.league) => league.rows.find((r) => r.yours)!.place;
            if (seasons) {
              expect(line.place, line.key).toEqual({ from: mine(now.league), to: mine(after.league) });
              const words = placeWords(line.place);
              if (mine(now.league) === mine(after.league)) expect(words).toBe("");
              else {
                expect(words).toBe(`That would ${mine(after.league)! < mine(now.league)! ? "take" : "drop"} you from ${ordinal(mine(now.league)!)} to ${ordinal(mine(after.league)!)}.`);
                checked.places++;
              }
            } else expect(line.place).toBeNull();
            // The sentences: against everyone, and against each rival alone.
            const subject = cheerSubject(line.kind, line.kind === "goal" ? `Player${line.players[0]}` : `C${line.club}`);
            const sentence = swingWords(subject, line.swings);
            expectSaid(read(sentence, subject), moved, sentence);
            if (sentence.includes(" from ")) checked.ranges++;
            readBrief(swingBrief(line.swings), moved);
            readBrief(swingBrief(line.swings, false), moved);
            for (const swing of line.swings.slice(0, 3)) {
              const one = swingWords(subject, [swing]);
              expectSaid(read(one, subject), new Map([[swing.team, moved.get(swing.team)!]]), one);
            }
            checked.sentences++;
            if (line.kind === "goal") checked.goals++;
            else checked.sheets++;
          }

          // What the box lists is some of those lines: the biggest each way, in order, for the league and for one rival.
          const all = new Map(lines.map((l) => [l.key, l]));
          for (const against of [null, answer.rivals[0].entry, answer.rivals.at(-1)!.entry]) {
            const box = cheerFor(answer, now.facts, position, club, { against, league: now.league });
            const value = (l: CheerLine) => (against === null ? l.total : l.swings.find((s) => s.entry === against)!.points);
            const ranked = [...all.values()].map(value);
            expect(box.cheer.map((l) => l.total)).toEqual(ranked.filter((v) => v > 0).sort((a, b) => b - a).slice(0, 3));
            expect(box.fear.map((l) => l.total)).toEqual(ranked.filter((v) => v < 0).sort((a, b) => a - b).slice(0, 3));
            for (const shown of [...box.cheer, ...box.fear]) {
              const whole = all.get(shown.key)!;
              expect(shown.swings).toEqual(against === null ? whole.swings : whole.swings.filter((s) => s.entry === against));
              expect(shown.place).toEqual(whole.place);
            }
            expect(box.against?.entry ?? null).toBe(against);
          }
        }
      }
    });
  }

  it("checked a fair number of each kind", () => {
    // Run last: the counts are of the tests above.
    expect(checked.goals).toBeGreaterThan(500);
    expect(checked.sheets).toBeGreaterThan(200);
    expect(checked.places).toBeGreaterThan(50);
    expect(checked.ranges).toBeGreaterThan(50);
    checked = { goals: 0, sheets: 0, places: 0, sentences: 0, ranges: 0 };
  });
});
