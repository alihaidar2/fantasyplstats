// The test of the chip planner's values (docs/chip-planner.md): before each
// settled deadline, each chip is valued for the tracked managers' real squads
// from only what was known then (the expected points worked out walk-forward),
// and set beside what the same players then scored. No network.
//
//   npx tsx scripts/eval-chip-planner.ts [--from 5] [--to 16] [--json <file>] [--linear] [--anyone] [--later]
//
// `--linear` uses the earlier linear minutes model ("rules-1") instead of the
// published trees, and `--anyone` lets the searches buy players who missed
// their club's last match: for comparison, neither is what the page reports.
// `--later` also measures what transfers after a Wildcard would add to its
// plan (WILDCARD_LATER_TRANSFERS): much slower.

import { readFileSync, writeFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { loadManagerTeams } from "../src/lib/manager-teams";
import { DEFAULT_MANAGER_TEAMS_FILE } from "../src/lib/creators/teams";
import { DEFAULT_SNAPSHOT_FILE, parseSnapshot } from "../src/lib/fpl";
import { FIRST_TESTED_GAMEWEEK, testedGameweeks } from "../src/lib/projection-pages";
import { solveFreeHit, solveWildcard } from "../src/lib/stats/chip-search";
import { lineupOf, quickValues } from "../src/lib/stats/chip-planner";
import { asOfInput, bootstrap, HORIZON_WEIGHTS, mean, MINUTES_MODEL, project, type Interval } from "../src/lib/stats/projections";
import type { PositionId } from "../src/lib/stats/tools";
import type { PlanWeek, SolveInput, SolverPlayer } from "../src/lib/stats/transfer-plan";

/** The bank isn't in the recorded teams: half a million, as in the transfer solver's test. */
const BANK = 5;
const FREE_TRANSFERS = 1;

interface Row {
  gameweek: number;
  manager: string;
  /** [expected, happened] */
  bench: [number, number];
  captain: [number, number];
  captainId: number;
  freeHit: [number, number];
  wildcard: [number, number] | null;
  wildcardLater: number | null;
}

const round2 = (n: number) => Math.round(n * 100) / 100;

function main() {
  const { values } = parseArgs({
    options: {
      snapshot: { type: "string", default: DEFAULT_SNAPSHOT_FILE },
      managers: { type: "string", default: DEFAULT_MANAGER_TEAMS_FILE },
      from: { type: "string", default: String(FIRST_TESTED_GAMEWEEK) },
      to: { type: "string" },
      json: { type: "string" },
      linear: { type: "boolean", default: false },
      anyone: { type: "boolean", default: false },
      later: { type: "boolean", default: false },
    },
  });
  const snapshot = parseSnapshot(JSON.parse(readFileSync(values.snapshot!, "utf8")));
  const teams = loadManagerTeams(values.managers!);
  if (!teams) throw new Error(`No manager teams at ${values.managers}`);
  const gameweeks = testedGameweeks(snapshot).filter((gw) => gw >= Number(values.from) && gw <= (values.to ? Number(values.to) : Infinity));
  const last = Math.max(...gameweeks);
  const actual = new Map<number, Map<number, number>>();
  const scored = (gw: number) => {
    if (!actual.has(gw)) actual.set(gw, new Map((asOfInput(snapshot, gw)?.outcomes ?? []).map((o) => [o.id, o.points])));
    return actual.get(gw)!;
  };

  const rows: Row[] = [];
  for (const gameweek of gameweeks) {
    const asOf = asOfInput(snapshot, gameweek);
    if (!asOf) continue;
    const projections = project(asOf.input, values.linear ? { minutesModel: MINUTES_MODEL } : {});
    const horizon = Math.min(projections.gameweeks.length, last - gameweek + 1);
    const expected = new Map(projections.players.map((p) => [p.id, p.gameweeks.map((w) => round2(w.points))]));
    const players: SolverPlayer[] = asOf.input.players.map((p) => ({
      id: p.id,
      position: p.position as PositionId,
      teamId: p.team,
      price: asOf.outcomes.find((o) => o.id === p.id)?.price ?? p.price,
      points: Array.from({ length: horizon }, (_, w) => expected.get(p.id)?.[w] ?? 0),
      // FPL keeps no history of injury flags. The nearest thing known then: he played in his club's last match.
      buyable: values.anyone || (p.rows[p.rows.length - 1]?.minutes ?? 0) > 0,
    }));
    const byId = new Map(players.map((p) => [p.id, p]));
    const happened = (ids: readonly number[], week: number) => ids.reduce((sum, id) => sum + (scored(gameweek + week).get(id) ?? 0), 0);
    /** What a planned gameweek then scored: its XI as picked and the captain's again. No substitutions. */
    const real = (week: Pick<PlanWeek, "starters" | "captain">, w: number) => happened(week.starters, w) + happened([week.captain], w);

    for (const manager of teams.managers) {
      const team = manager.gameweeks[String(gameweek)];
      // A Free Hit's squad isn't the manager's own, and a squad with someone the data lacks can't be valued.
      if (!team || team.chip === "freehit") continue;
      const squad = team.picks.map((p) => p.element);
      if (squad.length !== 15 || squad.some((id) => !byId.has(id))) continue;
      const input: SolveInput = { players, squad, bank: BANK, freeTransfers: FREE_TRANSFERS, weights: HORIZON_WEIGHTS.slice(0, horizon) };
      const [quick] = quickValues(input);
      const freeHit = solveFreeHit(input, 0);
      const own = lineupOf(squad.map((id) => byId.get(id)!), 0);
      let wildcard: Row["wildcard"] = null;
      let wildcardLater: number | null = null;
      if (horizon === HORIZON_WEIGHTS.length) {
        const found = solveWildcard(input);
        const worth = (weeks: readonly PlanWeek[]) => weeks.reduce((sum, week, w) => sum + input.weights[w] * real(week, w), 0);
        wildcard = [found.value, round2(worth(found.with.weeks) - worth(found.without.weeks))];
        if (values.later) wildcardLater = round2(solveWildcard(input, 2).with.value - found.with.value);
      }
      rows.push({
        gameweek,
        manager: manager.id,
        bench: [quick.bench, happened(quick.lineup.bench, 0)],
        captain: [quick.captain, happened([quick.lineup.captain], 0)],
        captainId: quick.lineup.captain,
        freeHit: [freeHit.value, real(freeHit.squad, 0) - real(own, 0)],
        wildcard,
        wildcardLater,
      });
    }
    console.error(`Gameweek ${gameweek}: ${rows.filter((r) => r.gameweek === gameweek).length} squads`);
  }

  // One gameweek's squads rise and fall together, so gameweeks are resampled, not squads.
  const weeks = [...new Set(rows.map((r) => r.gameweek))];
  const over = (pick: (r: Row) => [number, number] | null) => {
    const by = weeks.map((gw) => rows.filter((r) => r.gameweek === gw).flatMap((r) => pick(r) ?? [])).map((flat) => ({ flat }));
    const pairs = (sample: readonly { flat: number[] }[]) => {
      const e: number[] = [];
      const a: number[] = [];
      for (const { flat } of sample) for (let i = 0; i < flat.length; i += 2) {
        e.push(flat[i]);
        a.push(flat[i + 1]);
      }
      return { e, a };
    };
    const all = pairs(by);
    const quantile = (list: number[], q: number) => [...list].sort((x, y) => x - y)[Math.min(list.length - 1, Math.floor(q * list.length))];
    const miss = all.a.map((x, i) => x - all.e[i]);
    return {
      n: all.e.length,
      gameweeks: by.filter((w) => w.flat.length > 0).length,
      expected: bootstrap(by, (s) => mean(pairs(s).e)),
      happened: bootstrap(by, (s) => mean(pairs(s).a)),
      difference: bootstrap(by, (s) => mean(pairs(s).a) - mean(pairs(s).e)),
      /** Half of the results were within this many points of the figure, and the range that held eight in ten. */
      typicalMiss: quantile(miss.map(Math.abs), 0.5),
      tenth: quantile(miss, 0.1),
      ninetieth: quantile(miss, 0.9),
      /** How often the chip scored less than nothing against not playing it. */
      belowZero: all.a.filter((x) => x < 0).length / all.a.length,
    };
  };
  const summary = {
    minutes: values.linear ? "linear (rules-1)" : "trees (rules-2)",
    gameweeks: [Math.min(...weeks), Math.max(...weeks)],
    managers: teams.managers.length,
    /** The share of squad-weeks whose best starter was their gameweek's most common one, and the lowest and highest he scored. */
    sameCaptain: weeks.reduce((sum, gw) => {
      const ids = rows.filter((r) => r.gameweek === gw).map((r) => r.captainId);
      return sum + Math.max(...ids.map((id) => ids.filter((x) => x === id).length));
    }, 0) / rows.length,
    captainRange: [Math.min(...rows.map((r) => r.captain[1])), Math.max(...rows.map((r) => r.captain[1]))],
    bench: over((r) => r.bench),
    captain: over((r) => r.captain),
    freeHit: over((r) => r.freeHit),
    wildcard: over((r) => r.wildcard),
    wildcardLater: values.later ? bootstrap(weeks.map((gw) => rows.filter((r) => r.gameweek === gw && r.wildcardLater !== null).map((r) => r.wildcardLater!)).filter((l) => l.length), (s) => mean(s.flat())) : null,
  };
  const range = (i: Interval) => `${i.value.toFixed(1)} (${i.low.toFixed(1)} to ${i.high.toFixed(1)})`;
  for (const name of ["bench", "captain", "freeHit", "wildcard"] as const) {
    const s = summary[name];
    console.log(
      `${name}: ${s.n} squad-weeks over ${s.gameweeks} gameweeks; expected ${range(s.expected)}, happened ${range(s.happened)}, difference ${range(s.difference)}; half within ${s.typicalMiss.toFixed(1)}, eight in ten from ${s.tenth.toFixed(1)} to ${s.ninetieth.toFixed(1)}; below zero ${(100 * s.belowZero).toFixed(0)}%`,
    );
  }
  console.log(`The gameweek's most common best starter in ${(100 * summary.sameCaptain).toFixed(0)}% of squad-weeks; best starters scored ${summary.captainRange.join(" to ")}`);
  if (summary.wildcardLater) console.log(`Transfers after a Wildcard would add ${range(summary.wildcardLater)} to its plan's sum`);
  if (values.json) writeFileSync(values.json, JSON.stringify({ summary, rows }));
}

main();
