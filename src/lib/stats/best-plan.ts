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
  transfersOverLimit,
  transferSummary,
  type PlannerState,
  type PlayerLookup,
  type ToolsData,
} from "./tools";
import { inputProblem, MAX_PAID, type PlanWeek, type SolveInput, type TransferPlan } from "./transfer-plan";

/**
 * The solver's input with the one thing the longer search adds (transfer-long.ts, which only the Web
 * Worker loads): a Wildcard in one of the plan's gameweeks.
 */
export interface PlanInput extends SolveInput {
  /** The gameweek of the plan (0 = the next one) a Wildcard is played in. Left out for none. */
  wildcard?: number | null;
}

/**
 * Whether plans beyond three gameweeks are offered. Decided by the test in docs/transfer-solver.md
 * ("Six gameweeks and a Wildcard"): six gameweeks didn't match three (rule 2), so they are offered as a
 * labelled longer look and three stays the default. Had six been clearly worse, this would be false.
 */
export const LONG_PLAN_SHOWN: boolean = true;

/**
 * Whether a Wildcard can be asked for in the plan. The same test: it made no difference that could be
 * told from zero, so it is shown as a squad and a plan, with no figure for what the chip is worth.
 */
export const WILDCARD_PLAN_SHOWN: boolean = true;

/**
 * The test's figures as the panel gives them (evals/long-plan/summary.json; test/transfer-long.test.ts
 * fails when they differ). Change them only with a new run of scripts/eval-long-plan.ts.
 */
export const LONG_EVIDENCE = {
  managers: 28,
  season: "2026/27",
  /** Starting gameweeks, and the last gameweek scored. */
  from: 5,
  to: 11,
  until: 16,
  squadWindows: 196,
  /** Points over six gameweeks, with the 95% interval. */
  sixMinusThree: { value: -2.2, low: -5.8, high: 0.6 },
  sixMinusNone: { value: 10.1, low: 6.4, high: 13.2 },
  threeMinusNone: { value: 12.3, low: 7.0, high: 18.4 },
  oneMinusThree: { value: 5.6, low: 0.5, high: 10.8 },
  sixMinusManager: { value: -7.5, low: -13.1, high: -2.5 },
  wildcardMinusSix: { value: -0.3, low: -15.7, high: 14.8 },
} as const;

/**
 * The test of what "Look ahead" should start on (docs/transfer-solver.md, "One gameweek or three";
 * evals/one-vs-three/summary.json, which test/transfer-long.test.ts holds these to): squads drawn by
 * ownership, followed for six gameweeks of seasons neither earlier test had seen. Change them only with a
 * new run of scripts/eval-horizon.ts.
 */
export const HORIZON_EVIDENCE = {
  seasons: "2023/24 to 2025/26",
  starts: 87,
  squadWindows: 1044,
  /** Points over six gameweeks, with the 95% interval from resampling runs of six neighbouring starts. */
  oneMinusThree: { value: -2.8, low: -7.2, high: 1.4 },
  /** The same after three more gameweeks in which both follow the three-gameweek plan. */
  runOn: { value: -6.6, low: -12.4, high: -0.9 },
} as const;

/** The most gameweeks the exact search plans for (HORIZON in projections/constants.ts). Beyond it, and with a Wildcard, the longer search answers. */
export const EXACT_GAMEWEEKS = 3;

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
  /** The gameweek of the plan (0 = the next one) to play a Wildcard in; null or left out for none. */
  wildcard?: number | null;
}

/**
 * Three gameweeks: one did better in both tests on 2026/27 and worse on the three seasons before it, where
 * the rule for changing this was written first (HORIZON_EVIDENCE). No paid transfers unless asked for: in
 * the test, plans allowed one did slightly worse (docs/transfer-solver.md).
 */
export const DEFAULT_PLAN_OPTIONS: BestPlanOptions = { horizon: 3, maxTransfers: null, maxHits: 0, keep: [], avoid: [] };

/**
 * The expected points by gameweek: the published ones, with the visitor's own in their place where he has
 * overruled the site (`data` from applyViews, your-view.ts); null when the data has none, or only the weighted figure (an older file). */
export function publishedPoints(data: Pick<ToolsData, "players" | "projections">): PointsByWeek | null {
  if (!data.projections?.weights) return null;
  // The further gameweeks follow the three of the published figure, when the data has them.
  const further = !!data.projections.further;
  return new Map(data.players.map((p) => [p.id, further && p.xpWeeks && p.xpFurther ? [...p.xpWeeks, ...p.xpFurther] : (p.xpWeeks ?? [])]));
}

/**
 * The gameweeks a plan can cover, in order: those of the three-gameweek figure, then the further ones the
 * data has (to the sixth), when the longer look is on the page (LONG_PLAN_SHOWN).
 */
export function planGameweeks(data: Pick<ToolsData, "projections">, long: boolean = LONG_PLAN_SHOWN): number[] {
  if (!data.projections?.weights) return [];
  return [...data.projections.gameweeks, ...(long ? (data.projections.further?.gameweeks ?? []) : [])];
}

/** How much each of those gameweeks counts. */
function planWeights(data: Pick<ToolsData, "projections">): readonly number[] {
  const weights = data.projections?.weights ?? [];
  return [...weights, ...(data.projections?.further?.weights ?? [])];
}

/** Whether this input is one for the longer search: more gameweeks than the exact search plans, or a Wildcard. */
export const needsLongSearch = (input: PlanInput): boolean => input.weights.length > EXACT_GAMEWEEKS || input.wildcard != null;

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
): PlanInput | null {
  if (!data.projections?.weights || !points) return null;
  const all = planWeights(data);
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
    ...(options.wildcard != null && options.wildcard >= 0 && options.wildcard < weights.length ? { wildcard: options.wildcard } : {}),
  };
}

/** The Wildcard that can be in the plan: not in the next gameweek when the planner has a chip set for it, since one gameweek takes one chip. */
export function wildcardIn(options: Pick<BestPlanOptions, "wildcard">, plan: Pick<PlannerState, "mode" | "chip">, horizon: number): number | null {
  const { wildcard } = options;
  if (wildcard == null || wildcard >= horizon) return null;
  return wildcard === 0 && plan.mode === "transfers" && plan.chip !== "none" ? null : wildcard;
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
    return state.chip === "wildcard" && WILDCARD_PLAN_SHOWN
      ? "The planner's chip is set to Wildcard, which makes every transfer on the pitch free. Set the chip to None, then ask for a Wildcard in the plan here."
      : `A ${state.chip === "wildcard" ? "Wildcard" : "Free Hit"} makes every transfer free, and this doesn't plan for that. Set the chip to None to see a plan without it.`;
  }
  const unconfirmed = transfersOverLimit(state, data.byId);
  if (unconfirmed) return `${unconfirmed} Sell more there, or undo a transfer, and there is a plan to look for.`;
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
