import { describe, expect, it } from "vitest";
import { anglesFor, catchUpTask, catchUpView, gapOf, savedState, sellingShortfall, stateOf } from "../src/lib/stats/catch-up";
import { solveCatchUp } from "../src/lib/stats/catch-up-solve";
import { addPlayer, transferOut, type PositionId, type ToolPlayer, type ToolsData } from "../src/lib/stats/tools";
import { planBlock } from "../src/lib/stats/best-plan";
import { clubsOverLimit } from "../src/lib/stats/transfer-plan";
import { checkPlan } from "./plan-rules";

// A made-up world, as in transfer-solver.test.ts: ids are position × 100 + n,
// everyone costs £5.0m. Your 15 are expected to score 4 each, the last of each
// position 1, so the best eleven comes to 11 × 4 with one of them twice.

const SQUAD = [101, 102, 201, 202, 203, 204, 205, 301, 302, 303, 304, 305, 401, 402, 403];
const LAST = [102, 205, 305, 403];

type Extra = { id: number; points: number; price?: number; teamId?: number };
function world(extras: Extra[], weights = [1]): ToolsData {
  const player = ({ id, points, price = 50, teamId = 15 }: Extra) =>
    ({ id, name: `P${id}`, position: Math.floor(id / 100) as PositionId, teamId, price, availability: null, xpWeeks: weights.map(() => points) }) as unknown as ToolPlayer;
  const players = [...SQUAD.map((id, i) => player({ id, points: LAST.includes(id) ? 1 : 4, teamId: (i % 8) + 1 })), ...extras.map(player)];
  return { players, byId: new Map(players.map((p) => [p.id, p])), projections: { gameweek: 18, gameweeks: weights.map((_, i) => 18 + i), weights } } as unknown as ToolsData;
}
const swap = (squad: number[], out: number, into: number) => squad.map((id) => (id === out ? into : id));

/** The whole way from two squads to the view, with every plan checked against FPL's rules. */
function plan(data: ToolsData, rivalSquad: number[], { lead = -40, free = 1, bank = 0, maxHits = 0 } = {}) {
  const made = catchUpTask(stateOf(SQUAD, bank, free), rivalSquad, data, { lead, maxHits });
  if (!made.ok) throw new Error(made.problem);
  const solved = solveCatchUp(made.task);
  checkPlan(made.task.open, solved.open.best);
  made.task.angles.forEach((a, i) => checkPlan(a.input, solved.angles[i].plans.best));
  return catchUpView(solved, { lead, rivalSquad, gameweeks: data.projections!.gameweeks });
}

describe("the gap to a rival", () => {
  it("says what a gameweek it takes, rounded up so that it is enough", () => {
    expect(gapOf(900, 940, 16)).toEqual({ lead: -40, left: 22, needed: 1.9 });
    expect(gapOf(940, 900, 18)).toEqual({ lead: 40, left: 20, needed: 2 });
    expect(gapOf(922, 900, 33)).toEqual({ lead: 22, left: 5, needed: 4.4 });
  });

  it("has nothing to divide when level, or when the season is over", () => {
    expect(gapOf(900, 900, 16)).toEqual({ lead: 0, left: 22, needed: null });
    expect(gapOf(900, 940, 38)).toEqual({ lead: -40, left: 0, needed: null });
  });
});

describe("the catch-up plan", () => {
  // They have 211, the best buy; nobody has 212, who is a point worse.
  const data = world([{ id: 211, points: 7 }, { id: 212, points: 6 }]);
  const rival = swap(SQUAD, 205, 211);

  it("puts the most expected points first, and prices the player the rival doesn't have", () => {
    const view = plan(data, rival);
    // 211 for the spare defender: 3 more in the eleven, 3 more on the captain, and a 4 on the bench instead of a 1.
    expect(view.open.moves).toEqual([{ gameweek: 18, out: { id: 205, shared: false }, in: { id: 211, shared: true } }]);
    expect(view.open.gain).toBeCloseTo(6.3);
    expect(view.angles).toHaveLength(1);
    expect(view.angles[0]).toMatchObject({ kind: "different", same: false, moves: [{ out: { id: 205 }, in: { id: 212, shared: false } }] });
    expect(view.angles[0].gain).toBeCloseTo(4.3);
    expect(view.angles[0].cost).toBeCloseTo(2);
    expect(view.verdict).toBe("move");
  });

  it("moves the expected gap by your own gain and no more, whoever has the player", () => {
    const view = plan(data, rival);
    // They are 6.3 better now: the plan makes the two teams the same.
    expect(view.them - view.you).toBeCloseTo(6.3);
    expect(view.keep.lead).toBeCloseTo(-46.3);
    for (const option of [view.open, ...view.angles]) expect(option.lead - view.keep.lead).toBeCloseTo(option.gain);
    // What differs is how many players can swing it.
    expect([view.keep.onlyYours, view.open.onlyYours, view.angles[0].onlyYours]).toEqual([1, 0, 1]);
  });

  it("ahead, weighs covering what the rival has", () => {
    // Now the better buy is one they don't have.
    const view = plan(data, swap(SQUAD, 205, 212), { lead: 12 });
    expect(view.open.moves[0].in).toEqual({ id: 211, shared: false });
    expect(view.angles.map((a) => [a.kind, a.moves[0].in, a.same])).toEqual([["cover", { id: 212, shared: true }, false]]);
    // Covering is the best plan anyway.
    const same = plan(data, rival, { lead: 12 }).angles[0];
    expect([same.same, same.cost]).toEqual([true, 0]);
    expect(anglesFor(0)).toEqual(["different", "cover"]);
  });

  it("says to keep the team when nothing adds points, and when it hardly does", () => {
    const keep = plan(world([{ id: 211, points: 0.5 }]), SQUAD);
    expect([keep.verdict, keep.open.moves, keep.open.gain]).toEqual(["keep", [], 0]);
    expect(plan(world([{ id: 211, points: 4.2 }]), SQUAD).verdict).toBe("close");
  });

  it("pays for a transfer only when it brings back more than it costs", () => {
    // Without a free transfer. 211 is worth 6.3, so 2.3 after the hit; 212 alone would be worth 3.3.
    expect(plan(data, SQUAD, { free: 0 }).open.moves).toEqual([]);
    const paid = plan(data, SQUAD, { free: 0, maxHits: 1 });
    expect([paid.open.paid, paid.open.moves[0].in.id]).toEqual([1, 211]);
    expect(paid.open.gain).toBeCloseTo(2.3);
    const not = plan(world([{ id: 212, points: 5.5 }]), SQUAD, { free: 0, maxHits: 1 });
    expect([not.open.paid, not.verdict]).toEqual([0, "keep"]);
  });

  it("keeps to the budget and three players a club", () => {
    const dear = world([{ id: 211, points: 7, price: 60 }, { id: 212, points: 6 }]);
    expect(plan(dear, SQUAD).open.moves[0].in.id).toBe(212);
    expect(plan(dear, SQUAD, { bank: 10 }).open.moves[0].in.id).toBe(211);
    const club = world([{ id: 211, points: 7 }, { id: 212, points: 7 }, { id: 311, points: 7 }, { id: 312, points: 7 }]);
    expect(plan(club, SQUAD, { free: 5 }).open.moves).toHaveLength(3);
  });

  it("plans when either squad has four from one club, which a real-life move can leave", () => {
    // 301 has moved to club 1, where 101, 204 and 302 play.
    const moved = (extras: Extra[]) => {
      const data = world(extras);
      data.byId.get(301)!.teamId = 1;
      data.byId.get(204)!.teamId = 1;
      return data;
    };
    const data = moved([{ id: 211, points: 7, teamId: 1 }, { id: 212, points: 6 }]);
    const club = (squad: readonly number[]) => clubsOverLimit(squad.map((id) => data.byId.get(id)!));
    expect([...club(SQUAD)]).toEqual([[1, 4]]);
    // Theirs only: a squad of yours without the four plans as ever.
    const fine = world([{ id: 211, points: 7 }, { id: 311, points: 4, teamId: 1 }, { id: 312, points: 4, teamId: 1 }]);
    const theirs = swap(swap(SQUAD, 303, 311), 304, 312);
    expect(clubsOverLimit(theirs.map((id) => fine.byId.get(id)!)).size).toBe(1);
    expect(plan(fine, theirs).open.moves[0].in.id).toBe(211);
    // Yours: 211 is the better buy, but he would be a fifth from the club, or a fourth for one of the four.
    const state = stateOf(SQUAD, 0, 1);
    expect(planBlock(state, data)).toMatch(/more than 3/);
    expect(planBlock(state, data, "allow")).toBeNull();
    const view = plan(data, swap(SQUAD, 205, 211));
    expect(view.open.moves.map((m) => m.in.id)).toEqual([212]);
    // Without one of the four there are three.
    expect(clubsOverLimit(swap(SQUAD, 301, 212).map((id) => data.byId.get(id)!)).size).toBe(0);
  });

  it("names each transfer's gameweek, and says why two teams can't be compared", () => {
    const view = plan(world([{ id: 211, points: 7 }, { id: 311, points: 6 }], [1, 0.85, 0.8]), SQUAD);
    expect(view.gameweeks).toEqual([18, 19, 20]);
    expect(view.open.moves.map((m) => [m.gameweek, m.in.id])).toEqual([[18, 211], [19, 311]]);
    // A rival's player signed since the build.
    expect(catchUpTask(stateOf(SQUAD, 0, 1), swap(SQUAD, 205, 999), data, { lead: 0, maxHits: 0 })).toMatchObject({ ok: false });
    expect(catchUpTask(stateOf(SQUAD, 0, 1), SQUAD, { ...data, projections: null }, { lead: 0, maxHits: 0 })).toMatchObject({ ok: false });
  });
});

describe("whose squad and money it is", () => {
  const data = world([{ id: 211, points: 7 }]);

  it("uses the planner's squad only when it is the same 15", () => {
    const saved = { ...stateOf([...SQUAD].reverse(), 13, 3), chip: "bench" as const };
    expect(savedState(saved, SQUAD)).toMatchObject({ bank: 13, freeTransfers: 3, chip: "none" });
    expect(savedState(stateOf(swap(SQUAD, 205, 211), 13, 3), SQUAD)).toBeNull();
    expect(savedState({ ...saved, mode: "squad" }, SQUAD)).toBeNull();
    expect(savedState({ ...saved, chip: "wildcard" }, SQUAD)).toBeNull();
  });

  it("counts the transfers planned there as made, but not half of one", () => {
    const selling = transferOut(stateOf(SQUAD, 0, 1), 205);
    expect(savedState(selling, SQUAD)).toBeNull();
    const planned = savedState(addPlayer(selling, 211, data.byId), SQUAD)!;
    const made = catchUpTask(planned, SQUAD, data, { lead: 0, maxHits: 0 });
    expect(made.ok && [made.task.open.squad.includes(211), made.task.open.freeTransfers]).toEqual([true, 0]);
  });

  it("says how much less FPL values the squad at than its list prices", () => {
    // 15 × £5.0m is £75.0m; FPL has £74.2m of players and £1.0m in the bank.
    expect(sellingShortfall({ picks: SQUAD, value: 752, bank: 10 }, data.byId)).toBe(8);
    expect(sellingShortfall({ picks: SQUAD, value: 800, bank: 10 }, data.byId)).toBe(0);
  });
});
