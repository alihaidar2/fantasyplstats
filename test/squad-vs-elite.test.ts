import { describe, expect, it } from "vitest";
import { compareWithElite, MISSING_LENGTH, rarelyOwned, type EliteOwnership } from "../src/lib/stats/squad-vs-elite";

// Ten managers. [id, owned, captained]
const elite: EliteOwnership = {
  gameweek: 16,
  managers: 10,
  owned: [
    [1, 10, 8],
    [2, 9, 0],
    [3, 7, 2],
    [4, 5, 0],
    [5, 4, 0],
    [6, 1, 0],
  ],
};

describe("a squad against the elite", () => {
  it("lists who they have that you don't, what you share, and where you're alone", () => {
    const result = compareWithElite([1, 3, 5, 6, 99], 3, elite);
    expect(result.squad).toBe(5);
    // Owned by at least half of them and not in the squad, most owned first.
    expect(result.missing).toEqual([
      { id: 2, owned: 9, share: 90 },
      { id: 4, owned: 5, share: 50 },
    ]);
    expect(result.shared.map((p) => p.id)).toEqual([1, 3]);
    // At most one of them owns these; a player none of them own counts too.
    expect(result.alone).toEqual([
      { id: 99, owned: 0, share: 0 },
      { id: 6, owned: 1, share: 10 },
    ]);
    expect(result.captain).toEqual({ id: 3, owned: 7, share: 70, captained: 2 });
    expect(result.theirCaptain).toMatchObject({ id: 1, captained: 8 });
  });

  it("has no rival captain when yours is theirs, and none without one", () => {
    expect(compareWithElite([1, 2], 1, elite)).toMatchObject({ captain: { id: 1, captained: 8 }, theirCaptain: null });
    expect(compareWithElite([1, 2], null, elite)).toMatchObject({ captain: null, theirCaptain: { id: 1 } });
    // A captain who isn't in the squad (a stale link) is ignored.
    expect(compareWithElite([2], 1, elite).captain).toBeNull();
    expect(compareWithElite([2], 2, { ...elite, owned: elite.owned.map(([id, owned]) => [id, owned, 0] as const) }).theirCaptain).toBeNull();
  });

  it("counts a repeated id once, caps the missing list, and copes with no managers", () => {
    expect(compareWithElite([1, 1, 2], null, elite).squad).toBe(2);
    const many: EliteOwnership = { gameweek: 1, managers: 2, owned: Array.from({ length: 20 }, (_, i) => [i + 1, 2, 0] as const) };
    expect(compareWithElite([], null, many).missing).toHaveLength(MISSING_LENGTH);
    expect(compareWithElite([1], 1, { gameweek: 1, managers: 0, owned: [] })).toMatchObject({ missing: [], shared: [], alone: [{ id: 1, owned: 0, share: 0 }] });
  });
});

describe("a bigger group", () => {
  it("calls a player rarely owned up to 3% of them", () => {
    expect([10, 28, 148, 1000].map(rarelyOwned)).toEqual([1, 1, 4, 30]);
    const top: EliteOwnership = { gameweek: 16, managers: 1000, owned: [[1, 900, 500], [2, 31, 0], [3, 30, 0]] };
    expect(compareWithElite([1, 2, 3, 4], 1, top).alone.map((p) => p.id)).toEqual([4, 3]);
  });
});
