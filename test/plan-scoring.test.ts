import { describe, expect, it } from "vitest";
import { scoreLineup, type ReplayDeadline } from "../scripts/plan-scoring";
import type { PositionId } from "../src/lib/stats/tools";

// Ids 1-2 goalkeepers, 11-15 defenders, 21-25 midfielders, 31-33 forwards; expected points fall with the id.
const ids = [1, 2, 11, 12, 13, 14, 15, 21, 22, 23, 24, 25, 31, 32, 33];
const position = (id: number) => (id < 10 ? 1 : id < 20 ? 2 : id < 30 ? 3 : 4) as PositionId;
const deadline = (out: readonly number[]): ReplayDeadline => {
  const players = ids.map((id) => ({ id, position: position(id), teamId: id, price: 50, points: [100 - id], buyable: true }));
  return { players, byId: new Map(players.map((p) => [p.id, p])), actual: new Map(ids.map((id) => [id, out.includes(id) ? { points: 0, minutes: 0 } : { points: id, minutes: 90 }])) };
};
const week = { starters: [1, 11, 12, 13, 21, 22, 23, 24, 31, 32, 33], bench: [2, 25, 14, 15], captain: 33 };
const xi = week.starters.reduce((a, b) => a + b, 0);

describe("scoring a planned line-up", () => {
  it("counts the captain twice", () => {
    expect(scoreLineup(week, deadline([]))).toEqual({ total: xi + 33, armband: 33 });
  });

  it("brings on the first substitute who keeps the formation legal", () => {
    expect(scoreLineup(week, deadline([21])).total).toBe(xi - 21 + 25 + 33);
    // Three at the back already: a defender has to replace a defender, though a midfielder is first on the bench.
    expect(scoreLineup(week, deadline([11])).total).toBe(xi - 11 + 14 + 33);
    expect(scoreLineup(week, deadline([1])).total).toBe(xi - 1 + 2 + 33);
  });

  it("gives the armband to the vice-captain, the next highest expected, when the captain didn't play", () => {
    expect(scoreLineup(week, deadline([33]))).toEqual({ total: xi - 33 + 25 + 1, armband: 1 });
    expect(scoreLineup(week, deadline([33, 1, 2])).armband).toBe(0);
  });
});
