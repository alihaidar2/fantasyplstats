// The search behind the planner's "Best plan" (transfer-solver.ts states the
// problem): every squad the plan could have in each gameweek, narrowed by a
// bound that can be proved, then looked at one by one. Nothing is sampled and
// nothing is dropped on a hunch, so the plans it returns are the best there are.
//
// 1. Put a price on everything the players share: money, places in a position,
//    places in the XI, the armband, transfers, a club's three places. At given
//    prices each player can be judged alone: his best way through the
//    gameweeks is worth his points minus what he uses at those prices. Whatever
//    the prices, the players' best ways plus the limits at those prices add up
//    to at least the value of any legal plan (Lagrangian duality). `lowestBound`
//    looks for the prices that make that upper bound lowest.
// 2. A plan's value is the bound minus its losses: what each player's way falls
//    short of his own best, plus what money, places and transfers go unused. So
//    every plan worth at least `bound − reach` has losses of at most `reach` in
//    total, and hence in each position. `linesWithin` lists all of those,
//    position by position. In practice the bound is within a point of the best
//    plan, and the lists have tens to thousands of entries.
// 3. `join` puts the four positions together, checks the rules, and works out
//    each remaining plan's real value.
// 4. If the plans asked for are all worth at least `bound − reach`, no plan that
//    was left out can beat them: done. If not, the reach is widened and steps 2
//    and 3 run again. When that would mean too many entries, the problem is
//    split in two instead (one player held in one gameweek, or not), and each
//    half, having less freedom, gets a lower bound of its own: branch and bound.
//
// All values are in hundredths of a point.

/** A player as the search sees him. Values are per gameweek and already weighted. */
export interface SearchPlayer {
  /** 0 to 3: goalkeeper, defender, midfielder, forward. */
  line: number;
  /** 0 to 19. */
  club: number;
  price: number;
  /** In the squad now. */
  own: boolean;
  /** What he adds by being in the squad, by starting on top of that, and by captaining on top of that. */
  hold: readonly number[];
  start: readonly number[];
  armband: readonly number[];
  /** Whether he may be in the squad, out of it, and be bought, in each gameweek. */
  mayHold: readonly boolean[];
  mayLack: readonly boolean[];
  mayBuy: readonly boolean[];
}

export interface SearchProblem {
  horizon: number;
  players: readonly SearchPlayer[];
  /** What the squad may cost, tenths of £1m. */
  money: number;
  /** Players of each line in a squad. */
  squad: readonly number[];
  /** The legal formations: starters by line. */
  formations: readonly (readonly number[])[];
  perClub: number;
  /** For these clubs the limit starts only in gameweek `from`, and the caller lets nobody be bought from them before it. Left out: it always holds. */
  overLimit?: readonly { club: number; from: number }[];
  /** Every allowed number of transfers by gameweek, with what it costs. */
  transfers: readonly { made: readonly number[]; cost: number }[];
}

export interface FoundPlan {
  value: number;
  /** For each gameweek, the players (indexes into `players`) in the squad. */
  squads: number[][];
}

/** Whether a club's limit holds in a gameweek. */
const limited = ({ overLimit }: SearchProblem, club: number, w: number) => !overLimit?.some((c) => c.club === club && w < c.from);

/** The most entries a position's list may keep, the most it may go through, and the most plans looked at in one go, before the problem is split instead. They change how long a search takes and never its answer. */
export interface SearchLimits {
  lines: number;
  seen: number;
  looks: number;
}
export const SEARCH_LIMITS: SearchLimits = { lines: 100_000, seen: 5_000_000, looks: 40_000_000 };
/** The number of transfers is split on first, while the prices are at least this unsure of it. */
const MOVES_DOUBT = 0.05;
/** How far under the bound to look first, and how many times further each time that isn't enough. */
const FIRST_REACH = 10;
const WIDEN = 1.3;
/** A plan further than this below the best isn't looked for: a point. */
const FAR = 100;
/** Slack for the arithmetic. */
const SLACK = 1e-4;

// ─── 1. Prices ──────────────────────────────────────────────────────────────

/** Where each price is in the list: one block a gameweek. */
interface Rows {
  size: number;
  /** Prices from here on in a block (money, then clubs) can't be below 0: those limits needn't be reached. */
  block: number;
  place: (w: number, line: number) => number;
  start: (w: number, line: number) => number;
  armband: (w: number) => number;
  buy: (w: number) => number;
  money: (w: number) => number;
  club: (w: number, club: number) => number;
}
/** The heats `lowestBound` goes through, in hundredths of a point. */
const COLD_HEAT = 200;
const WARM_HEAT = 5;
const LAST_HEAT = 0.01;
const COOLING = 0.3;

const LINES = 4;
const CLUBS = 20;
const FREE_ROWS = 2 * LINES + 2;

function rowsOf(horizon: number): Rows {
  const block = FREE_ROWS + 1 + CLUBS;
  return {
    size: horizon * block,
    block,
    place: (w, line) => w * block + line,
    start: (w, line) => w * block + LINES + line,
    armband: (w) => w * block + 2 * LINES,
    buy: (w) => w * block + 2 * LINES + 1,
    money: (w) => w * block + FREE_ROWS,
    club: (w, club) => w * block + FREE_ROWS + 1 + club,
  };
}

/** The ways a player can go through the gameweeks: bit w says he is in the squad for gameweek w. */
function waysOf(p: SearchPlayer, horizon: number): number[] {
  const ways: number[] = [];
  for (let way = 0; way < 1 << horizon; way++) {
    let legal = true;
    for (let w = 0; w < horizon && legal; w++) {
      const has = (way >> w) & 1;
      const had = w === 0 ? (p.own ? 1 : 0) : (way >> (w - 1)) & 1;
      legal = has ? p.mayHold[w] && (had === 1 || p.mayBuy[w]) : p.mayLack[w];
    }
    if (legal) ways.push(way);
  }
  return ways;
}

const buysIn = (p: SearchPlayer, way: number, w: number) => ((way >> w) & 1) === 1 && (w === 0 ? !p.own : ((way >> (w - 1)) & 1) === 0);

/** Solves H x = g for a symmetric positive definite H (row by row, destroyed). False if it isn't one. */
function cholesky(h: Float64Array, g: Float64Array, n: number): boolean {
  for (let j = 0; j < n; j++) {
    for (let i = j; i < n; i++) {
      let sum = h[i * n + j];
      for (let k = 0; k < j; k++) sum -= h[i * n + k] * h[j * n + k];
      if (i === j) {
        if (!(sum > 0)) return false;
        h[j * n + j] = Math.sqrt(sum);
      } else h[i * n + j] = sum / h[j * n + j];
    }
  }
  for (let i = 0; i < n; i++) {
    let sum = g[i];
    for (let k = 0; k < i; k++) sum -= h[i * n + k] * g[k];
    g[i] = sum / h[i * n + i];
  }
  for (let i = n - 1; i >= 0; i--) {
    let sum = g[i];
    for (let k = i + 1; k < n; k++) sum -= h[k * n + i] * g[k];
    g[i] = sum / h[i * n + i];
  }
  return true;
}

/**
 * Prices that make the bound low. The bound is convex in the prices but has corners (each "best of" is
 * a maximum), so every maximum is replaced by a smooth one that is `heat` wide, the prices that can't
 * be negative are kept off 0 by a barrier of the same size, and Newton's method follows the minimum
 * while the heat goes to 0. The prices only decide how much the search can leave out: any others would
 * give the same plans, more slowly. `from` is where to start: prices found for a problem like it.
 *
 * Also returned: how much each player is held in each gameweek at those prices, and how much each
 * number of transfers is made, between 0 and 1.
 */
function lowestBound(problem: SearchProblem, ways: readonly number[][], from: Float64Array | null): { prices: Float64Array; held: Float64Array; moves: number[] } {
  const { horizon, players, transfers, formations } = problem;
  const rows = rowsOf(horizon);
  const n = rows.size;
  const isLimit = (r: number) => r % rows.block >= FREE_ROWS;
  // A club that can't have too many players needs no price.
  const members = new Int32Array(CLUBS);
  for (const p of players) members[p.club]++;
  const fixed = (r: number) => {
    const club = (r % rows.block) - FREE_ROWS - 1;
    return club >= 0 && (members[club] <= problem.perClub || !limited(problem, club, Math.floor(r / rows.block)));
  };

  let prices = new Float64Array(n);
  const start = from ? WARM_HEAT : COLD_HEAT;
  for (let r = 0; r < n; r++) {
    if (from && !fixed(r)) prices[r] = from[r];
    // Off the edge, by about what this much heat would put it.
    if (isLimit(r) && !fixed(r)) prices[r] = Math.max(prices[r], from ? 0.1 : 1);
  }
  const held = new Float64Array(players.length * horizon);
  let moves: number[] = [];
  const limit = new Float64Array(n);
  for (let w = 0; w < horizon; w++) {
    for (let l = 0; l < LINES; l++) limit[rows.place(w, l)] = problem.squad[l];
    limit[rows.armband(w)] = 1;
    limit[rows.money(w)] = problem.money;
    for (let c = 0; c < CLUBS; c++) limit[rows.club(w, c)] = problem.perClub;
  }

  // The smooth bound at `at`; with `grad` and `hess`, its slope and curvature too.
  const ATOMS = 4 * horizon; // hold, start, armband, buy in each gameweek
  // What each uses up: being in the squad a place, the price and a club's place; the others one row each.
  const uses = players.map((p) =>
    Array.from({ length: ATOMS }, (_, a): readonly (readonly [number, number])[] => {
      const w = a >> 2;
      const kind = a & 3;
      if (kind === 0) return [[rows.place(w, p.line), 1], [rows.money(w), p.price], [rows.club(w, p.club), 1]];
      return [[kind === 1 ? rows.start(w, p.line) : kind === 2 ? rows.armband(w) : rows.buy(w), 1]];
    }),
  );
  const mean = new Float64Array(ATOMS);
  const given = new Float64Array(ATOMS);
  const second = new Float64Array(ATOMS * ATOMS);
  const spread = new Float64Array(horizon * 2);
  const smooth = (at: Float64Array, heat: number, grad: Float64Array | null, hess: Float64Array | null): number => {
    let total = 0;
    for (let r = 0; r < n; r++) {
      if (fixed(r)) continue;
      total += at[r] * limit[r];
      if (grad) grad[r] += limit[r];
      if (isLimit(r)) {
        if (!(at[r] > 0)) return Infinity;
        total -= heat * Math.log(at[r]);
        if (grad) grad[r] -= heat / at[r];
        if (hess) hess[r * n + r] += heat / (at[r] * at[r]);
      }
    }
    // A choice of one from a list, each a sum of prices: a formation, or how many transfers when.
    const choose = (options: readonly { uses: readonly number[]; cost: number }[], index: readonly number[]) => {
      let top = -Infinity;
      const values = options.map((o) => {
        let v = -o.cost;
        for (let i = 0; i < index.length; i++) v += at[index[i]] * o.uses[i];
        if (v > top) top = v;
        return v;
      });
      let mass = 0;
      const p = values.map((v) => {
        const e = Math.exp((v - top) / heat);
        mass += e;
        return e;
      });
      total += top + heat * Math.log(mass);
      if (!grad || !hess) return;
      // The transfers are chosen last, so this ends up theirs.
      moves = p.map((x) => x / mass);
      const m = index.map((_, i) => options.reduce((sum, o, k) => sum + (p[k] / mass) * o.uses[i], 0));
      index.forEach((r, i) => {
        grad[r] += m[i];
        index.forEach((q, j) => {
          hess[r * n + q] += (options.reduce((sum, o, k) => sum + (p[k] / mass) * o.uses[i] * o.uses[j], 0) - m[i] * m[j]) / heat;
        });
      });
    };
    for (let w = 0; w < horizon; w++) {
      choose(formations.map((uses) => ({ uses, cost: 0 })), [0, 1, 2, 3].map((l) => rows.start(w, l)));
    }
    choose(transfers.map((t) => ({ uses: t.made, cost: t.cost })), Array.from({ length: horizon }, (_, w) => rows.buy(w)));

    const hold = new Float64Array(horizon);
    const plays = new Float64Array(horizon);
    const leads = new Float64Array(horizon);
    const lift = new Float64Array(horizon);
    const value = new Float64Array(1 << horizon);
    for (let k = 0; k < players.length; k++) {
      const p = players[k];
      for (let w = 0; w < horizon; w++) {
        hold[w] = p.hold[w] - at[rows.place(w, p.line)] - p.price * at[rows.money(w)] - at[rows.club(w, p.club)];
        const s = p.start[w] - at[rows.start(w, p.line)];
        const c = s + p.armband[w] - at[rows.armband(w)];
        const top = Math.max(0, s, c);
        const e0 = Math.exp(-top / heat);
        const e1 = Math.exp((s - top) / heat);
        const e2 = Math.exp((c - top) / heat);
        const mass = e0 + e1 + e2;
        lift[w] = top + heat * Math.log(mass);
        plays[w] = (e1 + e2) / mass;
        leads[w] = e2 / mass;
      }
      let top = -Infinity;
      for (let i = 0; i < ways[k].length; i++) {
        const way = ways[k][i];
        let v = 0;
        for (let w = 0; w < horizon; w++) {
          if ((way >> w) & 1) v += hold[w] + lift[w];
          if (buysIn(p, way, w)) v -= at[rows.buy(w)];
        }
        value[i] = v;
        if (v > top) top = v;
      }
      let mass = 0;
      for (let i = 0; i < ways[k].length; i++) mass += value[i] = Math.exp((value[i] - top) / heat);
      total += top + heat * Math.log(mass);
      if (!grad || !hess) continue;

      mean.fill(0);
      second.fill(0);
      spread.fill(0);
      for (let i = 0; i < ways[k].length; i++) {
        const share = value[i] / mass;
        if (share < 1e-12) continue;
        given.fill(0);
        for (let w = 0; w < horizon; w++) {
          if ((ways[k][i] >> w) & 1) {
            given[4 * w] = 1;
            given[4 * w + 1] = plays[w];
            given[4 * w + 2] = leads[w];
            spread[2 * w] += share;
          }
          if (buysIn(p, ways[k][i], w)) given[4 * w + 3] = 1;
        }
        for (let a = 0; a < ATOMS; a++) {
          if (given[a] === 0) continue;
          mean[a] += share * given[a];
          for (let b = 0; b < ATOMS; b++) second[a * ATOMS + b] += share * given[a] * given[b];
        }
      }
      for (let w = 0; w < horizon; w++) {
        held[k * horizon + w] = mean[4 * w];
        // Whether he starts, or leads, varies on its own once he is in the squad.
        const s = 4 * w + 1;
        const c = s + 1;
        second[s * ATOMS + s] += spread[2 * w] * plays[w] * (1 - plays[w]);
        second[c * ATOMS + c] += spread[2 * w] * leads[w] * (1 - leads[w]);
        second[s * ATOMS + c] += spread[2 * w] * leads[w] * (1 - plays[w]);
        second[c * ATOMS + s] += spread[2 * w] * leads[w] * (1 - plays[w]);
      }
      const rowsUsed = uses[k];
      for (let a = 0; a < ATOMS; a++) {
        if (mean[a] < 1e-12) continue;
        for (const [r, x] of rowsUsed[a]) grad[r] -= mean[a] * x;
        for (let b = 0; b < ATOMS; b++) {
          const cov = second[a * ATOMS + b] - mean[a] * mean[b];
          if (Math.abs(cov) < 1e-14) continue;
          for (const [r, x] of rowsUsed[a]) for (const [q, y] of rowsUsed[b]) hess[r * n + q] += (cov * x * y) / heat;
        }
      }
    }
    return total;
  };

  const grad = new Float64Array(n);
  const hess = new Float64Array(n * n);
  for (let heat = start; heat > LAST_HEAT; heat *= COOLING) {
    for (let step = 0; step < 12; step++) {
      grad.fill(0);
      hess.fill(0);
      const now = smooth(prices, heat, grad, hess);
      for (let r = 0; r < n; r++) {
        if (fixed(r)) {
          grad[r] = 0;
          for (let q = 0; q < n; q++) hess[r * n + q] = hess[q * n + r] = 0;
          hess[r * n + r] = 1;
        } else hess[r * n + r] += 1e-6;
      }
      const move = grad.slice();
      if (!cholesky(hess, move, n)) break;
      let slope = 0;
      let size = 1;
      for (let r = 0; r < n; r++) {
        slope += grad[r] * move[r];
        // Prices that must stay above 0 go at most most of the way there.
        if (isLimit(r) && move[r] > 0) size = Math.min(size, (0.95 * prices[r]) / move[r]);
      }
      if (slope < heat * 0.5) break;
      let next = prices;
      for (; size > 1e-6; size /= 2) {
        next = prices.map((x, r) => x - size * move[r]);
        if (smooth(next, heat, null, null) <= now - 1e-4 * size * slope) break;
      }
      if (size <= 1e-6) break;
      prices = next;
    }
  }
  return { prices, held, moves };
}

// ─── 2. Each position on its own ────────────────────────────────────────────

/** One position's players through the gameweeks: who is held when, what it costs and what it is worth. */
interface Line {
  loss: number;
  /** For each player held at some point: his index and his way. */
  picks: number[];
  /** How many it buys in each gameweek, as one number (see `Counts`). */
  code: number;
  cost: number[];
  /** Players from each club in each gameweek, three bits a club, ten clubs a number: two numbers a gameweek. */
  clubs: number[];
  /** Worked out the first time a plan is made with it (`strengthOf`): most never are. */
  strength: Strength | null;
}

interface Strength {
  /** `value[w * 6 + s]`: what the line is worth in gameweek w with its best s starters (−Infinity if it hasn't s). */
  value: number[];
  /** The most the armband adds in each gameweek. */
  armband: number[];
  /** Its players in the first gameweek. */
  first: string;
}

function strengthOf(line: Line, { players, horizon }: SearchProblem): Strength {
  if (line.strength) return line.strength;
  const { picks } = line;
  const value = new Array<number>(horizon * 6).fill(-Infinity);
  const armband = new Array<number>(horizon).fill(0);
  let first = "";
  for (let w = 0; w < horizon; w++) {
    let held = 0;
    const starts: number[] = [];
    for (let i = 0; i < picks.length; i += 2) {
      if (!((picks[i + 1] >> w) & 1)) continue;
      const p = players[picks[i]];
      if (w === 0) first += `${picks[i]},`;
      held += p.hold[w];
      starts.push(p.start[w]);
      armband[w] = Math.max(armband[w], p.armband[w]);
    }
    starts.sort((a, b) => b - a);
    value[w * 6] = held;
    for (let s = 0; s < starts.length; s++) value[w * 6 + s + 1] = value[w * 6 + s] + starts[s];
  }
  return (line.strength = { value, armband, first });
}

/** A club with four or more: its third bit is set. Three plus three still fits. */
const OVER = 0b100100100100100100100100100100;

interface Priced {
  bound: number;
  /** For each player, what each of his ways falls short of his best one. */
  loss: number[][];
  prices: Float64Array;
  rows: Rows;
  /** For each code, what that many transfers fall short of the most any allowed number is worth: Infinity when it isn't allowed. */
  transferLoss: Float64Array;
}

/**
 * How many players are bought in each gameweek, written as one number: a digit a gameweek, in a base
 * that holds the most transfers of a plan. Codes add up as the counts do, as long as the counts come to
 * no more than that most in all: `sumOf` checks it, because beyond it a digit would carry over.
 */
interface Counts {
  base: number;
  most: number;
  size: number;
  /** Every code with at most `most` transfers in all. */
  codes: number[];
  /** Transfers in all, by code. */
  total: Uint8Array;
}

function countsOf(transfers: SearchProblem["transfers"], horizon: number): Counts {
  const most = Math.max(...transfers.map((t) => t.made.reduce((a, b) => a + b, 0)));
  const base = most + 1;
  const size = base ** horizon;
  const codes: number[] = [];
  const total = new Uint8Array(size);
  for (let code = 0; code < size; code++) {
    let sum = 0;
    for (let rest = code; rest > 0; rest = Math.floor(rest / base)) sum += rest % base;
    total[code] = sum;
    if (sum <= most) codes.push(code);
  }
  return { base, most, size, codes, total };
}

/** The code of two sets of transfers together; −1 when that is more than any plan makes. */
const sumOf = (a: number, b: number, { total, most }: Counts) => (total[a] + total[b] > most ? -1 : a + b);

const codeOf = (made: readonly number[], base: number) => made.reduceRight((code, n) => code * base + n, 0);

function judge(problem: SearchProblem, ways: readonly number[][], found: Float64Array, counts: Counts): Priced {
  const { horizon, players, formations, transfers } = problem;
  const rows = rowsOf(horizon);
  // Whatever the search for prices came to, a limit's price is never below 0: that is all the bound needs.
  const prices = found.map((x, r) => (!Number.isFinite(x) ? 0 : r % rows.block >= FREE_ROWS ? Math.max(0, x) : x));
  let bound = 0;
  for (let w = 0; w < horizon; w++) {
    for (let l = 0; l < LINES; l++) bound += prices[rows.place(w, l)] * problem.squad[l];
    bound += prices[rows.armband(w)] + prices[rows.money(w)] * problem.money;
    for (let c = 0; c < CLUBS; c++) bound += prices[rows.club(w, c)] * problem.perClub;
    bound += Math.max(...formations.map((f) => f.reduce((sum, s, l) => sum + s * prices[rows.start(w, l)], 0)));
  }
  const worth = (t: SearchProblem["transfers"][number]) => t.made.reduce((sum, m, w) => sum + m * prices[rows.buy(w)], -t.cost);
  const topTransfers = Math.max(...transfers.map(worth));
  bound += topTransfers;
  const transferLoss = new Float64Array(counts.size).fill(Infinity);
  for (const t of transfers) transferLoss[codeOf(t.made, counts.base)] = topTransfers - worth(t);
  const loss = players.map((p, k) => {
    const values = ways[k].map((way) => {
      let v = 0;
      for (let w = 0; w < horizon; w++) {
        if ((way >> w) & 1) {
          const starts = p.start[w] - prices[rows.start(w, p.line)];
          const leads = p.armband[w] - prices[rows.armband(w)];
          v += p.hold[w] - prices[rows.place(w, p.line)] - p.price * prices[rows.money(w)] - prices[rows.club(w, p.club)];
          v += Math.max(0, starts + Math.max(0, leads));
        }
        if (buysIn(p, way, w)) v -= prices[rows.buy(w)];
      }
      return v;
    });
    const top = Math.max(...values);
    bound += top;
    return values.map((v) => top - v);
  });
  return { bound, loss, prices, rows, transferLoss };
}

/**
 * For each position and each code: the least the other three positions and the transfers' own loss can
 * come to beside it. `least` is what each position is known to lose at least, by code. This is where the
 * positions have to agree before they are put together: one that uses two transfers leaves the others
 * what is left, and that has a price.
 */
function restOf(least: readonly Float64Array[], transferLoss: Float64Array, counts: Counts): Float64Array[] {
  const { size, codes } = counts;
  // The least of a pair for each code they add up to.
  const pair = (a: Float64Array, b: Float64Array) => {
    const sum = new Float64Array(size).fill(Infinity);
    for (const x of codes) {
      for (const y of codes) {
        const both = sumOf(x, y, counts);
        if (both >= 0 && a[x] + b[y] < sum[both]) sum[both] = a[x] + b[y];
      }
    }
    return sum;
  };
  const beside = (others: Float64Array) => {
    const rest = new Float64Array(size).fill(Infinity);
    for (const x of codes) {
      for (const y of codes) {
        const both = sumOf(x, y, counts);
        if (both >= 0) rest[x] = Math.min(rest[x], others[y] + transferLoss[both]);
      }
    }
    return rest;
  };
  const [front, back] = [pair(least[0], least[1]), pair(least[2], least[3])];
  return [
    beside(pair(least[1], back)),
    beside(pair(least[0], back)),
    beside(pair(front, least[3])),
    beside(pair(front, least[2])),
  ];
}

/**
 * Every way to fill one position in all the gameweeks with losses of at most `reach`, least loss first (worked out
 * when asked for: the other positions' lists may turn out too long, and then this one isn't used);
 * null if there are more than `limits` allow. `rest` is what the others lose at least beside it.
 */
function linesWithin(
  problem: SearchProblem,
  ways: readonly number[][],
  priced: Priced,
  line: number,
  reach: number,
  rest: Float64Array,
  { base: digit, most, size, codes, total }: Counts,
  limits: SearchLimits,
): (() => Line[]) | null {
  const { horizon, players, squad, perClub } = problem;
  const places = squad[line];
  // For each player and each count of places filled so far (one digit a gameweek), the least loss that
  // still fills every place: a start that can't finish within reach is never followed.
  const base = places + 1;
  const states = base ** horizon;
  const step = (way: number) => {
    let add = 0;
    for (let w = horizon - 1; w >= 0; w--) add = add * base + ((way >> w) & 1);
    return add;
  };
  const members = players.flatMap((p, k) => {
    if (p.line !== line) return [];
    const options = ways[k].flatMap((way, i) => {
      if (priced.loss[k][i] > reach) return [];
      const buys = Array.from({ length: horizon }, (_, w) => (buysIn(p, way, w) ? 1 : 0));
      // Where his club is counted for this way: the gameweeks he is held in and its limit holds.
      const counted = Array.from({ length: horizon }, (_, w) => w).filter((w) => (way >> w) & 1 && limited(problem, p.club, w)).map((w) => 2 * w + (p.club < 10 ? 0 : 1));
      return [{ way, loss: priced.loss[k][i], step: step(way), code: codeOf(buys, digit), counted }];
    });
    return [{ k, options: options.sort((a, b) => a.loss - b.loss), shift: 3 * (p.club % 10) }];
  });

  const fits = (state: number, way: number) => {
    for (let w = 0, rest = state; w < horizon; w++, rest = Math.floor(rest / base)) if ((way >> w) & 1 && rest % base >= places) return false;
    return true;
  };
  // `fits` for every state and way, looked up: it is asked more often than anything else here.
  const room = new Uint8Array(states << horizon);
  for (let state = 0; state < states; state++) for (let way = 0; way < 1 << horizon; way++) room[(state << horizon) + way] = fits(state, way) ? 1 : 0;
  const toFinish: Float64Array[] = Array.from({ length: members.length + 1 }, () => new Float64Array(states).fill(Infinity));
  toFinish[members.length][states - 1] = 0;
  for (let m = members.length - 1; m >= 0; m--) {
    for (let state = 0; state < states; state++) {
      let least = Infinity;
      for (const o of members[m].options) {
        if (o.loss >= least || room[(state << horizon) + o.way] === 0) continue;
        least = Math.min(least, o.loss + toFinish[m + 1][state + o.step]);
      }
      toFinish[m][state] = least;
    }
  }

  // The least the others can lose beside this position once it has bought this many, and maybe more.
  const restFrom = Float64Array.from(rest);
  for (const code of [...codes].reverse()) {
    if (total[code] === most) continue;
    for (let unit = 1; unit < size; unit *= digit) restFrom[code] = Math.min(restFrom[code], restFrom[code + unit]);
  }

  // What is found, end to end in plain memory: most of a hard search goes into lists that turn out too long,
  // and an object for each entry cost more than finding it.
  const width = 2 * places * horizon;
  const block = 2 * horizon;
  let held = 0;
  let losses = new Float64Array(256);
  let lineCodes = new Int32Array(256);
  let allPicks = new Int32Array(256 * width);
  let picked = new Int32Array(256);
  let allClubs = new Int32Array(256 * block);
  const grow = () => {
    const more = <T extends Float64Array | Int32Array>(old: T): T => {
      const next = new (old.constructor as new (length: number) => T)(2 * old.length);
      next.set(old);
      return next;
    };
    [losses, lineCodes, allPicks, picked, allClubs] = [more(losses), more(lineCodes), more(allPicks), more(picked), more(allClubs)];
  };
  let seen = 0;
  const full = () => held > limits.lines || seen > limits.seen;
  const picks: number[] = [];
  const clubs = new Array<number>(horizon * 2).fill(0);
  const finish = (loss: number, code: number) => {
    if (loss + rest[code] > reach) return;
    if (held === losses.length) grow();
    losses[held] = loss;
    lineCodes[held] = code;
    for (let i = 0; i < picks.length; i++) allPicks[held * width + i] = picks[i];
    picked[held] = picks.length;
    for (let i = 0; i < block; i++) allClubs[held * block + i] = clubs[i];
    held++;
  };
  const complete = (at: number): Line => {
    const picks = Array.from(allPicks.subarray(at * width, at * width + picked[at]));
    const cost = new Array<number>(horizon).fill(0);
    for (let i = 0; i < picks.length; i += 2) {
      for (let w = 0; w < horizon; w++) if ((picks[i + 1] >> w) & 1) cost[w] += players[picks[i]].price;
    }
    return { loss: losses[at], picks, code: lineCodes[at], cost, clubs: Array.from(allClubs.subarray(at * block, (at + 1) * block)), strength: null };
  };
  const visit = (m: number, state: number, loss: number, code: number) => {
    if (full() || loss + toFinish[m][state] + restFrom[code] > reach) return;
    seen++;
    if (m === members.length) {
      finish(loss, code);
      return;
    }
    const { k, options, shift } = members[m];
    const one = 1 << shift;
    const after = toFinish[m + 1];
    for (const o of options) {
      if (loss + o.loss > reach) break;
      if (room[(state << horizon) + o.way] === 0 || total[code] + total[o.code] > most) continue;
      // The next step would turn back at once: most do.
      if (loss + o.loss + after[state + o.step] + restFrom[code + o.code] > reach) continue;
      if (o.way === 0) {
        visit(m + 1, state, loss + o.loss, code);
        continue;
      }
      let crowded = false;
      for (const at of o.counted) {
        clubs[at] += one;
        if (((clubs[at] >> shift) & 7) > perClub) crowded = true;
      }
      if (!crowded) {
        picks.push(k, o.way);
        visit(m + 1, state + o.step, loss + o.loss, code + o.code);
        picks.length -= 2;
      }
      for (const at of o.counted) clubs[at] -= one;
    }
  };
  visit(0, 0, 0, 0);
  if (full()) return null;
  const order = Array.from({ length: held }, (_, at) => at).sort((a, b) => losses[a] - losses[b]);
  return () => order.map(complete);
}

// ─── 3. Putting the positions together ──────────────────────────────────────

interface Joined {
  value: number;
  /** Names the first gameweek's squad. */
  first: string;
  lines: [Line, Line, Line, Line];
}

/**
 * What a plan has to be worth to matter, given the plans in hand and the values of some that are known
 * to be possible, each with a different first squad (`sure`, best first).
 */
const floorOf = (best: readonly Joined[], count: number, sure: readonly number[]) => {
  const top = Math.max(sure[0], best.length > 0 ? best[0].value : -Infinity);
  const last = Math.max(sure[count - 1] ?? -Infinity, best.length === count ? best[count - 1].value : -Infinity);
  return count === 1 ? top : Math.max(top - FAR, last);
};

/** Lists apart by code, each least loss first. */
function byCode<T extends { code: number; loss: number }>(list: readonly T[]): { code: number; loss: number; items: T[] }[] {
  const groups = new Map<number, T[]>();
  for (const item of list) {
    const group = groups.get(item.code);
    if (group) group.push(item);
    else groups.set(item.code, [item]);
  }
  return [...groups].map(([code, items]) => ({ code, loss: items[0].loss, items })).sort((a, b) => a.loss - b.loss);
}

/**
 * Looks at every plan the lists make within reach, and keeps the best in `best`: at most `count`, each
 * with a different first squad, best first. False if it stopped because there were too many.
 */
function join(
  problem: SearchProblem,
  priced: Priced,
  lists: readonly Line[][],
  reach: number,
  count: number,
  best: Joined[],
  sure: readonly number[],
  counts: Counts,
  limits: SearchLimits,
): boolean {
  const { horizon, money, formations } = problem;
  const { prices, rows, bound, transferLoss } = priced;
  const [keepers, defenders, midfielders, forwards] = lists;
  const moneyPrice = Array.from({ length: horizon }, (_, w) => prices[rows.money(w)]);
  const transferCost = new Float64Array(counts.size);
  for (const t of problem.transfers) transferCost[codeOf(t.made, counts.base)] = t.cost;

  // The two short lists first, as one.
  const ends: { loss: number; k: Line; f: Line; code: number; cost: number[]; clubs: number[] }[] = [];
  for (const k of keepers) {
    for (const f of forwards) {
      if (k.loss + f.loss > reach) break;
      const clubs = k.clubs.map((c, i) => c + f.clubs[i]);
      const code = sumOf(k.code, f.code, counts);
      if (code < 0 || clubs.some((c) => c & OVER)) continue;
      ends.push({ loss: k.loss + f.loss, k, f, code, cost: k.cost.map((c, w) => c + f.cost[w]), clubs });
      if (ends.length > 4 * limits.lines) return false;
    }
  }
  ends.sort((a, b) => a.loss - b.loss);

  /** Losses beyond this can't make the list any more: it tightens as good plans are found. */
  const roomLeft = () => Math.min(reach, bound - floorOf(best, count, sure) + SLACK);
  let room = roomLeft();
  let looks = 0;
  const clubs = new Int32Array(2 * horizon);
  const left = new Int32Array(horizon);

  const consider = (m: Line, d: Line, e: (typeof ends)[number], cost: number) => {
    let value = -cost;
    const [ks, ds, ms, fs] = [strengthOf(e.k, problem), strengthOf(d, problem), strengthOf(m, problem), strengthOf(e.f, problem)];
    for (let w = 0; w < horizon; w++) {
      let xi = -Infinity;
      for (const f of formations) {
        const v = ks.value[w * 6 + f[0]] + ds.value[w * 6 + f[1]] + ms.value[w * 6 + f[2]] + fs.value[w * 6 + f[3]];
        if (v > xi) xi = v;
      }
      value += xi + Math.max(ks.armband[w], ds.armband[w], ms.armband[w], fs.armband[w]);
    }
    if (best.length === count && value <= best[count - 1].value) return;
    const first = `${ks.first}.${ds.first}.${ms.first}.${fs.first}`;
    const same = best.findIndex((b) => b.first === first);
    if (same >= 0) {
      if (best[same].value >= value) return;
      best.splice(same, 1);
    } else if (best.length === count) best.pop();
    const after = best.findIndex((b) => b.value < value);
    best.splice(after < 0 ? best.length : after, 0, { value, first, lines: [e.k, d, m, e.f] });
    room = roomLeft();
  };

  const endGroups = byCode(ends);
  const defenderGroups = byCode(defenders);
  for (const ms of byCode(midfielders)) {
    for (const ds of defenderGroups) {
      if (ms.loss + ds.loss > room) break;
      const middle = sumOf(ms.code, ds.code, counts);
      if (middle < 0) continue;
      // The ends whose transfers go with these two's.
      const fitting = endGroups.flatMap((g) => {
        const code = sumOf(middle, g.code, counts);
        const least = code < 0 ? Infinity : transferLoss[code] + g.loss;
        return ms.loss + ds.loss + least <= room ? [{ items: g.items, apart: transferLoss[code], least, cost: transferCost[code] }] : [];
      });
      if (fitting.length === 0) continue;
      const least = Math.min(...fitting.map((g) => g.least));
      for (const m of ms.items) {
        if (m.loss + ds.loss + least > room) break;
        for (const d of ds.items) {
          if (m.loss + d.loss + least > room) break;
          let legal = true;
          let unspent = 0;
          for (let w = 0; w < horizon; w++) {
            clubs[2 * w] = m.clubs[2 * w] + d.clubs[2 * w];
            clubs[2 * w + 1] = m.clubs[2 * w + 1] + d.clubs[2 * w + 1];
            left[w] = money - m.cost[w] - d.cost[w];
            unspent += left[w] * moneyPrice[w];
            if ((clubs[2 * w] | clubs[2 * w + 1]) & OVER || left[w] < 0) legal = false;
          }
          if (!legal) continue;
          if (looks > limits.looks) return false;
          for (const g of fitting) {
            next: for (const e of g.items) {
              let loss = m.loss + d.loss + e.loss + g.apart;
              if (loss > room) break;
              looks++;
              loss += unspent;
              for (let w = 0; w < horizon; w++) {
                if (e.cost[w] > left[w]) continue next;
                loss -= e.cost[w] * moneyPrice[w];
              }
              if (loss > room) continue;
              for (let i = 0; i < 2 * horizon; i++) if ((clubs[i] + e.clubs[i]) & OVER) continue next;
              consider(m, d, e, g.cost);
            }
          }
        }
      }
    }
  }
  return true;
}

// ─── Good plans, quickly ────────────────────────────────────────────────────

/** How many unfinished plans `goodPlans` carries on with after each transfer. */
const CARRIED = 12;

/**
 * The values of up to `count` good plans with different first squads, best first: a guess at the answer,
 * built up a transfer at a time from the squad now. They are real plans, so nothing worth less than the
 * last of them can be in the answer. Without them a hard search spends most of its time on plans that
 * turn out not to matter.
 */
function goodPlans(problem: SearchProblem, ways: readonly number[][], prices: Float64Array, count: number): number[] {
  const { horizon, players, money, formations, perClub, transfers } = problem;
  const rows = rowsOf(horizon);
  const costs = new Map(transfers.map((t) => [t.made.join(), t.cost]));
  const legal = ways.map((list) => new Set(list));
  const known = new Map<string, number>();

  /** What a squad adds in a gameweek: its best line-up. */
  const worth = (squad: readonly number[], w: number) => {
    let sum = 0;
    let armband = 0;
    const starts: number[][] = [[], [], [], []];
    for (const k of squad) {
      const p = players[k];
      sum += p.hold[w];
      armband = Math.max(armband, p.armband[w]);
      starts[p.line].push(p.start[w]);
    }
    for (const line of starts) line.sort((a, b) => b - a);
    let best = -Infinity;
    for (const f of formations) {
      let xi = 0;
      for (let l = 0; l < LINES; l++) for (let i = 0; i < f[l]; i++) xi += starts[l][i];
      best = Math.max(best, xi);
    }
    return sum + best + armband;
  };

  /** `seats[s * horizon + w]` is who holds place s in gameweek w. */
  interface Draft {
    seats: number[];
    made: number[];
    worth: number[];
    score: number;
  }
  const own = players.flatMap((p, k) => (p.own ? [k] : []));
  const start = own.flatMap((k) => new Array<number>(horizon).fill(k));
  const squadIn = (seats: readonly number[], w: number) => own.map((_, s) => seats[s * horizon + w]);
  let drafts: Draft[] = [
    { seats: start, made: new Array<number>(horizon).fill(0), worth: Array.from({ length: horizon }, (_, w) => worth(own, w)), score: 0 },
  ];
  const most = Math.max(...transfers.map((t) => t.made.reduce((a, b) => a + b, 0)));
  // Clubs the squad has too many from already: a plan counts only once they are back to the limit wherever it holds.
  const members = new Map<number, number>();
  for (const k of own) members.set(players[k].club, (members.get(players[k].club) ?? 0) + 1);
  const crowded = [...members].filter(([, n]) => n > perClub).map(([club]) => club);
  const relieved = (squads: readonly (readonly number[])[]) =>
    crowded.every((club) => squads.every((squad, w) => !limited(problem, club, w) || squad.filter((k) => players[k].club === club).length <= perClub));

  for (let made = 0; made < most; made++) {
    const next = new Map<string, Draft>();
    for (const draft of drafts) {
      const squads = Array.from({ length: horizon }, (_, w) => squadIn(draft.seats, w));
      const wayOf = (k: number, squadsNow: readonly number[][]) => squadsNow.reduce((way, squad, w) => way | (squad.includes(k) ? 1 << w : 0), 0);
      for (let s = 0; s < own.length; s++) {
        for (let from = 0; from < horizon; from++) {
          const out = draft.seats[s * horizon + from];
          // One transfer is one place changing hands, so the seller has to have held it before.
          if (out !== (from === 0 ? own[s] : draft.seats[s * horizon + from - 1])) continue;
          const counts = draft.made.map((n, w) => (w === from ? n + 1 : n));
          const cost = costs.get(counts.join());
          if (cost === undefined) continue;
          let to = from;
          while (to < horizon && draft.seats[s * horizon + to] === out) to++;
          for (let k = 0; k < players.length; k++) {
            const p = players[k];
            if (p.line !== players[out].line || k === out) continue;
            const changed = squads.map((squad, w) => (w >= from && w < to ? squad.map((x, i) => (i === s ? k : x)) : squad));
            if (squads.some((squad, w) => w >= from && w < to && squad.includes(k))) continue;
            if (!legal[k].has(wayOf(k, changed)) || !legal[out].has(wayOf(out, changed))) continue;
            let score = -cost;
            let paysUp = true;
            let fits = true;
            const values = [...draft.worth];
            for (let w = 0; w < horizon; w++) {
              if (w >= from && w < to) {
                let club = 0;
                for (const x of changed[w]) if (players[x].club === p.club) club++;
                if (club > perClub) fits = false;
                values[w] = worth(changed[w], w);
              }
              const over = changed[w].reduce((sum, x) => sum + players[x].price, 0) - money;
              // A plan can overspend halfway, at the price of money, if a later transfer makes up for it.
              if (over > 0) paysUp = false;
              score += values[w] - Math.max(0, over) * prices[rows.money(w)];
            }
            if (!fits) continue;
            if (paysUp && relieved(changed)) {
              const first = [...changed[0]].sort((a, b) => a - b).join();
              known.set(first, Math.max(known.get(first) ?? -Infinity, score));
            }
            const key = changed.map((squad) => [...squad].sort((a, b) => a - b).join()).join(";");
            if (!next.has(key)) {
              const seats = draft.seats.map((x, i) => (i >= s * horizon + from && i < s * horizon + to ? k : x));
              next.set(key, { seats, made: counts, worth: values, score });
            }
          }
        }
      }
    }
    if (next.size === 0) break;
    drafts = [...next.values()].sort((a, b) => b.score - a.score).slice(0, CARRIED);
  }
  return [...known.values()].sort((a, b) => b - a).slice(0, count);
}

// ─── 4. The search ──────────────────────────────────────────────────────────

/** A part of the problem: what is still allowed. */
interface Part {
  ways: readonly number[][];
  transfers: SearchProblem["transfers"];
}

/**
 * The part in two halves, on what the prices are least sure about: whether more than some number of
 * transfers are made in a gameweek, or whether a player is held in one. Null when nothing is left to choose.
 */
function split({ ways, transfers }: Part, held: Float64Array, moves: readonly number[], horizon: number): [Part, Part] | null {
  let doubt = -1;
  let halves: [Part, Part] | null = null;
  for (let w = 0; w < horizon; w++) {
    const most = Math.max(...transfers.map((t) => t.made[w]));
    for (let n = Math.min(...transfers.map((t) => t.made[w])); n < most; n++) {
      const share = transfers.reduce((sum, t, i) => sum + (t.made[w] > n ? moves[i] : 0), 0);
      if (Math.min(share, 1 - share) <= Math.max(doubt, MOVES_DOUBT)) continue;
      doubt = Math.min(share, 1 - share);
      const more = { ways, transfers: transfers.filter((t) => t.made[w] > n) };
      const fewer = { ways, transfers: transfers.filter((t) => t.made[w] <= n) };
      // The likelier half first: a good plan found early narrows everything after it.
      halves = share >= 0.5 ? [more, fewer] : [fewer, more];
    }
  }
  if (halves) return halves;
  for (let k = 0; k < ways.length; k++) {
    for (let w = 0; w < horizon; w++) {
      const holds = ways[k].filter((way) => (way >> w) & 1);
      if (holds.length === 0 || holds.length === ways[k].length) continue;
      const share = held[k * horizon + w];
      if (Math.min(share, 1 - share) <= doubt) continue;
      doubt = Math.min(share, 1 - share);
      const half = (list: number[]) => ({ transfers, ways: ways.map((all, i) => (i === k ? list : all)) });
      const lacks = ways[k].filter((way) => !((way >> w) & 1));
      halves = share >= 0.5 ? [half(holds), half(lacks)] : [half(lacks), half(holds)];
    }
  }
  return halves;
}

/**
 * The `count` best plans whose squads in the first gameweek all differ, best first: proven. Fewer when
 * there are no more, or none within FAR of the best. `possible` is the value of any plan that is
 * (making no transfer is): nothing worth less is looked at. `limits` only decide how soon the work is split.
 */
export function searchPlans(whole: SearchProblem, count: number, possible: number, limits: SearchLimits = SEARCH_LIMITS): FoundPlan[] {
  const { horizon, players } = whole;
  const best: Joined[] = [];
  let sure: readonly number[] = [possible];
  let guessed = false;

  const all = players.map((p) => waysOf(p, horizon));
  const look = (part: Part, from: Float64Array | null, first: number, within: SearchLimits) => {
    const { ways } = part;
    const problem = { ...whole, transfers: part.transfers };
    const { prices, held, moves } = lowestBound(problem, ways, from);
    const counts = countsOf(part.transfers, horizon);
    const priced = judge(problem, ways, prices, counts);
    /** How far under this bound a plan can still matter: looking further can't change the answer. */
    const enough = () => priced.bound - floorOf(best, count, sure);
    if (enough() < 0) return;
    // What each position is known to lose at least, by how many it buys when: nothing yet.
    let least = Array.from({ length: LINES }, () => new Float64Array(counts.size));
    for (let reach = first; ; reach *= WIDEN) {
      const now = Math.min(reach, enough());
      const found: (() => Line[])[] = [];
      const rest = restOf(least, priced.transferLoss, counts);
      for (let line = 0; line < LINES; line++) {
        const list = linesWithin(problem, ways, priced, line, now + SLACK, rest[line], counts, within);
        if (!list) break;
        found.push(list);
      }
      const lists = found.length < LINES ? [] : found.map((list) => list());
      if (lists.length < LINES || !join(problem, priced, lists, now + SLACK, count, best, sure, counts, within)) {
        // Too many: worth a moment to find some good plans, so as not to look further than need be.
        if (!guessed) {
          guessed = true;
          const good = goodPlans(whole, all, prices, count).map((value) => value - SLACK);
          if (good.length > 0 && good[0] > possible) sure = good;
        }
        // What can't be in a plan good enough is out for both halves.
        const most = enough() + SLACK;
        const left: Part = { transfers: part.transfers, ways: ways.map((list, k) => list.filter((_, i) => priced.loss[k][i] <= most)) };
        const next = Math.max(FIRST_REACH, reach / WIDEN ** 3);
        const halves = split(left, held, moves, horizon);
        if (halves) for (const half of halves) look(half, prices, next, within);
        // Every player has one way left, so there is one plan to look at: it is no reason to stop.
        else look(left, prices, next, { lines: Infinity, seen: Infinity, looks: Infinity });
        return;
      }
      if (enough() <= now) return;
      // A count of transfers a position's list hasn't got loses more than the list was asked for, less
      // what the others would have lost beside it.
      least = lists.map((list, line) => {
        const known = rest[line].map((r) => Math.max(0, now - r));
        for (const item of list) known[item.code] = Math.min(known[item.code], item.loss);
        return known;
      });
    }
  };

  if (all.every((w) => w.length > 0) && whole.transfers.length > 0) look({ ways: all, transfers: whole.transfers }, null, FIRST_REACH, limits);
  return best.filter((plan) => plan.value >= floorOf(best, count, sure)).map(({ value, lines }) => ({
    value,
    squads: Array.from({ length: horizon }, (_, w) =>
      lines.flatMap(({ picks }) => picks.filter((_k, i) => i % 2 === 0 && (picks[i + 1] >> w) & 1)),
    ),
  }));
}
