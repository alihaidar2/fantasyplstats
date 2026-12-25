import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { DEFAULT_PLAN_OPTIONS, HORIZON_EVIDENCE, LONG_EVIDENCE, LONG_PLAN_SHOWN, needsLongSearch, planBlock, planGameweeks, planInput, publishedPoints, WILDCARD_PLAN_SHOWN, wildcardIn } from "../src/lib/stats/best-plan";
import { decodeToolsData, EMPTY_STATE, type PlannerState, type PositionId, type ToolsData } from "../src/lib/stats/tools";
import { applyViews } from "../src/lib/stats/your-view";
import { clubsOverLimit, inputProblem, type SolverPlayer, type TransferPlan } from "../src/lib/stats/transfer-plan";
import { longInputProblem, longPlanFrom, MAX_PLAN_GAMEWEEKS, solveLongPlans, type LongInput } from "../src/lib/stats/transfer-long";
import { planFrom, solvePlans } from "../src/lib/stats/transfer-solver";
import { LONG_HORIZON, LONG_HORIZON_WEIGHTS } from "../src/lib/stats/projections/constants";
import { checkPlan } from "./plan-rules";

// ─── A small world, as in transfer-solver.test.ts ───────────────────────────
//
// Ids are position × 100 + n. The squad is 101-102, 201-205, 301-305, 401-403, all £5.0m, each expected to
// score 4 in every gameweek (the second goalkeeper, and the last outfield player of each line, 1).

const POSITIONS: [PositionId, number][] = [
  [1, 2],
  [2, 5],
  [3, 5],
  [4, 3],
];
const WEIGHTS: readonly number[] = LONG_HORIZON_WEIGHTS;
const flat = (x: number, weeks = 6) => new Array<number>(weeks).fill(x);

const own = (over: Record<number, Partial<SolverPlayer>> = {}): SolverPlayer[] => {
  let club = 0;
  return POSITIONS.flatMap(([position, count]) =>
    Array.from({ length: count }, (_, i): SolverPlayer => {
      const id = position * 100 + i + 1;
      return { id, position, teamId: (club++ % 8) + 1, price: 50, points: flat(i === count - 1 ? 1 : 4), buyable: true, ...over[id] };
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
const input = (extra: SolverPlayer[], over: Partial<LongInput> = {}, squad = own()): LongInput => ({
  players: [...squad, ...extra],
  squad: SQUAD,
  bank: 0,
  freeTransfers: 1,
  weights: WEIGHTS,
  ...over,
});

// ─── FPL's rules, written on their own, with a Wildcard ─────────────────────

const PLACES: Record<number, number> = { 1: 2, 2: 5, 3: 5, 4: 3 };

/** Checks a plan that may have a Wildcard in it against the rules, and returns what it is worth. */
function checkLongPlan(i: LongInput, plan: TransferPlan): number {
  if (i.wildcard == null) return checkPlan(i, plan);
  const at = new Map(i.players.map((p) => [p.id, p]));
  let squad = new Set(i.squad);
  let bank = i.bank;
  let free = i.freeTransfers;
  let value = 0;
  let paid = 0;
  let moved = false;
  expect(plan.weeks).toHaveLength(i.weights.length);
  plan.weeks.forEach((week, w) => {
    for (const id of week.out) expect(squad.has(id)).toBe(true);
    for (const id of week.in) expect(squad.has(id)).toBe(false);
    expect(week.in.map((id) => at.get(id)!.position)).toEqual(week.out.map((id) => at.get(id)!.position));
    squad = new Set([...[...squad].filter((id) => !week.out.includes(id)), ...week.in]);
    expect([...squad].sort()).toEqual([...week.squad].sort());
    for (const p of [1, 2, 3, 4]) expect([...squad].filter((id) => at.get(id)!.position === p)).toHaveLength(PLACES[p]);
    // More than three from a club can only be left over from before the first transfers, and never in the Wildcard's squad.
    moved ||= week.in.length > 0 || w === i.wildcard;
    if (moved) for (const id of squad) expect([...squad].filter((other) => at.get(other)!.teamId === at.get(id)!.teamId).length).toBeLessThanOrEqual(3);
    for (const id of week.out) bank += at.get(id)!.price;
    for (const id of week.in) bank -= at.get(id)!.price;
    expect(bank).toBeGreaterThanOrEqual(0);
    expect(week.bank).toBe(bank);
    expect(week.freeBefore).toBe(free);
    // The Wildcard: nothing is paid, and the free transfers are as they were.
    const extra = w === i.wildcard ? 0 : Math.max(0, week.in.length - free);
    if (w !== i.wildcard) free = Math.min(5, Math.max(0, free - week.in.length) + 1);
    expect(week).toMatchObject({ paid: extra, freeAfter: free });
    paid += extra;
    expect(new Set(week.starters).size).toBe(11);
    expect(week.starters).toContain(week.captain);
    const points = (id: number) => at.get(id)!.points[w];
    const xi = week.starters.reduce((sum, id) => sum + points(id), 0) + points(week.captain);
    const bench = week.bench.reduce((sum, id) => sum + points(id) * (at.get(id)!.position === 1 ? 0 : 0.1), 0);
    value += i.weights[w] * (xi + bench) - 4 * extra;
  });
  expect(paid).toBeLessThanOrEqual(i.maxHits ?? 0);
  expect(plan.paid).toBe(paid);
  expect(plan.value).toBeCloseTo(value, 4);
  return value;
}

/** The best value there is, by trying every squad in every gameweek. Only for small worlds. */
function tryEverything(i: LongInput): number {
  const byId = new Map(i.players.map((p) => [p.id, p]));
  const budget = i.bank + i.squad.reduce((sum, id) => sum + byId.get(id)!.price, 0);
  const lineup = (squad: number[], w: number) => {
    let best = -Infinity;
    for (let mask = 0; mask < 1 << 15; mask++) {
      let n = 0;
      for (let b = mask; b; b &= b - 1) n++;
      if (n !== 11) continue;
      const lines = [0, 0, 0, 0];
      let sum = 0;
      let top = 0;
      squad.forEach((id, k) => {
        const p = byId.get(id)!;
        const x = p.points[w];
        if ((mask >> k) & 1) {
          lines[p.position - 1]++;
          sum += x;
          top = Math.max(top, x);
        } else sum += p.position === 1 ? 0 : 0.1 * x;
      });
      if (lines[0] !== 1 || lines[1] < 3 || lines[2] < 2 || lines[3] < 1) continue;
      best = Math.max(best, sum + top);
    }
    return best;
  };
  const worths = new Map<string, number>();
  const worth = (squad: number[], w: number) => {
    const key = `${w}:${squad.join()}`;
    if (!worths.has(key)) worths.set(key, lineup(squad, w));
    return worths.get(key)!;
  };
  // Every legal squad within the money, from the players there are.
  const squads: number[][] = [];
  const pool = POSITIONS.map(([position]) => i.players.filter((p) => p.position === position).map((p) => p.id));
  const subsets = (list: number[], size: number): number[][] =>
    size === 0 ? [[]] : list.length < size ? [] : [...subsets(list.slice(1), size - 1).map((s) => [list[0], ...s]), ...subsets(list.slice(1), size)];
  const lines = POSITIONS.map(([, count], l) => subsets(pool[l], count));
  for (const g of lines[0]) for (const d of lines[1]) for (const m of lines[2]) for (const f of lines[3]) {
    const squad = [...g, ...d, ...m, ...f];
    const clubs = new Map<number, number>();
    let cost = 0;
    for (const id of squad) {
      cost += byId.get(id)!.price;
      clubs.set(byId.get(id)!.teamId, (clubs.get(byId.get(id)!.teamId) ?? 0) + 1);
    }
    if (cost <= budget && [...clubs.values()].every((n) => n <= 3)) squads.push(squad);
  }
  const start = [...i.squad].sort((a, b) => a - b);
  const memo = new Map<string, number>();
  const visit = (squad: number[], w: number, free: number, hits: number): number => {
    if (w === i.weights.length) return 0;
    const key = `${w}:${free}:${hits}:${squad.join()}`;
    if (memo.has(key)) return memo.get(key)!;
    const now = new Set(squad);
    let best = -Infinity;
    const wild = w === i.wildcard;
    // The squad may stand as it is, whatever its clubs, until something is bought.
    const standing = squad.join() === start.join() && !wild && !squads.some((next) => next.join() === start.join()) ? [start] : [];
    for (const next of [...squads, ...standing]) {
      const made = next.filter((id) => !now.has(id)).length;
      const paid = wild ? 0 : Math.max(0, made - free);
      if (hits + paid > (i.maxHits ?? 0)) continue;
      const after = wild ? free : Math.min(5, Math.max(0, free - made) + 1);
      best = Math.max(best, i.weights[w] * worth(next, w) - 4 * paid + visit(next, w + 1, after, hits + paid));
    }
    memo.set(key, best);
    return best;
  };
  return visit(start, 0, i.freeTransfers, 0);
}

const solved = (i: LongInput) => {
  const plans = solveLongPlans(i);
  for (const plan of [plans.best, ...plans.alternatives, ...(plans.roll ? [plans.roll] : [])]) checkLongPlan(i, plan);
  checkPlan({ ...i, wildcard: undefined } as LongInput, plans.stay);
  return plans;
};

describe("a plan over six gameweeks, on cases worked out by hand", () => {
  it("covers six gameweeks with the weights the evidence gave", () => {
    expect(MAX_PLAN_GAMEWEEKS).toBe(LONG_HORIZON);
    expect(WEIGHTS).toEqual([1, 0.85, 0.8, 0.7, 0.7, 0.65]);
    const { best, stay } = solved(input([market(311, flat(6))]));
    expect(best.weeks).toHaveLength(6);
    expect(best.weeks[0]).toMatchObject({ out: [305], in: [311], captain: 311 });
    // +2 in the XI, +2 as captain and 0.3 on the bench, in each of six gameweeks.
    expect(best.value - stay.value).toBeCloseTo(4.3 * WEIGHTS.reduce((a, b) => a + b, 0), 6);
    expect(best.weeks.map((w) => w.freeAfter)).toEqual([1, 2, 3, 4, 5, 5]);
  });

  it("waits for a player whose points come in the fifth gameweek, which three gameweeks can't see", () => {
    // 311 is ahead from the next gameweek, 211 only from the fifth: both are bought, each when it starts to pay.
    const late = market(211, [0, 0, 0, 0, 9, 9], { teamId: 16 });
    const now = market(311, flat(6));
    const six = solved(input([now, late]));
    expect(six.best.weeks.map((w) => w.in)).toEqual([[311], [], [], [], [211], []]);
    const three = solvePlans({ ...input([now, late]), weights: WEIGHTS.slice(0, 3) });
    expect(three.best.weeks.map((w) => w.in)).toEqual([[311], [], []]);
  });

  it("saves the free transfers for two players who only pay together later", () => {
    // 311 costs £1.0m more than the bank has; selling 205 for the cheaper 211 pays for him. Both come good in the fourth gameweek only.
    const dear = market(311, [0, 0, 0, 9, 9, 9], { price: 60 });
    const cheap = market(211, [0, 0, 0, 1, 1, 1], { price: 40, teamId: 16 });
    const { best } = solved(input([dear, cheap]));
    expect(best.weeks[3].in.sort()).toEqual([211, 311]);
    expect(best.weeks[3]).toMatchObject({ paid: 0, freeBefore: 4 });
    expect(best.transfers).toBe(2);
  });

  it("pays for a transfer only when allowed, and never more than allowed", () => {
    const two = [market(211, flat(9)), market(311, flat(9), { teamId: 16 })];
    expect(solved(input(two)).best.weeks.map((w) => w.in.length)).toEqual([1, 1, 0, 0, 0, 0]);
    const paying = solved(input(two, { maxHits: 1 }));
    expect(paying.best.weeks[0]).toMatchObject({ paid: 1 });
    expect(paying.best.weeks[0].in.sort()).toEqual([211, 311]);
    expect(solved(input(two, { maxTransfers: 1 })).best.transfers).toBe(1);
  });

  it("keeps, avoids and leaves alone what the options say", () => {
    const better = [market(311, flat(9)), market(312, flat(8), { teamId: 16 })];
    expect(solved(input(better, { avoid: [311] })).best.weeks[0].in).toEqual([312]);
    expect(solved(input(better, { keep: [305] })).best.weeks[0].out).not.toContain(305);
    expect(solved(input([market(311, flat(9), { buyable: false })])).best.transfers).toBe(0);
    expect(solved(input(better, { justSold: [311] })).best.weeks[0].in).toEqual([312]);
  });

  it("gives the plan that rolls the first transfer beside the best one", () => {
    const { best, roll, stay } = solved(input([market(311, flat(6))]));
    expect(roll!.weeks[0].in).toEqual([]);
    expect(roll!.weeks[1].in).toEqual([311]);
    expect(roll!.value).toBeLessThan(best.value);
    expect(roll!.value).toBeGreaterThan(stay.value);
  });

  it("is worked out by the exact solver's own rules when there is no Wildcard", () => {
    const i = input([market(311, flat(6))]);
    const squads = solved(i).best.weeks.map((w) => w.squad);
    expect(longPlanFrom(i, squads)).toEqual(planFrom(i, squads));
  });
});

describe("a Wildcard in the plan", () => {
  const stars = [
    market(111, flat(7), { teamId: 11 }),
    market(211, flat(7), { teamId: 11 }),
    market(212, flat(7), { teamId: 12 }),
    market(311, flat(7), { teamId: 12 }),
    market(312, flat(7), { teamId: 13 }),
    market(411, flat(7), { teamId: 13 }),
  ];

  it("changes as many players as it likes in its gameweek, for nothing, and keeps the free transfers", () => {
    const { best } = solved(input(stars, { wildcard: 2, freeTransfers: 2, maxTransfers: 0 }));
    expect(best.weeks.map((w) => w.in.length)).toEqual([0, 0, 6, 0, 0, 0]);
    expect(best.paid).toBe(0);
    // Two before, three after a gameweek without a transfer, still three after the Wildcard (none is added for it), then one more a gameweek.
    expect(best.weeks.map((w) => w.freeBefore)).toEqual([2, 3, 4, 4, 5, 5]);
    expect(best.weeks[2].freeAfter).toBe(4);
  });

  it("uses the free transfers before and after it as well", () => {
    const { best } = solved(input(stars, { wildcard: 1 }));
    // One of the six comes a gameweek early with the free transfer; the Wildcard brings the rest.
    expect(best.weeks[0].in).toHaveLength(1);
    expect(best.weeks[1].in).toHaveLength(5);
    expect(best.weeks[0].paid + best.weeks[1].paid).toBe(0);
  });

  it("holds a player bought before the Wildcard only until it", () => {
    // 311 is the best midfielder now and worthless from the third gameweek, when the Wildcard is played.
    const short = market(311, [9, 9, 0, 0, 0, 0], { teamId: 14 });
    const { best } = solved(input([...stars.filter((p) => p.id !== 311), short], { wildcard: 2 }));
    expect(best.weeks[0].in).toEqual([311]);
    expect(best.weeks[2].out).toContain(311);
  });

  it("keeps to the money and to three a club", () => {
    const dear = stars.map((p) => ({ ...p, price: 60 }));
    const some = solved(input(dear, { wildcard: 0, bank: 20, maxTransfers: 0 }));
    expect(some.best.weeks[0].in).toHaveLength(2);
    expect(some.best.weeks[0].bank).toBe(0);
    const oneClub = stars.map((p) => ({ ...p, teamId: 11 }));
    expect(solved(input(oneClub, { wildcard: 0, maxTransfers: 0 })).best.weeks[0].in).toHaveLength(3);
  });

  it("has no plan that rolls when it is played at once, and says which inputs it can't plan", () => {
    expect(solved(input(stars, { wildcard: 0 })).roll).toBeNull();
    expect(longInputProblem(input(stars, { wildcard: 6 }))).toMatch(/Wildcard/);
    expect(longInputProblem(input(stars, { wildcard: 0, chip: "bench" }))).toMatch(/chips/);
    expect(longInputProblem(input(stars, { wildcard: 1, chip: "bench" }))).toBeNull();
    expect(longInputProblem(input(stars, { weights: [...WEIGHTS, 0.6] }))).toMatch(/6 gameweeks/);
    expect(() => solveLongPlans(input(stars, { wildcard: 9 }))).toThrow(/Wildcard/);
  });
});

// ─── Against trying everything, and against the exact search ────────────────

const randomWorld = (seed: number, weeks: number, extras: number) => {
  let state = seed;
  const random = (n: number) => (state = (state * 48271) % 2147483647) % n;
  const vary = (p: SolverPlayer): SolverPlayer => ({
    ...p,
    price: 40 + random(5) * 10,
    points: Array.from({ length: weeks }, () => (random(10) === 0 ? 0 : random(800) / 100)),
  });
  const ids = [111, 211, 212, 311, 312, 411, 213, 313].slice(0, extras);
  return { random, squad: own().map(vary), extra: ids.map((id) => vary(market(id, [], { teamId: 1 + random(8) }))) };
};

describe("the longer search against trying everything", () => {
  it("finds the best value in small random worlds, with and without a Wildcard", () => {
    let exact = 0;
    let cases = 0;
    let short = 0;
    for (let round = 0; round < 36; round++) {
      const weeks = 2 + (round % 5);
      const { random, squad, extra } = randomWorld(100 + round, weeks, 3 + (round % 3));
      const wildcard = round % 3 === 2 ? random(weeks) : null;
      const i = input(extra, { weights: WEIGHTS.slice(0, weeks), bank: random(3) * 10, freeTransfers: random(3), maxHits: random(2), wildcard }, squad);
      if (inputProblem(i)) continue;
      const best = tryEverything(i);
      const found = checkLongPlan(i, solveLongPlans(i, 0).best);
      // Never more than there is, and it is a real plan.
      expect(found).toBeLessThanOrEqual(best + 1e-6);
      cases++;
      if (best - found < 1e-6) exact++;
      short = Math.max(short, best - found);
    }
    expect(cases).toBeGreaterThanOrEqual(30);
    // Not proven best: in these worlds, where a player's points swing wildly from one gameweek to the next, it
    // misses the best plan now and then, by little.
    expect(exact / cases).toBeGreaterThanOrEqual(0.9);
    expect(short).toBeLessThan(0.75);
    // A narrow search is worse: the width is doing something.
    const narrow = (round: number) => {
      const { random, squad, extra } = randomWorld(100 + round, 2 + (round % 5), 3 + (round % 3));
      const i = input(extra, { weights: WEIGHTS.slice(0, 2 + (round % 5)), bank: random(3) * 10, freeTransfers: random(3), maxHits: random(2) }, squad);
      return solveLongPlans(i, 0).best.value - solveLongPlans(i, 0, { beam: 1 }).best.value;
    };
    expect([3, 4, 19].map(narrow).every((gap) => gap >= 0)).toBe(true);
  }, 240_000);
});

describe("the longer search against the exact one, on one to three gameweeks", () => {
  it("finds the same best plan's value in bigger random worlds", () => {
    let same = 0;
    let cases = 0;
    for (let round = 0; round < 30; round++) {
      const weeks = 1 + (round % 3);
      const { random, squad, extra } = randomWorld(500 + round, weeks, 8);
      // More to choose from than trying everything can manage.
      let state = 900 + round;
      const more = Array.from({ length: 24 }, (_, n) => {
        const next = (k: number) => (state = (state * 48271) % 2147483647) % k;
        const position = (1 + (n % 4)) as PositionId;
        return market(position * 100 + 30 + n, Array.from({ length: weeks }, () => next(900) / 100), { price: 40 + next(7) * 10, teamId: 1 + next(16) });
      });
      const i = input([...extra, ...more], { weights: WEIGHTS.slice(0, weeks), bank: random(4) * 10, freeTransfers: random(4), maxHits: random(3) }, squad);
      if (inputProblem(i)) continue;
      const exact = solvePlans(i, 0).best.value;
      const found = checkPlan(i, solveLongPlans(i, 0).best);
      expect(found).toBeLessThanOrEqual(exact + 1e-6);
      // Within half a point of the proven best at worst.
      expect(exact - found).toBeLessThan(0.5);
      cases++;
      if (exact - found < 1e-6) same++;
    }
    expect(same / cases).toBeGreaterThanOrEqual(0.8);
  }, 240_000);
});

describe("a longer plan from a squad with more than three from one club", () => {
  // Club 1 has four: a player of the squad moved there.
  const four = own({ 101: { teamId: 1 }, 201: { teamId: 1 }, 301: { teamId: 1 }, 401: { teamId: 1 }, 204: { teamId: 9 }, 302: { teamId: 9 } });
  const five = four.map((p) => (p.id === 402 ? { ...p, teamId: 1 } : p));

  it("keeps them all while nothing is worth buying, and sells one with the first transfer", () => {
    expect(clubsOverLimit(four)).toEqual(new Map([[1, 4]]));
    expect(solved(input([], {}, four)).best.transfers).toBe(0);
    // 305 is the one he would replace, but FPL wouldn't confirm a transfer that leaves all four.
    expect(solved(input([market(311, flat(6))], {}, four)).best.weeks[0]).toMatchObject({ out: [301], in: [311] });
    expect(solved(input([market(311, flat(6))], { keep: [301] }, four)).best.transfers).toBe(0);
  });

  it("waits until it has the transfers to sell two of five together, or pays for one", () => {
    const better = [market(211, flat(6)), market(311, flat(6), { teamId: 16 }), market(411, flat(6), { teamId: 17 })];
    expect(solved(input(better, {}, five)).best.weeks.map((w) => w.in.length)).toEqual([0, 2, 1, 0, 0, 0]);
    const stars = better.map((p) => ({ ...p, points: flat(12) }));
    expect(solved(input(stars, { maxHits: 1 }, five)).best.weeks[0]).toMatchObject({ paid: 1, in: expect.objectContaining({ length: 2 }) });
  });

  it("goes back to three with a Wildcard, even when nobody better is for sale", () => {
    const i = input([market(211, flat(3)), market(311, flat(0.5))], { wildcard: 2 }, four);
    const { best } = solved(i);
    expect(best.weeks.map((w) => w.in.length)).toEqual([0, 0, 1, 0, 0, 0]);
    // 201 for 211 costs a point a gameweek, and 301 for 311 more.
    expect(best.weeks[2]).toMatchObject({ out: [201], in: [211] });
    // Not when all four are to be kept, or when there is nobody to buy.
    expect(longInputProblem({ ...i, keep: [101, 201, 301, 401] })).toMatch(/3 players from a club at most/);
    expect(longInputProblem({ ...i, keep: [101, 201, 301] })).toBeNull();
    expect(() => solveLongPlans(input([], { wildcard: 0 }, four))).toThrow(/no squad a Wildcard could pick/);
  });

  it("finds the best value in most small random worlds, never an illegal plan or more than there is", () => {
    let exact = 0;
    let cases = 0;
    for (let round = 0; round < 16; round++) {
      const weeks = 1 + (round % 4);
      const { random, squad, extra } = randomWorld(900 + round, weeks, 5);
      const full = round % 2 === 0 ? four : five;
      const wildcard = round % 3 === 2 ? random(weeks) : null;
      const i = input(
        extra,
        { weights: WEIGHTS.slice(0, weeks), bank: 10 + random(3) * 10, freeTransfers: 1 + random(2), maxHits: random(2), wildcard },
        squad.map((p, k) => ({ ...p, teamId: full[k].teamId })),
      );
      const best = tryEverything(i);
      // So few players for sale that no squad is back at three within the money.
      if (best === -Infinity) {
        expect(() => solveLongPlans(i)).toThrow(/no squad a Wildcard could pick/);
        continue;
      }
      const found = checkLongPlan(i, solved(i).best);
      expect(found).toBeLessThanOrEqual(best + 1e-6);
      // Further out than for an ordinary squad: the worst of these has five from a club and a Wildcard.
      expect(best - found).toBeLessThan(3);
      cases++;
      if (best - found < 1e-6) exact++;
    }
    expect(exact / cases).toBeGreaterThanOrEqual(0.75);
  }, 240_000);
});

// ─── In the planner ─────────────────────────────────────────────────────────

const world = (extra: SolverPlayer[], further = true): ToolsData => {
  const players = [...own(), ...extra];
  return decodeToolsData({
    v: 1,
    generatedAt: "2026-12-23T00:00:00Z",
    season: "2026-27",
    gameweeks: [18, 19, 20, 21, 22, 23],
    teams: Array.from({ length: 20 }, (_, i) => [i + 1, `T${i + 1}`, `Team ${i + 1}`]),
    fixtures: Object.fromEntries(Array.from({ length: 20 }, (_, i) => [String(i + 1), Array.from({ length: 6 }, () => [[((i + 1) % 20) + 1, 1, 3]])])),
    fields: [],
    players: players.map((p) => [p.id, `P${p.id}`, "", p.teamId, p.position, p.price, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, p.buyable ? "a" : "i"]),
    codes: players.map((p) => 1000 + p.id),
    projections: {
      model: "test",
      gameweek: 18,
      gameweeks: [18, 19, 20],
      weights: [1, 0.85, 0.8],
      ...(further ? { further: { gameweeks: [21, 22, 23], weights: [0.7, 0.7, 0.65] } } : {}),
      players: players.map((p) => [p.id, 1, p.points[0], 0, p.points[1], p.points[2], ...(further ? p.points.slice(3, 6) : [])]),
    },
  });
};
const starters = SQUAD.filter((id) => ![102, 205, 305, 403].includes(id));
const state = (over: Partial<PlannerState> = {}): PlannerState => ({ ...EMPTY_STATE, mode: "transfers", squad: SQUAD, starters, captain: 301, vice: 302, bank: 0, freeTransfers: 1, ...over });

describe("a longer plan in the planner", () => {
  const late = market(311, [0, 0, 0, 9, 9, 9]);

  it("offers the further gameweeks only when the data has them", () => {
    expect(planGameweeks(world([late]), true)).toEqual([18, 19, 20, 21, 22, 23]);
    expect(planGameweeks(world([late]), false)).toEqual([18, 19, 20]);
    expect(planGameweeks(world([late], false), true)).toEqual([18, 19, 20]);
    expect(publishedPoints(world([late]))!.get(311)).toEqual([0, 0, 0, 9, 9, 9]);
    expect(publishedPoints(world([late], false))!.get(311)).toEqual([0, 0, 0]);
  });

  it("asks for three gameweeks exactly as before, and for six with the further weights", () => {
    const data = world([late]);
    const three = planInput(state(), data, { ...DEFAULT_PLAN_OPTIONS, horizon: 3 })!;
    expect(three.weights).toEqual([1, 0.85, 0.8]);
    expect(three.players.find((p) => p.id === 311)!.points).toEqual([0, 0, 0]);
    expect("wildcard" in three).toBe(false);
    expect(needsLongSearch(three)).toBe(false);
    // The same input a file without the further gameweeks gives.
    expect(three).toEqual(planInput(state(), world([late], false), { ...DEFAULT_PLAN_OPTIONS, horizon: 3 }));

    const six = planInput(state(), data, { ...DEFAULT_PLAN_OPTIONS, horizon: 6 })!;
    expect(six.weights).toEqual([...WEIGHTS]);
    expect(six.players.find((p) => p.id === 311)!.points).toEqual([0, 0, 0, 9, 9, 9]);
    expect(needsLongSearch(six)).toBe(true);
    // Six gameweeks see the player three can't.
    expect(solveLongPlans(six).best.weeks[3].in).toEqual([311]);
    expect(solvePlans(three).best.transfers).toBe(0);
    // A file that stops at three gameweeks plans three, whatever is asked.
    expect(planInput(state(), world([late], false), { ...DEFAULT_PLAN_OPTIONS, horizon: 6 })!.weights).toHaveLength(3);
  });

  it("puts a Wildcard in the gameweek asked for, and nowhere when that gameweek isn't planned", () => {
    const data = world([late]);
    const wild = planInput(state(), data, { ...DEFAULT_PLAN_OPTIONS, horizon: 3, wildcard: 1 })!;
    expect(wild.wildcard).toBe(1);
    expect(needsLongSearch(wild)).toBe(true);
    expect("wildcard" in planInput(state(), data, { ...DEFAULT_PLAN_OPTIONS, horizon: 2, wildcard: 2 })!).toBe(false);
    expect("wildcard" in planInput(state(), data, { ...DEFAULT_PLAN_OPTIONS, wildcard: null })!).toBe(false);
    expect(planBlock(state({ chip: "wildcard" }), data)).toMatch(/Wildcard/);
  });

  it("carries a visitor's own figures into the further gameweeks, and leaves the first three as they were", () => {
    const data = world([market(311, [4, 4, 4, 4, 4, 4])]);
    const code = 1000 + 311;
    const before = applyViews(world([market(311, [4, 4, 4, 4, 4, 4])], false), new Map([[code, { points: 8, all: true }]]));
    const after = applyViews(data, new Map([[code, { points: 8, all: true }]]));
    expect(after.byId.get(311)!.xpWeeks).toEqual(before.byId.get(311)!.xpWeeks);
    expect(after.byId.get(311)!.xp3).toBe(before.byId.get(311)!.xp3);
    // Twice the site's figure now, so twice it in every later gameweek too.
    expect(after.byId.get(311)!.xpFurther).toEqual([8, 8, 8]);
    expect(applyViews(data, new Map([[code, { points: 8, all: false }]])).byId.get(311)!.xpFurther).toEqual([4, 4, 4]);
    expect(publishedPoints(after)!.get(311)).toEqual([8, 8, 8, 8, 8, 8]);
  });
});

// ─── What the page says, and the test it rests on ───────────────────────────

describe("the six-gameweek test's figures on the page", () => {
  interface Cell { value: number; low: number; high: number }
  const summary = JSON.parse(readFileSync("evals/long-plan/summary.json", "utf8")) as {
    starts: number[];
    squadWindows: number;
    table: { label: string; weeks: Record<string, Cell> }[];
  };
  const six = (label: string) => summary.table.find((row) => row.label === label)!.weeks["6"];
  const rounded = ({ value, low, high }: Cell) => ({ value: Math.round(value * 10) / 10, low: Math.round(low * 10) / 10, high: Math.round(high * 10) / 10 });

  it("are the recorded run's", () => {
    expect(summary.starts).toEqual([5, 6, 7, 8, 9, 10, 11]);
    expect([LONG_EVIDENCE.from, LONG_EVIDENCE.to, LONG_EVIDENCE.squadWindows]).toEqual([5, 11, summary.squadWindows]);
    expect(LONG_EVIDENCE.sixMinusThree).toEqual(rounded(six("Six minus Three")));
    expect(LONG_EVIDENCE.sixMinusNone).toEqual(rounded(six("Six minus None")));
    expect(LONG_EVIDENCE.threeMinusNone).toEqual(rounded(six("Three minus None")));
    expect(LONG_EVIDENCE.oneMinusThree).toEqual(rounded(six("One minus Three")));
    expect(LONG_EVIDENCE.sixMinusManager).toEqual(rounded(six("Six minus the manager")));
    expect(LONG_EVIDENCE.wildcardMinusSix).toEqual(rounded(six("Six with a Wildcard minus Six")));
  });

  it("decide what ships by the rule written before the run", () => {
    const t = LONG_EVIDENCE.sixMinusThree;
    // Rule 1: clearly worse (the whole interval below zero) means off the page. Rule 3: at least level means the default.
    expect(LONG_PLAN_SHOWN).toBe(!(t.high < 0));
    expect(DEFAULT_PLAN_OPTIONS.horizon).toBe(t.value >= 0 ? 6 : 3);
    expect(WILDCARD_PLAN_SHOWN).toBe(!(LONG_EVIDENCE.wildcardMinusSix.high < 0));
  });
});

describe("the test of one gameweek or three", () => {
  interface Result { starts: number; blocks: { value: number; low: number; high: number } }
  const summary = JSON.parse(readFileSync("evals/one-vs-three/summary.json", "utf8")) as {
    starts: number;
    squadWindows: number;
    comparisons: Record<string, Record<string, Result>>;
    runOn: Record<string, Result>;
  };
  const main = summary.comparisons["one minus three"]["6"].blocks;
  const runOn = summary.runOn["one minus three"].blocks;
  const tenths = ({ value, low, high }: Result["blocks"]) => ({ value: Math.round(value * 10) / 10, low: Math.round(low * 10) / 10, high: Math.round(high * 10) / 10 });

  it("has the recorded run's figures on the page", () => {
    expect([HORIZON_EVIDENCE.starts, HORIZON_EVIDENCE.squadWindows]).toEqual([summary.starts, summary.squadWindows]);
    expect(HORIZON_EVIDENCE.oneMinusThree).toEqual(tenths(main));
    expect(HORIZON_EVIDENCE.runOn).toEqual(tenths(runOn));
  });

  it("decides the default by the rule written before the run", () => {
    expect(DEFAULT_PLAN_OPTIONS.horizon).toBe(main.low > 0 && runOn.value > 0 ? 1 : 3);
  });
});

describe("the Wildcard a plan can have", () => {
  const planner = (chip: "none" | "triple") => ({ mode: "transfers" as const, chip });
  it("gives way in the next gameweek to a chip set in the planner", () => {
    expect(wildcardIn({ wildcard: 0 }, planner("none"), 6)).toBe(0);
    expect(wildcardIn({ wildcard: 0 }, planner("triple"), 6)).toBeNull();
    expect(wildcardIn({ wildcard: 1 }, planner("triple"), 6)).toBe(1);
    expect(wildcardIn({ wildcard: 4 }, planner("none"), 3)).toBeNull();
    expect(wildcardIn({}, planner("none"), 3)).toBeNull();
  });
});
