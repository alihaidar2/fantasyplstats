import { describe, expect, it } from "vitest";
import {
  decodeWatchlist,
  encodeWatchlist,
  fitnessText,
  hasChanged,
  startSeason,
  watchChanges,
  withoutPlayer,
  withPlayer,
  type Watched,
} from "../src/lib/stats/watchlist";

const raya: Watched = { code: 154561, name: "Raya", price: 59, status: null, chance: null, season: "2026-27", added: "2026-12-24" };
const saka: Watched = { code: 223340, name: "Saka", price: 100, status: "doubtful", chance: 75, season: "2026-27", added: "2026-12-20" };

describe("the saved watchlist", () => {
  it("comes back as it was saved", () => {
    expect(decodeWatchlist(encodeWatchlist([raya, saka]))).toEqual([raya, saka]);
  });

  it("reads anything else as empty", () => {
    for (const raw of [null, "", "{", "null", "[]", "7", '{"v":2,"players":[]}', '{"v":1}', '{"v":1,"players":{}}']) {
      expect(decodeWatchlist(raw), String(raw)).toEqual([]);
    }
  });

  it("leaves out rows that make no sense and repeats, and keeps the rest", () => {
    const good = [154561, "Raya", "2026-27", "2026-12-24", 59, null, null];
    const rows = [
      good,
      good,
      "x",
      [0, "No code", "2026-27", "2026-12-24", 59, null, null],
      [5, 6, "2026-27", "2026-12-24", 59, null, null],
      [6, "No price", "2026-27", "2026-12-24", null, null, null],
      [7, "No season", "", "2026-12-24", 59, null, null],
      [8, "No day", "2026-27", "2026-99-99", 59, null, null],
      [9, "Odd status", "2026-27", "2026-12-24", 45, "constructor", "x"],
    ];
    expect(decodeWatchlist(JSON.stringify({ v: 1, players: rows }))).toEqual([
      raya,
      { code: 9, name: "Odd status", price: 45, status: null, chance: null, season: "2026-27", added: "2026-12-24" },
    ]);
  });

  it("adds a player once, keeping his first starting point, and takes him off", () => {
    expect(withPlayer([raya], { ...raya, price: 61 })).toEqual([raya]);
    expect(withoutPlayer(withPlayer([raya], saka), raya.code)).toEqual([saka]);
  });
});

describe("what has changed since a player was added", () => {
  it("is nothing while his price and availability are the same", () => {
    expect(hasChanged(watchChanges(raya, raya, "2026-27"))).toBe(false);
    // A chance beside no status says nothing: he is available either way.
    expect(hasChanged(watchChanges(raya, { ...raya, chance: 100 }, "2026-27"))).toBe(false);
  });

  it("counts price in tenths and names his availability then and now", () => {
    expect(watchChanges(raya, { ...raya, price: 61, status: "injured", chance: 0 }, "2026-27")).toEqual({ price: 2, fitness: { from: "Available", to: "Injured" } });
    expect(watchChanges(saka, { ...saka, chance: 25 }, "2026-27").fitness).toEqual({
      from: "Doubtful, 75% chance of playing",
      to: "Doubtful, 25% chance of playing",
    });
    expect(fitnessText({ status: null, chance: null })).toBe("Available");
  });

  it("is never worked out across seasons", () => {
    expect(hasChanged(watchChanges(raya, { ...raya, price: 45, status: "injured" }, "2027-28"))).toBe(false);
  });
});

describe("a new season", () => {
  const now = new Map([[raya.code, { code: raya.code, name: "Raya", price: 55, status: null, chance: null }]]);

  it("starts everyone still in the game again from its own figures, and keeps the rest", () => {
    expect(startSeason([raya, saka], "2027-28", now, "2027-07-20")).toEqual([{ ...raya, price: 55, season: "2027-28", added: "2027-07-20" }, saka]);
  });

  it("changes nothing within a season, or for a page older than the list", () => {
    expect(startSeason([raya, saka], "2026-27", now, "2026-12-25")).toBeNull();
    expect(startSeason([raya], "2025-26", now, "2026-12-25")).toBeNull();
  });
});
