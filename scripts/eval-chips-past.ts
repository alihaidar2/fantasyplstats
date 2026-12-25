// Free Hit's and Wildcard's searched values on three past seasons and drawn
// squads (docs/chip-planner.md, "More gameweeks and ordinary squads"): each is
// valued from what was known at the deadline and set beside what the same
// players then scored, as in eval-chip-planner.ts. No network.
//
//   npx tsx scripts/eval-chips-past.ts --work <folder> --out <rows.json> [--minutes 4]   resumes where it stopped
//   npx tsx scripts/eval-chips-past.ts --out <rows.json> --summarise [--json <file>]
//
// <folder> holds the seasons' deadlines as eval-horizon.ts --prepare wrote
// them: expected points of rules-2, its trees fitted without the season tested.

import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { lineupOf } from "../src/lib/stats/chip-planner";
import { solveFreeHit, solveWildcard } from "../src/lib/stats/chip-search";
import { HORIZON_WEIGHTS, mean, seededRandom } from "../src/lib/stats/projections";
import { BUDGET, type PositionId } from "../src/lib/stats/tools";
import type { PlanWeek, SolveInput, SolverPlayer } from "../src/lib/stats/transfer-plan";
import { drawSquad, type Choice } from "./captain-eval";

// ─── Fixed before the run ───────────────────────────────────────────────────

const SEASONS = ["2023-24", "2024-25", "2025-26"] as const;
const FIRST = 5;
const LAST = 38;
const SQUADS = 12;
/** A drawn squad costs at least this much, tenths of £1m; the rest of £100m is its bank. */
const LEAST = 985;
const FREE_TRANSFERS = 1;
const SEED = 20_261_225;
const DRAWS = 5000;
/** Wildcards at neighbouring deadlines share gameweeks, so runs of this many are resampled together. */
const RUN = HORIZON_WEIGHTS.length;

interface Stored {
  players: [id: number, position: PositionId, team: number, price: number, a: number, b: number, c: number, buyable: 0 | 1, ownership: number][];
  actual: [id: number, points: number, minutes: number][];
  blanks: number;
  doubles: number;
}
interface Row {
  season: string;
  gameweek: number;
  /** Clubs without a match, and with two. */
  blanks: number;
  doubles: number;
  /** [expected, happened] */
  freeHit: [number, number];
  wildcard: [number, number] | null;
}

const round2 = (n: number) => Math.round(n * 100) / 100;

function run(work: string, out: string, minutes: number) {
  const rows: Row[] = existsSync(out) ? JSON.parse(readFileSync(out, "utf8")) : [];
  const done = new Set(rows.map((r) => `${r.season}:${r.gameweek}`));
  const until = Date.now() + minutes * 60_000;
  for (const [s, season] of SEASONS.entries()) {
    const deadlines = JSON.parse(readFileSync(join(work, `deadlines-${season}.json`), "utf8")) as Record<string, Stored>;
    const scored = new Map(Object.entries(deadlines).map(([gw, d]) => [Number(gw), new Map(d.actual.map(([id, points]) => [id, points]))]));
    for (let gw = FIRST; gw <= LAST; gw++) {
      if (done.has(`${season}:${gw}`)) continue;
      if (Date.now() > until) return void console.log(`Stopped before ${season} Gameweek ${gw}; run it again to go on.`);
      const now = deadlines[gw];
      const horizon = Math.min(HORIZON_WEIGHTS.length, LAST - gw + 1);
      const players = now.players.map(([id, position, teamId, price, a, b, c, buyable]): SolverPlayer => ({ id, position, teamId, price, points: [a, b, c].slice(0, horizon), buyable: buyable === 1 }));
      const byId = new Map(players.map((p) => [p.id, p]));
      // Drawn by ownership at the deadline before: what somebody might hold going into this one.
      const before = new Map(deadlines[gw - 1].players.map((p) => [p[0], p[8]]));
      const pool = players.map((p): Choice => ({ id: p.id, position: p.position, team: p.teamId, price: p.price, ownership: before.get(p.id) ?? 0, expected: 0, points: 0, minutes: 0 }));
      const random = seededRandom(SEED + 1000 * s + gw);
      const real = (week: Pick<PlanWeek, "starters" | "captain">, w: number) => [...week.starters, week.captain].reduce((sum, id) => sum + (scored.get(gw + w)!.get(id) ?? 0), 0);
      for (let n = 0; n < SQUADS; n++) {
        let squad = drawSquad(pool, random);
        while (squad.reduce((sum, p) => sum + p.price, 0) < LEAST) squad = drawSquad(pool, random);
        const input: SolveInput = { players, squad: squad.map((p) => p.id), bank: BUDGET - squad.reduce((sum, p) => sum + p.price, 0), freeTransfers: FREE_TRANSFERS, weights: HORIZON_WEIGHTS.slice(0, horizon) };
        const freeHit = solveFreeHit(input, 0);
        let wildcard: Row["wildcard"] = null;
        if (horizon === HORIZON_WEIGHTS.length) {
          const found = solveWildcard(input);
          const worth = (weeks: readonly PlanWeek[]) => weeks.reduce((sum, week, w) => sum + input.weights[w] * real(week, w), 0);
          wildcard = [found.value, round2(worth(found.with.weeks) - worth(found.without.weeks))];
        }
        rows.push({ season, gameweek: gw, blanks: now.blanks, doubles: now.doubles, freeHit: [freeHit.value, real(freeHit.squad, 0) - real(lineupOf(input.squad.map((id) => byId.get(id)!), 0), 0)], wildcard });
      }
      writeFileSync(out, JSON.stringify(rows));
    }
  }
  console.log("Every gameweek is done.");
}

type Chip = "freeHit" | "wildcard";

/** Expected, happened and their difference, with 95% intervals from resampling runs of neighbouring gameweeks within each season. */
function over(rows: readonly Row[], chip: Chip, length: number) {
  const seasons = SEASONS.map((season) => {
    const own = rows.filter((r) => r.season === season && r[chip]);
    return [...new Set(own.map((r) => r.gameweek))].sort((a, b) => a - b).map((gw) => {
      const pairs = own.filter((r) => r.gameweek === gw).map((r) => r[chip]!);
      return { n: pairs.length, expected: pairs.reduce((sum, p) => sum + p[0], 0), happened: pairs.reduce((sum, p) => sum + p[1], 0) };
    });
  }).filter((weeks) => weeks.length > 0);
  const figures = (weeks: readonly { n: number; expected: number; happened: number }[]) => {
    const n = weeks.reduce((sum, w) => sum + w.n, 0);
    const expected = weeks.reduce((sum, w) => sum + w.expected, 0) / n;
    const happened = weeks.reduce((sum, w) => sum + w.happened, 0) / n;
    return [expected, happened, happened - expected];
  };
  const random = seededRandom(SEED);
  const draws = Array.from({ length: DRAWS }, () =>
    figures(
      seasons.flatMap((weeks) => {
        const size = Math.min(length, weeks.length);
        const sample: typeof weeks = [];
        while (sample.length < weeks.length) {
          const from = Math.floor(random() * (weeks.length - size + 1));
          sample.push(...weeks.slice(from, from + size));
        }
        return sample.slice(0, weeks.length);
      }),
    ),
  );
  const all = figures(seasons.flat());
  const interval = (k: number) => {
    const sorted = draws.map((d) => d[k]).sort((a, b) => a - b);
    return { value: round2(all[k]), low: round2(sorted[Math.floor(0.025 * DRAWS)]), high: round2(sorted[Math.floor(0.975 * DRAWS)]) };
  };
  const pairs = rows.flatMap((r) => (r[chip] ? [r[chip]!] : []));
  return { squads: pairs.length, gameweeks: seasons.flat().length, expected: interval(0), happened: interval(1), difference: interval(2), belowZero: round2(mean(pairs.map((p) => (p[1] < 0 ? 1 : 0)))) };
}

function summarise(out: string, json?: string) {
  const rows = JSON.parse(readFileSync(out, "utf8")) as Row[];
  const moved = (r: Row) => r.blanks > 0 || r.doubles > 0;
  const groups: Record<string, Row[]> = {
    all: rows,
    ...Object.fromEntries(SEASONS.map((s) => [s, rows.filter((r) => r.season === s)])),
    "a double or a blank that gameweek": rows.filter(moved),
    "neither": rows.filter((r) => !moved(r)),
  };
  const summary = Object.fromEntries(
    Object.entries(groups).map(([name, own]) => [name, { freeHit: over(own, "freeHit", 1), wildcard: over(own, "wildcard", RUN), wildcardOneAtATime: over(own, "wildcard", 1) }]),
  );
  const text = (i: { value: number; low: number; high: number }) => `${i.value.toFixed(1)} (${i.low.toFixed(1)} to ${i.high.toFixed(1)})`;
  for (const [name, chips] of Object.entries(summary))
    for (const [chip, s] of Object.entries(chips))
      console.log(`${name}, ${chip}: ${s.squads} squads, ${s.gameweeks} gameweeks; expected ${text(s.expected)}, happened ${text(s.happened)}, difference ${text(s.difference)}; below zero ${Math.round(100 * s.belowZero)}%`);
  if (json) writeFileSync(json, JSON.stringify(summary, null, 1) + "\n");
}

const { values } = parseArgs({
  options: { work: { type: "string" }, out: { type: "string" }, minutes: { type: "string", default: "4" }, summarise: { type: "boolean", default: false }, json: { type: "string" } },
});
if (!values.out || (!values.summarise && !values.work)) throw new Error("--out is needed, and --work for a run");
if (values.summarise) summarise(values.out, values.json);
else run(values.work!, values.out, Number(values.minutes));
