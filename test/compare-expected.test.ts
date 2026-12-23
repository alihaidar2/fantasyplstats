import { describe, expect, it } from "vitest";
import { expectedRows } from "../src/lib/stats/compare-expected";

const next = { gameweek: 17, gameweeks: [17, 18, 19] };

describe("the comparison's expected-points rows", () => {
  it("shows start chance and expected points, marking the highest", () => {
    const rows = expectedRows(
      [
        { startChance: 0.934, xp: 5.4, xp3: 12.1 },
        { startChance: 0.61, xp: 6.2, xp3: 11.96 },
      ],
      next,
    );
    expect(rows.map((r) => [r.id, r.text, r.best])).toEqual([
      ["startChance", ["93%", "61%"], [0]],
      ["xp", ["5.4", "6.2"], [1]],
      ["xp3", ["12.1", "12.0"], [0]],
    ]);
    expect(rows[1].hint).toBe("In Gameweek 17");
  });

  it("marks nobody when the figures read the same, and shows a dash for a player with no match", () => {
    const [start, points] = expectedRows([{ startChance: null, xp: 0, xp3: 3 }, { startChance: 0.8, xp: 0.04, xp3: 3 }], next);
    expect(start.text).toEqual(["—", "80%"]);
    expect(points.text).toEqual(["0.0", "0.0"]);
    expect(points.best).toEqual([]);
  });

  it("leaves out the longer figure when one gameweek is left, and everything when there are no projections", () => {
    const players = [{ startChance: 1, xp: 5, xp3: 5 }];
    expect(expectedRows(players, { gameweek: 38, gameweeks: [38] }).map((r) => r.id)).toEqual(["startChance", "xp"]);
    expect(expectedRows(players, null)).toEqual([]);
    expect(expectedRows([{}], next)).toEqual([]);
    expect(expectedRows([], next)).toEqual([]);
  });
});
