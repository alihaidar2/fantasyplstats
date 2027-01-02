import { describe, expect, it } from "vitest";
import { similarPlayers } from "../src/lib/stats/similar-players";
import { loadBootstrap } from "./helpers";

const base = loadBootstrap().elements[0];
const make = (id: number, now_cost: number, total_points: number, more = {}) => ({ ...base, id, code: id + 1000, element_type: 3, status: "a", now_cost, total_points, ...more });

describe("similarPlayers", () => {
  const all = [make(1, 80, 90), make(2, 85, 50), make(3, 86, 99), make(4, 75, 70), make(5, 80, 70), make(6, 80, 95, { element_type: 4 }), make(7, 80, 95, { status: "u" }), make(8, 80, 60, { status: "i" })];

  it("lists the best scorers in his position within £0.5m, and never him or a player who left", () => {
    expect(similarPlayers(all, 1).map((e) => e.id)).toEqual([4, 5, 8, 2]);
    expect(similarPlayers(all, 1, 2).map((e) => e.id)).toEqual([4, 5]);
    expect(similarPlayers(all, 99)).toEqual([]);
  });
});
