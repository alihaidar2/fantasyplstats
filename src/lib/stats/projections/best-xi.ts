// The "best XI" test: the eleven players a forecast would pick under FPL's
// rules, so forecasts can be compared by the points their picks went on to
// score. One goalkeeper, 3 to 5 defenders, 2 to 5 midfielders, 1 to 3
// forwards, at most three from a club, within a budget.
//
// Exact, not greedy. Without the club limit this is a knapsack with a count
// per position, solved by dynamic programming over the budget. When that
// answer has four from one club, one of the four has to go: each is banned in
// turn and the search continues, keeping the best valid eleven found.

import type { Position } from "./constants";

export interface XiCandidate {
  id: number;
  position: Position;
  team: number;
  /** Tenths of £1m. */
  price: number;
  score: number;
}

/** £83.0m for the eleven, which leaves about £17m of the £100m for a bench of four (the backtest's rule). */
export const XI_BUDGET = 830;
export const XI_CLUB_LIMIT = 3;
/** [min, max] players in the eleven, by position. */
const LIMITS: Readonly<Record<Position, readonly [number, number]>> = { 1: [1, 1], 2: [3, 5], 3: [2, 5], 4: [1, 3] };
const POSITIONS: readonly Position[] = [1, 2, 3, 4];

const NONE = -Infinity;

interface PositionTable {
  players: XiCandidate[];
  /** best[k][b]: the highest total score of k of these players costing b or less. */
  best: Float64Array[];
  /** take[i][k][b]: whether player i is in the best k of the first i + 1 players at budget b. */
  take: Uint8Array[][];
}

function positionTable(players: XiCandidate[], max: number, budget: number): PositionTable {
  const width = budget + 1;
  let best = Array.from({ length: max + 1 }, (_, k) => new Float64Array(width).fill(k === 0 ? 0 : NONE));
  const take: Uint8Array[][] = [];
  for (const player of players) {
    const next = best.map((row) => row.slice());
    const taken = Array.from({ length: max + 1 }, () => new Uint8Array(width));
    for (let k = 1; k <= max; k++) {
      for (let b = player.price; b <= budget; b++) {
        const withPlayer = best[k - 1][b - player.price] + player.score;
        if (withPlayer > next[k][b]) {
          next[k][b] = withPlayer;
          taken[k][b] = 1;
        }
      }
    }
    best = next;
    take.push(taken);
  }
  return { players, best, take };
}

function picksFrom(table: PositionTable, count: number, budget: number): XiCandidate[] {
  const picks: XiCandidate[] = [];
  let k = count;
  let b = budget;
  for (let i = table.players.length - 1; i >= 0 && k > 0; i--) {
    if (table.take[i][k][b]) {
      picks.push(table.players[i]);
      b -= table.players[i].price;
      k--;
    }
  }
  return picks;
}

/** The best eleven ignoring the club limit, or null when none fits. */
function relaxed(candidates: readonly XiCandidate[], budget: number): { picks: XiCandidate[]; score: number } | null {
  const tables = POSITIONS.map((position) =>
    positionTable(
      candidates.filter((c) => c.position === position),
      LIMITS[position][1],
      budget,
    ),
  );
  const width = budget + 1;
  let bestScore = NONE;
  let bestPicks: XiCandidate[] | null = null;
  const [gk, def, mid, fwd] = tables;
  for (let d = LIMITS[2][0]; d <= LIMITS[2][1]; d++) {
    for (let m = LIMITS[3][0]; m <= LIMITS[3][1]; m++) {
      const f = 10 - d - m;
      if (f < LIMITS[4][0] || f > LIMITS[4][1]) continue;
      // Join the goalkeeper with the defenders, and the midfielders with the forwards, then the two halves.
      const back = new Float64Array(width).fill(NONE);
      const backSplit = new Int32Array(width);
      const front = new Float64Array(width).fill(NONE);
      const frontSplit = new Int32Array(width);
      for (let b = 0; b <= budget; b++) {
        for (let s = 0; s <= b; s++) {
          const a = gk.best[1][s] + def.best[d][b - s];
          if (a > back[b]) {
            back[b] = a;
            backSplit[b] = s;
          }
          const c = mid.best[m][s] + fwd.best[f][b - s];
          if (c > front[b]) {
            front[b] = c;
            frontSplit[b] = s;
          }
        }
      }
      let total = NONE;
      let split = 0;
      for (let s = 0; s <= budget; s++) {
        const value = back[s] + front[budget - s];
        if (value > total) {
          total = value;
          split = s;
        }
      }
      if (total > bestScore) {
        bestScore = total;
        const rest = budget - split;
        bestPicks = [
          ...picksFrom(gk, 1, backSplit[split]),
          ...picksFrom(def, d, split - backSplit[split]),
          ...picksFrom(mid, m, frontSplit[rest]),
          ...picksFrom(fwd, f, rest - frontSplit[rest]),
        ];
      }
    }
  }
  return bestPicks && bestScore > NONE ? { picks: bestPicks, score: bestScore } : null;
}

/**
 * The eleven with the highest total `score` that FPL's rules allow within
 * `budget`. Null when no valid eleven exists. Players tied on score are
 * separated by a tiny preference for the earlier one in the list, so the
 * answer doesn't depend on the search order.
 */
export function bestXi(candidates: readonly XiCandidate[], budget: number = XI_BUDGET): XiCandidate[] | null {
  const span = Math.max(1, ...candidates.map((c) => Math.abs(c.score)));
  const nudged = candidates.map((c, i) => ({ ...c, score: c.score - (i * span * 1e-9) / Math.max(1, candidates.length) }));
  const original = new Map(candidates.map((c) => [c.id, c]));
  // Leave out players who can't be in a best eleven, to keep the tables small.
  // A player is safe to drop when a same-position player who scores more and
  // costs no more could always take his place: that is, when enough of those
  // remain after setting aside the most the rules could rule out (the four
  // other places in his line, and everyone from the three clubs that could
  // already be full).
  const pool = nudged.filter((c) => {
    const perClub = new Map<number, number>();
    let better = 0;
    for (const o of nudged) {
      if (o.position !== c.position || o.id === c.id || !(o.score > c.score) || o.price > c.price) continue;
      better++;
      if (o.team !== c.team) perClub.set(o.team, (perClub.get(o.team) ?? 0) + 1);
    }
    const blocked = [...perClub.values()].sort((x, y) => y - x).slice(0, XI_CLUB_LIMIT).reduce((sum, n) => sum + n, 0);
    return better - blocked < LIMITS[c.position][1];
  });

  let best: { picks: XiCandidate[]; score: number } | null = null;
  const search = (banned: ReadonlySet<number>, depth: number) => {
    const solution = relaxed(
      pool.filter((c) => !banned.has(c.id)),
      budget,
    );
    if (!solution || (best && solution.score <= best.score)) return;
    const perClub = new Map<number, XiCandidate[]>();
    for (const pick of solution.picks) perClub.set(pick.team, [...(perClub.get(pick.team) ?? []), pick]);
    const crowded = [...perClub.values()].find((players) => players.length > XI_CLUB_LIMIT);
    if (!crowded) {
      best = solution;
      return;
    }
    if (depth >= 12) return;
    // A valid eleven leaves out at least one of the first four of them.
    for (const player of crowded.slice(0, XI_CLUB_LIMIT + 1)) search(new Set([...banned, player.id]), depth + 1);
  };
  search(new Set(), 0);
  const found = best as { picks: XiCandidate[]; score: number } | null;
  return found ? found.picks.map((p) => original.get(p.id)!).sort((a, b) => a.position - b.position || b.score - a.score) : null;
}
