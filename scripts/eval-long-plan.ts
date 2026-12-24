// The test of plans over six gameweeks and of a Wildcard in the plan
// (docs/transfer-solver.md, "Six gameweeks and a Wildcard: the test"): each
// policy is followed for six gameweeks from the tracked managers' real squads,
// planning again at every deadline with only what was known then, and scored
// on what its squads really did. No network.
//
//   npx tsx scripts/eval-long-plan.ts --start 5 --rows evals/results/long-plan-5.json   one starting gameweek (about 2 minutes)
//   npx tsx scripts/eval-long-plan.ts --summarise evals/results/long-plan-*.json [--json <file>]
//
// One starting gameweek at a time, because all seven take a quarter of an hour.

import { readFileSync, writeFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { loadManagerTeams } from "../src/lib/manager-teams";
import { DEFAULT_MANAGER_TEAMS_FILE, type ManagerTeams } from "../src/lib/creators/teams";
import { DEFAULT_SNAPSHOT_FILE, parseSnapshot } from "../src/lib/fpl";
import { asOfInput, bootstrap, HORIZON_WEIGHTS, LONG_HORIZON_WEIGHTS, mean, project, type Interval } from "../src/lib/stats/projections";
import { MAX_FREE_TRANSFERS, POSITION_RULES, type PositionId } from "../src/lib/stats/tools";
import type { PlanWeek, SolveInput, SolverPlayer } from "../src/lib/stats/transfer-plan";
import { solveLongPlans } from "../src/lib/stats/transfer-long";
import { bestLineup, solvePlans } from "../src/lib/stats/transfer-solver";

/** The bank isn't in the recorded teams: half a million, as in the solver's first test. */
const BANK = 5;
const WINDOW = 6;
const FIRST_START = 5;
const POLICIES = ["six", "three", "one", "none", "wildcard"] as const;
type Policy = (typeof POLICIES)[number];

interface Row {
  start: number;
  manager: string;
  /** Points in each of the six gameweeks, net of paid transfers. */
  scores: Record<Policy, number[]>;
  /** The manager's own squads, scored the same way; null when they played a Wildcard or Free Hit in the window, or a week is missing. */
  own: number[] | null;
  transfers: Record<Policy, number>;
  /** Six and Three made different transfers at the first deadline. */
  firstMoveDiffers: boolean;
  /** What the first deadline's plan expected to add over making no transfer (the weighted sum the search maximises). */
  promised: { six: number; three: number; wildcard: number };
}

const round2 = (n: number) => Math.round(n * 100) / 100;

interface Deadline {
  players: SolverPlayer[];
  byId: Map<number, SolverPlayer>;
  /** Points and minutes in the gameweek, by player. */
  actual: Map<number, { points: number; minutes: number }>;
}

/** FPL's rule for free transfers at each deadline, from the manager's record: a Wildcard or Free Hit keeps them as they were. */
function freeTransfersAt(manager: ManagerTeams["managers"][number], gameweek: number): number {
  let free = 1;
  for (let gw = 2; gw < gameweek; gw++) {
    const week = manager.gameweeks[String(gw)];
    if (!week) continue;
    if (week.chip === "wildcard" || week.chip === "freehit") continue;
    free = Math.min(MAX_FREE_TRANSFERS, Math.max(0, free - week.transfers) + 1);
  }
  return free;
}

/** The squad a manager held going into a deadline: the gameweek before's, or the one before that after a Free Hit. */
function squadBefore(manager: ManagerTeams["managers"][number], gameweek: number): number[] | null {
  for (let gw = gameweek - 1; gw >= gameweek - 2; gw--) {
    const week = manager.gameweeks[String(gw)];
    if (week && week.chip !== "freehit") return week.picks.map((p) => p.element);
  }
  return null;
}

/** What a line-up really scored: FPL's automatic substitutions, and the vice-captain when the captain didn't play. */
function scored(week: Pick<PlanWeek, "starters" | "bench" | "captain">, d: Deadline): number {
  const played = (id: number) => (d.actual.get(id)?.minutes ?? 0) > 0;
  const points = (id: number) => d.actual.get(id)?.points ?? 0;
  const position = (id: number) => d.byId.get(id)!.position;
  const xi = [...week.starters];
  const bench = [...week.bench];
  for (const out of week.starters) {
    if (played(out)) continue;
    const at = bench.findIndex((sub) => {
      if (!played(sub)) return false;
      if ((position(out) === 1) !== (position(sub) === 1)) return false;
      const after = xi.map((id) => (id === out ? sub : id));
      return POSITION_RULES.every((r) => after.filter((id) => position(id) === r.id).length >= r.minXI);
    });
    if (at < 0) continue;
    xi[xi.indexOf(out)] = bench[at];
    bench.splice(at, 1);
  }
  const expected = (id: number) => d.byId.get(id)!.points[0];
  const vice = [...week.starters].filter((id) => id !== week.captain).sort((a, b) => expected(b) - expected(a) || a - b)[0];
  const armband = played(week.captain) ? week.captain : played(vice) ? vice : null;
  return xi.reduce((sum, id) => sum + points(id), 0) + (armband === null ? 0 : points(armband));
}

function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      snapshot: { type: "string", default: DEFAULT_SNAPSHOT_FILE },
      managers: { type: "string", default: DEFAULT_MANAGER_TEAMS_FILE },
      start: { type: "string" },
      rows: { type: "string" },
      summarise: { type: "boolean", default: false },
      json: { type: "string" },
    },
  });
  if (values.summarise) {
    summarise(positionals.flatMap((file) => JSON.parse(readFileSync(file, "utf8")) as Row[]), values.json);
    return;
  }
  const start = Number(values.start);
  if (!Number.isInteger(start) || start < FIRST_START) throw new Error("--start <gameweek>, 5 or later");
  const snapshot = parseSnapshot(JSON.parse(readFileSync(values.snapshot!, "utf8")));
  const teams = loadManagerTeams(values.managers!);
  if (!teams) throw new Error(`No manager teams at ${values.managers}`);

  const lastPrice = new Map<number, { position: PositionId; teamId: number; price: number }>();
  const deadlines = new Map<number, Deadline>();
  for (let gw = start; gw < start + WINDOW; gw++) {
    const asOf = asOfInput(snapshot, gw);
    if (!asOf) throw new Error(`Gameweek ${gw} isn't in the snapshot: the window isn't settled.`);
    const projections = project(asOf.input);
    const expected = new Map(projections.players.map((p) => [p.id, [...p.gameweeks, ...p.further].map((w) => round2(w.points))]));
    const players: SolverPlayer[] = asOf.input.players.map((p) => ({
      id: p.id,
      position: p.position as PositionId,
      teamId: p.team,
      price: p.price,
      points: Array.from({ length: WINDOW }, (_, w) => expected.get(p.id)?.[w] ?? 0),
      // FPL keeps no history of injury flags. The nearest thing known then: he played in his club's last match.
      buyable: (p.rows[p.rows.length - 1]?.minutes ?? 0) > 0,
    }));
    for (const p of players) lastPrice.set(p.id, p);
    deadlines.set(gw, { players, byId: new Map(players.map((p) => [p.id, p])), actual: new Map(asOf.outcomes.map((o) => [o.id, { points: o.points, minutes: o.minutes }])) });
  }
  /** The deadline's players, with anyone in `squad` the data no longer has (he left the game) as a player expected to score nothing. */
  const withSquad = (d: Deadline, squad: readonly number[]): Deadline => {
    const missing = squad.filter((id) => !d.byId.has(id));
    if (missing.length === 0) return d;
    const ghosts = missing.map((id): SolverPlayer => ({ id, ...lastPrice.get(id)!, points: new Array<number>(WINDOW).fill(0), buyable: false }));
    const players = [...d.players, ...ghosts];
    return { players, byId: new Map(players.map((p) => [p.id, p])), actual: d.actual };
  };

  const rows: Row[] = [];
  for (const manager of teams.managers) {
    const first = squadBefore(manager, start);
    const d0 = deadlines.get(start)!;
    if (!first || first.length !== 15 || first.some((id) => !d0.byId.has(id))) continue;
    const row: Row = {
      start,
      manager: manager.id,
      scores: { six: [], three: [], one: [], none: [], wildcard: [] },
      own: [],
      transfers: { six: 0, three: 0, one: 0, none: 0, wildcard: 0 },
      firstMoveDiffers: false,
      promised: { six: 0, three: 0, wildcard: 0 },
    };
    const firstMoves: Partial<Record<Policy, string>> = {};
    for (const policy of POLICIES) {
      let squad = first;
      let bank = BANK;
      let free = freeTransfersAt(manager, start);
      for (let w = 0; w < WINDOW; w++) {
        const d = withSquad(deadlines.get(start + w)!, squad);
        const input: SolveInput = { players: d.players, squad, bank, freeTransfers: free, weights: LONG_HORIZON_WEIGHTS };
        let week: PlanWeek;
        if (policy === "none") {
          const lineup = bestLineup(squad.map((id) => d.byId.get(id)!), 0);
          week = { starters: lineup.starters.map((p) => p.id), bench: lineup.bench.map((p) => p.id), captain: lineup.captain.id, squad, bank, freeAfter: Math.min(MAX_FREE_TRANSFERS, free + 1), paid: 0, in: [], out: [], freeBefore: free, points: 0, benchPoints: 0 };
        } else {
          const plans =
            policy === "six"
              ? solveLongPlans(input, 0)
              : policy === "wildcard"
                ? solveLongPlans({ ...input, wildcard: w === 0 ? 0 : null }, 0)
                : solvePlans({ ...input, weights: HORIZON_WEIGHTS.slice(0, policy === "three" ? 3 : 1) }, 0);
          week = plans.best.weeks[0];
          if (w === 0) {
            firstMoves[policy] = [...week.in].sort((a, b) => a - b).join();
            if (policy !== "one") row.promised[policy] = round2(plans.best.value - plans.stay.value);
          }
        }
        row.scores[policy].push(scored(week, d) - 4 * week.paid);
        row.transfers[policy] += week.in.length;
        squad = week.squad;
        bank = week.bank;
        free = week.freeAfter;
      }
    }
    row.firstMoveDiffers = firstMoves.six !== firstMoves.three;
    // The manager's own six gameweeks, with the same line-up rule.
    for (let w = 0; w < WINDOW && row.own; w++) {
      const real = manager.gameweeks[String(start + w)];
      const squad = real?.picks.map((p) => p.element) ?? [];
      const d = deadlines.get(start + w)!;
      if (!real || real.chip === "wildcard" || real.chip === "freehit" || squad.length !== 15 || squad.some((id) => !d.byId.has(id))) {
        row.own = null;
        break;
      }
      const lineup = bestLineup(squad.map((id) => d.byId.get(id)!), 0);
      row.own.push(scored({ starters: lineup.starters.map((p) => p.id), bench: lineup.bench.map((p) => p.id), captain: lineup.captain.id }, d) - real.transferCost);
    }
    rows.push(row);
    console.error(`GW${start} ${manager.id}: ${POLICIES.map((p) => `${p} ${row.scores[p].reduce((a, b) => a + b, 0)}`).join(", ")}, own ${row.own?.reduce((a, b) => a + b, 0) ?? "–"}`);
  }
  if (values.rows) writeFileSync(values.rows, JSON.stringify(rows));
  console.log(`Gameweek ${start}: ${rows.length} squads followed for ${WINDOW} gameweeks.`);
}

function summarise(rows: Row[], json: string | undefined) {
  const starts = [...new Set(rows.map((r) => r.start))].sort((a, b) => a - b);
  const groups = starts.map((start) => rows.filter((r) => r.start === start));
  const total = (list: readonly number[], weeks: number) => list.slice(0, weeks).reduce((a, b) => a + b, 0);
  type Side = Policy | "own";
  const of = (row: Row, side: Side) => (side === "own" ? row.own : row.scores[side]);
  /** Mean of a minus b over the squad-windows that have both, with the interval from resampling starting gameweeks. */
  const difference = (a: Side, b: Side | null, weeks: number): Interval & { n: number } => {
    const stat = (sample: readonly Row[][]) => mean(sample.flatMap((group) => group.flatMap((row) => {
      const [x, y] = [of(row, a), b ? of(row, b) : []];
      return x && y ? [total(x, weeks) - total(y, weeks)] : [];
    })));
    return { ...bootstrap(groups, stat), n: rows.filter((row) => of(row, a) && (!b || of(row, b))).length };
  };
  const text = (i: Interval, digits = 1) => `${i.value >= 0 ? "+" : ""}${i.value.toFixed(digits)} (${i.low.toFixed(digits)} to ${i.high.toFixed(digits)})`;
  const horizons = [1, 3, 6];
  const pairs: [string, Side, Side][] = [
    ["Six minus Three", "six", "three"],
    ["Six minus None", "six", "none"],
    ["Three minus None", "three", "none"],
    ["One minus None", "one", "none"],
    ["Six minus One", "six", "one"],
    ["One minus Three", "one", "three"],
    ["One minus the manager", "one", "own"],
    ["The manager minus None", "own", "none"],
    ["Six minus the manager", "six", "own"],
    ["Three minus the manager", "three", "own"],
    ["Six with a Wildcard minus Six", "wildcard", "six"],
    ["Six with a Wildcard minus None", "wildcard", "none"],
  ];
  const table = pairs.map(([label, a, b]) => ({ label, n: difference(a, b, 6).n, weeks: Object.fromEntries(horizons.map((h) => [h, difference(a, b, h)])) }));
  const perStart = (a: Side, b: Side) => groups.map((group) => round2(mean(group.flatMap((row) => (of(row, a) && of(row, b) ? [total(of(row, a)!, 6) - total(of(row, b)!, 6)] : [])))));
  const summary = {
    starts,
    squadWindows: rows.length,
    means: Object.fromEntries(([...POLICIES, "own"] as Side[]).map((side) => [side, round2(mean(rows.flatMap((row) => (of(row, side) ? [total(of(row, side)!, 6)] : []))))])),
    transfersPerWindow: Object.fromEntries(POLICIES.map((p) => [p, round2(mean(rows.map((r) => r.transfers[p])))])),
    table,
    sixMinusThreeByStart: perStart("six", "three"),
    wildcardMinusSixByStart: perStart("wildcard", "six"),
    firstMoveDiffers: round2(mean(rows.map((r) => Number(r.firstMoveDiffers)))),
    promised: {
      six: bootstrap(groups, (s) => mean(s.flat().map((r) => r.promised.six))),
      three: bootstrap(groups, (s) => mean(s.flat().map((r) => r.promised.three))),
      wildcard: bootstrap(groups, (s) => mean(s.flat().map((r) => r.promised.wildcard))),
    },
  };
  console.log(`Starting gameweeks ${starts.join(", ")}: ${rows.length} squad-windows of ${WINDOW} gameweeks.\n`);
  console.log(`Mean points over six gameweeks: ${Object.entries(summary.means).map(([k, v]) => `${k} ${v}`).join(", ")}.`);
  console.log(`Transfers a window: ${Object.entries(summary.transfersPerWindow).map(([k, v]) => `${k} ${v}`).join(", ")}.\n`);
  console.log("| Comparison | Squad-windows | First gameweek | First three | All six |");
  console.log("| --- | --- | --- | --- | --- |");
  for (const row of table) console.log(`| ${row.label} | ${row.n} | ${horizons.map((h) => text(row.weeks[h])).join(" | ")} |`);
  console.log(`\nSix minus Three by starting gameweek: ${summary.sixMinusThreeByStart.join(", ")}.`);
  console.log(`Six with a Wildcard minus Six by starting gameweek: ${summary.wildcardMinusSixByStart.join(", ")}.`);
  console.log(`Six and Three made a different first move in ${(100 * summary.firstMoveDiffers).toFixed(0)}% of squad-windows.`);
  console.log(`Promised over no transfer at the first deadline (weighted): six ${text(summary.promised.six)}, three ${text(summary.promised.three)}, six with a Wildcard ${text(summary.promised.wildcard)}.`);
  if (json) writeFileSync(json, JSON.stringify(summary, null, 1) + "\n");
}

main();
