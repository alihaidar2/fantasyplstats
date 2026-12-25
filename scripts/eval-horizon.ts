// The test of how far ahead the Best plan should look by default: one gameweek
// or three (docs/transfer-solver.md, "One gameweek or three: the test"). Each
// policy is followed for six gameweeks of a past season from drawn squads,
// planning again at every deadline with what was known then, and scored on what
// its squads really did. No network. The seasons' files (the public vaastav
// archive in the snapshot's shape) and the fits of evals/one-vs-three/fit.py
// aren't in the repository: docs/transfer-solver.md says how both are made.
//
//   npx tsx scripts/eval-horizon.ts --prepare <season file> --fit <fit file> --work <folder>
//   npx tsx scripts/eval-horizon.ts --work <folder> --season 2023-24 --from 5 --to 33 --minutes 4   resumes where it stopped
//   npx tsx scripts/eval-horizon.ts --work <folder> --time                                           seconds only, no scores
//   npx tsx scripts/eval-horizon.ts --work <folder> --summarise [--json evals/one-vs-three/summary.json]

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import {
  asOfInput,
  HORIZON_WEIGHTS,
  mean,
  PRICE_BAND_EDGES,
  project,
  seededRandom,
  type Interval,
  type MinutesTable,
  type Position,
  type ProjectionPlayer,
  type ProjectionSnapshot,
  type RatePriors,
} from "../src/lib/stats/projections";
import { MAX_FREE_TRANSFERS, MAX_PER_CLUB, POSITION_RULES, type PositionId } from "../src/lib/stats/tools";
import type { PlanWeek, SolverPlayer } from "../src/lib/stats/transfer-plan";
import { bestLineup, solvePlans } from "../src/lib/stats/transfer-solver";
import { scoreLineup, type ReplayDeadline } from "./plan-scoring";

// ─── Fixed before the run ───────────────────────────────────────────────────

const SEASONS = ["2023-24", "2024-25", "2025-26"] as const;
const FIRST_START = 5;
const LAST_GAMEWEEK = 38;
const WINDOW = 6;
/** Gameweeks after the window in which One and Three both follow the three-gameweek plan (the run-on). */
const RUN_ON = 3;
/** Squads drawn for each starting gameweek: chosen from `--time`. */
const SQUADS = 12;
/** What a drawn squad may cost, tenths of £1m; the rest of £100m is its bank. */
const COST = { least: 985, most: 1000 };
const SEED = 20_261_224;
/** Starting gameweeks this close share gameweeks, so they are resampled together. */
const BLOCK = WINDOW;
const DRAWS = 10_000;
const LOOK = { one: 1, two: 2, three: 3 } as const;

const POLICIES = ["one", "two", "three", "none"] as const;
type Policy = (typeof POLICIES)[number];

// ─── One season's deadlines ─────────────────────────────────────────────────

/** id, position, club, price, expected points in this gameweek and the next two, may be bought, ownership at the deadline */
type StoredPlayer = [number, PositionId, number, number, number, number, number, 0 | 1, number];
interface StoredDeadline {
  players: StoredPlayer[];
  /** id, points, minutes */
  actual: [number, number, number][];
  /** Clubs with no match, and with two. */
  blanks: number;
  doubles: number;
}
type StoredSeason = Record<string, StoredDeadline>;

interface Fit {
  season: string;
  table: MinutesTable;
  priors: { position: Record<string, number[]>; band: Record<string, (number[] | null)[]> };
}

function prepareSeason(seasonFile: string, fitFile: string, work: string) {
  const snapshot = JSON.parse(readFileSync(seasonFile, "utf8")) as ProjectionSnapshot;
  const fit = JSON.parse(readFileSync(fitFile, "utf8")) as Fit;
  const toPriors = ([goalShare, assistShare, bonus, yellow, saves, defensive]: number[]): RatePriors => ({ goalShare, assistShare, bonus, yellow, saves, defensive });
  const priorsFor = (p: ProjectionPlayer) => {
    const edge = PRICE_BAND_EDGES.findIndex((e) => p.price / 10 <= e);
    const band = fit.priors.band[p.position][edge < 0 ? PRICE_BAND_EDGES.length : edge];
    return toPriors(band ?? fit.priors.position[p.position as Position]);
  };
  // In a gameweek with blanks the archive has rows for the clubs that played only, so the managers can't be
  // counted from them: the most counted up to then stands in, as FPL's own count does on the site.
  const owners = new Map<number, number>();
  for (const { history } of Object.values(snapshot.summaries)) {
    const seen = new Set<number>();
    for (const row of history) {
      if (!seen.has(row.round)) owners.set(row.round, (owners.get(row.round) ?? 0) + row.selected);
      seen.add(row.round);
    }
  }
  let most = 0;
  for (const event of [...snapshot.bootstrap.events].sort((a, b) => a.id - b.id)) {
    most = Math.max(most, Math.round((owners.get(event.id) ?? 0) / 15));
    event.ranked_count = most;
  }
  // FPL gave no points for defensive contributions before 2025/26, so nobody is expected any.
  const defensive = fit.season >= "2025-26";
  const stored: StoredSeason = {};
  for (let gw = FIRST_START - 1; gw <= LAST_GAMEWEEK; gw++) {
    const asOf = asOfInput(snapshot, gw, { blanks: true });
    if (!asOf) throw new Error(`${fit.season}: no gameweek ${gw}`);
    const run = project(asOf.input, { minutesTable: fit.table, priorsFor });
    const expected = new Map(run.players.map((p) => [p.id, p.gameweeks.map((w) => Math.round(100 * (w.points - (defensive ? 0 : w.parts.defensive))) / 100)]));
    const matches = new Map<number, number>();
    for (const f of snapshot.fixtures) if (f.event === gw) for (const club of [f.team_h, f.team_a]) matches.set(club, (matches.get(club) ?? 0) + 1);
    stored[gw] = {
      players: asOf.input.players.map((p): StoredPlayer => {
        const points = expected.get(p.id)!;
        const playedLast = (p.rows.at(-1)?.minutes ?? 0) > 0;
        return [p.id, p.position as PositionId, p.team, p.price, points[0], points[1] ?? 0, points[2] ?? 0, playedLast ? 1 : 0, Math.round(1000 * p.crowd.ownership) / 1000];
      }),
      actual: asOf.outcomes.map((o) => [o.id, o.points, o.minutes]),
      blanks: 20 - matches.size,
      doubles: [...matches.values()].filter((n) => n > 1).length,
    };
  }
  mkdirSync(work, { recursive: true });
  writeFileSync(join(work, `deadlines-${fit.season}.json`), JSON.stringify(stored));
  console.log(`${fit.season}: ${Object.keys(stored).length} deadlines`);
}

interface Deadline extends ReplayDeadline {
  ownership: Map<number, number>;
}

function loadSeason(work: string, season: string): Map<number, Deadline> {
  const stored = JSON.parse(readFileSync(join(work, `deadlines-${season}.json`), "utf8")) as StoredSeason;
  return new Map(
    Object.entries(stored).map(([gw, d]) => {
      const players = d.players.map(([id, position, teamId, price, a, b, c, buyable]): SolverPlayer => ({ id, position, teamId, price, points: [a, b, c], buyable: buyable === 1 }));
      return [
        Number(gw),
        {
          players,
          byId: new Map(players.map((p) => [p.id, p])),
          actual: new Map(d.actual.map(([id, points, minutes]) => [id, { points, minutes }])),
          ownership: new Map(d.players.map((p) => [p[0], p[8]])),
        },
      ];
    }),
  );
}

// ─── The starting squads ────────────────────────────────────────────────────

/**
 * A squad as somebody might hold it going into the deadline: for each position, players drawn one after another
 * with chances in proportion to their ownership at the deadline before; drawn again from the start until it has
 * three a club at most and costs £98.5m to £100.0m at this deadline's prices.
 */
function drawSquad(now: Deadline, before: Deadline, random: () => number): { squad: number[]; bank: number } {
  const pools = POSITION_RULES.map((r) => now.players.filter((p) => p.position === r.id && (before.ownership.get(p.id) ?? 0) > 0).map((p) => ({ p, weight: before.ownership.get(p.id)! })));
  for (let attempt = 0; attempt < 1_000_000; attempt++) {
    const squad: SolverPlayer[] = [];
    POSITION_RULES.forEach((r, i) => {
      const pool = [...pools[i]];
      let total = pool.reduce((sum, x) => sum + x.weight, 0);
      for (let n = 0; n < r.squad; n++) {
        let at = random() * total;
        let k = 0;
        while (k < pool.length - 1 && (at -= pool[k].weight) >= 0) k++;
        const [taken] = pool.splice(k, 1);
        total -= taken.weight;
        squad.push(taken.p);
      }
    });
    const cost = squad.reduce((sum, p) => sum + p.price, 0);
    if (cost < COST.least || cost > COST.most) continue;
    const clubs = new Map<number, number>();
    for (const p of squad) clubs.set(p.teamId, (clubs.get(p.teamId) ?? 0) + 1);
    if ([...clubs.values()].some((n) => n > MAX_PER_CLUB)) continue;
    return { squad: squad.map((p) => p.id), bank: COST.most - cost };
  }
  throw new Error("No legal squad drawn");
}

// ─── Following a policy ─────────────────────────────────────────────────────

/** The transfers made, added up by how many gameweeks later (0 to 2): the players bought minus the players sold. */
interface Moves {
  transfers: number;
  expected: [number, number, number];
  scored: [number, number, number];
}
interface Followed {
  /** Points in each gameweek: six, then the run-on's for One and Three where the season is long enough. */
  scores: number[];
  /** Of the six gameweeks' points, those counted a second time for the captain. */
  armband: number;
  /** Transfers in each of the six gameweeks. */
  made: number[];
  /** Free transfers held after the sixth. */
  freeLeft: number;
  /** For the deadlines with two gameweeks after them. */
  moves: Moves;
}
interface Row {
  season: string;
  start: number;
  squad: number;
  followed: Record<Policy, Followed>;
}

function follow(policy: Policy, deadlines: Map<number, Deadline>, start: number, from: { squad: number[]; bank: number; free: number }): Followed {
  let { squad, bank, free } = from;
  const moves: Moves = { transfers: 0, expected: [0, 0, 0], scored: [0, 0, 0] };
  const result: Followed = { scores: [], armband: 0, made: [], freeLeft: 0, moves };
  const runOn = (policy === "one" || policy === "three") && start + WINDOW + RUN_ON - 1 <= LAST_GAMEWEEK;
  const last = new Map<number, SolverPlayer>();
  for (let w = 0; w < WINDOW + (runOn ? RUN_ON : 0); w++) {
    const gw = start + w;
    let d: ReplayDeadline = deadlines.get(gw)!;
    // A player the data no longer has (he left the game) is expected to score nothing, and can be sold at his last price.
    const missing = squad.filter((id) => !d.byId.has(id));
    if (missing.length > 0) {
      const players = [...d.players, ...missing.map((id): SolverPlayer => ({ ...last.get(id)!, points: [0, 0, 0], buyable: false }))];
      d = { players, byId: new Map(players.map((p) => [p.id, p])), actual: d.actual };
    }
    // A held player who moved club can make a fourth from it. FPL lets him stay; the planner's rules have no such
    // case, so while there would be four he counts for the club he was bought from.
    const perClub = new Map<number, number>();
    for (const id of squad) perClub.set(d.byId.get(id)!.teamId, (perClub.get(d.byId.get(id)!.teamId) ?? 0) + 1);
    const moved = squad.filter((id) => perClub.get(d.byId.get(id)!.teamId)! > MAX_PER_CLUB && last.has(id) && last.get(id)!.teamId !== d.byId.get(id)!.teamId);
    if (moved.length > 0) {
      const players = d.players.map((p) => (moved.includes(p.id) ? { ...p, teamId: last.get(p.id)!.teamId } : p));
      d = { players, byId: new Map(players.map((p) => [p.id, p])), actual: d.actual };
    }
    let week: Pick<PlanWeek, "starters" | "bench" | "captain" | "squad" | "bank" | "freeAfter" | "in" | "out" | "paid">;
    if (policy === "none") {
      const lineup = bestLineup(squad.map((id) => d.byId.get(id)!), 0);
      week = { starters: lineup.starters.map((p) => p.id), bench: lineup.bench.map((p) => p.id), captain: lineup.captain.id, squad, bank, freeAfter: Math.min(MAX_FREE_TRANSFERS, free + 1), in: [], out: [], paid: 0 };
    } else {
      const look = w < WINDOW ? LOOK[policy] : LOOK.three;
      const weights = HORIZON_WEIGHTS.slice(0, Math.min(look, LAST_GAMEWEEK - gw + 1));
      week = solvePlans({ players: d.players, squad, bank, freeTransfers: free, weights }, 0).best.weeks[0];
    }
    if (week.paid > 0) throw new Error("A paid transfer");
    const { total, armband } = scoreLineup(week, d);
    result.scores.push(total);
    if (w < WINDOW) {
      result.armband += armband;
      result.made.push(week.in.length);
      result.freeLeft = week.freeAfter;
      if (gw + 2 <= LAST_GAMEWEEK) {
        moves.transfers += week.in.length;
        for (const ahead of [0, 1, 2]) {
          const sum = (ids: readonly number[], of: (id: number) => number) => ids.reduce((total, id) => total + of(id), 0);
          const expected = (id: number) => d.byId.get(id)!.points[ahead];
          const scored = (id: number) => deadlines.get(gw + ahead)!.actual.get(id)?.points ?? 0;
          moves.expected[ahead] += sum(week.in, expected) - sum(week.out, expected);
          moves.scored[ahead] += sum(week.in, scored) - sum(week.out, scored);
        }
      }
    }
    squad = week.squad;
    bank = week.bank;
    free = week.freeAfter;
    for (const id of squad) last.set(id, d.byId.get(id)!);
  }
  return result;
}

const startOf = (season: string, start: number, k: number, deadlines: Map<number, Deadline>, seed: number) => {
  const random = seededRandom(seed + 1_000_000 * SEASONS.indexOf(season as (typeof SEASONS)[number]) + 1000 * start + k);
  // Every other squad has saved a transfer.
  return { ...drawSquad(deadlines.get(start)!, deadlines.get(start - 1)!, random), free: 1 + (k % 2) };
};

// ─── What it comes to ───────────────────────────────────────────────────────

const round2 = (n: number) => Math.round(n * 100) / 100;

/**
 * The mean over starting gameweeks with a 95% interval from resampling them within each season. `block` 1 takes them one
 * by one; larger takes runs of neighbours (round the season's end to its start), whose windows share gameweeks.
 */
function interval(seasons: readonly (readonly number[])[], block: number): Interval {
  const value = mean(seasons.flat());
  const random = seededRandom(11);
  const results: number[] = [];
  for (let draw = 0; draw < DRAWS; draw++) {
    let sum = 0;
    let n = 0;
    for (const list of seasons) {
      for (let taken = 0; taken < list.length; ) {
        const at = Math.floor(random() * list.length);
        for (let i = 0; i < block && taken < list.length; i++, taken++) sum += list[(at + i) % list.length];
      }
      n += list.length;
    }
    results.push(sum / n);
  }
  results.sort((a, b) => a - b);
  return { value: round2(value), low: round2(results[Math.floor(0.025 * DRAWS)]), high: round2(results[Math.ceil(0.975 * DRAWS) - 1]) };
}

const total = (scores: readonly number[], weeks: number) => scores.slice(0, weeks).reduce((a, b) => a + b, 0);

function summarise(rows: Row[], marks: Record<string, StoredSeason>, json: string | undefined) {
  /** For each season, for each starting gameweek in order, the mean over its squads of `of`. */
  const series = (of: (row: Row) => number, keep: (row: Row) => boolean = () => true, seasons: readonly string[] = SEASONS) =>
    seasons.map((season) => {
      const groups = new Map<number, number[]>();
      for (const row of rows) if (row.season === season && keep(row)) groups.set(row.start, [...(groups.get(row.start) ?? []), of(row)]);
      return [...groups].sort((a, b) => a[0] - b[0]).map(([, values]) => mean(values));
    });
  const gap = (a: Policy, b: Policy, weeks: number) => (row: Row) => total(row.followed[a].scores, weeks) - total(row.followed[b].scores, weeks);
  const both = (of: (row: Row) => number, keep?: (row: Row) => boolean, seasons?: readonly string[]) => {
    const s = series(of, keep, seasons).filter((list) => list.length > 0);
    return { starts: s.flat().length, blocks: interval(s, BLOCK), singles: interval(s, 1) };
  };
  const long = (row: Row) => row.followed.one.scores.length === WINDOW + RUN_ON;
  const odd = (row: Row) => Array.from({ length: WINDOW }, (_, w) => marks[row.season][row.start + w]).some((d) => d.blanks > 0 || d.doubles > 0);
  const pairs: [Policy, Policy][] = [["one", "three"], ["one", "two"], ["two", "three"], ["one", "none"], ["two", "none"], ["three", "none"]];
  const comparisons = Object.fromEntries(pairs.map(([a, b]) => [`${a} minus ${b}`, Object.fromEntries([1, 3, 6].map((weeks) => [weeks, both(gap(a, b, weeks))]))]));
  const perPolicy = Object.fromEntries(
    POLICIES.map((p) => {
      const all = rows.map((r) => r.followed[p]);
      const moves = all.map((f) => f.moves);
      const transfers = moves.reduce((sum, m) => sum + m.transfers, 0);
      const each = (key: "expected" | "scored") => [0, 1, 2].map((ahead) => (transfers ? round2(moves.reduce((sum, m) => sum + m[key][ahead], 0) / transfers) : 0));
      return [
        p,
        {
          points: round2(mean(all.map((f) => total(f.scores, WINDOW)))),
          armband: round2(mean(all.map((f) => f.armband))),
          transfers: round2(mean(all.map((f) => total(f.made, WINDOW)))),
          weeksWithout: round2(mean(all.map((f) => f.made.filter((n) => n === 0).length))),
          freeLeft: round2(mean(all.map((f) => f.freeLeft))),
          /** Bought minus sold, for each transfer, in the gameweek of the transfer and the two after it. */
          expectedPerTransfer: each("expected"),
          scoredPerTransfer: each("scored"),
        },
      ];
    }),
  );
  const summary = {
    seasons: SEASONS,
    starts: new Set(rows.map((r) => `${r.season}:${r.start}`)).size,
    squadWindows: rows.length,
    comparisons,
    runOn: { "one minus three": both(gap("one", "three", WINDOW + RUN_ON), long), "first six of the same": both(gap("one", "three", WINDOW), long) },
    bySeason: Object.fromEntries(SEASONS.map((s) => [s, both(gap("one", "three", WINDOW), undefined, [s])])),
    byStart: Object.fromEntries(SEASONS.map((s) => [s, series(gap("one", "three", WINDOW), undefined, [s])[0].map(round2)])),
    byWeek: Array.from({ length: WINDOW }, (_, w) => both((r) => r.followed.one.scores[w] - r.followed.three.scores[w])),
    armband: both((r) => r.followed.one.armband - r.followed.three.armband),
    withDoublesOrBlanks: both(gap("one", "three", WINDOW), odd),
    without: both(gap("one", "three", WINDOW), (r) => !odd(r)),
    firstMoveDiffers: round2(mean(rows.map((r) => Number(r.followed.one.scores[0] !== r.followed.three.scores[0] || r.followed.one.made[0] !== r.followed.three.made[0])))),
    oneAhead: round2(mean(rows.map((r) => Number(gap("one", "three", WINDOW)(r) > 0)))),
    level: round2(mean(rows.map((r) => Number(gap("one", "three", WINDOW)(r) === 0)))),
    policies: perPolicy,
  };
  console.log(JSON.stringify(summary, null, 1));
  if (json) writeFileSync(json, JSON.stringify(summary, null, 1) + "\n");
}

// ─── The command ────────────────────────────────────────────────────────────

function main() {
  const { values } = parseArgs({
    options: {
      prepare: { type: "string" },
      fit: { type: "string" },
      work: { type: "string" },
      season: { type: "string" },
      from: { type: "string", default: String(FIRST_START) },
      to: { type: "string", default: String(LAST_GAMEWEEK - WINDOW + 1) },
      minutes: { type: "string", default: "4" },
      time: { type: "boolean", default: false },
      summarise: { type: "boolean", default: false },
      json: { type: "string" },
    },
  });
  if (!values.work) throw new Error("--work <folder>");
  if (values.prepare) return prepareSeason(values.prepare, values.fit!, values.work);
  const fileOf = (season: string, start: number) => join(values.work!, `rows-${season}-${start}.json`);
  if (values.summarise) {
    const rows: Row[] = [];
    for (const season of SEASONS) for (let start = FIRST_START; start + WINDOW - 1 <= LAST_GAMEWEEK; start++) rows.push(...(JSON.parse(readFileSync(fileOf(season, start), "utf8")) as Row[]));
    const marks = Object.fromEntries(SEASONS.map((s) => [s, JSON.parse(readFileSync(join(values.work!, `deadlines-${s}.json`), "utf8")) as StoredSeason]));
    return summarise(rows, marks, values.json);
  }
  if (values.time) {
    // Other squads than the test's, and nothing about points.
    const spent: Record<string, number[]> = { draw: [], one: [], two: [], three: [], none: [] };
    for (const season of SEASONS) {
      const deadlines = loadSeason(values.work, season);
      for (const start of [8, 17, 27]) {
        for (let k = 0; k < 2; k++) {
          let t = performance.now();
          const from = startOf(season, start, k, deadlines, SEED + 500);
          spent.draw.push(performance.now() - t);
          console.error(`${season} ${start} ${k} draw: ${((performance.now() - t) / 1000).toFixed(2)} s`);
          for (const policy of POLICIES) {
            t = performance.now();
            follow(policy, deadlines, start, from);
            spent[policy].push(performance.now() - t);
            console.error(`${season} ${start} ${k} ${policy}: ${((performance.now() - t) / 1000).toFixed(2)} s`);
          }
        }
      }
    }
    for (const [what, ms] of Object.entries(spent)) console.log(`${what}: ${(mean(ms) / 1000).toFixed(2)} s a window on average, ${(Math.max(...ms) / 1000).toFixed(2)} s at most`);
    return;
  }
  const season = values.season as (typeof SEASONS)[number];
  if (!SEASONS.includes(season)) throw new Error(`--season ${SEASONS.join(" | ")}`);
  const deadlines = loadSeason(values.work, season);
  const stopAt = Date.now() + Number(values.minutes) * 60_000;
  for (let start = Number(values.from); start <= Number(values.to); start++) {
    if (existsSync(fileOf(season, start))) continue;
    if (Date.now() > stopAt) return void process.exit(3);
    const rows = Array.from({ length: SQUADS }, (_, k): Row => {
      const from = startOf(season, start, k, deadlines, SEED);
      return { season, start, squad: k, followed: Object.fromEntries(POLICIES.map((p) => [p, follow(p, deadlines, start, from)])) as Record<Policy, Followed> };
    });
    writeFileSync(fileOf(season, start), JSON.stringify(rows));
    console.log(`${season} gameweek ${start}: ${rows.length} squads followed`);
  }
}

main();
