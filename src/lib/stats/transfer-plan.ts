// What a transfer plan is, what one is asked for with, and which inputs can be
// planned for. Apart from transfer-solver.ts, which finds the plans, so the
// planner's page can use this without loading the search: only the Web Worker does.

import { MAX_FREE_TRANSFERS, MAX_PER_CLUB, POSITION_RULES, SQUAD_SIZE, type PositionId } from "./tools";

/**
 * What a point expected from a player on the bench is worth: the share of it an automatic
 * substitution brings in. Measured on the tracked managers' squads over Gameweeks 5 to 16 of
 * 2026/27, with the line-up the expected points would pick: 0.12 for the three outfield
 * substitutes together and 0.005 for the reserve goalkeeper (docs/transfer-solver.md).
 */
export const BENCH_WEIGHT: Readonly<Record<PositionId, number>> = { 1: 0, 2: 0.1, 3: 0.1, 4: 0.1 };

/** Two plans within this many points are close to even: far less than the estimates can tell apart. */
export const CLOSE_TO_EVEN = 1;

/** The most paid transfers a plan may be allowed. The search takes longer with each one, and 16 points is a lot to pay for estimates. */
export const MAX_PAID = 4;

/** Other plans offered beside the best one. */
export const MAX_ALTERNATIVE_PLANS = 3;

export interface SolverPlayer {
  id: number;
  position: PositionId;
  teamId: number;
  /** Tenths of £1m. */
  price: number;
  /** Expected points in each gameweek of the horizon, unweighted. Read to the hundredth, as published. */
  points: readonly number[];
  /** Whether he may be bought. */
  buyable: boolean;
}

/** The chips a plan can honour, in its first gameweek. */
export type PlanChip = "none" | "triple" | "bench";

export interface SolveInput {
  /** Everyone in the squad and everyone who might be bought. */
  players: readonly SolverPlayer[];
  squad: readonly number[];
  /** Money in the bank, tenths of £1m. */
  bank: number;
  /** Free transfers left for the first gameweek. */
  freeTransfers: number;
  /** How much each gameweek counts; its length is the number of gameweeks planned. */
  weights: readonly number[];
  chip?: PlanChip;
  /** The most transfers over the whole plan; null for no limit. */
  maxTransfers?: number | null;
  /** The most transfers paid for (4 points each) over the whole plan: 0 unless given, and never more than MAX_PAID. */
  maxHits?: number;
  /** Players never to sell. */
  keep?: readonly number[];
  /** Players never to buy. */
  avoid?: readonly number[];
  /** Players bought for the first gameweek already: they can't be sold again in it. */
  justBought?: readonly number[];
  /** Players sold for the first gameweek already: they can't be bought back in it. */
  justSold?: readonly number[];
}

export interface PlanWeek {
  /** Players going out and coming in, paired by position (out[k] makes way for in[k]). */
  out: number[];
  in: number[];
  squad: number[];
  /** The XI, by position. */
  starters: number[];
  /** The bench: the goalkeeper, then the rest by expected points. */
  bench: number[];
  /** The starter with the highest expected points. */
  captain: number;
  /** Free transfers before this gameweek's moves, and left for the next gameweek after them (FPL's extra one added). */
  freeBefore: number;
  freeAfter: number;
  /** Transfers paid for. */
  paid: number;
  /** Tenths of £1m. */
  bank: number;
  /** Expected points of the XI with the captain's again (as the chip has them), without the bench or the paid transfers. */
  points: number;
  /** The bench's expected points, unweighted. */
  benchPoints: number;
}

export interface TransferPlan {
  weeks: PlanWeek[];
  /** The weighted total the search maximises: later gameweeks count less, the bench a little, 4 off for each paid transfer. */
  value: number;
  transfers: number;
  paid: number;
}

export interface SolvedPlans {
  best: TransferPlan;
  /** No transfers over the same gameweeks, with the best line-ups. */
  stay: TransferPlan;
  /** Plans whose first gameweek's transfers differ from the best one's and each other's, best first. */
  alternatives: TransferPlan[];
  /** The best plan that makes no transfer in the first gameweek: `best` or one of the alternatives; null only when no alternatives were asked for and `best` isn't it. */
  roll: TransferPlan | null;
}

/** Clubs this squad has more than three players from, with how many: only a player's real-life move makes such a squad legal. */
export function clubsOverLimit(squad: readonly { teamId: number }[]): Map<number, number> {
  const clubs = new Map<number, number>();
  for (const p of squad) clubs.set(p.teamId, (clubs.get(p.teamId) ?? 0) + 1);
  return new Map([...clubs].filter(([, n]) => n > MAX_PER_CLUB));
}

/**
 * Why this input can't be planned for, or null when it can. A squad with more than three from a club may
 * stand until its next transfers, so it can be planned for; but not once transfers have been made for this
 * gameweek and it still has them, because those are transfers FPL wouldn't confirm.
 */
export function inputProblem(input: SolveInput): string | null {
  const { squad, players, weights } = input;
  if (weights.length < 1) return "There is no gameweek to plan for.";
  if (squad.length !== SQUAD_SIZE || new Set(squad).size !== SQUAD_SIZE) return `A plan needs a full squad of ${SQUAD_SIZE} different players.`;
  const byId = new Map(players.map((p) => [p.id, p]));
  const own = squad.flatMap((id) => byId.get(id) ?? []);
  if (own.length !== SQUAD_SIZE) return "A player in the squad isn't in the data.";
  if (players.some((p) => p.points.length < weights.length)) return "A player has no expected points for one of the gameweeks.";
  if (POSITION_RULES.some((r) => own.filter((p) => p.position === r.id).length !== r.squad)) {
    return "The squad needs 2 goalkeepers, 5 defenders, 5 midfielders and 3 forwards.";
  }
  if ((input.justBought?.length ?? 0) > 0 && clubsOverLimit(own).size > 0) {
    return `The transfers already made leave more than ${MAX_PER_CLUB} players from one club, and FPL wouldn't confirm them.`;
  }
  if (!Number.isInteger(input.freeTransfers) || input.freeTransfers < 0 || input.freeTransfers > MAX_FREE_TRANSFERS) {
    return `Free transfers go from 0 to ${MAX_FREE_TRANSFERS}.`;
  }
  if (input.bank < 0) return "The squad is over budget.";
  return null;
}
