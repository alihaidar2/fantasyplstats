// The planner's "Best plan" panel without the panel: from the planner's state
// and the tools data to the transfer solver's input (transfer-solver.ts), and
// from a plan back to the planner's state. The expected points are an argument
// of their own (`PointsByWeek`), apart from the data they usually come from.

import {
  addPlayer,
  chipFreesTransfers,
  MAX_FREE_TRANSFERS,
  resultingSquad,
  SQUAD_SIZE,
  startTransfers,
  transferOut,
  transferSummary,
  type PlannerState,
  type PlayerLookup,
  type ToolsData,
} from "./tools";
import { inputProblem, MAX_PAID, type PlanWeek, type SolveInput, type TransferPlan } from "./transfer-plan";

/** Each player's expected points in the gameweeks planned for, unweighted. A player who isn't in it counts as 0. */
export type PointsByWeek = ReadonlyMap<number, readonly number[]>;

export interface BestPlanOptions {
  /** Gameweeks to plan for. */
  horizon: number;
  /** The most transfers in the plan; null for no limit. */
  maxTransfers: number | null;
  /** The most of them that may cost points. */
  maxHits: number;
  /** Players never to sell, and never to buy. */
  keep: readonly number[];
  avoid: readonly number[];
}

/** No paid transfers unless asked for: in the test, plans allowed one did slightly worse (docs/transfer-solver.md). */
export const DEFAULT_PLAN_OPTIONS: BestPlanOptions = { horizon: 3, maxTransfers: null, maxHits: 0, keep: [], avoid: [] };

/**
 * The expected points by gameweek: the published ones, with the visitor's own in their place where he has
 * overruled the site (`data` from applyViews, your-view.ts); null when the data has none, or only the weighted figure (an older file). */
export function publishedPoints(data: Pick<ToolsData, "players" | "projections">): PointsByWeek | null {
  if (!data.projections?.weights) return null;
  return new Map(data.players.map((p) => [p.id, p.xpWeeks ?? []]));
}

/**
 * The solver's input for the planner's squad as it stands: after the transfers already planned, which
 * count as made (they use up free transfers, and can't be undone by the plan). Anyone FPL has flagged
 * can be kept but isn't bought, unless the visitor has raised his figures. Null when the data can't say (no expected points by gameweek).
 */
export function planInput(
  state: PlannerState,
  data: Pick<ToolsData, "players" | "byId" | "projections">,
  options: BestPlanOptions = DEFAULT_PLAN_OPTIONS,
  points: PointsByWeek | null = publishedPoints(data),
): SolveInput | null {
  const all = data.projections?.weights;
  if (!all || !points) return null;
  const plan = startTransfers(state, data.byId);
  const { made, bankAfter } = transferSummary(plan, data.byId);
  const weights = all.slice(0, Math.max(1, options.horizon));
  const done = plan.transfers.filter((t) => t.in !== null);
  return {
    players: data.players.map((p) => ({
      id: p.id,
      position: p.position,
      teamId: p.teamId,
      price: p.price,
      points: weights.map((_, w) => points.get(p.id)?.[w] ?? 0),
      buyable: p.availability === null || (p.own !== undefined && (p.xp3 ?? 0) > p.own.site.xp3),
    })),
    squad: resultingSquad(plan),
    bank: bankAfter,
    freeTransfers: Math.min(MAX_FREE_TRANSFERS, Math.max(0, plan.freeTransfers - made)),
    weights,
    chip: plan.chip === "triple" || plan.chip === "bench" ? plan.chip : "none",
    maxTransfers: options.maxTransfers,
    maxHits: Math.min(MAX_PAID, options.maxHits),
    keep: options.keep,
    avoid: options.avoid,
    justBought: done.map((t) => t.in!),
    justSold: done.map((t) => t.out),
  };
}

/** Why there is no plan to look for, in words for the visitor, or null when there is one. */
export function planBlock(state: PlannerState, data: Pick<ToolsData, "players" | "byId" | "projections">): string | null {
  if (!data.projections) return "There are no expected points right now, so there is nothing to plan with.";
  if (!data.projections.weights) return "The expected points in this copy of the data don't go gameweek by gameweek. Reload the page to get the newest.";
  if (data.projections.gameweek === 1) return "Transfers are unlimited until the season's first deadline, so there is nothing to plan yet.";
  if (resultingSquad(state).length !== SQUAD_SIZE || state.transfers.some((t) => t.in === null)) {
    return "A plan needs a full squad, with a replacement picked for everyone you've sold.";
  }
  if (chipFreesTransfers(state.chip)) {
    return `A ${state.chip === "wildcard" ? "Wildcard" : "Free Hit"} makes every transfer free, and this doesn't plan for that. Set the chip to None to see a plan without it.`;
  }
  return inputProblem(planInput(state, data)!);
}

/**
 * Makes the plan's transfers for the first gameweek in the planner, as if the visitor had sold and bought
 * each player himself. Everyone goes out before anyone comes in, so the club limit never gets in the
 * way halfway. The state is unchanged if one of them isn't allowed any more.
 */
export function applyFirstMove(state: PlannerState, plan: TransferPlan, players: PlayerLookup): PlannerState {
  const { out, in: incoming } = plan.weeks[0];
  if (out.length === 0) return state;
  let next = startTransfers(state, players);
  for (const id of out) next = transferOut(next, id);
  for (const id of incoming) next = addPlayer(next, id, players);
  const squad = resultingSquad(next);
  const right = squad.length === SQUAD_SIZE && plan.weeks[0].squad.every((id) => squad.includes(id));
  return right ? next : state;
}

/**
 * Who comes off the bench and who drops to it, from one line-up to the plan's next. A player bought
 * takes the place of the one he replaces, as in the planner, so that alone isn't a change.
 */
export function lineupChange(
  before: readonly number[],
  week: Pick<PlanWeek, "out" | "in" | "starters">,
): { starts: number[]; benched: number[] } {
  const inFor = new Map(week.out.map((id, i) => [id, week.in[i]]));
  const places = before.map((id) => inFor.get(id) ?? id);
  return {
    starts: week.starters.filter((id) => !places.includes(id)),
    benched: places.filter((id) => !week.starters.includes(id)),
  };
}
