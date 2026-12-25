// What a planned line-up really scored, for the replays of the planner's plans
// (eval-long-plan.ts, eval-horizon.ts), so every test scores by the same rules.

import { POSITION_RULES } from "../src/lib/stats/tools";
import type { PlanWeek, SolverPlayer } from "../src/lib/stats/transfer-plan";

export interface ReplayDeadline {
  players: SolverPlayer[];
  byId: Map<number, SolverPlayer>;
  /** Points and minutes in the gameweek, by player. */
  actual: Map<number, { points: number; minutes: number }>;
}

/** FPL's automatic substitutions, and the vice-captain (the second-highest expected) when the captain didn't play. `armband`: the points counted a second time. */
export function scoreLineup(week: Pick<PlanWeek, "starters" | "bench" | "captain">, d: ReplayDeadline): { total: number; armband: number } {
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
  const wearer = played(week.captain) ? week.captain : played(vice) ? vice : null;
  const armband = wearer === null ? 0 : points(wearer);
  return { total: xi.reduce((sum, id) => sum + points(id), 0) + armband, armband };
}
