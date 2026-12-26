import { describe, expect, it } from "vitest";
import { applyFirstMove, DEFAULT_PLAN_OPTIONS, lineupChange, planBlock, planInput, publishedPoints } from "../src/lib/stats/best-plan";
import {
  checkSquad,
  decodeToolsData,
  EMPTY_STATE,
  keepBlockReason,
  resultingSquad,
  startTransfers,
  transferSummary,
  type PlannerState,
  type PositionId,
  type ToolsData,
  type ToolsDataFile,
} from "../src/lib/stats/tools";
import { clubsOverLimit, inputProblem, type SolveInput, type SolverPlayer } from "../src/lib/stats/transfer-plan";
import { bestLineup, mostTransfers, sameFirstMove, solvePlans, worthBuying } from "../src/lib/stats/transfer-solver";
import { checkPlan } from "./plan-rules";

// ─── A small world ──────────────────────────────────────────────────────────
//
// Ids are position × 100 + n. The squad is 101-102, 201-205, 301-305, 401-403,
// all £5.0m, each from a club with at most two of them, each expected to score
// 4 in every gameweek (the second goalkeeper, and the last outfield player of
// each line, 1). The best XI is 1-4-4-2: 11 × 4, one of them twice: 48.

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
const solved = (i: SolveInput) => {
  const plans = solvePlans(i);
  for (const plan of [plans.best, plans.stay, ...plans.alternatives]) checkPlan(i, plan);
  return plans;
};
const moves = (i: SolveInput) => solved(i).best.weeks.map((w) => [w.out, w.in]);

describe("the transfer solver on cases worked out by hand", () => {
  it("buys the one better player at once, and is worth the difference", () => {
    // 311 scores 6 where the squad's midfielders score 4: +2 in the XI and +2 as captain, each gameweek.
    const { best, stay } = solved(input([market(311, [6, 6, 6])]));
    // The weakest midfielder (305, 1 on the bench) makes way: the XI gains a 6 for a 4, and the 4 it
    // replaces moves to the bench for the 1.
    expect(best.weeks[0]).toMatchObject({ out: [305], in: [311], captain: 311, paid: 0, bank: 0, freeAfter: 1 });
    expect(best.weeks.slice(1).every((w) => w.in.length === 0)).toBe(true);
    expect(best.value - stay.value).toBeCloseTo((2 + 2 + 0.1 * 3) * (1 + 0.85 + 0.8), 6);
    expect(stay.weeks[0].points).toBe(48);
    expect(stay.value).toBeCloseTo((48 + 0.1 * 3) * 2.65, 6);
  });

  it("does nothing when nothing is better: the transfer is rolled", () => {
    const { best, stay, roll, alternatives } = solved(input([market(311, [4, 4, 4]), market(411, [1, 1, 1])], { maxHits: 2, freeTransfers: 2 }, own({ 305: { points: [4, 4, 4] } })));
    expect(best.transfers).toBe(0);
    expect(best.value).toBe(stay.value);
    expect(roll).toBe(best);
    expect(best.weeks.map((w) => w.freeAfter)).toEqual([3, 4, 5]);
    // The others begin with a transfer, and are no better.
    for (const other of alternatives) {
      expect(other.weeks[0].in.length).toBeGreaterThan(0);
      expect(other.value).toBeLessThanOrEqual(best.value);
    }
  });

  it("waits for a player whose points come later", () => {
    // 311 is only worth having in the third gameweek; the free transfer is needed for 211 now.
    const plan = moves(input([market(211, [9, 9, 9]), market(311, [0, 0, 9], { teamId: 16 })]));
    expect(plan[0]).toEqual([[205], [211]]);
    expect(plan[1]).toEqual([[], []]);
    expect(plan[2][1]).toEqual([311]);
  });

  it("pays for a transfer when it adds more than 4 points, only if allowed", () => {
    const two = [market(211, [9, 0, 0]), market(311, [9, 0, 0], { teamId: 16 })];
    const one = { weights: [1] };
    expect(solved(input(two, one)).best).toMatchObject({ transfers: 1, paid: 0 });
    const paying = solved(input(two, { ...one, maxHits: 1 }));
    // The second adds 5 to the XI (a 9 for a 4) and 0.3 on the bench, for 4.
    expect(paying.best).toMatchObject({ transfers: 2, paid: 1 });
    expect(paying.best.value - paying.stay.value).toBeCloseTo(5 + 5 + 5 + 0.6 - 4, 6);
    // Adding 3.9 isn't enough.
    const less = [market(211, [9, 0, 0]), market(311, [7.6, 0, 0], { teamId: 16 })];
    expect(solved(input(less, { ...one, maxHits: 1 })).best.paid).toBe(0);
  });

  it("keeps to the money, carrying the bank from one gameweek to the next", () => {
    const dear = market(311, [9, 9, 9], { price: 60 });
    expect(solved(input([dear], { bank: 9 })).best.transfers).toBe(0);
    expect(solved(input([dear], { bank: 10 })).best.weeks[0].in).toEqual([311]);
    // Selling a defender for a cheaper one frees the money, a gameweek later.
    const plan = solved(input([dear, market(211, [4, 4, 4], { price: 40, teamId: 16 })]));
    expect(plan.best.weeks.map((w) => w.in)).toEqual([[211], [311], []]);
    expect(plan.best.weeks.map((w) => w.bank)).toEqual([10, 0, 0]);
  });

  it("keeps to three from a club", () => {
    // 311 plays for club 1, which has three players here: only one of them can make way for him.
    const squad = own({ 101: { teamId: 1 }, 205: { teamId: 1 }, 301: { teamId: 1, points: [5, 5, 5] }, 302: { teamId: 9 } });
    const clubOne = squad.filter((p) => p.teamId === 1).map((p) => p.id);
    expect(clubOne).toHaveLength(3);
    const { best } = solved(input([market(311, [9, 9, 9], { teamId: 1 })], { weights: [1] }, squad));
    expect(best.weeks[0]).toMatchObject({ out: [301], in: [311] });
  });

  it("knows a double from a blank", () => {
    // 311 plays twice next gameweek and not at all after it: worth it for one gameweek, not kept for his own sake.
    const i = input([market(311, [9, 0, 0]), market(312, [0, 6, 6], { teamId: 16 })]);
    expect(moves(i)).toEqual([
      [[305], [311]],
      [[311], [312]],
      [[], []],
    ]);
    // A squad player with a blank is benched for it, not sold.
    const blank = solved(input([], {}, own({ 301: { points: [4, 0, 4] } })));
    expect(blank.best.weeks[1].starters).not.toContain(301);
    expect(blank.best.weeks[2].starters).toContain(301);
  });

  it("does what the options say", () => {
    const good = [market(311, [9, 9, 9]), market(312, [8, 8, 8], { teamId: 16 })];
    expect(moves(input(good, { avoid: [311] }))[0][1]).toEqual([312]);
    expect(solved(input(good, { maxTransfers: 1 })).best.transfers).toBe(1);
    expect(solved(input(good, { maxTransfers: 0 })).best.transfers).toBe(0);
    const kept = solved(input(good, { keep: [305, 304] })).best;
    expect(kept.weeks.flatMap((w) => w.out).some((id) => id === 305 || id === 304)).toBe(false);
    expect(solved(input(good, { keep: SQUAD })).best.transfers).toBe(0);
    // Someone FPL has flagged is never bought, but one who is in the squad can stay.
    expect(solved(input([market(311, [9, 9, 9], { buyable: false })], {}, own({ 301: { buyable: false } }))).best.transfers).toBe(0);
    // Bought or sold already this gameweek: he stays, or stays out, until the next.
    const now = solved(input(good, { justSold: [311], justBought: [305] })).best;
    expect(now.weeks[0].in).toEqual([312]);
    expect(now.weeks[0].out).not.toContain(305);
  });

  it("counts a Triple Captain and a Bench Boost in the first gameweek", () => {
    const star = [market(311, [9, 9, 9])];
    const plain = solved(input(star)).best.weeks[0].points;
    const triple = solved(input(star, { chip: "triple" })).best;
    expect(triple.weeks[0].points).toBe(plain + 9);
    expect(triple.weeks[1].points).toBe(plain);
    // With the bench counted in full, a 4 on it is worth buying for a 1.
    const boost = solved(input([market(411, [4, 0, 0])], { chip: "bench", weights: [1] }));
    expect(boost.best.weeks[0]).toMatchObject({ out: [403], in: [411] });
    expect(boost.best.value - boost.stay.value).toBeCloseTo(3, 6);
  });

  it("separates equal plans by the fewest transfers", () => {
    // 311 and 312 are the same; and there is no reason to sell one of them for the other later.
    const twins = solved(input([market(311, [6, 6, 6]), market(312, [6, 6, 6], { teamId: 16 })], { freeTransfers: 1, maxTransfers: 1 }));
    expect(twins.best.weeks[0].in).toEqual([311]);
    expect(twins.best.transfers).toBe(1);
    // Asked again, it says the same.
    expect(solvePlans(input([market(311, [6, 6, 6]), market(312, [6, 6, 6], { teamId: 16 })], { maxTransfers: 1 })).best).toEqual(twins.best);
  });

  it("rolls free transfers up to five", () => {
    const { stay } = solved(input([], { freeTransfers: 4 }));
    expect(stay.weeks.map((w) => [w.freeBefore, w.freeAfter])).toEqual([
      [4, 5],
      [5, 5],
      [5, 5],
    ]);
    expect(mostTransfers(input([], { freeTransfers: 5, maxHits: 9 }))).toBe(5 + 2 + 4);
  });

  it("offers other first moves within a point, and rolling the transfer always", () => {
    const { best, alternatives, roll } = solved(
      input([market(311, [9, 9, 9]), market(211, [8.9, 8.9, 8.9], { teamId: 16 }), market(411, [5, 5, 5], { teamId: 17 })], { weights: [1] }),
    );
    expect(best.weeks[0].in).toEqual([311]);
    expect(alternatives[0].weeks[0].in).toEqual([211]);
    expect(alternatives.at(-1)).toBe(roll);
    expect(roll!.weeks[0].in).toEqual([]);
    for (const [n, a] of alternatives.entries()) {
      expect(sameFirstMove(a, best)).toBe(false);
      if (a !== roll) expect(best.value - a.value).toBeLessThanOrEqual(1);
      for (const b of alternatives.slice(n + 1)) expect(sameFirstMove(a, b)).toBe(false);
    }
  });
});

describe("inputs that can't be planned for", () => {
  it("says why, and refuses to solve them", () => {
    const cases: [SolveInput, RegExp][] = [
      [input([], { squad: SQUAD.slice(1) }), /full squad/],
      [input([], { squad: [...SQUAD.slice(1), SQUAD[1]] }), /full squad/],
      [input([], { squad: [...SQUAD.slice(1), 999] }), /isn't in the data/],
      [input([market(311, [1, 1, 1])], { squad: [...SQUAD.slice(1), 311] }), /2 goalkeepers/],
      [input([], { bank: -1 }), /over budget/],
      [input([], { freeTransfers: 6 }), /0 to 5/],
      [input([], { weights: [] }), /no gameweek/],
      [input([market(311, [1])]), /no expected points/],
    ];
    for (const [i, why] of cases) {
      expect(inputProblem(i)).toMatch(why);
      expect(() => solvePlans(i)).toThrow(why);
    }
    expect(inputProblem(input([]))).toBeNull();
    // More than three from a club may stand, but not after transfers made for this gameweek.
    const four = input([], {}, own({ 101: { teamId: 1 }, 102: { teamId: 1 }, 201: { teamId: 1 }, 202: { teamId: 1 } }));
    expect(inputProblem(four)).toBeNull();
    expect(inputProblem({ ...four, justBought: [203] })).toMatch(/more than 3 players from one club/);
    expect(inputProblem({ ...input([]), justBought: [203] })).toBeNull();
  });
});

// ─── Against trying everything ──────────────────────────────────────────────

/** The best value by brute force: every squad reachable with one-for-one swaps, gameweek after gameweek. */
function tryEverything(i: SolveInput): number {
  const byId = new Map(i.players.map((p) => [p.id, p]));
  const lineup = (squad: number[], w: number) => {
    // Every eleven there is.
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
  const cache = new Map<string, number>();
  const worth = (squad: number[], w: number) => {
    const key = `${w}:${[...squad].sort().join()}`;
    if (!cache.has(key)) cache.set(key, lineup(squad, w));
    return cache.get(key)!;
  };
  const visit = (squad: number[], w: number, free: number, bank: number, hits: number): number => {
    if (w === i.weights.length) return 0;
    let best = -Infinity;
    const seen = new Set<string>();
    const choose = (now: number[], money: number, made: number, sold: Set<number>, bought: Set<number>) => {
      const key = [...now].sort().join();
      if (seen.has(key)) return;
      seen.add(key);
      const paid = Math.max(0, made - free);
      if (paid + hits > (i.maxHits ?? 0)) return;
      const clubs = new Map<number, number>();
      for (const id of now) clubs.set(byId.get(id)!.teamId, (clubs.get(byId.get(id)!.teamId) ?? 0) + 1);
      // More than three from a club may stand only while no transfer is made.
      if (money >= 0 && (made === 0 || [...clubs.values()].every((n) => n <= 3))) {
        const later = visit(now, w + 1, Math.min(5, Math.max(0, free - made) + 1), money, hits + paid);
        best = Math.max(best, i.weights[w] * worth(now, w) - 4 * paid + later);
      }
      for (const out of now) {
        if (bought.has(out)) continue;
        for (const p of i.players) {
          if (now.includes(p.id) || sold.has(p.id) || p.position !== byId.get(out)!.position) continue;
          choose(now.map((id) => (id === out ? p.id : id)), money + byId.get(out)!.price - p.price, made + 1, new Set([...sold, out]), new Set([...bought, p.id]));
        }
      }
    };
    choose(squad, bank, 0, new Set(), new Set());
    return best;
  };
  return visit(i.squad as number[], 0, i.freeTransfers, i.bank, 0);
}

describe("the transfer solver against trying everything", () => {
  it("finds the same best value in small random worlds", () => {
    let seed = 7;
    const random = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
    for (let round = 0; round < 25; round++) {
      const vary = (p: SolverPlayer): SolverPlayer => ({
        ...p,
        price: 40 + random(5) * 10,
        points: [0, 1, 2].map(() => random(12) === 0 ? 0 : random(800) / 100),
      });
      const extra = [111, 211, 212, 311, 312, 411].slice(0, 3 + random(4)).map((id) => vary(market(id, [], { teamId: 1 + random(8) })));
      const i = input(
        extra,
        { weights: HORIZON.slice(0, 1 + random(2)), bank: random(3) * 10, freeTransfers: random(3), maxHits: random(2) },
        own().map(vary),
      );
      if (inputProblem(i)) continue;
      expect(checkPlan(i, solvePlans(i).best)).toBeCloseTo(tryEverything(i), 4);
    }
  }, 60_000);
});

describe("a squad with more than three from one club", () => {
  // Club 1 has four: a player of the squad moved there.
  const four = own({ 101: { teamId: 1 }, 201: { teamId: 1 }, 301: { teamId: 1 }, 401: { teamId: 1 }, 204: { teamId: 9 }, 302: { teamId: 9 } });

  it("may stand, and its first transfer sells one of the four", () => {
    expect(four.filter((p) => p.teamId === 1)).toHaveLength(4);
    expect(solved(input([], {}, four)).best.transfers).toBe(0);
    const { best } = solved(input([market(311, [6, 6, 6])], {}, four));
    // 305 is the one he would replace, but FPL wouldn't confirm a transfer that leaves all four.
    expect(best.weeks[0]).toMatchObject({ out: [301], in: [311] });
    // Nothing is left to buy in the position of one of the four: the squad stands.
    expect(solved(input([market(311, [6, 6, 6])], { keep: [301] }, four)).best.transfers).toBe(0);
  });

  it("buys from that club only when two of the four go", () => {
    const star = market(311, [9, 9, 9], { teamId: 1 });
    // One transfer: selling one of the four for him leaves four.
    expect(solved(input([star], { weights: [1] }, four)).best.transfers).toBe(0);
    // Two: another of the four makes way as well, for someone from elsewhere.
    const two = solved(input([star, market(211, [4, 4, 4])], { weights: [1], freeTransfers: 2 }, four)).best;
    expect(two.weeks[0]).toMatchObject({ out: [201, 301], in: [211, 311] });
    // With one free transfer, not before the second gameweek (equal plans make the later transfers).
    const later = solved(input([star, market(211, [4, 4, 4])], {}, four)).best;
    expect(later.weeks.map((w) => w.in)).toEqual([[], [211, 311], []]);
  });

  it("finds the same best value as trying everything", () => {
    let seed = 11;
    const random = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
    let bought = 0;
    for (let round = 0; round < 25; round++) {
      const vary = (p: SolverPlayer): SolverPlayer => ({ ...p, price: 40 + random(5) * 10, points: [0, 1, 2].map(() => random(800) / 100) });
      // Two of the players for sale are from the full club, and in some rounds a second club has four too.
      const extra = [111, 211, 311, 312, 411].slice(0, 3 + random(3)).map((id, n) => vary(market(id, [], { teamId: n < 2 ? 1 : 2 + random(8) })));
      const squad = round % 3 === 0 ? four.map((p) => ([102, 202, 303, 402].includes(p.id) ? { ...p, teamId: 2 } : p)) : four;
      const i = input(extra, { weights: HORIZON.slice(0, 1 + random(2)), bank: random(3) * 10, freeTransfers: 1 + random(2), maxHits: random(2) }, squad.map(vary));
      expect(clubsOverLimit(i.players.slice(0, 15)).size).toBe(round % 3 === 0 ? 2 : 1);
      const { best } = solved(i);
      expect(checkPlan(i, best)).toBeCloseTo(tryEverything(i), 4);
      if (best.weeks.some((w) => w.in.some((id) => i.players.find((p) => p.id === id)!.teamId === 1))) bought++;
    }
    // Some of the best plans do buy from the full club, by selling two of its players.
    expect(bought).toBeGreaterThan(0);
  }, 60_000);

  it("sells two of five together, which one free transfer can't do", () => {
    const five = four.map((p) => (p.id === 402 ? { ...p, teamId: 1 } : p));
    const better = [market(211, [6, 6, 6]), market(311, [6, 6, 6], { teamId: 16 }), market(411, [6, 6, 6], { teamId: 17 })];
    // Nothing in the first gameweek, because one sale leaves four; two in the second.
    expect(solved(input(better, {}, five)).best.weeks.map((w) => w.in.length)).toEqual([0, 2, 1]);
    // A paid transfer does it at once, when it is worth the 4 points.
    const stars = better.map((p) => ({ ...p, points: [12, 12, 12] }));
    expect(solved(input(stars, { maxHits: 1 }, five)).best.weeks[0]).toMatchObject({ paid: 1, in: expect.objectContaining({ length: 2 }) });
    // And over one gameweek with one free transfer, the squad stands.
    expect(solved(input(better, { weights: [1] }, five)).best.transfers).toBe(0);
    expect(solved(input(better, { weights: [1], freeTransfers: 2 }, five)).best.weeks[0].in).toHaveLength(2);
  });

  it("is searched the same when the work is split into the smallest pieces", () => {
    // `searchPlans` guesses some good plans first when it has to split: a guess that kept all four of the club
    // would be worth more than any plan there is, and hide them all.
    let seed = 23;
    const random = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
    const small = { lines: 3, seen: 40, looks: 40 };
    for (let round = 0; round < 40; round++) {
      const vary = (p: SolverPlayer): SolverPlayer => ({ ...p, price: 40 + random(5) * 10, points: [0, 1, 2].map(() => random(800) / 100) });
      const extra = [111, 211, 311, 312, 411].map((id, n) => vary(market(id, [], { teamId: n < 2 ? 1 : 2 + random(8) })));
      const squad = round % 2 === 0 ? four : own();
      const i = input(extra, { weights: HORIZON.slice(0, 1 + random(3)), bank: random(3) * 10, freeTransfers: 1 + random(2), maxHits: random(2) }, squad.map(vary));
      const whole = solvePlans(i);
      const pieces = solvePlans(i, undefined, small);
      expect(pieces.best.value).toBeCloseTo(whole.best.value, 6);
      expect(pieces.alternatives.map((p) => p.value)).toEqual(whole.alternatives.map((p) => p.value));
    }
  }, 60_000);
});

describe("worthBuying", () => {
  it("drops only players that enough others beat, and never the cheapest or the best", () => {
    const line = Array.from({ length: 6 }, (_, n) => market(311 + n, [n, n, n], { teamId: 10 + n }));
    const one = { maxTransfers: 1 };
    // One transfer: only the best at the price is worth a look. Two: the second best as well.
    expect(worthBuying(input(line, one)).map((p) => p.id)).toEqual([316]);
    expect(worthBuying(input(line, { maxTransfers: 2 })).map((p) => p.id)).toEqual([315, 316]);
    // A cheaper one is never beaten by a dearer one, nor a better one by a cheaper one.
    const cheap = market(320, [0, 0, 0], { price: 40, teamId: 9 });
    expect(worthBuying(input([...line, cheap], one)).map((p) => p.id)).toEqual([316, 320]);
    // A player better in one gameweek only is kept too.
    expect(worthBuying(input([...line, market(321, [0, 9, 0], { teamId: 8 })], one)).map((p) => p.id)).toContain(321);
    // Of a club that is full already, nobody can be relied on to stand in.
    const full = own({ 101: { teamId: 15 }, 201: { teamId: 15 }, 301: { teamId: 15 } });
    expect(worthBuying(input(line, one, full)).map((p) => p.id)).toEqual([315, 316]);
  });
});

describe("bestLineup", () => {
  it("fills the least each line needs before the best of the rest", () => {
    const squad = own({ 201: { points: [0] }, 202: { points: [0] }, 203: { points: [0] }, 204: { points: [0] }, 205: { points: [0] }, 305: { points: [3] }, 403: { points: [9] } });
    const { starters, captain, bench } = bestLineup(squad, 0);
    const count = (position: number) => starters.filter((p) => p.position === position).length;
    expect([1, 2, 3, 4].map(count)).toEqual([1, 3, 4, 3]);
    expect(captain.id).toBe(403);
    expect(bench[0].position).toBe(1);
  });
});

// ─── In the planner ─────────────────────────────────────────────────────────

const world = (extra: SolverPlayer[], over: Partial<ToolsDataFile> = {}): ToolsData => {
  const players = [...own(), ...extra];
  return decodeToolsData({
    v: 1,
    generatedAt: "2026-12-23T00:00:00Z",
    season: "2026-27",
    gameweeks: [18, 19, 20],
    teams: Array.from({ length: 20 }, (_, i) => [i + 1, `T${i + 1}`, `Team ${i + 1}`]),
    fixtures: {},
    fields: [],
    players: players.map((p) => [p.id, `P${p.id}`, "", p.teamId, p.position, p.price, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, p.buyable ? "a" : "i"]),
    projections: {
      model: "test",
      gameweek: 18,
      gameweeks: [18, 19, 20],
      weights: HORIZON,
      players: players.map((p) => [p.id, 1, p.points[0], 0, p.points[1], p.points[2]]),
    },
    ...over,
  });
};
const starters = SQUAD.filter((id) => ![102, 205, 305, 403].includes(id));
const state = (over: Partial<PlannerState> = {}): PlannerState => ({ ...EMPTY_STATE, mode: "transfers", squad: SQUAD, starters, captain: 301, vice: 302, bank: 0, freeTransfers: 1, ...over });

describe("the best plan in the planner", () => {
  const two = [market(311, [9, 9, 9]), market(211, [8, 8, 8], { teamId: 16 })];

  it("reads the points by gameweek, and an older file without them as none", () => {
    const data = world(two);
    expect(publishedPoints(data)!.get(311)).toEqual([9, 9, 9]);
    const old = world(two, { projections: { model: "test", gameweek: 18, gameweeks: [18, 19, 20], players: [[311, 1, 9, 23]] } });
    expect(old.byId.get(311)).toMatchObject({ xp: 9, xp3: 23 });
    expect(old.byId.get(311)!.xpWeeks).toBeUndefined();
    expect(publishedPoints(old)).toBeNull();
    expect(planInput(state(), old)).toBeNull();
    expect(planBlock(state(), old)).toMatch(/gameweek by gameweek/);
    expect(planBlock(state(), world(two, { projections: undefined }))).toMatch(/no expected points/);
  });

  it("starts from the squad as it stands, planned transfers included", () => {
    const data = world(two);
    const planned = state({ transfers: [{ out: 305, in: 311 }], freeTransfers: 2 });
    const i = planInput(planned, data)!;
    expect(i).toMatchObject({ freeTransfers: 1, bank: 0, justBought: [311], justSold: [305], maxHits: 0, chip: "none" });
    expect(i.squad).toContain(311);
    expect(solved(i).best.weeks[0].in).toEqual([211]);
    // While building, the bank is what is left of £100.0m.
    expect(planInput(state({ mode: "squad" }), data)!.bank).toBe(1000 - 750);
  });

  it("takes other expected points than the published ones", () => {
    const data = world(two);
    const mine = new Map([...publishedPoints(data)!, [211, [12, 12, 12]] as const]);
    expect(solvePlans(planInput(state(), data)!).best.weeks[0].in).toEqual([311]);
    expect(solvePlans(planInput(state(), data, DEFAULT_PLAN_OPTIONS, mine)!).best.weeks[0].in).toEqual([211]);
  });

  it("plans one or two gameweeks when asked, and says when it can't plan", () => {
    const data = world(two);
    expect(planInput(state(), data, { ...DEFAULT_PLAN_OPTIONS, horizon: 2 })!.weights).toEqual([1, 0.85]);
    expect(planBlock(state(), data)).toBeNull();
    expect(planBlock(state({ chip: "wildcard" }), data)).toMatch(/Wildcard/);
    expect(planBlock(state({ chip: "bench" }), data)).toBeNull();
    expect(planBlock(state({ squad: SQUAD.slice(1) }), data)).toMatch(/full squad/);
    expect(planBlock(state({ transfers: [{ out: 305, in: null }] }), data)).toMatch(/full squad/);
  });

  it("plans for a squad a real-life move left with four from a club, but not after transfers that keep all four", () => {
    // 202 (club 4), 303 (club 2) and 304 (club 3) have moved to club 1, where 101 is already.
    const data = world(two);
    for (const id of [202, 303, 304]) Object.assign(data.byId.get(id)!, { teamId: 1, team: "T1" });
    expect(clubsOverLimit(SQUAD.map((id) => data.byId.get(id)!)).get(1)).toBeGreaterThan(3);
    const over = clubsOverLimit(SQUAD.map((id) => data.byId.get(id)!)).get(1)! - 3;
    expect(planBlock(state(), data)).toBeNull();
    const i = planInput(state({ freeTransfers: over }), data)!;
    const { best } = solved(i);
    expect(best.weeks[0].out.filter((id) => data.byId.get(id)!.teamId === 1)).toHaveLength(over);
    // Applied in the planner, it can be kept.
    const applied = applyFirstMove(state({ freeTransfers: over }), best, data.byId);
    expect(resultingSquad(applied).filter((id) => data.byId.get(id)!.teamId === 1)).toHaveLength(3);
    expect(keepBlockReason(applied, data.byId)).toBeNull();
    // A transfer that leaves the club as it was is one FPL wouldn't confirm: nothing is planned on top of it.
    expect(planBlock(state({ transfers: [{ out: 305, in: 311 }] }), data)).toMatch(/leave you with \d T1 players, so FPL wouldn't confirm them/);
  });

  it("makes the first gameweek's transfers with the planner's own functions", () => {
    const data = world([...two, market(312, [9, 9, 9], { teamId: 17 })]);
    const before = state({ freeTransfers: 2 });
    const { best } = solvePlans(planInput(before, data)!);
    expect(best.weeks[0].in).toHaveLength(2);
    const after = applyFirstMove(before, best, data.byId);
    expect([...resultingSquad(after)].sort()).toEqual([...best.weeks[0].squad].sort());
    expect(transferSummary(after, data.byId)).toMatchObject({ made: 2, hitCost: 0, bankAfter: best.weeks[0].bank });
    expect(checkSquad(after, data.byId).issues.filter((i) => i.severity === "error")).toEqual([]);
    // From "Build squad" it starts planning transfers first.
    const building = state({ mode: "squad" });
    expect(applyFirstMove(building, solvePlans(planInput(building, data)!).best, data.byId).mode).toBe("transfers");
    // A plan without a transfer, or for another squad, changes nothing.
    expect(applyFirstMove(before, solvePlans({ ...planInput(before, data)!, maxTransfers: 0 }).best, data.byId)).toBe(before);
    const other = startTransfers(state({ squad: SQUAD.map((id) => (id === 201 ? 211 : id)), starters: starters.map((id) => (id === 201 ? 211 : id)) }), data.byId);
    expect(applyFirstMove(other, best, data.byId)).toBe(other);
  });

  it("lists who comes off the bench, not the players bought", () => {
    expect(lineupChange([1, 2, 3], { out: [3], in: [9], starters: [1, 9, 4] })).toEqual({ starts: [4], benched: [2] });
    expect(lineupChange([1, 2, 3], { out: [3], in: [9], starters: [1, 2, 9] })).toEqual({ starts: [], benched: [] });
  });
});
