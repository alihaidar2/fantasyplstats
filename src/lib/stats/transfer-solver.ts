// The planner's "Best plan": the transfers, line-ups and captains over the next
// one to three gameweeks with the highest expected points, found exactly.
//
// This file states the problem and turns the answer into a plan; the search is
// transfer-search.ts. Nothing here knows where the expected points came from:
// they are part of the input, so a changed start chance or figure is just a
// different input.
//
// ─── The problem ────────────────────────────────────────────────────────────
//
// Gameweeks w = 0 … H-1 (H is 1 to 3), S(w) the squad for gameweek w, S(-1) the
// squad now, p(i,w) player i's expected points in gameweek w, and g(w) how much
// gameweek w counts (1, 0.85, 0.8: HORIZON_WEIGHTS in projections/constants.ts).
// Find the squads, line-ups and captains that maximise
//
//   Σ_w g(w) · [ Σ_{i in XI(w)} p(i,w) + p(captain(w),w) + Σ_{i on bench(w)} b(i) · p(i,w) ]
//     − 4 · Σ_w paid(w)
//
// where b is BENCH_WEIGHT (a tenth for an outfield substitute, nothing for the
// reserve goalkeeper), and a paid transfer costs its full 4 points in any week.
// Subject to, in every gameweek:
//
// - 15 players: 2 goalkeepers, 5 defenders, 5 midfielders, 3 forwards; at most
//   3 from a club.
// - Money: bank(w) = bank(w-1) + prices of the players sold − prices of the
//   players bought, never below 0. A player is bought and sold at today's list
//   price, as everywhere in the planner (FPL pays only half of any rise since
//   he was bought, which the planner can't know). So the bank is always the
//   money at the start minus what the squad costs, and one row a gameweek says it.
// - Transfers: n(w) = players in S(w) who weren't in S(w-1). With f(w) free
//   transfers, paid(w) = max(0, n(w) − f(w)), and
//   f(w+1) = min(5, max(0, f(w) − n(w)) + 1).
// - An XI of 1 goalkeeper, 3 to 5 defenders, 2 to 5 midfielders and 1 to 3
//   forwards, and a captain from it, counted twice.
//
// Options: how many gameweeks, the most transfers and the most paid transfers
// over the whole plan, players never to sell, players never to buy. A player
// who isn't `buyable` (the planner says no to anyone FPL has flagged) is never
// bought, but can be kept.
//
// Chips: a Triple Captain (the captain counts three times) or Bench Boost (the
// bench counts in full) in the first gameweek only changes the sum, so it is
// honoured. A Wildcard or a Free Hit is another problem and isn't solved.
//
// Not counted: money or free transfers left at the end (the plan doesn't know
// about the gameweeks after it), price changes, and automatic substitutions
// beyond the bench's fixed fraction.
//
// Equal plans: the fewest transfers win, then the later ones, through a cost
// too small to change which plan is best (tieCost). So a transfer is only
// ever in a plan because it adds something.

import {
  MAX_FREE_TRANSFERS,
  MAX_PER_CLUB,
  POSITION_RULES,
  SQUAD_SIZE,
  TRANSFER_HIT,
  VALID_FORMATIONS,
  XI_SIZE,
  type PositionId,
} from "./tools";
import { searchPlans, type SearchProblem } from "./transfer-search";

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

// ─── Checks ─────────────────────────────────────────────────────────────────

/** Why this input can't be planned for, or null when it can. */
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
  const clubs = new Map<number, number>();
  for (const p of own) clubs.set(p.teamId, (clubs.get(p.teamId) ?? 0) + 1);
  if ([...clubs.values()].some((n) => n > MAX_PER_CLUB)) return `The squad has more than ${MAX_PER_CLUB} players from one club.`;
  if (!Number.isInteger(input.freeTransfers) || input.freeTransfers < 0 || input.freeTransfers > MAX_FREE_TRANSFERS) {
    return `Free transfers go from 0 to ${MAX_FREE_TRANSFERS}.`;
  }
  if (input.bank < 0) return "The squad is over budget.";
  return null;
}

// ─── Who is worth considering ───────────────────────────────────────────────

const mostPaid = (input: SolveInput) => Math.min(Math.max(0, input.maxHits ?? 0), MAX_PAID);

/** The most transfers any plan can make: every free one, those it may pay for, and no more than the limit asked for. */
export function mostTransfers(input: SolveInput): number {
  const free = Math.min(input.freeTransfers, MAX_FREE_TRANSFERS) + input.weights.length - 1;
  return Math.max(0, Math.min(free + mostPaid(input), input.maxTransfers ?? Infinity));
}

/** FPL's rule for free transfers: those left over are kept, one more comes each gameweek, five at most. */
const freeAfter = (free: number, made: number) => Math.min(MAX_FREE_TRANSFERS, Math.max(0, free - made) + 1);

const hundredths = (points: number) => Math.round(points * 100);

/** At least as good in every gameweek and no dearer; equals are ordered by id, so of two the same exactly one is better. */
function beats(a: SolverPlayer, b: SolverPlayer, horizon: number): boolean {
  if (a.price > b.price) return false;
  let same = a.price === b.price;
  for (let w = 0; w < horizon; w++) {
    const d = hundredths(a.points[w]) - hundredths(b.points[w]);
    if (d < 0) return false;
    if (d > 0) same = false;
  }
  return !same || a.id < b.id;
}

/**
 * The players who could be bought in a best plan. Dropping the others is safe, not a guess:
 *
 * Take a plan that buys B, and let T be the most transfers any plan can make. Suppose A plays in B's
 * position, costs no more, is expected to score at least as much in every gameweek, and isn't in the
 * squad now. If A can stand in for B for as long as the plan holds him, the plan loses nothing: the
 * line-ups stay legal, every sum is at least as good and the bank at least as big. What can stop A is
 * that the plan holds him as well, or that his club would have a fourth player. The plan buys at most
 * T − 1 others, and each of those can stop only one of these: a single A from B's own club (the club's
 * count doesn't change, so only holding A himself is in the way), or every A from one other club, by
 * filling it (a club that has three in the squad now is left out of the count: it may be full anyway).
 * So with T or more of them, one is always free, and B isn't needed. Doing this again and again ends,
 * because each step moves up a strict order, so some best plan buys only players kept here.
 */
export function worthBuying(input: SolveInput): SolverPlayer[] {
  const horizon = input.weights.length;
  const limit = mostTransfers(input);
  if (limit <= 0) return [];
  const squad = new Set(input.squad);
  const avoid = new Set(input.avoid ?? []);
  const justSold = new Set(input.justSold ?? []);
  const inSquad = new Map<number, number>();
  for (const p of input.players) if (squad.has(p.id)) inSquad.set(p.teamId, (inSquad.get(p.teamId) ?? 0) + 1);

  const market = input.players.filter((p) => p.buyable && !avoid.has(p.id) && !squad.has(p.id));
  return market.filter((b) => {
    let own = 0;
    const others = new Set<number>();
    for (const a of market) {
      // A player sold this gameweek can't come back in it, so he can't always stand in.
      if (a.position !== b.position || a.id === b.id || justSold.has(a.id) || !beats(a, b, horizon)) continue;
      if (a.teamId === b.teamId) own++;
      else if ((inSquad.get(a.teamId) ?? 0) < MAX_PER_CLUB) others.add(a.teamId);
      if (own + others.size >= limit) return false;
    }
    return true;
  });
}

// ─── From squads to a plan ──────────────────────────────────────────────────

/** The best XI of a squad for one gameweek: the most expected points a legal formation holds. Ties go to the earlier id. */
export function bestLineup(squad: readonly SolverPlayer[], week: number): { starters: SolverPlayer[]; bench: SolverPlayer[]; captain: SolverPlayer } {
  const order = (a: SolverPlayer, b: SolverPlayer) => hundredths(b.points[week]) - hundredths(a.points[week]) || a.id - b.id;
  const lines = POSITION_RULES.map((r) => squad.filter((p) => p.position === r.id).sort(order));
  // Every line's least first, then the best of the rest while its line has room: exact, because lines only have limits.
  const starters = POSITION_RULES.flatMap((r, i) => lines[i].slice(0, r.minXI));
  const rest = POSITION_RULES.flatMap((r, i) => lines[i].slice(r.minXI, r.maxXI)).sort(order);
  starters.push(...rest.slice(0, XI_SIZE - starters.length));
  const starting = new Set(starters.map((p) => p.id));
  const bench = squad.filter((p) => !starting.has(p.id)).sort((a, b) => Number(b.position === 1) - Number(a.position === 1) || order(a, b));
  return {
    starters: starters.sort((a, b) => a.position - b.position || order(a, b)),
    bench,
    captain: [...starters].sort(order)[0],
  };
}

/**
 * The plan that has these squads, one a gameweek: who goes out and in, the best line-ups, FPL's count of
 * free and paid transfers, the money, and what it is all worth. Everything shown comes from here, by
 * FPL's rules, not from the solver's own columns.
 */
export function planFrom(input: SolveInput, squads: readonly (readonly number[])[]): TransferPlan {
  const byId = new Map(input.players.map((p) => [p.id, p]));
  let before = [...input.squad];
  let free = input.freeTransfers;
  let bank = input.bank;
  let transfers = 0;
  let paidTotal = 0;
  // In hundredths until the end, so equal plans come out equal.
  let value = 0;
  const weeks = squads.map((target, w): PlanWeek => {
    const next = new Set(target);
    const now = new Set(before);
    const byPosition = (a: number, b: number) => byId.get(a)!.position - byId.get(b)!.position || byId.get(b)!.price - byId.get(a)!.price || a - b;
    const out = before.filter((id) => !next.has(id)).sort(byPosition);
    const incoming = target.filter((id) => !now.has(id)).sort(byPosition);
    const replacement = new Map(out.map((id, i) => [id, incoming[i]]));
    // The new squad in the old one's order, each player bought in the place of the one he replaces.
    const squad = before.map((id) => replacement.get(id) ?? id);
    for (const id of out) bank += byId.get(id)!.price;
    for (const id of incoming) bank -= byId.get(id)!.price;

    const chip = w === 0 ? (input.chip ?? "none") : "none";
    const { starters, bench, captain } = bestLineup(squad.map((id) => byId.get(id)!), w);
    const sum = (list: readonly SolverPlayer[], weight: (p: SolverPlayer) => number = () => 1) =>
      list.reduce((total, p) => total + hundredths(p.points[w]) * weight(p), 0);
    const xi = sum(starters) + hundredths(captain.points[w]) * (chip === "triple" ? 2 : 1);
    const paid = Math.max(0, incoming.length - free);
    value += input.weights[w] * (xi + sum(bench, (p) => (chip === "bench" ? 1 : BENCH_WEIGHT[p.position]))) - 100 * TRANSFER_HIT * paid;
    const freeBefore = free;
    free = freeAfter(free, incoming.length);
    transfers += incoming.length;
    paidTotal += paid;
    before = squad;
    return {
      out,
      in: incoming,
      squad,
      starters: starters.map((p) => p.id),
      bench: bench.map((p) => p.id),
      captain: captain.id,
      freeBefore,
      freeAfter: free,
      paid,
      bank,
      points: xi / 100,
      benchPoints: sum(bench) / 100,
    };
  });
  return { weeks, value: Math.round(value * 1000) / 100_000, transfers, paid: paidTotal };
}

// ─── Solving ────────────────────────────────────────────────────────────────

/**
 * What a transfer costs in the search, in hundredths of a point, on top of FPL's rules: it only
 * separates equal plans, the later transfer costing a little less. Two plans that aren't equal differ by
 * at least 0.005 of a hundredth (a published hundredth × the bench's tenth × the weights' twentieth), and
 * all of a plan's transfers together cost less than that.
 */
const tieCost = (week: number, horizon: number, limit: number) => (0.004 / limit) * (1 + 0.1 * (horizon - 1 - week));

/** Every number of transfers by gameweek the options allow, with the points they cost by FPL's rules (in hundredths). */
function transferCounts(input: SolveInput): { made: number[]; cost: number }[] {
  const horizon = input.weights.length;
  const limit = mostTransfers(input);
  const found: { made: number[]; cost: number }[] = [];
  const visit = (made: number[], free: number, total: number, paid: number, tie: number) => {
    const w = made.length;
    if (w === horizon) {
      found.push({ made, cost: 100 * TRANSFER_HIT * paid + tie });
      return;
    }
    for (let n = 0; n <= SQUAD_SIZE && total + n <= limit; n++) {
      const hits = paid + Math.max(0, n - free);
      if (hits > mostPaid(input)) break;
      visit([...made, n], freeAfter(free, n), total + n, hits, tie + n * tieCost(w, horizon, Math.max(1, limit)));
    }
  };
  visit([], input.freeTransfers, 0, 0, 0);
  return found;
}

/** The input as the search takes it. `roll` leaves the first gameweek's squad as it is. */
function problemOf(input: SolveInput, roll: boolean): { problem: SearchProblem; ids: number[] } {
  const byId = new Map(input.players.map((p) => [p.id, p]));
  const players = [...input.squad.map((id) => byId.get(id)!), ...worthBuying(input)];
  const keep = new Set(input.keep ?? []);
  const avoid = new Set(input.avoid ?? []);
  const justBought = new Set(input.justBought ?? []);
  const justSold = new Set(input.justSold ?? []);
  const clubs = [...new Set(players.map((p) => p.teamId))];
  const chip = input.chip ?? "none";
  const first = (w: number) => w === 0;
  return {
    ids: players.map((p) => p.id),
    problem: {
      horizon: input.weights.length,
      players: players.map((p, k) => {
        const own = k < SQUAD_SIZE;
        const points = input.weights.map((weight, w) => weight * hundredths(p.points[w]));
        const bench = (w: number) => (first(w) && chip === "bench" ? 1 : BENCH_WEIGHT[p.position]);
        const buyable = p.buyable && !avoid.has(p.id);
        return {
          line: p.position - 1,
          club: clubs.indexOf(p.teamId),
          price: p.price,
          own,
          hold: points.map((x, w) => x * bench(w)),
          start: points.map((x, w) => x * (1 - bench(w))),
          armband: points.map((x, w) => (first(w) && chip === "triple" ? 2 * x : x)),
          mayHold: points.map((_, w) => own || !(first(w) && roll)),
          mayLack: points.map((_, w) => !own || !(keep.has(p.id) || (first(w) && (roll || justBought.has(p.id))))),
          mayBuy: points.map((_, w) => buyable && !(first(w) && justSold.has(p.id))),
        };
      }),
      money: input.bank + players.slice(0, SQUAD_SIZE).reduce((sum, p) => sum + p.price, 0),
      squad: POSITION_RULES.map((r) => r.squad),
      formations: VALID_FORMATIONS.map((f) => [1, ...f.split("-").map(Number)]),
      perClub: MAX_PER_CLUB,
      transfers: transferCounts(input).filter((t) => !roll || t.made[0] === 0),
    },
  };
}

/** The two plans make the same transfers in their first gameweek. */
export const sameFirstMove = (a: TransferPlan, b: TransferPlan): boolean => {
  const squad = new Set(a.weeks[0].squad);
  return b.weeks[0].squad.every((id) => squad.has(id));
};

/**
 * Finds the best plan and up to `alternatives` others that begin differently: first the best ones whose
 * first gameweek's transfers are none of those above them (among the players worth buying, and within
 * a point of the best plan), then, in the last place unless it has come up already, the best plan
 * that rolls the transfer, however far behind: "do nothing yet" is the choice every plan is weighed
 * against. Throws on an input `inputProblem` rejects.
 */
export function solvePlans(input: SolveInput, alternatives = MAX_ALTERNATIVE_PLANS): SolvedPlans {
  const problem = inputProblem(input);
  if (problem) throw new Error(problem);
  const stay = planFrom(input, input.weights.map(() => input.squad));
  if (mostTransfers(input) <= 0) return { best: stay, stay, alternatives: [], roll: stay };

  const find = (count: number, roll: boolean): TransferPlan[] => {
    const { problem, ids } = problemOf(input, roll);
    // Making no transfer is always possible. (Values here are in hundredths, less a little: see tieCost.)
    return searchPlans(problem, count, 100 * stay.value - 0.01).map((plan) => planFrom(input, plan.squads.map((squad) => squad.map((k) => ids[k]))));
  };
  const rolls = (plan: TransferPlan) => plan.weeks[0].in.length === 0;
  // Without a transfer to make in the first gameweek, every plan rolls it.
  const canMove = transferCounts(input).some((t) => t.made[0] > 0);
  const found = find(canMove ? Math.max(1, alternatives) : 1, false);
  if (alternatives > 0 && !found.some(rolls)) found.push(...find(1, true));
  return { best: found[0], stay, alternatives: found.slice(1), roll: found.find(rolls) ?? null };
}
