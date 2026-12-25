// The planner's "Best plan": the transfers, line-ups and captains over the next
// one to three gameweeks with the highest expected points, found exactly.
//
// This file states the problem and turns the answer into a plan. What a plan is
// and what one is asked for with is transfer-plan.ts; the search itself is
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
//   3 from a club. A squad that has more already, because a player changed
//   club, may stand until its next transfers, which have to bring the club
//   back to 3 (overLimitCases).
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

import { MAX_FREE_TRANSFERS, MAX_PER_CLUB, POSITION_RULES, SQUAD_SIZE, TRANSFER_HIT, VALID_FORMATIONS, XI_SIZE } from "./tools";
import {
  BENCH_WEIGHT,
  clubsOverLimit,
  inputProblem,
  MAX_ALTERNATIVE_PLANS,
  MAX_PAID,
  type PlanWeek,
  type SolvedPlans,
  type SolveInput,
  type SolverPlayer,
  type TransferPlan,
} from "./transfer-plan";
import { searchPlans, type FoundPlan, type SearchLimits, type SearchProblem } from "./transfer-search";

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
 *
 * `limit` is T. A chip that makes every transfer free (chip-search.ts) passes its own, larger one.
 */
export function worthBuying(input: SolveInput, limit: number = mostTransfers(input)): SolverPlayer[] {
  const horizon = input.weights.length;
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

/**
 * The problem as searches in which every club limit is a plain one. Usually that is the problem itself.
 * A squad with more than three from a club may stand, but its next transfers have to bring the club back
 * to three (FPL's rule). So there is a case for each gameweek the first transfers could be made in, and
 * one for none: before it nobody is bought and the full clubs' limits aren't counted, from it on every
 * limit holds. Every legal plan is in one, so the best of the cases' answers is the best there is.
 */
function overLimitCases(problem: SearchProblem): SearchProblem[] {
  const { horizon, players } = problem;
  const clubs = [...clubsOverLimit(players.filter((p) => p.own).map((p) => ({ teamId: p.club }))).keys()];
  if (clubs.length === 0) return [problem];
  return Array.from({ length: horizon + 1 }, (_, from) => ({
    ...problem,
    players: players.map((p) => ({ ...p, mayBuy: p.mayBuy.map((may, w) => may && w >= from) })),
    overLimit: clubs.map((club) => ({ club, from })),
  }));
}

/** `searchPlans` over the cases, as one answer: the best `count` whose first gameweeks' squads differ. */
function searchCases(problem: SearchProblem, count: number, possible: number, limits?: SearchLimits): FoundPlan[] {
  const cases = overLimitCases(problem);
  if (cases.length === 1) return searchPlans(problem, count, possible, limits);
  const firsts = new Set<string>();
  // What one case finds is possible, so the next needn't look at anything worth less.
  let known = possible;
  const found = cases
    .flatMap((c) => {
      const plans = searchPlans(c, count, known, limits);
      if (plans.length > 0) known = Math.max(known, plans[0].value - 0.01);
      return plans;
    })
    .sort((a, b) => b.value - a.value)
    .filter(({ squads: [first] }) => {
      const key = [...first].sort((a, b) => a - b).join();
      return !firsts.has(key) && firsts.add(key);
    });
  // Each case keeps to a point of its own best (FAR); together it is a point of the best of all.
  return found.filter((plan) => plan.value >= found[0].value - 100).slice(0, count);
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
 * against. Throws on an input `inputProblem` rejects. `limits` are for the tests: the answer is the same.
 */
export function solvePlans(input: SolveInput, alternatives = MAX_ALTERNATIVE_PLANS, limits?: SearchLimits): SolvedPlans {
  const problem = inputProblem(input);
  if (problem) throw new Error(problem);
  const stay = planFrom(input, input.weights.map(() => input.squad));
  if (mostTransfers(input) <= 0) return { best: stay, stay, alternatives: [], roll: stay };

  const find = (count: number, roll: boolean): TransferPlan[] => {
    const { problem, ids } = problemOf(input, roll);
    // Making no transfer is always possible. (Values here are in hundredths, less a little: see tieCost.)
    return searchCases(problem, count, 100 * stay.value - 0.01, limits).map((plan) => planFrom(input, plan.squads.map((squad) => squad.map((k) => ids[k]))));
  };
  const rolls = (plan: TransferPlan) => plan.weeks[0].in.length === 0;
  // Without a transfer to make in the first gameweek, every plan rolls it.
  const canMove = transferCounts(input).some((t) => t.made[0] > 0);
  const found = find(canMove ? Math.max(1, alternatives) : 1, false);
  if (alternatives > 0 && !found.some(rolls)) found.push(...find(1, true));
  return { best: found[0], stay, alternatives: found.slice(1), roll: found.find(rolls) ?? null };
}
