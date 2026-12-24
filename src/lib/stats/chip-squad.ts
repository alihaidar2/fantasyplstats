// The best squad money can buy for one gameweek, found exactly: the Free Hit's
// search (chip-search.ts). The transfer solver's own search can answer this,
// and does when this one gives up, but one gameweek with every transfer free
// is the case it is worst at: a few squads in a hundred took it from ten
// seconds to a minute. One gameweek has a simpler shape, which this file uses.
//
// ─── The problem ────────────────────────────────────────────────────────────
//
// Pick 15 players (2-5-5-3, at most three a club, costing no more than the
// budget), an XI in a legal formation and a captain from it, to maximise
//
//   Σ XI points + captain's points + Σ BENCH_WEIGHT · bench points
//
// with, among equal squads, the one that keeps the most of the present squad.
//
// ─── The method ─────────────────────────────────────────────────────────────
//
// 1. Without the club limit the positions only share the money. For each
//    position, a table over money says the most its players can add with s of
//    them starting and the rest on the bench, with or without the captain among
//    them (`lineTable`: a knapsack over the position's players). For each
//    formation and each position the captain could come from, the four tables
//    are put together over the money (`combine`). The best of those is the best
//    squad without the club limit, exactly.
// 2. The club limit is priced: every player of a club costs that club's fee,
//    and three fees a club are handed back. Whatever the fees, the best squad
//    without the limit at those fees is worth at least as much as any legal
//    squad (a legal squad pays at most three fees a club), so it is an upper
//    bound. `feesFor` looks for fees that make the bound low, which leaves few
//    squads between the bound and the answer.
// 3. If the squad found still has more than three from a club, the problem is
//    split on that club's players p1, p2, … in it: without p1; with p1 and
//    without p2; with p1 and p2 and without p3; with p1, p2 and p3 and nobody
//    else from the club. Every legal squad is in exactly one part. If it is
//    legal but has fewer than three from a club with a fee, it is kept as the
//    best so far and the part is solved again without that fee. Parts are
//    taken best bound first, and the search ends when the best legal squad
//    found is worth as much as the best bound left (branch and bound).
//
// Everything is in whole numbers (START_UNIT below), so equal squads compare equal.

import { BENCH_WEIGHT } from "./transfer-plan";
import { MAX_PER_CLUB, POSITION_RULES, VALID_FORMATIONS, type PositionId } from "./tools";

export interface SquadCandidate {
  id: number;
  position: PositionId;
  teamId: number;
  /** Tenths of £1m. */
  price: number;
  /** Expected points in the gameweek, read to the hundredth. */
  points: number;
  /** In the squad now: kept in preference to an equal player. */
  own: boolean;
}

/** Parts looked at before giving up (the caller then uses the transfer solver's search): far more than any real squad has needed. */
export const MAX_PARTS = 400;

const NONE = -1_000_000_000;
/**
 * One hundredth of a point is 160 units: 10 so that a tenth of a hundredth (the bench's share) is whole,
 * times 16 so that keeping one of the present 15 (1 unit each) can never outweigh a real difference.
 */
const BENCH_UNIT = 16;
const START_UNIT = 10 * BENCH_UNIT;

interface Line {
  /** Players of the position, in the order the table was filled. */
  players: readonly SquadCandidate[];
  quota: number;
  least: number;
  most: number;
  /** The cheapest player's price: money is counted above it, which keeps the tables short. */
  base: number;
}

interface LineTable {
  /** `best[c][s][w]`: the most the position adds with s starters, c captains (0 or 1) and at most w spent above the base; NONE when it can't be done. */
  best: Int32Array[][];
  /** The exact spend behind `best[c][s][w]`. */
  spent: Int16Array[][];
  /** For each player, what the table did with him in each state: 0 left out, 1 starts, 2 on the bench, 3 captain. */
  choice: Uint8Array[];
  /** How the states are numbered. */
  at: (c: number, s: number, b: number, w: number) => number;
}

type Status = ReadonlyMap<number, "in" | "out">;
/** What a player of each club costs, in units, by club id. A club without a fee isn't in it. */
type Fees = ReadonlyMap<number, number>;

/**
 * The position's players a best squad of the part could need. Without the club limit a player can be
 * left out when as many others as the position has places are each no dearer (in money and in their
 * club's fee), expected to score no less and no less the visitor's own: whatever squad has him, one of them is outside it and can stand
 * in for him at no loss. Those the part rules out stand in for nobody, and those it insists on stay.
 */
function neededIn(line: Line, status: Status, fees: Fees): Set<number> {
  const open = line.players.filter((p) => status.get(p.id) !== "out");
  const hundredths = (p: SquadCandidate) => Math.round(p.points * 100);
  const fee = (p: SquadCandidate) => fees.get(p.teamId) ?? 0;
  const beats = (a: SquadCandidate, b: SquadCandidate) => {
    // A dearer club fee can make the better player the worse buy, so he stands in for nobody.
    if (a.price > b.price || hundredths(a) < hundredths(b) || (b.own && !a.own) || fee(a) > fee(b)) return false;
    // Equals are ordered by id, so of two the same exactly one beats the other.
    return a.price < b.price || hundredths(a) > hundredths(b) || a.own !== b.own || a.id < b.id;
  };
  return new Set(open.filter((b) => status.get(b.id) === "in" || open.filter((a) => a !== b && beats(a, b)).length < line.quota).map((p) => p.id));
}

/** The knapsack for one position. `width` is the money above every position's base, plus one. */
function lineTable(line: Line, status: Status, fees: Fees, width: number): LineTable {
  const starters = line.most + 1;
  const benches = line.quota - line.least + 1;
  const at = (c: number, s: number, b: number, w: number) => ((c * starters + s) * benches + b) * width + w;
  const size = 2 * starters * benches * width;
  let now = new Int32Array(size).fill(NONE);
  now[0] = 0;
  const choice: Uint8Array[] = [];
  const bench = BENCH_WEIGHT[line.players[0]?.position ?? 1] > 0 ? BENCH_UNIT : 0;

  const needed = neededIn(line, status, fees);
  for (const p of line.players) {
    const state = status.get(p.id);
    const made = new Uint8Array(size);
    choice.push(made);
    if (!needed.has(p.id)) continue;
    const next = state === "in" ? new Int32Array(size).fill(NONE) : now.slice();
    const cost = p.price - line.base;
    const hundredths = Math.round(p.points * 100);
    const keep = (p.own ? 1 : 0) - (fees.get(p.teamId) ?? 0);
    const start = hundredths * START_UNIT + keep;
    const sit = hundredths * bench + keep;
    const lead = start + hundredths * START_UNIT;
    for (let c = 0; c < 2; c++) {
      for (let s = 0; s < starters; s++) {
        for (let b = 0; b < benches; b++) {
          if (s + b >= line.quota) continue;
          const from = at(c, s, b, 0);
          const toStart = s + 1 < starters ? at(c, s + 1, b, cost) : -1;
          const toBench = b + 1 < benches ? at(c, s, b + 1, cost) : -1;
          const toLead = c === 0 && s + 1 < starters ? at(1, s + 1, b, cost) : -1;
          for (let w = 0; w + cost < width; w++) {
            const value = now[from + w];
            if (value === NONE) continue;
            if (toStart >= 0 && value + start > next[toStart + w]) {
              next[toStart + w] = value + start;
              made[toStart + w] = 1;
            }
            if (toBench >= 0 && value + sit > next[toBench + w]) {
              next[toBench + w] = value + sit;
              made[toBench + w] = 2;
            }
            if (toLead >= 0 && value + lead > next[toLead + w]) {
              next[toLead + w] = value + lead;
              made[toLead + w] = 3;
            }
          }
        }
      }
    }
    now = next;
  }

  const best: Int32Array[][] = [];
  const spent: Int16Array[][] = [];
  for (let c = 0; c < 2; c++) {
    best.push([]);
    spent.push([]);
    for (let s = 0; s < starters; s++) {
      const values = new Int32Array(width).fill(NONE);
      const where = new Int16Array(width).fill(-1);
      if (s >= line.least) {
        const from = at(c, s, line.quota - s, 0);
        let top = NONE;
        let topAt = -1;
        for (let w = 0; w < width; w++) {
          if (now[from + w] > top) {
            top = now[from + w];
            topAt = w;
          }
          values[w] = top;
          where[w] = topAt;
        }
      }
      best[c].push(values);
      spent[c].push(where);
    }
  }
  return { best, spent, choice, at };
}

/**
 * The most two positions add between them for each amount of money, and how much of it the first one
 * had. Both tables only rise with money, so whatever can't be done (NONE) is at the cheap end.
 */
function joinFrom(a: Int32Array, b: Int32Array, width: number): { values: Int32Array; share: Int16Array } {
  const values = new Int32Array(width).fill(NONE);
  const share = new Int16Array(width).fill(-1);
  let first = 0;
  while (first < width && b[first] === NONE) first++;
  for (let x = 0; x + first < width; x++) {
    const left = a[x];
    if (left === NONE) continue;
    for (let y = first; x + y < width; y++) {
      if (left + b[y] > values[x + y]) {
        values[x + y] = left + b[y];
        share[x + y] = x;
      }
    }
  }
  return { values, share };
}

const FORMATIONS: readonly (readonly number[])[] = VALID_FORMATIONS.map((f) => [1, ...f.split("-").map(Number)]);

interface Solved {
  value: number;
  squad: SquadCandidate[];
}

/** The best squad of a part without the club limit, or null when the part has none. */
function solvePart(lines: readonly Line[], tables: readonly LineTable[], width: number): Solved | null {
  let top = NONE;
  let found: { formation: readonly number[]; lead: number } | null = null;
  const last = width - 1;
  // The first two positions' tables put together, once for each pair of starters and captains they can have.
  const pairs = new Map<number, Int32Array>();
  const pair = (s1: number, c0: number, c1: number) => {
    const key = (s1 * 2 + c0) * 2 + c1;
    if (!pairs.has(key)) pairs.set(key, joinFrom(tables[0].best[c0][1], tables[1].best[c1][s1], width).values);
    return pairs.get(key)!;
  };
  for (const formation of FORMATIONS) {
    for (let lead = 0; lead < 4; lead++) {
      const c = (l: number) => (l === lead ? 1 : 0);
      const first = pair(formation[1], c(0), c(1));
      const three = joinFrom(first, tables[2].best[c(2)][formation[2]], width).values;
      const fourth = tables[3].best[c(3)][formation[3]];
      for (let x = 0; x < width; x++) {
        if (three[x] === NONE || fourth[last - x] === NONE) continue;
        if (three[x] + fourth[last - x] > top) {
          top = three[x] + fourth[last - x];
          found = { formation, lead };
        }
      }
    }
  }
  if (!found) return null;

  // The same sums again for the best formation, this time keeping how the money was shared.
  const { formation, lead } = found;
  const c = (l: number) => (l === lead ? 1 : 0);
  const one = joinFrom(tables[0].best[c(0)][1], tables[1].best[c(1)][formation[1]], width);
  const two = joinFrom(one.values, tables[2].best[c(2)][formation[2]], width);
  let cut = -1;
  for (let x = 0; x < width; x++) {
    const rest = tables[3].best[c(3)][formation[3]][last - x];
    if (two.values[x] !== NONE && rest !== NONE && two.values[x] + rest === top) {
      cut = x;
      break;
    }
  }
  const forTwo = two.share[cut];
  const forOne = one.share[forTwo];
  const money = [forOne, forTwo - forOne, cut - forTwo, last - cut];

  const squad: SquadCandidate[] = [];
  lines.forEach((line, l) => {
    const table = tables[l];
    let s = formation[l];
    let b = line.quota - s;
    let captain = c(l);
    let w = table.spent[captain][s][money[l]];
    for (let i = line.players.length - 1; i >= 0; i--) {
      const did = table.choice[i][table.at(captain, s, b, w)];
      if (did === 0) continue;
      squad.push(line.players[i]);
      w -= line.players[i].price - line.base;
      if (did === 2) b--;
      else s--;
      if (did === 3) captain = 0;
    }
  });
  return { value: top, squad };
}

/** A club's fee is first moved by this much for each player over the limit (half a point), and by less each time. */
const FIRST_STEP = 50 * START_UNIT;
const STEPS = 14;
const SHRINK = 0.75;

/**
 * The 15 players with the most expected points for one gameweek that FPL's rules and the budget allow,
 * or null when the search was cut short at MAX_PARTS or no legal squad exists. `players` is everyone
 * who may be picked.
 */
export function bestSquad(players: readonly SquadCandidate[], budget: number): number[] | null {
  const lines: Line[] = POSITION_RULES.map((rule) => {
    const of = players.filter((p) => p.position === rule.id).sort((a, b) => a.id - b.id);
    return { players: of, quota: rule.squad, least: rule.minXI, most: rule.maxXI, base: Math.min(...of.map((p) => p.price)) };
  });
  if (lines.some((line) => line.players.length < line.quota)) return null;
  const width = budget - lines.reduce((sum, line) => sum + line.quota * line.base, 0) + 1;
  if (width < 1) return null;

  const cache = new Map<string, LineTable>();
  const tableOf = (l: number, status: Status, fees: Fees): LineTable => {
    const mine = [...new Set(lines[l].players.map((p) => p.teamId))].map((club) => fees.get(club) ?? 0).join();
    const key = `${l}:${lines[l].players.map((p) => (status.get(p.id) ?? "-")[0]).join("")}:${mine}`;
    if (!cache.has(key)) {
      // The tables are big, and a part mostly shares its parent's: a few dozen are enough to keep.
      if (cache.size >= 48) cache.clear();
      cache.set(key, lineTable(lines[l], status, fees, width));
    }
    return cache.get(key)!;
  };

  interface Part {
    status: Status;
    fees: Fees;
    squad: SquadCandidate[];
    /** No legal squad of the part is worth more. */
    bound: number;
    /** Players by club, and the clubs over the limit. */
    clubs: Map<number, SquadCandidate[]>;
  }
  const solve = (status: Status, fees: Fees): Part | null => {
    const solved = solvePart(
      lines,
      lines.map((_, l) => tableOf(l, status, fees)),
      width,
    );
    if (!solved) return null;
    const clubs = new Map<number, SquadCandidate[]>();
    for (const p of solved.squad) clubs.set(p.teamId, [...(clubs.get(p.teamId) ?? []), p]);
    let back = 0;
    for (const fee of fees.values()) back += MAX_PER_CLUB * fee;
    return { status, fees, squad: solved.squad, bound: solved.value + back, clubs };
  };
  /** What a legal squad is really worth: the fees it paid are handed back. */
  const worth = (part: Part) => {
    let paid = 0;
    for (const [club, fee] of part.fees) paid += fee * (MAX_PER_CLUB - (part.clubs.get(club)?.length ?? 0));
    return part.bound - paid;
  };
  const crowdedIn = (part: Part) => [...part.clubs.values()].filter((list) => list.length > MAX_PER_CLUB).sort((a, b) => b.length - a.length || a[0].teamId - b[0].teamId);

  /** Fees that make the first bound low: each club's goes up while it has too many players and down while it has room. */
  const feesFor = (first: Part): Part => {
    let best = first;
    let fees = new Map<number, number>();
    let now = first;
    let step = FIRST_STEP;
    for (let i = 0; i < STEPS && crowdedIn(now).length + [...fees.values()].filter((fee) => fee > 0).length > 0; i++) {
      const next = new Map<number, number>();
      for (const club of new Set([...now.clubs.keys(), ...fees.keys()])) {
        const fee = Math.max(0, (fees.get(club) ?? 0) + Math.round(step * ((now.clubs.get(club)?.length ?? 0) - MAX_PER_CLUB)));
        if (fee > 0) next.set(club, fee);
      }
      fees = next;
      const solved = solve(first.status, fees);
      if (!solved) break;
      now = solved;
      if (now.bound < best.bound) best = now;
      step *= SHRINK;
    }
    return best;
  };

  const root = solve(new Map(), new Map());
  if (!root) return null;
  const open: Part[] = [crowdedIn(root).length > 0 ? feesFor(root) : root];
  let found: { squad: SquadCandidate[]; value: number } | null = null;
  const add = (status: Status, fees: Fees) => {
    const part = solve(status, fees);
    if (part && (!found || part.bound > found.value)) open.push(part);
  };

  for (let parts = 0; open.length > 0 && parts < MAX_PARTS; parts++) {
    // The part that could hold the best squad.
    let pick = 0;
    for (let i = 1; i < open.length; i++) if (open[i].bound > open[pick].bound) pick = i;
    const [part] = open.splice(pick, 1);
    // Nothing left unlooked-at can beat the best legal squad found.
    if (found && found.value >= part.bound) return found.squad.map((p) => p.id);

    const [crowded] = crowdedIn(part);
    if (!crowded) {
      const value = worth(part);
      if (!found || value > found.value) found = { squad: part.squad, value };
      if (value >= part.bound) return part.squad.map((p) => p.id);
      // A fee was paid for places that weren't taken, so the bound is loose: the same part without those fees.
      const fees = new Map([...part.fees].filter(([club]) => (part.clubs.get(club)?.length ?? 0) >= MAX_PER_CLUB));
      add(part.status, fees);
      continue;
    }

    // Those the part already insists on go first, so each new part insists on one more or rules one out.
    const { status } = part;
    const order = [...crowded].sort((a, b) => Number(status.get(b.id) === "in") - Number(status.get(a.id) === "in") || a.id - b.id);
    const held = new Map(status);
    for (let k = 0; k < MAX_PER_CLUB; k++) {
      if (status.get(order[k].id) !== "in") add(new Map(held).set(order[k].id, "out"), part.fees);
      held.set(order[k].id, "in");
    }
    const rest = new Map(held);
    for (const p of players) if (p.teamId === crowded[0].teamId && rest.get(p.id) !== "in") rest.set(p.id, "out");
    add(rest, part.fees);
  }
  return found && open.length === 0 ? found.squad.map((p) => p.id) : null;
}
