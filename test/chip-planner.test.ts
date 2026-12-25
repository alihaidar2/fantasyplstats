import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { createHandlers, type Client } from "../api/src/handlers";
import { buildChipCalendar, buildChipRecords, deadlineLabels, exampleSquad } from "../src/lib/chip-pages";
import { chipRecords } from "../src/lib/creators/chip-record";
import { CHIP_RULES_SEASON, CHIP_SETS } from "../src/lib/creators/chips";
import { managerTeamsSchema } from "../src/lib/creators/teams";
import { nextProjections } from "../src/lib/projection-pages";
import { planInput } from "../src/lib/stats/best-plan";
import { CAPTAIN_RESULTS, CHIP_BENCHMARKS, CHIP_SEARCH_SHOWN, CHIP_VALUE_TEST } from "../src/lib/stats/chip-benchmarks";
import {
  CHIP_ORDER,
  chipOpen,
  chipOutlook,
  chipSetOf,
  chipStatus,
  lineupOf,
  noChipsPlayed,
  playedFromHistory,
  quickValues,
  readChipsPlayed,
  rulesKnown,
  runDifficulty,
  setPlayed,
  squadConcerns,
  type ChipCalendar,
} from "../src/lib/stats/chip-planner";
import { solveChips, solveFreeHit, solveWildcard, WILDCARD_LATER_TRANSFERS } from "../src/lib/stats/chip-search";
import { bestSquad } from "../src/lib/stats/chip-squad";
import { isTeamAnswer, type TeamAnswer } from "../src/lib/stats/team-import";
import { decodeToolsData, EMPTY_STATE, type PlannerState, type PositionId, type ToolsData } from "../src/lib/stats/tools";
import { buildToolsData } from "../src/lib/stats/tools-data";
import { BENCH_WEIGHT, type SolveInput, type SolverPlayer } from "../src/lib/stats/transfer-plan";
import { bestLineup, solvePlans } from "../src/lib/stats/transfer-solver";
import { checkPlan } from "./plan-rules";
import { buildScenario, CLUB } from "./scenarios";

// ─── A small world (as in transfer-solver.test.ts) ──────────────────────────
//
// Ids are position × 100 + n. The squad is 101-102, 201-205, 301-305, 401-403,
// all £5.0m, each expected to score 4 in every gameweek (the second goalkeeper
// and the last outfield player of each line, 1). The best XI is 1-4-4-2: 48
// with the captain, and a bench of four 1s.

const POSITIONS: [PositionId, number][] = [
  [1, 2],
  [2, 5],
  [3, 5],
  [4, 3],
];
const HORIZON = [1, 0.85, 0.8];

const own = (over: Record<number, Partial<SolverPlayer>> = {}): SolverPlayer[] => {
  let club = 0;
  return POSITIONS.flatMap(([position, count]) =>
    Array.from({ length: count }, (_, i): SolverPlayer => {
      const id = position * 100 + i + 1;
      const points = i === count - 1 ? 1 : 4;
      return { id, position, teamId: (club++ % 8) + 1, price: 50, points: [points, points, points], buyable: true, ...over[id] };
    }),
  );
};
const SQUAD = own().map((p) => p.id);
const market = (id: number, points: number[], over: Partial<SolverPlayer> = {}): SolverPlayer => ({
  id,
  position: Math.floor(id / 100) as PositionId,
  teamId: 15,
  price: 50,
  points,
  buyable: true,
  ...over,
});
const input = (extra: SolverPlayer[], over: Partial<SolveInput> = {}, squad = own()): SolveInput => ({
  players: [...squad, ...extra],
  squad: SQUAD,
  bank: 0,
  freeTransfers: 1,
  weights: HORIZON,
  ...over,
});

/** A seeded random number in [0, 1). */
const seeded = (seed: number) => () => {
  seed = (seed * 1664525 + 1013904223) % 4294967296;
  return seed / 4294967296;
};

// ─── Every squad there is, tried one by one ─────────────────────────────────

const XI: Record<number, [number, number]> = { 1: [1, 1], 2: [3, 5], 3: [2, 5], 4: [1, 3] };
const hundredths = (points: number) => Math.round(points * 100);

/** A squad's worth in one gameweek, by trying every formation: written apart from the code under test. In hundredths. */
function worth(squad: readonly SolverPlayer[], week: number): number {
  const line = (position: number) => squad.filter((p) => p.position === position).map((p) => hundredths(p.points[week])).sort((a, b) => b - a);
  const [gk, def, mid, fwd] = [1, 2, 3, 4].map(line);
  let best = -Infinity;
  for (let d = XI[2][0]; d <= XI[2][1]; d++) {
    for (let m = XI[3][0]; m <= XI[3][1]; m++) {
      const f = 10 - d - m;
      if (f < XI[4][0] || f > XI[4][1]) continue;
      const xi = [gk[0], ...def.slice(0, d), ...mid.slice(0, m), ...fwd.slice(0, f)];
      const bench = [...def.slice(d), ...mid.slice(m), ...fwd.slice(f)];
      best = Math.max(best, xi.reduce((a, b) => a + b, 0) + Math.max(...xi) + 0.1 * bench.reduce((a, b) => a + b, 0));
    }
  }
  return best;
}

function* choose<T>(items: readonly T[], k: number, from = 0): Generator<T[]> {
  if (k === 0) return void (yield []);
  for (let i = from; i <= items.length - k; i++) for (const rest of choose(items, k - 1, i + 1)) yield [items[i], ...rest];
}

/** The most any legal, affordable squad is worth over the input's gameweeks, held throughout: every one is tried. */
function bruteForce(i: SolveInput): number {
  const byId = new Map(i.players.map((p) => [p.id, p]));
  const mine = new Set(i.squad);
  const budget = i.bank + i.squad.reduce((sum, id) => sum + byId.get(id)!.price, 0);
  const pool = (position: number) => i.players.filter((p) => p.position === position && (mine.has(p.id) || p.buyable));
  let best = -Infinity;
  for (const g of choose(pool(1), 2)) {
    for (const d of choose(pool(2), 5)) {
      for (const m of choose(pool(3), 5)) {
        for (const f of choose(pool(4), 3)) {
          const squad = [...g, ...d, ...m, ...f];
          if (squad.reduce((sum, p) => sum + p.price, 0) > budget) continue;
          const clubs = new Map<number, number>();
          for (const p of squad) clubs.set(p.teamId, (clubs.get(p.teamId) ?? 0) + 1);
          if ([...clubs.values()].some((n) => n > 3)) continue;
          best = Math.max(best, i.weights.reduce((sum, weight, w) => sum + weight * worth(squad, w), 0));
        }
      }
    }
  }
  return best / 100;
}

/** A random small world: the squad with random figures, prices and clubs, and a few players to buy. Sometimes a club doubles or blanks. */
function randomWorld(seed: number, weights: number[]): SolveInput {
  const random = seeded(seed);
  const pick = <T,>(items: readonly T[]) => items[Math.floor(random() * items.length)];
  const figure = () => Math.round(random() * 800) / 100;
  const twist = new Map<string, number>();
  if (random() < 0.6) twist.set(`${1 + Math.floor(random() * 6)}-${Math.floor(random() * weights.length)}`, pick([0, 2]));
  const make = (id: number): SolverPlayer => {
    const teamId = 1 + Math.floor(random() * 6);
    return {
      id,
      position: Math.floor(id / 100) as PositionId,
      teamId,
      price: pick([40, 45, 50, 55, 70, 90]),
      points: weights.map((_, w) => Math.round(figure() * (twist.get(`${teamId}-${w}`) ?? 1) * 100) / 100),
      buyable: random() > 0.15,
    };
  };
  // A legal squad first: no club more than three times.
  let squad: SolverPlayer[];
  do squad = SQUAD.map(make);
  while ([...new Set(squad.map((p) => p.teamId))].some((club) => squad.filter((p) => p.teamId === club).length > 3));
  const extra = [111, 211, 212, 311, 312, 411].map(make);
  return { players: [...squad, ...extra], squad: SQUAD, bank: pick([0, 0, 5, 20, 60]), freeTransfers: pick([0, 1, 2, 5]), weights };
}

// ─── The line-up and the two sums ───────────────────────────────────────────

describe("the line-up the chip values are added up for", () => {
  it("is the transfer solver's, in every gameweek of random squads", () => {
    for (let seed = 1; seed <= 60; seed++) {
      const world = randomWorld(seed, HORIZON);
      const squad = world.players.slice(0, 15);
      for (let week = 0; week < 3; week++) {
        const theirs = bestLineup(squad, week);
        expect(lineupOf(squad, week)).toEqual({ starters: theirs.starters.map((p) => p.id), bench: theirs.bench.map((p) => p.id), captain: theirs.captain.id });
      }
    }
  });
});

describe("Bench Boost and Triple Captain", () => {
  it("are the bench's expected points and the best starter's", () => {
    const [first] = quickValues(input([]));
    expect(first.lineup.bench).toEqual([102, 205, 305, 403]);
    expect(first).toMatchObject({ week: 0, lineupPoints: 48, bench: 4, captain: 4 });
    // Without the chip, automatic substitutions are expected to bring in a tenth of the three outfield substitutes.
    expect(first.benchAnyway).toBeCloseTo(0.3, 6);
    expect(quickValues(input([]))).toHaveLength(3);
  });

  it("follow a double and a blank gameweek by gameweek", () => {
    // 301 plays twice in the second gameweek, and 201's club has no match in the third.
    const values = quickValues(input([], {}, own({ 301: { points: [4, 8.2, 4] }, 201: { points: [4, 4, 0] } })));
    expect(values.map((v) => v.captain)).toEqual([4, 8.2, 4]);
    expect(values[1].lineup.captain).toBe(301);
    expect(values[1].runnerUp).toEqual({ id: 101, points: 4 });
    // The player with no match drops to the bench, and the 1 he replaces starts: the bench is worth 3.
    expect(values[2].lineup.bench).toContain(201);
    expect(values[2].bench).toBe(3);
    expect(values[2].lineupPoints).toBe(45);
  });

  it("count a Bench Boost in full for a bench that all plays twice", () => {
    const doubled = own({ 102: { points: [2, 2, 2] }, 205: { points: [2, 2, 2] }, 305: { points: [2, 2, 2] }, 403: { points: [2, 2, 2] } });
    expect(quickValues(input([], {}, doubled))[0].bench).toBe(8);
  });
});

// ─── Free Hit ───────────────────────────────────────────────────────────────

describe("the Free Hit's value", () => {
  it("is nothing when no squad is better, and changes nothing", () => {
    const found = solveFreeHit(input([market(311, [1, 1, 1]), market(411, [1, 1, 1])]), 0);
    expect(found).toMatchObject({ week: 0, value: 0 });
    expect(found.squad.in).toEqual([]);
    expect(found.best).toBe(found.stay);
  });

  it("buys every better player at once, whatever the free transfers", () => {
    // Three players worth 9 where the squad has 4s: +5 each in the XI, the armband goes from 4 to 9 (+5),
    // and each 4 they push out replaces a 1... the three weakest starters move to the bench for the three 1s.
    const better = [market(211, [9, 9, 9]), market(311, [9, 9, 9], { teamId: 16 }), market(411, [9, 9, 9], { teamId: 17 })];
    const found = solveFreeHit(input(better, { freeTransfers: 0 }), 0);
    expect(found.squad.in.sort()).toEqual([211, 311, 411]);
    expect(found.squad.out.sort()).toEqual([205, 305, 403]);
    expect(found.value).toBeCloseTo(3 * 5 + 5 + 0.1 * 3 * 3, 6);
    expect(found.squad.paid).toBe(0);
  });

  it("is for one gameweek alone: a blank in the squad is what it is worth", () => {
    // Four starters have no match in the second gameweek only; the market has four 4s to stand in.
    const blank = own({ 201: { points: [4, 0, 4] }, 202: { points: [4, 0, 4] }, 301: { points: [4, 0, 4] }, 401: { points: [4, 0, 4] } });
    const stand = [market(211, [4, 4, 4]), market(212, [4, 4, 4]), market(311, [4, 4, 4]), market(411, [4, 4, 4], { teamId: 16 })];
    const i = input(stand, {}, blank);
    // With everyone playing, the stand-ins only make a better bench: three 4s for three 1s, a tenth each.
    expect(solveFreeHit(i, 0).value).toBeCloseTo(0.9, 6);
    const second = solveFreeHit(i, 1);
    expect(second.value).toBeGreaterThan(8);
    expect(second.value).toBeCloseTo(bruteForce({ ...i, players: i.players.map((p) => ({ ...p, points: [p.points[1]] })), weights: [1] }) - second.stay, 6);
    expect(solveFreeHit(i, 2).value).toBeCloseTo(0.9, 6);
  });

  it("keeps to the money, three a club and who can be bought", () => {
    const dear = market(311, [9, 9, 9], { price: 60 });
    expect(solveFreeHit(input([dear], { bank: 9 }), 0).value).toBe(0);
    expect(solveFreeHit(input([dear], { bank: 10 }), 0).squad.in).toEqual([311]);
    expect(solveFreeHit(input([market(311, [9, 9, 9], { buyable: false })]), 0).value).toBe(0);
    // Four from one club are better, and only three can come.
    const four = [market(211, [9, 9, 9]), market(212, [9, 9, 9]), market(311, [9, 9, 9]), market(411, [9, 9, 9])];
    expect(solveFreeHit(input(four), 0).squad.in).toHaveLength(3);
  });

  it("is exact: the same as trying every squad, on 80 random worlds with doubles and blanks", () => {
    let checked = 0;
    for (let seed = 1; seed <= 80; seed++) {
      const world = randomWorld(seed, [1]);
      const found = solveFreeHit(world, 0);
      expect(found.best).toBeCloseTo(bruteForce(world), 6);
      // The squad it names is legal, affordable and worth what it says.
      const byId = new Map(world.players.map((p) => [p.id, p]));
      const squad = found.squad.squad.map((id) => byId.get(id)!);
      expect(worth(squad, 0) / 100).toBeCloseTo(found.best, 6);
      expect(found.squad.bank).toBeGreaterThanOrEqual(0);
      expect(found.squad.in.every((id) => byId.get(id)!.buyable)).toBe(true);
      expect(found.value).toBeCloseTo(found.best - worth(world.players.slice(0, 15), 0) / 100, 6);
      checked++;
    }
    expect(checked).toBe(80);
  });

  it("has two searches that agree: its own, and the transfer solver's as a fallback", () => {
    for (let seed = 201; seed <= 230; seed++) {
      const world = randomWorld(seed, [1]);
      const own = solveFreeHit(world, 0);
      const fallback = solveFreeHit(world, 0, "search");
      expect(own.best).toBeCloseTo(fallback.best, 9);
      expect(own.squad.in.length).toBe(fallback.squad.in.length);
    }
  });

  it("keeps to three a club when a whole club is better, whichever way the money falls", () => {
    // Six players of club 15 are far better than anyone: only three can come, the dearest three if the bank allows.
    const club = [211, 212, 311, 312, 411, 412].map((id, i) => market(id, [20 + i, 0, 0], { price: 50 + 10 * i }));
    const rich = solveFreeHit(input(club, { bank: 200 }), 0);
    expect(rich.squad.in.sort()).toEqual([312, 411, 412]);
    const poor = solveFreeHit(input(club, { bank: 30 }), 0);
    expect(poor.squad.in).toHaveLength(3);
    expect(poor.best).toBeCloseTo(bruteForce({ ...input(club, { bank: 30 }), players: [...own(), ...club].map((p) => ({ ...p, points: [p.points[0]] })), weights: [1] }), 6);
    expect(bestSquad([], 1000)).toBeNull();
  });

  it("refuses a squad that isn't one", () => {
    expect(() => solveFreeHit(input([], { squad: SQUAD.slice(1) }), 0)).toThrow(/full squad/);
  });
});

describe("chips for a squad with more than three from one club", () => {
  const full = { 101: { teamId: 1 }, 201: { teamId: 1 }, 301: { teamId: 1 }, 401: { teamId: 1 }, 204: { teamId: 9 }, 302: { teamId: 9 } };

  it("adds up the Bench Boost and the Triple Captain as for any squad", () => {
    expect(quickValues(input([], {}, own(full)))).toEqual(quickValues(input([])));
  });

  it("picks a Free Hit and a Wildcard squad back at three, at a cost when nobody better is for sale", () => {
    const i = input([market(211, [3, 3, 3])], {}, own(full));
    for (const method of ["squad", "search"] as const) {
      const hit = solveFreeHit(i, 0, method);
      expect(hit.squad).toMatchObject({ out: [201], in: [211] });
      expect(hit.value).toBeLessThan(0);
    }
    const wild = solveWildcard(i);
    expect(wild.with.weeks[0]).toMatchObject({ out: [201], in: [211] });
    // Without the chip the four can stay.
    expect(wild.without.transfers).toBe(0);
    expect(wild.value).toBeLessThan(0);
  });

  it("is exact there too, in 24 random worlds", () => {
    for (let seed = 301; seed <= 324; seed++) {
      const weights = HORIZON.slice(0, 1 + (seed % 2));
      const world = randomWorld(seed, weights);
      const own = new Set([101, 201, 301, 401, ...(seed % 3 === 0 ? [402] : [])]);
      const crowded = { ...world, bank: world.bank + 60, players: world.players.map((p) => (own.has(p.id) ? { ...p, teamId: 9 } : p)) };
      expect(solveFreeHit(crowded, 0).best).toBeCloseTo(bruteForce({ ...crowded, weights: [1] }), 6);
      expect(solveFreeHit(crowded, 0, "search").best).toBeCloseTo(bruteForce({ ...crowded, weights: [1] }), 6);
      expect(solveWildcard(crowded).with.value).toBeCloseTo(bruteForce(crowded), 5);
    }
  }, 60_000);
});

// ─── Wildcard ───────────────────────────────────────────────────────────────

describe("the Wildcard's value", () => {
  it("is the best squad held for every gameweek, against the best plan without the chip", () => {
    // Three better players. Without the chip the one free transfer a gameweek brings them in one at a
    // time; the Wildcard has all three from the first gameweek.
    const better = [market(211, [9, 9, 9]), market(311, [9, 9, 9], { teamId: 16 }), market(411, [9, 9, 9], { teamId: 17 })];
    const i = input(better);
    const found = solveWildcard(i);
    expect(found.with.weeks[0].in.sort()).toEqual([211, 311, 411]);
    expect(found.with.weeks.slice(1).every((w) => w.in.length === 0)).toBe(true);
    expect(found.with.paid).toBe(0);
    expect(found.without.weeks.map((w) => w.in.length)).toEqual([1, 1, 1]);
    checkPlan({ ...i, maxHits: 0 }, found.without);
    // Each of the three adds 5.3 a gameweek (5 in the XI, 0.3 on the bench) and the armband 5 once one is there.
    // With the chip: all three in every gameweek. Without: one, two, three.
    const all = 3 * 5.3 + 5;
    const withChip = all * (1 + 0.85 + 0.8);
    const without = (5.3 + 5) * 1 + (2 * 5.3 + 5) * 0.85 + all * 0.8;
    expect(found.value).toBeCloseTo(withChip - without, 6);
    expect(found.value).toBeCloseTo(found.with.value - found.without.value, 6);
  });

  it("carries the free transfers through the gameweek it is played in, and plans none after it", () => {
    expect(WILDCARD_LATER_TRANSFERS).toBe(0);
    const found = solveWildcard(input([market(211, [9, 9, 9])], { freeTransfers: 3 }));
    expect(found.with.weeks[0]).toMatchObject({ freeBefore: 3, freeAfter: 3, paid: 0 });
    expect(found.with.weeks.map((w) => w.freeBefore)).toEqual([3, 3, 4]);
    // One better player and three free transfers: the chip adds nothing the transfers don't.
    expect(found.value).toBe(0);
  });

  it("can be worth less than nothing to a squad with transfers saved for later gameweeks", () => {
    // A player worth having only in the first gameweek and another only in the third: free transfers can
    // have each in his gameweek, and one squad held throughout can't.
    const turn = [market(311, [9, 0, 0]), market(312, [0, 0, 9], { teamId: 16 })];
    const found = solveWildcard(input(turn, { freeTransfers: 2 }, own({ 305: { points: [4, 4, 4] } })));
    expect(found.value).toBeLessThan(0);
    // With transfers after it allowed (the measurement's setting), it is never worse than no chip here.
    expect(solveWildcard(input(turn, { freeTransfers: 2 }, own({ 305: { points: [4, 4, 4] } })), 2).value).toBeGreaterThanOrEqual(0);
  });

  it("is exact: the same as trying every squad, on 25 random worlds over one to three gameweeks", () => {
    for (let seed = 101; seed <= 125; seed++) {
      const weights = HORIZON.slice(0, 1 + (seed % 3));
      const world = randomWorld(seed, weights);
      const found = solveWildcard(world);
      expect(found.with.value).toBeCloseTo(bruteForce(world), 5);
      expect(found.with.weeks.every((w) => w.bank >= 0)).toBe(true);
      // The plan without the chip is the transfer solver's own, by the rules checker written apart from it.
      const plain = { ...world, maxHits: 0 };
      expect(checkPlan(plain, found.without)).toBeCloseTo(solvePlans(plain, 0).best.value, 6);
    }
  });

  it("is worked out with the Free Hits when both are asked for", () => {
    const both = solveChips({ input: input([market(311, [9, 9, 9])]), freeHit: true, wildcard: true });
    expect(both.freeHit.map((f) => f.week)).toEqual([0, 1, 2]);
    expect(both.wildcard).not.toBeNull();
    expect(solveChips({ input: input([]), freeHit: false, wildcard: false })).toEqual({ freeHit: [], wildcard: null });
  });
});

// ─── Which chips are left ───────────────────────────────────────────────────

describe("the chips a visitor has left", () => {
  const season = CHIP_RULES_SEASON;

  it("come in two sets, each with its own last gameweek", () => {
    expect(CHIP_SETS).toEqual([
      { from: 1, to: 19 },
      { from: 20, to: 38 },
    ]);
    expect([1, 19, 20, 38, 39, 0].map(chipSetOf)).toEqual([0, 0, 1, 1, -1, -1]);
  });

  it("reads FPL's history: a chip counts in the set of the gameweek it was played in", () => {
    const played = playedFromHistory(season, [
      ["bboost", 1],
      ["wildcard", 6],
      ["wildcard", 24],
      ["manager", 25],
      ["3xc", 40],
    ]);
    expect(played).toEqual({ season, sets: [["bboost", "wildcard"], ["wildcard"]] });
    // A Bench Boost played in the first set is gone until Gameweek 20, when the second set's can be played.
    expect(chipOpen("bboost", 17, played)).toBe(false);
    expect(chipOpen("bboost", 19, played)).toBe(false);
    expect(chipOpen("bboost", 20, played)).toBe(true);
    expect(chipOpen("wildcard", 30, played)).toBe(false);
    expect(chipOpen("freehit", 17, played)).toBe(true);
    expect(chipOpen("freehit", 39, played)).toBe(false);
  });

  it("counts the deadlines left, to the end of a set and of the season", () => {
    const played = setPlayed(noChipsPlayed(season), 0, "freehit", true);
    expect(chipStatus(17, played).map((s) => [s.chip, s.played, s.lastGameweek, s.deadlinesLeft])).toEqual([
      ["bboost", false, 19, 3],
      ["3xc", false, 19, 3],
      ["freehit", true, 19, 3],
      ["wildcard", false, 19, 3],
    ]);
    expect(chipStatus(19, played)[0]).toMatchObject({ set: 0, deadlinesLeft: 1 });
    // The first set's Free Hit doesn't count against the second's.
    expect(chipStatus(20, played).find((s) => s.chip === "freehit")).toMatchObject({ set: 1, played: false, lastGameweek: 38, deadlinesLeft: 19 });
    expect(chipStatus(38, played)[0]).toMatchObject({ set: 1, deadlinesLeft: 1 });
    // After the last gameweek there is nothing to play.
    expect(chipStatus(39, played)).toEqual([]);
  });

  it("ticks and unticks one chip of one set", () => {
    const one = setPlayed(noChipsPlayed(season), 1, "3xc", true);
    expect(one.sets).toEqual([[], ["3xc"]]);
    expect(setPlayed(one, 1, "3xc", true).sets).toEqual([[], ["3xc"]]);
    expect(setPlayed(one, 1, "3xc", false).sets).toEqual([[], []]);
  });

  it("trusts nothing it reads back from the browser", () => {
    expect(readChipsPlayed({ season, sets: [["bboost", "nonsense", 3], "x"] }, season)).toEqual({ season, sets: [["bboost"], []] });
    // Last season's chips are another season's.
    expect(readChipsPlayed({ season: "2025-26", sets: [["bboost"], []] }, season)).toBeNull();
    for (const junk of [null, "x", 3, [], { season }, { sets: [] }]) expect(readChipsPlayed(junk, season)).toBeNull();
  });

  it("says nothing for a season whose rules haven't been checked", () => {
    expect(rulesKnown(season)).toBe(true);
    expect(rulesKnown("2027-28")).toBe(false);
  });
});

// ─── The gameweeks ahead ────────────────────────────────────────────────────

const toolsOf = async (name: Parameters<typeof buildScenario>[0]) => {
  const snapshot = await buildScenario(name);
  return { snapshot, tools: decodeToolsData(JSON.parse(JSON.stringify(buildToolsData(snapshot, null, nextProjections(snapshot))))) };
};

/** A legal squad of 15 that takes `first` before everyone else. */
function squadOf(tools: ToolsData, first: (teamId: number) => boolean): PlannerState {
  const left: Record<PositionId, number> = { 1: 2, 2: 5, 3: 5, 4: 3 };
  const clubs = new Map<number, number>();
  const squad: number[] = [];
  const order = [...tools.players].filter((p) => !p.availability).sort((a, b) => Number(first(b.teamId)) - Number(first(a.teamId)) || b.starts - a.starts || a.id - b.id);
  for (const p of order) {
    if (left[p.position] === 0 || (clubs.get(p.teamId) ?? 0) >= 3) continue;
    left[p.position]--;
    clubs.set(p.teamId, (clubs.get(p.teamId) ?? 0) + 1);
    squad.push(p.id);
  }
  return { ...EMPTY_STATE, mode: "transfers", squad, starters: squad.slice(0, 11), bank: 200 };
}

describe("the gameweeks still to come", () => {
  it("lists every gameweek that hasn't started, with each club's matches", async () => {
    const { snapshot } = await toolsOf("double-gameweek");
    const calendar = buildChipCalendar(snapshot);
    expect(calendar.season).toBe("2026-27");
    expect(calendar.gameweeks.map(([gw]) => gw)).toEqual([4, 5, 6]);
    expect(Object.keys(calendar.fixtures)).toHaveLength(20);
    expect(calendar.fixtures[String(CLUB.BRE)][0]).toHaveLength(2);
    expect(calendar.fixtures[String(CLUB.CHE)][0].map((f) => f[0])).toContain(CLUB.BRE);
    expect(calendar.fixtures[String(CLUB.ARS)][0]).toHaveLength(1);
    expect(deadlineLabels(calendar)["4"]).toMatch(/UK time$/);
    expect(calendar.unscheduled).toEqual([]);
  });

  it("names the squad's players with a double, and marks it known", async () => {
    const { snapshot, tools } = await toolsOf("double-gameweek");
    const plan = squadOf(tools, (club) => club === CLUB.BRE || club === CLUB.CHE);
    const squad = plan.squad.map((id) => tools.byId.get(id)!);
    const { weeks } = chipOutlook(squad, buildChipCalendar(snapshot), noChipsPlayed("2026-27"));
    const [next] = weeks;
    expect(next).toMatchObject({ gameweek: 4, set: 0, announced: true, clubDoubles: 2, clubBlanks: 0, matches: 21 });
    expect(next.doubles).toHaveLength(6);
    expect(next.doubles.every((id) => [CLUB.BRE, CLUB.CHE].includes(tools.byId.get(id)!.teamId as 4 | 6))).toBe(true);
    expect(next.open).toEqual(CHIP_ORDER);
    // The match that was moved leaves a blank behind it, for the same six players.
    const moved = weeks.find((w) => w.blanks.length > 0)!;
    expect(moved.blanks.sort()).toEqual([...next.doubles].sort());
    expect(moved.matches).toBe(9);
    // The gameweek nothing has happened to: none announced, which is not the same as none.
    const plain = weeks.find((w) => w !== next && w !== moved)!;
    expect(plain).toMatchObject({ announced: false, doubles: [], blanks: [], matches: 15 });
    expect(plain.difficulty).toBeGreaterThanOrEqual(1);
    expect(plain.difficulty).toBeLessThanOrEqual(5);
  });

  it("counts a blank for the squad's players, and the Bench Boost and Free Hit follow it", async () => {
    const { snapshot, tools } = await toolsOf("blank-gameweek");
    const plan = squadOf(tools, (club) => club === CLUB.MUN || club === CLUB.MCI);
    const squad = plan.squad.map((id) => tools.byId.get(id)!);
    const [next] = chipOutlook(squad, buildChipCalendar(snapshot), noChipsPlayed("2026-27")).weeks;
    expect(next).toMatchObject({ gameweek: 4, announced: true, clubBlanks: 2, matches: 9 });
    expect(next.blanks).toHaveLength(6);

    const i = planInput(plan, tools)!;
    const [first] = quickValues(i);
    // Six players with no match: four of them fill the bench, so a Bench Boost adds nothing they could score.
    const blank = new Set(next.blanks);
    expect(first.lineup.bench.filter((id) => blank.has(id)).length).toBeGreaterThanOrEqual(3);
    // The Free Hit replaces the starters who have no match: worth more here than in the gameweek after.
    const now = solveFreeHit(i, 0);
    expect(now.squad.out.filter((id) => blank.has(id)).length).toBeGreaterThanOrEqual(2);
    expect(now.squad.in.every((id) => !blank.has(id) && tools.byId.get(id)!.teamId !== CLUB.MUN && tools.byId.get(id)!.teamId !== CLUB.MCI)).toBe(true);
    expect(now.value).toBeGreaterThan(solveFreeHit(i, 1).value);
  });

  it("says which unscheduled matches touch the squad, without placing them in a gameweek", async () => {
    const { snapshot, tools } = await toolsOf("postponed-match");
    const calendar = buildChipCalendar(snapshot);
    expect(calendar.unscheduled).toEqual([[CLUB.LEE, CLUB.NEW]]);
    const leeds = squadOf(tools, (club) => club === CLUB.LEE).squad.map((id) => tools.byId.get(id)!);
    expect(chipOutlook(leeds, calendar, noChipsPlayed("2026-27"))).toMatchObject({ unscheduled: [[CLUB.LEE, CLUB.NEW, leeds.filter((p) => p.teamId === CLUB.LEE || p.teamId === CLUB.NEW).length]], unscheduledTotal: 1 });
    const others = squadOf(tools, () => false).squad.map((id) => tools.byId.get(id)!).filter((p) => p.teamId !== CLUB.LEE && p.teamId !== CLUB.NEW);
    expect(chipOutlook(others, calendar, noChipsPlayed("2026-27")).unscheduled).toEqual([]);
  });

  it("leaves a played chip out of the gameweeks of its set only", () => {
    const calendar: ChipCalendar = {
      season: CHIP_RULES_SEASON,
      gameweeks: [18, 19, 20, 38].map((gw) => [gw, "2027-01-01T11:00:00Z"]),
      fixtures: { "1": [[[2, 1, 2]], [[3, 0, 4]], [], [[2, 1, 3], [4, 0, 5]]] },
      unscheduled: [],
    };
    const played = playedFromHistory(CHIP_RULES_SEASON, [["bboost", 2], ["freehit", 14]]);
    const { weeks } = chipOutlook([{ id: 9, teamId: 1 }], calendar, played);
    expect(weeks.map((w) => w.set)).toEqual([0, 0, 1, 1]);
    expect(weeks.map((w) => w.open)).toEqual([["3xc", "wildcard"], ["3xc", "wildcard"], CHIP_ORDER, CHIP_ORDER]);
    expect(weeks.map((w) => w.difficulty)).toEqual([2, 4, null, 4]);
    expect(weeks[2]).toMatchObject({ blanks: [9], matches: 0 });
    expect(weeks[3]).toMatchObject({ doubles: [9], matches: 2 });
  });

  it("hides everything that rests on the rules in a season they haven't been checked for", () => {
    const calendar: ChipCalendar = { season: "2027-28", gameweeks: [[5, "2027-09-01T11:00:00Z"]], fixtures: { "1": [[[2, 1, 2]]] }, unscheduled: [] };
    const [week] = chipOutlook([{ id: 9, teamId: 1 }], calendar, noChipsPlayed("2027-28")).weeks;
    expect(week).toMatchObject({ set: -1, open: [], matches: 1, difficulty: 2 });
  });

  it("has one gameweek left in the last one's week before it starts, and none when the season is over", async () => {
    const last = await buildScenario("last-gameweek");
    expect(buildChipCalendar(last).gameweeks).toEqual([]);
    const over = await buildScenario("season-over");
    const calendar = buildChipCalendar(over);
    expect(calendar.gameweeks).toEqual([]);
    expect(chipOutlook([{ id: 9, teamId: 1 }], calendar, noChipsPlayed(calendar.season)).weeks).toEqual([]);
    // With no gameweek next there are no expected points either, so nothing is valued.
    const tools = decodeToolsData(JSON.parse(JSON.stringify(buildToolsData(over, null, nextProjections(over)))));
    expect(planInput(squadOf(tools, () => false), tools)).toBeNull();
  });

  it("values fewer gameweeks when fewer are left to project", async () => {
    const { tools } = await toolsOf("double-gameweek");
    const i = planInput(squadOf(tools, () => false), tools)!;
    // The sample season has three gameweeks left: with only the last two, a Wildcard and the sums cover two.
    const two = { ...i, players: i.players.map((p) => ({ ...p, points: p.points.slice(1) })), weights: i.weights.slice(0, 2) };
    expect(quickValues(two)).toHaveLength(2);
    const found = solveWildcard(two);
    expect(found.with.weeks).toHaveLength(2);
    expect(found.with.value).toBeGreaterThanOrEqual(found.without.value - 1e-9 + Math.min(0, found.value));
  });

  it("has an example squad to show before the visitor has one", async () => {
    const { snapshot, tools } = await toolsOf("double-gameweek");
    const example = exampleSquad(snapshot)!;
    expect(new Set(example).size).toBe(15);
    expect(planInput({ ...EMPTY_STATE, mode: "transfers", squad: example, starters: example.slice(0, 11) }, tools)).not.toBeNull();
  });
});

// ─── The tracked managers' record ───────────────────────────────────────────

describe("what the tracked managers got from their chips", () => {
  const teams = managerTeamsSchema.parse(JSON.parse(readFileSync(path.join(__dirname, "fixtures/managers.json"), "utf8")));

  /** The same teams once their newest gameweek has settled. */
  const settled = {
    ...teams,
    settled: true,
    managers: teams.managers.map((m) => ({ ...m, gameweeks: Object.fromEntries(Object.entries(m.gameweeks).map(([gw, week]) => [gw, { ...week, final: true }])) })),
  };

  it("counts a chip from its deadline, and adds up what it brought once the gameweek has settled", () => {
    const [early] = chipRecords(teams, () => 2);
    expect(teams.settled).toBe(false);
    expect(early).toMatchObject({ set: 0, from: 1, to: 19, through: 3 });
    const playing = early.chips.find((c) => c.chip === "bboost")!;
    expect(playing.managers).toBe(3);
    expect(playing.byGameweek).toEqual([[3, 1]]);
    expect(playing).toMatchObject({ added: null, againstGroup: null });

    const boost = chipRecords(settled, () => 2)[0].chips.find((c) => c.chip === "bboost")!;
    expect(boost.plays).toHaveLength(1);
    // Four substitutes at 2 points each.
    expect(boost.added).toEqual({ n: 1, mean: 8, lowest: 8, highest: 8 });
    expect(boost.plays[0].againstGroup).not.toBeNull();
    // Nobody has played the others: nothing to average.
    expect(early.chips.find((c) => c.chip === "wildcard")).toMatchObject({ plays: [], added: null, againstGroup: null });
  });

  it("doesn't count a bench it can't add up", () => {
    const [first] = chipRecords(settled, () => null);
    expect(first.chips.find((c) => c.chip === "bboost")!.added).toBeNull();
  });

  it("is empty for another season, and without teams", async () => {
    expect(chipRecords({ ...teams, season: "2027-28" }, () => 2)).toEqual([]);
    const snapshot = await buildScenario("double-gameweek");
    expect(buildChipRecords(snapshot, null)).toEqual([]);
    expect(buildChipRecords(snapshot, teams)[0].chips).toHaveLength(4);
  });
});

// ─── The two chips without a figure ─────────────────────────────────────────

describe("what is known for Free Hit and Wildcard", () => {
  it("doesn't show the searched figures: they didn't hold up, and the constant says so", () => {
    expect(CHIP_SEARCH_SHOWN).toBe(false);
    // The reason, from the test's own numbers: what happened was far under what was promised.
    for (const chip of ["freehit", "wildcard"] as const) {
      const test = CHIP_VALUE_TEST.chips[chip];
      expect(test.happened.low).toBeLessThanOrEqual(0);
      expect(test.happened.value).toBeLessThan(test.expected.low);
    }
    // The page's component must not reach the search or its worker unless the constant is on.
    const page = readFileSync(path.join(__dirname, "../src/components/features/tools/chip-planner.tsx"), "utf8");
    expect(page).not.toMatch(/from "\.\/use-chip-search"|from "\.\/chip-search-cards"|chips\.worker|lib\/stats\/chip-search"/);
    expect(page).toContain('process.env.CHIP_SEARCH_SHOWN === "true" ? React.lazy(() => import("./chip-search-cards")) : null');
    expect(readFileSync(path.join(__dirname, "../next.config.ts"), "utf8")).toContain("env: { CHIP_SEARCH_SHOWN: String(CHIP_SEARCH_SHOWN) }");
  });

  it("lists who may not play the next gameweek: flagged by FPL, or unlikely to start", () => {
    const flag = { status: "doubtful" as const, chance: 50, news: "Knock" };
    const squad = [
      { id: 1, availability: null, startChance: 0.9 },
      { id: 2, availability: flag, startChance: 0.3 },
      { id: 3, availability: null, startChance: 0.59 },
      { id: 4, availability: null, startChance: 0.6 },
      // No match: the fixtures say so, and no start chance is given.
      { id: 5, availability: null, startChance: null },
      { id: 6, availability: null },
    ];
    expect(squadConcerns(squad)).toEqual({ flagged: [2], unlikely: [3] });
  });

  it("averages the fixture difficulty over the squad's matches, a double counting twice and a blank not at all", () => {
    const weeks = [
      { matches: 15, difficulty: 2 },
      { matches: 30, difficulty: 3.5 },
      { matches: 0, difficulty: null },
      { matches: 15, difficulty: 5 },
    ];
    expect(runDifficulty(weeks, 1)).toBe(2);
    expect(runDifficulty(weeks, 2)).toBe(3);
    expect(runDifficulty(weeks, 3)).toBe(3);
    expect(runDifficulty(weeks, 6)).toBe(3.5);
    expect(runDifficulty([{ matches: 0, difficulty: null }], 3)).toBeNull();
  });
});

// ─── The figures from recorded data ─────────────────────────────────────────

describe("the recorded figures", () => {
  it("are those of the test's last run, and the page's words still fit them", () => {
    const run = JSON.parse(readFileSync(path.join(__dirname, "../evals/chips/this-season.json"), "utf8"));
    const one = (n: number) => Number(n.toFixed(1));
    const measured = (m: { value: number; low: number; high: number }) => ({ value: one(m.value), low: one(m.low), high: one(m.high) });
    expect([CHIP_VALUE_TEST.from, CHIP_VALUE_TEST.to]).toEqual(run.gameweeks);
    expect(CHIP_VALUE_TEST.managers).toBe(run.managers);
    for (const [chip, key] of [["bboost", "bench"], ["3xc", "captain"], ["freehit", "freeHit"], ["wildcard", "wildcard"]] as const) {
      const { belowZero, ...test } = CHIP_VALUE_TEST.chips[chip];
      const r = run[key];
      expect(test).toEqual({ n: r.n, gameweeks: r.gameweeks, expected: measured(r.expected), happened: measured(r.happened), difference: measured(r.difference), typicalMiss: one(r.typicalMiss), low: one(r.tenth), high: one(r.ninetieth) });
      expect(belowZero).toBe(chip === "freehit" || chip === "wildcard" ? Number(r.belowZero.toFixed(2)) : null);
    }
    expect([CAPTAIN_RESULTS.gameweeks, CAPTAIN_RESULTS.lowest, CAPTAIN_RESULTS.highest]).toEqual([run.captain.gameweeks, ...run.captainRange]);
    // "Nearly every squad had the same best starter."
    expect(run.sameCaptain).toBeGreaterThanOrEqual(0.85);
    // "Triple Captain's held up on average ... Bench Boost's came out too low."
    const { "3xc": captain, bboost } = CHIP_VALUE_TEST.chips;
    expect(captain.difference.low <= 0 && captain.difference.high >= 0).toBe(true);
    expect(bboost.difference.low).toBeGreaterThan(0);
  });

  it("has a test result and a yardstick for each chip, each inside its own interval", () => {
    for (const chip of CHIP_ORDER) {
      const test = CHIP_VALUE_TEST.chips[chip];
      expect(test.n).toBeGreaterThan(100);
      for (const m of [test.expected, test.happened]) {
        expect(m.low).toBeLessThanOrEqual(m.value);
        expect(m.high).toBeGreaterThanOrEqual(m.value);
      }
      expect(test.low).toBeLessThan(test.high);
      const row = CHIP_BENCHMARKS.rows.find((r) => r.chip === chip)!;
      expect(row.n).toBeGreaterThan(100);
      expect(row.result.low).toBeLessThanOrEqual(row.result.value);
      expect(row.result.high).toBeGreaterThanOrEqual(row.result.value);
    }
    expect(BENCH_WEIGHT[2]).toBe(0.1);
  });
});

// ─── The import ─────────────────────────────────────────────────────────────

describe("the chips in an imported team", () => {
  const picks = {
    active_chip: null,
    entry_history: { event: 16, points: 50, total_points: 970, overall_rank: 1, bank: 14, value: 1012, event_transfers: 1, event_transfers_cost: 0 },
    picks: Array.from({ length: 15 }, (_, i) => ({ element: i + 1, position: i + 1, multiplier: i < 11 ? 1 : 0, is_captain: i === 0, is_vice_captain: i === 1 })),
  };
  const entry = { id: 7, name: "My Team", player_first_name: "A", player_last_name: "B", joined_time: "2026-07-23T10:00:00Z", current_event: 16, leagues: { classic: [] } };
  const client = (getEntryHistory?: Client["getEntryHistory"]) =>
    ({
      getEntry: vi.fn(async () => entry),
      getLeagueStandings: vi.fn(async () => Promise.reject(new Error("not used"))),
      getEntryPicks: vi.fn(async () => picks),
      ...(getEntryHistory ? { getEntryHistory } : {}),
    }) as unknown as Client;
  const teamOf = async (c: Client) => (await createHandlers({ client: c }).team("a", "7")).body as TeamAnswer;

  it("come from the team's history, as [chip, gameweek]", async () => {
    const answer = await teamOf(client(async () => ({ current: [], past: [], chips: [{ name: "bboost", event: 1 }, { name: "wildcard", event: 6 }] })));
    expect(answer.chips).toEqual([
      ["bboost", 1],
      ["wildcard", 6],
    ]);
    expect(isTeamAnswer(answer)).toBe(true);
    expect(playedFromHistory("2026-27", answer.chips!).sets).toEqual([["bboost", "wildcard"], []]);
  });

  it("are left out, and the team still answered, when the history can't be read or isn't asked for", async () => {
    const failed = await teamOf(client(async () => Promise.reject(new Error("down"))));
    expect(failed.picks).toHaveLength(15);
    expect("chips" in failed).toBe(false);
    expect(isTeamAnswer(failed)).toBe(true);
    expect("chips" in (await teamOf(client()))).toBe(false);
  });

  it("are checked like the rest of the answer", async () => {
    const answer = await teamOf(client());
    expect(isTeamAnswer({ ...answer, chips: [["bboost", "one"]] })).toBe(false);
    expect(isTeamAnswer({ ...answer, chips: "bboost" })).toBe(false);
  });
});
