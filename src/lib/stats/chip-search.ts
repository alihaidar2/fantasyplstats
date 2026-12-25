// The two chip values that need a search, found exactly with the transfer
// solver's own machinery (transfer-solver.ts states its problem; transfer-search.ts
// is the search): the best squad money can buy for one gameweek (Free Hit), and
// the best plan over the projected gameweeks when the first one's transfers are
// all free (Wildcard). Only the chip planner's Web Worker loads this file.
//
// ─── Free Hit, gameweek w ───────────────────────────────────────────────────
//
// Any 15 players FPL's rules allow (2-5-5-3, three a club) that cost no more
// than the squad now plus the bank, at list prices. Its worth is the transfer
// solver's sum for one gameweek, unweighted: the XI's expected points, the
// captain's again, and a tenth of each outfield substitute's. The value is that
// sum for the best such squad minus the same sum for the squad as it stands.
//
// ─── Wildcard, at the next deadline ─────────────────────────────────────────
//
// The transfer solver's problem over every projected gameweek with one change:
// any number of transfers in the first gameweek, free, and none after it
// (WILDCARD_LATER_TRANSFERS): one squad, picked freely, held for every gameweek
// projected, with the best line-up in each. The value is that plan's weighted
// sum minus the best plan's without the chip (`solvePlans`: the free transfers
// FPL's rules give, none paid for). For the measurement of what transfers after
// the Wildcard would add, `later` can be raised: free transfers are kept through
// a Wildcard and none is added for that gameweek (FPL's rule since 2024/25), so
// with f now there are f for the second gameweek.
//
// Both use the solver's proof for who is worth buying, with the most transfers
// a plan can make set to what the chip allows, and its tie-break: of equal
// squads, the one with the fewest changes.
//
// A squad with more than three from a club (a real-life transfer can leave one)
// may be kept, but the squad either chip picks has to meet the limit. So its
// own worth is no floor for the search, and a value can come out below zero:
// what going back to three costs.
//
// The Wildcard is found by the transfer solver's search. The Free Hit has a
// search of its own (chip-squad.ts), because one gameweek with every transfer
// free is the case the solver's search is slowest at; if that one ever gives
// up, the solver's search answers instead. Both are exact.

import { MAX_PER_CLUB, POSITION_RULES, SQUAD_SIZE, VALID_FORMATIONS, MAX_FREE_TRANSFERS } from "./tools";
import { BENCH_WEIGHT, clubsOverLimit, inputProblem, type PlanWeek, type SolveInput, type TransferPlan } from "./transfer-plan";
import { bestSquad } from "./chip-squad";
import { planFrom, solvePlans, worthBuying } from "./transfer-solver";
import { searchPlans, type SearchProblem } from "./transfer-search";

const hundredths = (points: number) => Math.round(points * 100);

/** The input with nothing in it that belongs to the planner's own options: the chips are valued for the squad and the market as they are. */
const plain = (input: SolveInput): SolveInput => ({
  players: input.players,
  squad: input.squad,
  bank: input.bank,
  freeTransfers: input.freeTransfers,
  weights: input.weights,
});

/** The search's problem for an input in which the first gameweek's transfers are free and unlimited. `later` lists what may follow. */
function freeFirstWeek(input: SolveInput, later: readonly (readonly number[])[]): { problem: SearchProblem; ids: number[] } {
  const byId = new Map(input.players.map((p) => [p.id, p]));
  const most = SQUAD_SIZE + Math.max(0, ...later.map((made) => made.reduce((sum, n) => sum + n, 0)));
  const players = [...input.squad.map((id) => byId.get(id)!), ...worthBuying(input, most)];
  const clubs = [...new Set(players.map((p) => p.teamId))];
  const horizon = input.weights.length;
  // Only separates equal plans (see tieCost in transfer-solver.ts): the fewest changes, then the later ones.
  const tie = (w: number) => (0.004 / most) * (1 + 0.1 * (horizon - 1 - w));
  const transfers: SearchProblem["transfers"] = Array.from({ length: SQUAD_SIZE + 1 }, (_, first) =>
    later.map((rest) => ({ made: [first, ...rest], cost: [first, ...rest].reduce((sum, n, w) => sum + n * tie(w), 0) })),
  ).flat();
  return {
    ids: players.map((p) => p.id),
    problem: {
      horizon,
      players: players.map((p, k) => {
        const points = input.weights.map((weight, w) => weight * hundredths(p.points[w]));
        const bench = BENCH_WEIGHT[p.position];
        return {
          line: p.position - 1,
          club: clubs.indexOf(p.teamId),
          price: p.price,
          own: k < SQUAD_SIZE,
          hold: points.map((x) => x * bench),
          start: points.map((x) => x * (1 - bench)),
          armband: points,
          mayHold: points.map(() => true),
          mayLack: points.map(() => true),
          mayBuy: points.map(() => p.buyable),
        };
      }),
      money: input.bank + players.slice(0, SQUAD_SIZE).reduce((sum, p) => sum + p.price, 0),
      squad: POSITION_RULES.map((r) => r.squad),
      formations: VALID_FORMATIONS.map((f) => [1, ...f.split("-").map(Number)]),
      perClub: MAX_PER_CLUB,
      transfers,
    },
  };
}

/** What the squad as it stands is worth, as the least a chip's squad can be: nothing when it couldn't be picked, having too many from a club. */
const floorFor = (input: SolveInput, stay: number): number => {
  const squad = new Set(input.squad);
  return clubsOverLimit(input.players.filter((p) => squad.has(p.id))).size > 0 ? -Infinity : 100 * stay - 0.01;
};

// ─── Free Hit ───────────────────────────────────────────────────────────────

export interface FreeHitValue {
  /** Index into the input's gameweeks. */
  week: number;
  /** The best squad's sum minus the present squad's, in expected points. */
  value: number;
  /** The gameweek's sum for the squad as it stands, and for the best one. */
  stay: number;
  best: number;
  /** The best squad with its line-up; `in` and `out` are the players it changes. */
  squad: PlanWeek;
}

/** One gameweek of the input on its own, counted in full. */
const oneWeek = (input: SolveInput, week: number): SolveInput => ({
  ...plain(input),
  players: input.players.map((p) => ({ ...p, points: [p.points[week] ?? 0] })),
  weights: [1],
  // More than a squad: nothing is paid for, whatever the search changes.
  freeTransfers: SQUAD_SIZE,
});

/** The best squad for the one gameweek of `one`, by the transfer solver's search: exact too, and much slower on some squads. */
function searchedSquad(one: SolveInput, floor: number): number[] | null {
  const { problem: search, ids } = freeFirstWeek(one, [[]]);
  const [found] = searchPlans(search, 1, floor);
  return found ? found.squads[0].map((k) => ids[k]) : null;
}

/**
 * The Free Hit's value in one gameweek of the input. Throws on an input `inputProblem` rejects.
 * `method` is for the tests: the answer is the same either way.
 */
export function solveFreeHit(input: SolveInput, week: number, method: "squad" | "search" = "squad"): FreeHitValue {
  const one = oneWeek(input, week);
  const problem = inputProblem({ ...one, freeTransfers: 0 });
  if (problem) throw new Error(problem);
  const stay = planFrom(one, [one.squad]);
  const byId = new Map(one.players.map((p) => [p.id, p]));
  const mine = new Set(one.squad);
  const pool = [...one.squad.map((id) => byId.get(id)!), ...worthBuying(one, SQUAD_SIZE)];
  const budget = one.bank + one.squad.reduce((sum, id) => sum + byId.get(id)!.price, 0);
  const quick =
    method === "squad"
      ? bestSquad(
          pool.map((p) => ({ id: p.id, position: p.position, teamId: p.teamId, price: p.price, points: p.points[0], own: mine.has(p.id) })),
          budget,
        )
      : null;
  const squad = quick ?? searchedSquad(one, floorFor(one, stay.value));
  const best = squad ? planFrom(one, [squad]) : stay;
  return { week, value: Math.round((best.value - stay.value) * 100_000) / 100_000, stay: stay.value, best: best.value, squad: best.weeks[0] };
}

// ─── Wildcard ───────────────────────────────────────────────────────────────

export interface WildcardValue {
  /** The plan with the Wildcard's weighted sum minus the best plan's without it. */
  value: number;
  /** The best plan without the chip (no paid transfers), and the best with it played at the first deadline. */
  without: TransferPlan;
  with: TransferPlan;
}

/** FPL's rule for free transfers: those left over are kept, one more comes each gameweek, five at most. */
const freeAfter = (free: number, made: number) => Math.min(MAX_FREE_TRANSFERS, Math.max(0, free - made) + 1);

/**
 * Transfers a Wildcard's plan makes after the Wildcard itself: none. The squad it picks is held for
 * the gameweeks that follow, with the best line-up each time. Letting it use the free transfers that
 * follow made the search take over a minute on some squads and added little to a squad that has
 * just been picked freely (measured in docs/chip-planner.md), so the value is a little low, never high.
 */
export const WILDCARD_LATER_TRANSFERS = 0;

/** Every number of free transfers by gameweek after the Wildcard's, starting from `free` of them and making no more than `most` in all. */
function laterTransfers(free: number, weeks: number, most: number): number[][] {
  if (weeks <= 0) return [[]];
  return Array.from({ length: Math.min(free, most) + 1 }, (_, n) => laterTransfers(freeAfter(free, n), weeks - 1, most - n).map((rest) => [n, ...rest])).flat();
}

/** The plan with these squads when the first gameweek's transfers are a Wildcard's: free, and the free transfers carried over as they were. */
function wildcardPlan(input: SolveInput, squads: readonly (readonly number[])[]): TransferPlan {
  const first = planFrom({ ...plain(input), weights: input.weights.slice(0, 1), freeTransfers: SQUAD_SIZE }, squads.slice(0, 1));
  const [played] = first.weeks;
  const weeks: PlanWeek[] = [{ ...played, freeBefore: input.freeTransfers, freeAfter: input.freeTransfers, paid: 0 }];
  let value = first.value;
  let transfers = first.transfers;
  if (squads.length > 1) {
    const rest = planFrom(
      {
        ...plain(input),
        players: input.players.map((p) => ({ ...p, points: p.points.slice(1) })),
        squad: played.squad,
        bank: played.bank,
        weights: input.weights.slice(1),
      },
      squads.slice(1),
    );
    weeks.push(...rest.weeks);
    value += rest.value;
    transfers += rest.transfers;
  }
  return { weeks, value: Math.round(value * 100_000) / 100_000, transfers, paid: 0 };
}

/** The Wildcard's value played at the input's first deadline, over all its gameweeks. Throws on an input `inputProblem` rejects. */
export function solveWildcard(input: SolveInput, later: number = WILDCARD_LATER_TRANSFERS): WildcardValue {
  const base: SolveInput = { ...plain(input), maxHits: 0 };
  const problem = inputProblem(base);
  if (problem) throw new Error(problem);
  const without = solvePlans(base, 0).best;
  const stay = wildcardPlan(base, base.weights.map(() => base.squad));
  const { problem: search, ids } = freeFirstWeek(base, laterTransfers(Math.min(base.freeTransfers, MAX_FREE_TRANSFERS), base.weights.length - 1, later));
  const [found] = searchPlans(search, 1, floorFor(base, stay.value));
  const best = found ? wildcardPlan(base, found.squads.map((squad) => squad.map((k) => ids[k]))) : stay;
  return { value: Math.round((best.value - without.value) * 100_000) / 100_000, without, with: best };
}

// ─── Both ───────────────────────────────────────────────────────────────────

export interface ChipSearch {
  /** One per gameweek of the input. */
  freeHit: FreeHitValue[];
  /** Null when not asked for. */
  wildcard: WildcardValue | null;
}

/** What the worker is asked: the squad and the market, and which of the two chips to work out. */
export interface ChipSearchRequest {
  input: SolveInput;
  freeHit: boolean;
  wildcard: boolean;
}

export function solveChips({ input, freeHit, wildcard }: ChipSearchRequest): ChipSearch {
  return {
    freeHit: freeHit ? input.weights.map((_, week) => solveFreeHit(input, week)) : [],
    wildcard: wildcard ? solveWildcard(input) : null,
  };
}
