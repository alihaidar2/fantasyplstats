// The planner's "Best plan" beyond three gameweeks, and with a Wildcard in it.
//
// The problem is transfer-solver.ts's, with two additions: up to six gameweeks
// (LONG_HORIZON), and optionally a Wildcard in one of them. What a plan is
// worth is counted the same way, and for one to three gameweeks without a
// Wildcard the exact search (transfer-search.ts) is still what the planner
// uses. This file is for what that search can't do in a phone's time.
//
// IT IS NOT EXACT. The plans it returns obey every rule, and their value is
// worked out by FPL's rules from their squads (planFrom), but a better plan
// can exist. How close it gets is measured, not proved: against the exact
// search on one to five gameweeks, against trying everything in small worlds
// (test/transfer-long.test.ts), and against the proven upper bound of the exact
// search's first step at six gameweeks (docs/transfer-solver.md has the figures).
//
// ─── How ────────────────────────────────────────────────────────────────────
//
// A plan is fifteen places, each with whoever holds it in each gameweek.
//
// 1. Build: from the squad as it is, add one transfer at a time (a place
//    changing hands in some gameweek, for as long as the plan held the seller),
//    keep the BEAM best unfinished plans after each, and remember the best
//    plan seen that keeps to the money. A plan may be over budget halfway, at a
//    price, so "sell A for someone cheaper, then buy B" can be found a step at
//    a time.
// 2. Polish: take a transfer out and put the best single transfer back in,
//    which may be the same place with another player, another gameweek or
//    another place, for as long as that improves the plan.
//
// ─── A Wildcard in gameweek k ───────────────────────────────────────────────
//
// FPL's rules as the repository records them for 2026/27 (chip-search.ts,
// creators/chips.ts): every transfer in that gameweek is free, the free
// transfers held before it are kept, and none is added for it. Prices here are
// list prices both ways, so the money a Wildcard has is the same whatever was
// bought before it: the bank plus the squad's price now.
//
// So the squad it picks doesn't depend on the transfers before it. It is found
// first, as the fifteen worth most held from gameweek k to the end of the plan
// with the best line-up each time (`heldSquad`: a start by price, then swaps of
// one and of two players until none helps). The transfers before and after it
// are then built and polished as above. A transfer before the Wildcard holds
// its player until the Wildcard only.
//
// ─── More than three from a club ────────────────────────────────────────────
//
// A real-life transfer can leave the squad with four from a club. It may stand
// until the plan's first transfers, which have to bring the club back to three
// (FPL's rule; docs/transfer-solver.md). So from the first gameweek with a
// transfer on, a plan has an excess: how many too many it holds. A plan with
// one isn't finished. It is carried on only while the gameweek of its first
// transfers has room for the sales it still needs, and ordered as if the best
// of those were made (`relief`). A Wildcard's squad always meets the limit.
//
// Not counted, as in the exact search: money or free transfers left at the
// end, price changes, and automatic substitutions beyond the bench's fraction.

import { MAX_FREE_TRANSFERS, MAX_PER_CLUB, POSITION_RULES, SQUAD_SIZE, TRANSFER_HIT, VALID_FORMATIONS } from "./tools";
import { BENCH_WEIGHT, clubsOverLimit, inputProblem, MAX_ALTERNATIVE_PLANS, MAX_PAID, type PlanWeek, type SolvedPlans, type SolveInput, type SolverPlayer, type TransferPlan } from "./transfer-plan";
import { planFrom, worthBuying } from "./transfer-solver";

/** The most gameweeks a plan may cover (LONG_HORIZON in projections/constants.ts, which this file can't import in the browser's worker without the model). */
export const MAX_PLAN_GAMEWEEKS = 6;

export interface LongInput extends SolveInput {
  /** The gameweek of the plan (0 = the next one) a Wildcard is played in; null or undefined for none. */
  wildcard?: number | null;
}

export interface LongOptions {
  /** Unfinished plans carried from one transfer to the next. */
  beam?: number;
  /** No transfers after the Wildcard: the squad it picks is held. For checking against chip-search.ts. */
  holdAfterWildcard?: boolean;
}

/**
 * Unfinished plans kept after each transfer added, when the market is as big as the real one (about 150
 * players worth buying or more). With fewer players to try, each plan costs less to extend, so more are
 * kept for the same work: up to MAX_BEAM.
 */
export const BEAM = 10;
const MAX_BEAM = 300;
const BEAM_MARKET = 150;

const hundredths = (points: number) => Math.round(points * 100);
const LINES = 4;
const FORMATIONS: readonly (readonly number[])[] = VALID_FORMATIONS.map((f) => [1, ...f.split("-").map(Number)]);
const PLACES: readonly number[] = POSITION_RULES.map((r) => r.squad);

/** Why this input can't be planned for, or null when it can. */
export function longInputProblem(input: LongInput): string | null {
  if (input.weights.length > MAX_PLAN_GAMEWEEKS) return `A plan covers ${MAX_PLAN_GAMEWEEKS} gameweeks at most.`;
  const problem = inputProblem(input);
  if (problem) return problem;
  const k = input.wildcard;
  if (k != null && (!Number.isInteger(k) || k < 0 || k >= input.weights.length)) return "The Wildcard's gameweek isn't one of the plan's.";
  if (k != null && (input.chip ?? "none") !== "none" && k === 0) return "Two chips can't be played in one gameweek.";
  if (k != null && input.keep?.length) {
    const kept = new Set(input.squad.filter((id) => input.keep!.includes(id)));
    if (clubsOverLimit(input.players.filter((p) => kept.has(p.id))).size > 0) {
      return `A Wildcard's squad has ${MAX_PER_CLUB} players from a club at most, and you have asked to keep more than that from one.`;
    }
  }
  return null;
}

// ─── The plan worked out from its squads ────────────────────────────────────

const slice = (input: SolveInput, from: number, to: number): SolveInput => ({
  ...input,
  players: input.players.map((p) => ({ ...p, points: p.points.slice(from, to) })),
  weights: input.weights.slice(from, to),
  chip: from === 0 ? input.chip : "none",
  // The options about the first gameweek are about the plan's first, not a later part's.
  justBought: from === 0 ? input.justBought : [],
  justSold: from === 0 ? input.justSold : [],
});

/**
 * The plan that has these squads, one a gameweek, by FPL's rules (transfer-solver.ts's `planFrom`), with
 * the Wildcard's gameweek counted as FPL counts it: nothing paid, and the free transfers as they were.
 */
export function longPlanFrom(input: LongInput, squads: readonly (readonly number[])[]): TransferPlan {
  const k = input.wildcard;
  if (k == null) return planFrom(input, squads);
  const horizon = input.weights.length;
  const weeks: PlanWeek[] = [];
  let value = 0;
  let transfers = 0;
  let paid = 0;
  let squad = [...input.squad];
  let bank = input.bank;
  let free = input.freeTransfers;
  const add = (from: number, to: number, wildcard: boolean) => {
    if (from >= to) return;
    const part = planFrom({ ...slice(input, from, to), squad, bank, freeTransfers: wildcard ? SQUAD_SIZE : free }, squads.slice(from, to));
    const kept = free;
    for (const week of part.weeks) weeks.push(wildcard ? { ...week, freeBefore: kept, freeAfter: kept, paid: 0 } : week);
    value += part.value;
    transfers += part.transfers;
    paid += wildcard ? 0 : part.paid;
    const last = part.weeks[part.weeks.length - 1];
    squad = last.squad;
    bank = last.bank;
    if (!wildcard) free = last.freeAfter;
  };
  add(0, k, false);
  add(k, k + 1, true);
  add(k + 1, horizon, false);
  return { weeks, value: Math.round(value * 100_000) / 100_000, transfers, paid };
}

// ─── The players as the search sees them ────────────────────────────────────

interface Model {
  horizon: number;
  /** The squad now is players 0 to 14, in the input's order. */
  ids: number[];
  line: Int8Array;
  club: Int16Array;
  price: Int32Array;
  /** `x[k * horizon + w]`, weighted, in hundredths: what he adds in the squad, by starting on top of that, and with the armband. */
  hold: Float64Array;
  start: Float64Array;
  armband: Float64Array;
  /** Hold and start together: what he is worth in the XI. */
  full: Float64Array;
  mayBuy: (k: number, w: number) => boolean;
  maySell: (k: number, w: number) => boolean;
  money: number;
  free: number;
  maxHits: number;
  maxTransfers: number;
  wildcard: number | null;
  /** Clubs the squad now has more than three from: usually none. */
  crowded: number[];
}

function modelOf(input: LongInput): Model {
  const horizon = input.weights.length;
  const wildcard = input.wildcard ?? null;
  const maxHits = Math.min(Math.max(0, input.maxHits ?? 0), MAX_PAID);
  // Every free transfer the plan can come by, and those it may pay for.
  const most = Math.max(0, Math.min(Math.min(input.freeTransfers, MAX_FREE_TRANSFERS) + horizon - 1 + maxHits, input.maxTransfers ?? Infinity));
  const byId = new Map(input.players.map((p) => [p.id, p]));
  // A Wildcard can buy fifteen, so more players are worth a look (worthBuying's proof, with that many transfers).
  const market = worthBuying(input, wildcard === null ? most : SQUAD_SIZE + most);
  const players: SolverPlayer[] = [...input.squad.map((id) => byId.get(id)!), ...market];
  const n = players.length;
  const clubs = [...new Set(players.map((p) => p.teamId))];
  const chip = input.chip ?? "none";
  const hold = new Float64Array(n * horizon);
  const start = new Float64Array(n * horizon);
  const armband = new Float64Array(n * horizon);
  const full = new Float64Array(n * horizon);
  players.forEach((p, k) => {
    for (let w = 0; w < horizon; w++) {
      const x = input.weights[w] * hundredths(p.points[w]);
      const bench = w === 0 && chip === "bench" ? 1 : BENCH_WEIGHT[p.position];
      hold[k * horizon + w] = x * bench;
      start[k * horizon + w] = x * (1 - bench);
      full[k * horizon + w] = x;
      armband[k * horizon + w] = w === 0 && chip === "triple" ? 2 * x : x;
    }
  });
  const keep = new Set(input.keep ?? []);
  const avoid = new Set(input.avoid ?? []);
  const justBought = new Set(input.justBought ?? []);
  const justSold = new Set(input.justSold ?? []);
  return {
    horizon,
    ids: players.map((p) => p.id),
    line: Int8Array.from(players, (p) => p.position - 1),
    club: Int16Array.from(players, (p) => clubs.indexOf(p.teamId)),
    price: Int32Array.from(players, (p) => p.price),
    hold,
    start,
    armband,
    full,
    mayBuy: (k, w) => players[k].buyable && !avoid.has(players[k].id) && !(w === 0 && justSold.has(players[k].id)),
    maySell: (k, w) => !(k < SQUAD_SIZE && keep.has(players[k].id)) && !(w === 0 && justBought.has(players[k].id)),
    money: input.bank + players.slice(0, SQUAD_SIZE).reduce((sum, p) => sum + p.price, 0),
    free: input.freeTransfers,
    maxHits,
    maxTransfers: input.maxTransfers ?? Infinity,
    wildcard,
    crowded: [...clubsOverLimit(players.slice(0, SQUAD_SIZE)).keys()].map((id) => clubs.indexOf(id)),
  };
}

/** What a squad is worth in a gameweek with its best line-up: the sum the plans are compared by. */
function worthIn(m: Model, squad: ArrayLike<number>, w: number): number {
  const { horizon } = m;
  let sum = 0;
  let armband = 0;
  // Each line's starting values, highest first: five places a line.
  const top = SORTED;
  const count = COUNT;
  count[0] = count[1] = count[2] = count[3] = 0;
  for (let i = 0; i < squad.length; i++) {
    const at = squad[i] * horizon + w;
    sum += m.hold[at];
    if (m.armband[at] > armband) armband = m.armband[at];
    const line = m.line[squad[i]];
    const x = m.start[at];
    let j = count[line]++;
    const base = line * 5;
    while (j > 0 && top[base + j - 1] < x) {
      top[base + j] = top[base + j - 1];
      j--;
    }
    top[base + j] = x;
  }
  let best = -Infinity;
  for (const f of FORMATIONS) {
    let xi = 0;
    for (let l = 0; l < LINES; l++) for (let i = 0; i < f[l]; i++) xi += top[l * 5 + i];
    if (xi > best) best = xi;
  }
  return sum + best + armband;
}
const SORTED = new Float64Array(LINES * 5);
const COUNT = new Int8Array(LINES);

/** How many a line can start, at most (five), plus one: the width of a line's row in the tables below. */
const STARTS = 6;

/**
 * A squad in one gameweek, kept so that "what if this player were that one" costs a line's sums and no
 * more: `swapWorth` is `worthIn` for the changed squad, about ten times quicker.
 */
interface View {
  worth: number;
  /** Everyone's `hold`, added up. */
  sum: number;
  /** Each line's starting values, highest first. */
  top: Float64Array;
  count: Int8Array;
  /** `rest[line * STARTS + c]`: the most the other three lines add in a formation that starts c of this line; -Infinity when none does. */
  rest: Float64Array;
  /** The two highest armband values and who has the highest. */
  armband: number;
  armbandOf: number;
  second: number;
}

function viewOf(m: Model, squad: ArrayLike<number>, w: number): View {
  const { horizon } = m;
  const top = new Float64Array(LINES * 5);
  const count = new Int8Array(LINES);
  let sum = 0;
  let armband = -Infinity;
  let armbandOf = -1;
  let second = -Infinity;
  for (let i = 0; i < squad.length; i++) {
    const at = squad[i] * horizon + w;
    sum += m.hold[at];
    if (m.armband[at] > armband) {
      second = armband;
      armband = m.armband[at];
      armbandOf = squad[i];
    } else if (m.armband[at] > second) second = m.armband[at];
    const line = m.line[squad[i]];
    const x = m.start[at];
    let j = count[line]++;
    const base = line * 5;
    while (j > 0 && top[base + j - 1] < x) {
      top[base + j] = top[base + j - 1];
      j--;
    }
    top[base + j] = x;
  }
  // Each line's best 0 to 5 starters added up.
  const sums = new Float64Array(LINES * STARTS);
  for (let l = 0; l < LINES; l++) for (let c = 1; c <= count[l]; c++) sums[l * STARTS + c] = sums[l * STARTS + c - 1] + top[l * 5 + c - 1];
  const rest = new Float64Array(LINES * STARTS).fill(-Infinity);
  let best = -Infinity;
  for (const f of FORMATIONS) {
    let xi = 0;
    for (let l = 0; l < LINES; l++) xi += sums[l * STARTS + f[l]];
    if (xi > best) best = xi;
    for (let l = 0; l < LINES; l++) {
      const others = xi - sums[l * STARTS + f[l]];
      if (others > rest[l * STARTS + f[l]]) rest[l * STARTS + f[l]] = others;
    }
  }
  return { worth: sum + best + Math.max(0, armband), sum, top, count, rest, armband, armbandOf, second };
}

const LINE = new Float64Array(5);

/** What the view's squad would be worth in gameweek `w` with `k` in `leaving`'s place (the same line). */
function swapWorth(m: Model, view: View, w: number, leaving: number, k: number): number {
  const { horizon } = m;
  const line = m.line[leaving];
  const n = view.count[line];
  const gone = m.start[leaving * horizon + w];
  const come = m.start[k * horizon + w];
  // The line's values without his and with the new one, still highest first.
  let j = 0;
  let dropped = false;
  let placed = false;
  for (let i = 0; i < n; i++) {
    const x = view.top[line * 5 + i];
    if (!dropped && x === gone) {
      dropped = true;
      continue;
    }
    if (!placed && come >= x) {
      LINE[j++] = come;
      placed = true;
    }
    LINE[j++] = x;
  }
  if (!placed) LINE[j++] = come;
  let best = -Infinity;
  let sum = 0;
  for (let c = 0; c <= n; c++) {
    if (c > 0) sum += LINE[c - 1];
    const others = view.rest[line * STARTS + c];
    if (others + sum > best) best = others + sum;
  }
  const other = view.armbandOf === leaving ? view.second : view.armband;
  return view.sum - m.hold[leaving * horizon + w] + m.hold[k * horizon + w] + best + Math.max(0, other, m.armband[k * horizon + w]);
}

/** FPL's count for these transfers by gameweek: how many are paid for. The Wildcard's gameweek costs nothing and leaves the free transfers as they were. */
function paidFor(made: ArrayLike<number>, free: number, wildcard: number | null): number {
  let paid = 0;
  for (let w = 0; w < made.length; w++) {
    if (w === wildcard) continue;
    paid += Math.max(0, made[w] - free);
    free = Math.min(MAX_FREE_TRANSFERS, Math.max(0, free - made[w]) + 1);
  }
  return paid;
}

/** A rough price of money, in weighted hundredths of a point for a tenth of a million in one gameweek: what the dearer third of the market is expected to score over the cheaper third. Only orders unfinished plans that are over budget. */
function moneyPrice(m: Model): number {
  const market = Array.from({ length: m.ids.length }, (_, k) => k).filter((k) => k >= SQUAD_SIZE);
  if (market.length < 6) return 1;
  const byPrice = [...market].sort((a, b) => m.price[a] - m.price[b]);
  const third = Math.floor(byPrice.length / 3);
  const mean = (list: number[], of: (k: number) => number) => list.reduce((sum, k) => sum + of(k), 0) / list.length;
  const perWeek = (k: number) => {
    let sum = 0;
    for (let w = 0; w < m.horizon; w++) sum += m.full[k * m.horizon + w];
    return sum / m.horizon;
  };
  const [cheap, dear] = [byPrice.slice(0, third), byPrice.slice(-third)];
  const gap = mean(dear, (k) => m.price[k]) - mean(cheap, (k) => m.price[k]);
  return gap > 0 ? Math.max(0.5, (mean(dear, perWeek) - mean(cheap, perWeek)) / gap) : 1;
}

// ─── The squad a Wildcard picks ─────────────────────────────────────────────

/**
 * Fifteen players within the money, held from gameweek `from` to the plan's end: a good squad, not a
 * proven best. `fixed` are players who must be in it (the visitor's "keep"). Returns indexes into the model.
 */
function heldSquad(m: Model, from: number, current: readonly number[]): number[] {
  const { horizon } = m;
  const n = m.ids.length;
  const allowed = (k: number) => k < SQUAD_SIZE || m.mayBuy(k, from);
  const fixed = current.filter((k) => !m.maySell(k, from));
  const total = (squad: readonly number[]) => {
    let sum = 0;
    for (let w = from; w < horizon; w++) sum += worthIn(m, squad, w);
    return sum;
  };
  const points = (k: number) => {
    let sum = 0;
    for (let w = from; w < horizon; w++) sum += m.full[k * horizon + w];
    return sum;
  };
  const costOf = (squad: readonly number[]) => squad.reduce((sum, k) => sum + m.price[k], 0);

  /** The fifteen with the most points less `price` for each tenth of a million, as the rules allow. */
  const pick = (price: number): number[] | null => {
    const order = Array.from({ length: n }, (_, k) => k)
      .filter((k) => allowed(k) && !fixed.includes(k))
      .sort((a, b) => points(b) - price * m.price[b] - (points(a) - price * m.price[a]) || a - b);
    const squad = [...fixed];
    const places = [0, 0, 0, 0];
    const clubs = new Map<number, number>();
    for (const k of fixed) {
      places[m.line[k]]++;
      clubs.set(m.club[k], (clubs.get(m.club[k]) ?? 0) + 1);
    }
    for (const k of order) {
      if (squad.length === SQUAD_SIZE) break;
      if (places[m.line[k]] >= PLACES[m.line[k]] || (clubs.get(m.club[k]) ?? 0) >= MAX_PER_CLUB) continue;
      squad.push(k);
      places[m.line[k]]++;
      clubs.set(m.club[k], (clubs.get(m.club[k]) ?? 0) + 1);
    }
    return squad.length === SQUAD_SIZE ? squad : null;
  };

  /** Swaps of one player, and of two, until none adds anything. */
  const improve = (first: readonly number[]): { squad: number[]; value: number } => {
    const squad = [...first];
    let value = total(squad);
    for (let round = 0; round < 200; round++) {
      const slack = m.money - costOf(squad);
      const inSquad = new Set(squad);
      const clubCount = new Map<number, number>();
      for (const k of squad) clubCount.set(m.club[k], (clubCount.get(m.club[k]) ?? 0) + 1);
      // What each swap of one adds, whatever it costs.
      const swaps: { seat: number; k: number; gain: number; cost: number }[][] = squad.map(() => []);
      let best: { seats: number[]; ins: number[]; value: number } | null = null;
      const views: View[] = [];
      for (let w = from; w < horizon; w++) views.push(viewOf(m, squad, w));
      for (let seat = 0; seat < SQUAD_SIZE; seat++) {
        const out = squad[seat];
        if (fixed.includes(out)) continue;
        for (let k = 0; k < n; k++) {
          if (m.line[k] !== m.line[out] || inSquad.has(k) || !allowed(k)) continue;
          if (m.club[k] !== m.club[out] && (clubCount.get(m.club[k]) ?? 0) >= MAX_PER_CLUB) continue;
          let now = 0;
          for (let w = from; w < horizon; w++) now += swapWorth(m, views[w - from], w, out, k);
          const cost = m.price[k] - m.price[out];
          swaps[seat].push({ seat, k, gain: now - value, cost });
          if (cost <= slack && now > (best?.value ?? value) + 1e-9) best = { seats: [seat], ins: [k], value: now };
        }
      }
      // Two at once: for each place the swaps nothing cheaper beats, then the pairs of them that fit the money.
      const frontier = swaps.map((list) => {
        const sorted = [...list].sort((a, b) => a.cost - b.cost || b.gain - a.gain);
        const kept: typeof list = [];
        for (const s of sorted) if (kept.length === 0 || s.gain > kept[kept.length - 1].gain) kept.push(s);
        return kept;
      });
      const pairs: { a: (typeof swaps)[number][number]; b: (typeof swaps)[number][number]; guess: number }[] = [];
      for (let s = 0; s < SQUAD_SIZE; s++) {
        for (let t = s + 1; t < SQUAD_SIZE; t++) {
          for (const a of frontier[s]) {
            // The best partner the money left allows: the last one cheap enough.
            let partner = null;
            for (const b of frontier[t]) {
              if (a.cost + b.cost > slack) break;
              partner = b;
            }
            if (partner && a.gain + partner.gain > 1e-9) pairs.push({ a, b: partner, guess: a.gain + partner.gain });
          }
        }
      }
      pairs.sort((x, y) => y.guess - x.guess);
      for (const { a, b } of pairs.slice(0, 40)) {
        if (a.k === b.k) continue;
        const next = [...squad];
        next[a.seat] = a.k;
        next[b.seat] = b.k;
        const counts = new Map<number, number>();
        let legal = true;
        for (const k of next) {
          counts.set(m.club[k], (counts.get(m.club[k]) ?? 0) + 1);
          if (counts.get(m.club[k])! > MAX_PER_CLUB) legal = false;
        }
        if (!legal) continue;
        const now = total(next);
        if (now > (best?.value ?? value) + 1e-9) best = { seats: [a.seat, b.seat], ins: [a.k, b.k], value: now };
      }
      if (!best) break;
      best.seats.forEach((seat, i) => (squad[seat] = best!.ins[i]));
      value = best.value;
    }
    return { squad, value };
  };

  /**
   * The squad with its full clubs back to three: one sale after another, each the one that costs least; then,
   * when that can't be paid for, whatever sales save most until it can. Null if there is nobody to buy.
   */
  const relieved = (squad: readonly number[]): number[] | null => {
    const now = [...squad];
    for (let sales = 0; sales < 3 * SQUAD_SIZE; sales++) {
      const counts = new Map<number, number>();
      for (const k of now) counts.set(m.club[k], (counts.get(m.club[k]) ?? 0) + 1);
      const full = [...counts.values()].some((count) => count > MAX_PER_CLUB);
      const slack = m.money - costOf(now);
      if (!full && slack >= 0) return now;
      let best: { seat: number; k: number; fits: boolean; value: number } | null = null;
      for (let seat = 0; seat < SQUAD_SIZE; seat++) {
        const out = now[seat];
        if (fixed.includes(out) || (full && counts.get(m.club[out])! <= MAX_PER_CLUB)) continue;
        for (let k = 0; k < n; k++) {
          if (m.line[k] !== m.line[out] || now.includes(k) || !allowed(k)) continue;
          if ((full || m.club[k] !== m.club[out]) && (counts.get(m.club[k]) ?? 0) >= MAX_PER_CLUB) continue;
          const saves = m.price[out] - m.price[k];
          if (!full && saves <= 0) continue;
          // One that fits the money comes before one that doesn't; among those that don't, the cheapest.
          const fits = -saves <= slack;
          const value = fits ? points(k) - points(out) : saves;
          if (!best || (fits !== best.fits ? fits : value > best.value)) best = { seat, k, fits, value };
        }
      }
      if (!best) return null;
      now[best.seat] = best.k;
    }
    return null;
  };

  // Starts: the squad as it is, and the picks at the price of money that just fits and at a few near it.
  const own = m.crowded.length > 0 ? relieved(current) : [...current];
  const starts: number[][] = own ? [own] : [];
  let low = 0;
  let high = 0;
  const top = Math.max(1, ...Array.from({ length: n }, (_, k) => points(k) / Math.max(1, m.price[k]))) * 2;
  const fits = (squad: number[] | null) => squad !== null && costOf(squad) <= m.money;
  if (fits(pick(0))) starts.push(pick(0)!);
  else {
    high = top;
    for (let i = 0; i < 40; i++) {
      const mid = (low + high) / 2;
      if (fits(pick(mid))) high = mid;
      else low = mid;
    }
    for (const price of [high, high * 1.15, high * 1.4]) {
      const squad = pick(price);
      if (fits(squad)) starts.push(squad!);
    }
  }
  let best: { squad: number[]; value: number } | null = null;
  for (const start of starts) {
    const found = improve(start);
    if (!best || found.value > best.value + 1e-9) best = found;
  }
  if (!best) throw new Error("There is no squad a Wildcard could pick within the money and the club limit.");
  return best.squad;
}

// ─── Building a plan a transfer at a time ───────────────────────────────────

interface Draft {
  /** `seats[s * horizon + w]`: who holds place s in gameweek w. */
  seats: Int16Array;
  /** Transfers by gameweek (the Wildcard's own gameweek counts none). */
  made: number[];
  worth: number[];
  /** What the squad costs in each gameweek. */
  cost: number[];
  /** The sum the plans are compared by, less what the transfers cost: real once nothing is over budget. */
  value: number;
  affordable: boolean;
  /** Players too many from the clubs that were over the limit, from the first transfers on: 0 in a finished plan. */
  excess: number;
}

const squadIn = (draft: Draft, w: number, horizon: number): number[] => Array.from({ length: SQUAD_SIZE }, (_, s) => draft.seats[s * horizon + w]);
const keyOf = (draft: Draft, horizon: number, from = 0, to = horizon): string => {
  const parts: string[] = [];
  for (let w = from; w < to; w++) parts.push(squadIn(draft, w, horizon).sort((a, b) => a - b).join());
  return parts.join(";");
};

interface Search {
  m: Model;
  /** The plan every draft starts from: the squad now, and from the Wildcard on the squad it picks. */
  base: Draft;
  price: number;
  /** The players of each line. */
  byLine: number[][];
  tie: (w: number) => number;
  beam: number;
  /** With a club over the limit: what the best sale from it in each gameweek does to a plan before its cost in points, for ordering plans that still need one. */
  relief: number[];
  /** A gameweek no transfer may be made in, on top of the Wildcard's: 0 for the plan that rolls the first transfer. */
  closed: (w: number) => boolean;
}

/** What `made` costs in hundredths, or Infinity when the options don't allow it. */
function transferCost(s: Search, made: readonly number[]): number {
  const { m } = s;
  let count = 0;
  let tie = 0;
  for (let w = 0; w < made.length; w++) {
    if (w === m.wildcard) continue;
    count += made[w];
    tie += made[w] * s.tie(w);
  }
  if (count > m.maxTransfers) return Infinity;
  const paid = paidFor(made, m.free, m.wildcard);
  return paid > m.maxHits ? Infinity : 100 * TRANSFER_HIT * paid + tie;
}

/** The most players over the limit a plan has in any gameweek from its first transfers on, and which gameweek those are in (the horizon when there are none). */
function excessOf(m: Model, made: readonly number[], holds: (seat: number, w: number) => number): { excess: number; first: number } {
  const at = made.findIndex((n) => n > 0);
  const first = at < 0 ? m.horizon : at;
  let excess = 0;
  for (let w = first; w < m.horizon; w++) {
    let over = 0;
    for (const club of m.crowded) {
      let count = 0;
      for (let seat = 0; seat < SQUAD_SIZE; seat++) if (m.club[holds(seat, w)] === club) count++;
      over += Math.max(0, count - MAX_PER_CLUB);
    }
    excess = Math.max(excess, over);
  }
  return { excess, first };
}

function draftOf(s: Search, seats: Int16Array, made: number[]): Draft {
  const { m } = s;
  const worth: number[] = [];
  const cost: number[] = [];
  let value = -transferCost(s, made);
  let affordable = true;
  for (let w = 0; w < m.horizon; w++) {
    const squad = Array.from({ length: SQUAD_SIZE }, (_, seat) => seats[seat * m.horizon + w]);
    worth.push(worthIn(m, squad, w));
    cost.push(squad.reduce((sum, k) => sum + m.price[k], 0));
    value += worth[w];
    if (cost[w] > m.money) affordable = false;
  }
  const excess = m.crowded.length > 0 ? excessOf(m, made, (seat, w) => seats[seat * m.horizon + w]).excess : 0;
  return { seats, made, worth, cost, value, affordable, excess };
}

interface Move {
  draft: Draft;
  seat: number;
  from: number;
  to: number;
  k: number;
  made: number[];
  /** For ordering unfinished plans: the value less the price of what is over budget. */
  score: number;
  value: number;
  /** Within the money and the club limit: a plan as it is. */
  finished: boolean;
}

/** Every plan one transfer on from `draft`, as moves: nothing is copied until one is taken up. */
function movesFrom(s: Search, draft: Draft, out: Move[]): void {
  const { m } = s;
  const { horizon } = m;
  const before = -transferCost(s, draft.made);
  const squads = Array.from({ length: horizon }, (_, w) => squadIn(draft, w, horizon));
  const clubs = squads.map((squad) => {
    const counts = new Map<number, number>();
    for (const k of squad) counts.set(m.club[k], (counts.get(m.club[k]) ?? 0) + 1);
    return counts;
  });
  const held = squads.map((squad) => new Set(squad));
  const views = squads.map((squad, w) => viewOf(m, squad, w));
  for (let from = 0; from < horizon; from++) {
    if (s.closed(from)) continue;
    // In the Wildcard's own gameweek a change is no transfer: it only changes which squad the Wildcard picks.
    const wild = from === m.wildcard;
    const made = wild ? draft.made : draft.made.map((x, w) => (w === from ? x + 1 : x));
    const cost = transferCost(s, made);
    if (cost === Infinity) continue;
    for (let seat = 0; seat < SQUAD_SIZE; seat++) {
      const leaving = draft.seats[seat * horizon + from];
      // One transfer is one place changing hands, so the seller has to have held it the gameweek before.
      if (!wild && leaving !== (from === 0 ? seat : draft.seats[seat * horizon + from - 1])) continue;
      if (!m.maySell(leaving, from)) continue;
      let to = from;
      while (to < horizon && (to === from || to !== m.wildcard) && draft.seats[seat * horizon + to] === leaving) to++;
      if (to === from) continue;
      for (const k of s.byLine[m.line[leaving]]) {
        if (k === leaving || !m.mayBuy(k, from)) continue;
        let legal = true;
        let better = m.price[k] < m.price[leaving];
        for (let w = from; w < to && legal; w++) {
          if (held[w].has(k)) legal = false;
          else if (m.club[k] !== m.club[leaving] && (clubs[w].get(m.club[k]) ?? 0) >= MAX_PER_CLUB) legal = false;
          if (m.full[k * horizon + w] > m.full[leaving * horizon + w]) better = true;
          // Or he makes room in a full club for someone else.
          else if (m.club[k] !== m.club[leaving] && (clubs[w].get(m.club[leaving]) ?? 0) >= MAX_PER_CLUB) better = true;
        }
        // Dearer, no better in any gameweek he would be held and no room made: never part of a good plan.
        if (!legal || !better) continue;
        let value = draft.value - before - cost;
        let over = 0;
        const step = m.price[k] - m.price[leaving];
        for (let w = 0; w < horizon; w++) {
          let spent = draft.cost[w];
          if (w >= from && w < to) {
            value += swapWorth(m, views[w], w, leaving, k) - draft.worth[w];
            spent += step;
          }
          if (spent > m.money) over += spent - m.money;
        }
        let score = value - over * s.price;
        let short = 0;
        if (m.crowded.length > 0) {
          const { excess, first } = excessOf(m, made, (at, w) => (at === seat && w >= from && w < to ? k : draft.seats[at * horizon + w]));
          short = excess;
          if (short > 0) {
            // The sales it still needs have to be made with its first transfers.
            const paying = transferCost(s, made.map((x, w) => (w === first ? x + short : x)));
            if (paying === Infinity || s.relief[first] === -Infinity) continue;
            score += short * s.relief[first] - (paying - cost);
          }
        }
        out.push({ draft, seat, from, to, k, made, score, value, finished: over === 0 && short === 0 });
      }
    }
  }
}

function take(s: Search, move: Move): Draft {
  const { horizon } = s.m;
  const seats = Int16Array.from(move.draft.seats);
  for (let w = move.from; w < move.to; w++) seats[move.seat * horizon + w] = move.k;
  return draftOf(s, seats, move.made);
}

/** How many of a gameweek's dearer buys are tried with each cheaper one, and how many of the pairs are then worked out in full, for each unfinished plan. */
const DOUBLE_BUYS = 20;
const DOUBLES_KEPT = 3;

/**
 * "Sell two, buy two": the best pairs of transfers in one gameweek in which one frees the money the other
 * needs. Neither is good alone (one is over budget, the other loses points), so a search that adds one
 * transfer at a time walks past them. A pair is first valued as its two halves added up, then the few
 * best are worked out properly.
 */
function doublesFrom(s: Search, draft: Draft, moves: readonly Move[]): Draft[] {
  const { m } = s;
  const before = -transferCost(s, draft.made);
  const guesses: { a: Move; b: Move; guess: number }[] = [];
  for (let from = 0; from < m.horizon; from++) {
    if (from === m.wildcard) continue;
    const made = draft.made.map((x, w) => (w === from ? x + 2 : x));
    const cost = transferCost(s, made);
    if (cost === Infinity) continue;
    const single = transferCost(s, draft.made.map((x, w) => (w === from ? x + 1 : x)));
    const here = moves.filter((move) => move.from === from);
    // What each adds in points alone, whatever it costs.
    const gain = (move: Move) => move.value - draft.value - before + single;
    const step = (move: Move) => m.price[move.k] - m.price[draft.seats[move.seat * m.horizon + from]];
    const dear = here.filter((move) => !move.finished).sort((a, b) => gain(b) - gain(a)).slice(0, DOUBLE_BUYS);
    // The cheaper buys nothing beats: more money freed, or more points.
    const cheap: Move[] = [];
    for (const move of here.filter((x) => step(x) < 0).sort((a, b) => step(a) - step(b) || gain(b) - gain(a))) {
      if (cheap.length === 0 || gain(move) > gain(cheap[cheap.length - 1])) cheap.push(move);
    }
    for (const a of dear) {
      for (const b of cheap) {
        if (a.seat === b.seat || a.k === b.k) continue;
        let fits = true;
        for (let w = from; w < m.horizon && fits; w++) {
          const spent = draft.cost[w] + (w < a.to ? step(a) : 0) + (w < b.to ? step(b) : 0);
          if (spent > m.money) fits = false;
        }
        if (fits) guesses.push({ a, b, guess: draft.value - before + gain(a) + gain(b) - cost });
      }
    }
  }
  guesses.sort((x, y) => y.guess - x.guess);
  const found: Draft[] = [];
  for (const { a, b } of guesses.slice(0, DOUBLES_KEPT)) {
    const seats = Int16Array.from(draft.seats);
    for (let w = a.from; w < a.to; w++) seats[a.seat * m.horizon + w] = a.k;
    for (let w = b.from; w < b.to; w++) seats[b.seat * m.horizon + w] = b.k;
    const made = draft.made.map((x, w) => (w === a.from ? x + 2 : x));
    const both = draftOf(s, seats, made);
    // The halves were checked one at a time: together they can still fill a club.
    if (both.affordable && both.excess === 0 && legalSquads(m, both)) found.push(both);
  }
  return found;
}

/** Nobody twice in a squad, and no club with more than three, leaving out those that had more to begin with (`excess` counts them). */
function legalSquads(m: Model, draft: Draft): boolean {
  for (let w = 0; w < m.horizon; w++) {
    const counts = new Map<number, number>();
    const held = new Set<number>();
    for (let seat = 0; seat < SQUAD_SIZE; seat++) {
      const k = draft.seats[seat * m.horizon + w];
      if (held.has(k)) return false;
      held.add(k);
      const club = m.club[k];
      counts.set(club, (counts.get(club) ?? 0) + 1);
      if (counts.get(club)! > MAX_PER_CLUB && !m.crowded.includes(club)) return false;
    }
  }
  return true;
}

/** Steps of the build spent on the Wildcard's own squad, beyond those for transfers. */
const WILDCARD_STEPS = 4;

/** A found plan's place among the best: by its first gameweek's squad, the best of each. */
class Found {
  private readonly byFirst = new Map<string, Draft>();
  constructor(private readonly horizon: number) {}
  add(draft: Draft): void {
    if (!draft.affordable || draft.excess > 0) return;
    const first = keyOf(draft, this.horizon, 0, 1);
    const known = this.byFirst.get(first);
    if (!known || draft.value > known.value + 1e-9) this.byFirst.set(first, draft);
  }
  best(): Draft[] {
    return [...this.byFirst.values()].sort((a, b) => b.value - a.value);
  }
}

/** Steps 1 and 2 of the file's comment. */
function build(s: Search, found: Found): void {
  const { m } = s;
  const most = Math.min(m.maxTransfers, Math.min(m.free, MAX_FREE_TRANSFERS) + m.horizon - 1 + m.maxHits);
  let drafts: Draft[] = [s.base];
  found.add(s.base);
  // With a Wildcard, a few steps more: changes to the squad it picks are steps too.
  const steps = most + (m.wildcard === null ? 0 : WILDCARD_STEPS);
  for (let step = 0; step < steps && drafts.length > 0; step++) {
    const moves: Move[] = [];
    const doubles: Draft[] = [];
    for (const draft of drafts) {
      const from = moves.length;
      movesFrom(s, draft, moves);
      doubles.push(...doublesFrom(s, draft, moves.slice(from)));
    }
    moves.sort((a, b) => b.score - a.score);
    const next = new Map<string, Draft>();
    // Every pair found counts as a plan; the best few go on beside the single transfers.
    doubles.sort((a, b) => b.value - a.value);
    for (const draft of doubles) found.add(draft);
    for (const draft of doubles.slice(0, Math.ceil(s.beam / 2))) next.set(keyOf(draft, m.horizon), draft);
    const pairs = next.size;
    for (const move of moves) {
      if (next.size >= s.beam + pairs) break;
      const draft = take(s, move);
      const key = keyOf(draft, m.horizon);
      if (next.has(key)) continue;
      next.set(key, draft);
    }
    // The best finished plan a step on, even when the beam is full of plans over budget.
    const finished = moves.find((move) => move.finished);
    if (finished) found.add(take(s, finished));
    drafts = [...next.values()];
    for (const draft of drafts) found.add(draft);
  }
}

/** The transfers a draft makes on top of the base plan: each a place, the gameweek it changes hands and until when. */
function transfersOf(s: Search, draft: Draft): { seat: number; from: number; to: number }[] {
  const { horizon, wildcard } = s.m;
  const list: { seat: number; from: number; to: number }[] = [];
  for (let seat = 0; seat < SQUAD_SIZE; seat++) {
    for (let w = 0; w < horizon; w++) {
      if (w === wildcard) continue;
      const now = draft.seats[seat * horizon + w];
      const before = w === 0 ? s.base.seats[seat * horizon] : draft.seats[seat * horizon + w - 1];
      if (now === before) continue;
      let to = w;
      while (to < horizon && to !== wildcard && draft.seats[seat * horizon + to] === now) to++;
      list.push({ seat, from: w, to });
    }
  }
  return list;
}

/** Takes each transfer out in turn and puts the best single transfer back, while that helps. */
function polish(s: Search, start: Draft, found: Found): Draft {
  const { horizon } = s.m;
  let best = start;
  for (let round = 0; round < 12; round++) {
    let improved = false;
    for (const t of transfersOf(s, best)) {
      // Without this transfer: whoever held the place before holds it on.
      const seats = Int16Array.from(best.seats);
      const before = t.from === 0 ? s.base.seats[t.seat * horizon] : seats[t.seat * horizon + t.from - 1];
      for (let w = t.from; w < t.to; w++) seats[t.seat * horizon + w] = before;
      const made = best.made.map((x, w) => (w === t.from ? x - 1 : x));
      // Taking one out can leave a later one of the same place buying the player it now already has.
      if (t.to < horizon && t.to !== s.m.wildcard && seats[t.seat * horizon + t.to] === before) made[t.to]--;
      const without = draftOf(s, seats, made);
      // Whoever takes the place back may have been bought again elsewhere since, or his club filled.
      if (without.value === -Infinity || !legalSquads(s.m, without)) continue;
      found.add(without);
      const moves: Move[] = [];
      movesFrom(s, without, moves);
      let top: Move | null = null;
      for (const move of moves) if (move.finished && (!top || move.value > top.value)) top = move;
      const candidate = top && (without.excess > 0 || top.value > without.value) ? take(s, top) : without;
      if (candidate.affordable && candidate.excess === 0 && candidate.value > best.value + 1e-6) {
        best = candidate;
        found.add(best);
        improved = true;
        break;
      }
    }
    if (!improved) break;
  }
  return best;
}

// ─── Solving ────────────────────────────────────────────────────────────────

function searchOf(input: LongInput, m: Model, options: LongOptions, rollFirst: boolean): Search {
  const { horizon, wildcard } = m;
  const most = Math.max(1, Math.min(m.maxTransfers, Math.min(m.free, MAX_FREE_TRANSFERS) + horizon - 1 + m.maxHits));
  const seats = new Int16Array(SQUAD_SIZE * horizon);
  for (let seat = 0; seat < SQUAD_SIZE; seat++) for (let w = 0; w < horizon; w++) seats[seat * horizon + w] = seat;
  const made = new Array<number>(horizon).fill(0);
  if (wildcard !== null) {
    const current = Array.from({ length: SQUAD_SIZE }, (_, seat) => seat);
    const picked = heldSquad(m, wildcard, current);
    // Whoever stays keeps his place; the others take the places left in their position.
    const staying = new Set(picked.filter((k) => k < SQUAD_SIZE));
    const incoming = picked.filter((k) => k >= SQUAD_SIZE);
    for (let seat = 0; seat < SQUAD_SIZE; seat++) {
      if (staying.has(seat)) continue;
      const at = incoming.findIndex((k) => m.line[k] === m.line[seat]);
      const [k] = incoming.splice(at, 1);
      for (let w = wildcard; w < horizon; w++) seats[seat * horizon + w] = k;
    }
  }
  const search: Search = {
    m,
    base: null as unknown as Draft,
    price: moneyPrice(m),
    byLine: Array.from({ length: LINES }, (_, line) => Array.from({ length: m.ids.length }, (_x, k) => k).filter((k) => m.line[k] === line)),
    // Only separates equal plans: the fewest transfers, then the later ones (tieCost in transfer-solver.ts).
    tie: (w) => (0.004 / most) * (1 + 0.1 * (horizon - 1 - w)),
    beam: options.beam ?? Math.max(BEAM, Math.min(MAX_BEAM, Math.floor((BEAM * BEAM_MARKET) / Math.max(1, m.ids.length - SQUAD_SIZE)))),
    relief: new Array<number>(horizon).fill(0),
    closed: (w) => (rollFirst && w === 0) || (options.holdAfterWildcard === true && wildcard !== null && w > wildcard),
  };
  search.base = draftOf(search, seats, made);
  if (m.crowded.length > 0) {
    // One sale from a full club in each gameweek, from the plan with no transfers.
    const moves: Move[] = [];
    movesFrom(search, search.base, moves);
    const relief = new Array<number>(horizon).fill(-Infinity);
    const free = transferCost(search, made);
    for (const { seat, from, k, score, made: count } of moves) {
      if (from === wildcard || !m.crowded.includes(m.club[seat]) || m.crowded.includes(m.club[k])) continue;
      relief[from] = Math.max(relief[from], score - search.base.value + transferCost(search, count) - free);
    }
    search.relief = relief;
  }
  return search;
}

const squadsOf = (m: Model, draft: Draft): number[][] =>
  Array.from({ length: m.horizon }, (_, w) => squadIn(draft, w, m.horizon).map((k) => m.ids[k]));

/**
 * A good plan over up to six gameweeks, with a Wildcard in one of them if asked: not proven best (see
 * the top of the file). The same answer shape as the exact `solvePlans`:
 *
 * - `stay`: no transfers at all, and no Wildcard.
 * - `alternatives`: the best plans found whose first gameweek differs, within a point of the best.
 * - `roll`: the best plan found that makes no transfer in the first gameweek (with a Wildcard in the
 *   first gameweek there is none: null).
 *
 * Throws on an input `longInputProblem` rejects.
 */
export function solveLongPlans(input: LongInput, alternatives = MAX_ALTERNATIVE_PLANS, options: LongOptions = {}): SolvedPlans {
  const problem = longInputProblem(input);
  if (problem) throw new Error(problem);
  const stay = planFrom({ ...input }, input.weights.map(() => input.squad));
  const m = modelOf(input);
  const plans = (rollFirst: boolean): TransferPlan[] => {
    const search = searchOf(input, m, options, rollFirst);
    const found = new Found(m.horizon);
    build(search, found);
    const top = found.best().slice(0, 3);
    for (const draft of top) polish(search, draft, found);
    return found.best().slice(0, 1 + Math.max(alternatives, 0)).map((draft) => longPlanFrom(input, squadsOf(m, draft)));
  };
  const order = (a: TransferPlan, b: TransferPlan) => b.value - a.value || a.transfers - b.transfers;
  const all = plans(false).sort(order);
  const rolls = (plan: TransferPlan) => plan.weeks[0].in.length === 0;
  const best = all[0];
  let roll: TransferPlan | null = all.find(rolls) ?? null;
  if (m.wildcard === 0) roll = null;
  else if (alternatives > 0 || !roll) {
    // The plan that rolls is the one every other is weighed against: looked for on its own, with the first gameweek closed.
    const [closed] = plans(true).sort(order);
    if (closed && rolls(closed) && (!roll || closed.value > roll.value)) roll = closed;
  }
  if (roll && rolls(best)) roll = best;
  const others = all.slice(1).filter((plan) => best.value - plan.value <= 1 && !rolls(plan)).slice(0, Math.max(0, alternatives));
  return { best, stay, alternatives: roll && roll !== best && alternatives > 0 ? [...others.slice(0, alternatives - 1), roll] : others, roll };
}
