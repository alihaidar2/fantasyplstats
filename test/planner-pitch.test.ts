import { describe, expect, it } from "vitest";
import {
  addPlayer,
  averageDifficulty,
  benchPlayer,
  defaultStarters,
  EMPTY_STATE,
  pitchLayout,
  pitchMove,
  replacementBudget,
  startBlockReason,
  startPlayer,
  startTransfers,
  swapBlockReason,
  swapPlayers,
  transferOut,
  XI_SIZE,
  type PitchSlot,
  type PlannerState,
  type PlayerLookup,
  type PositionId,
} from "../src/lib/stats/tools";

// Ids encode the position: 1xx goalkeepers, 2xx defenders, 3xx midfielders,
// 4xx forwards. Every player is at a different club.
const entry = (id: number, price: number) => {
  const position = Math.floor(id / 100) as PositionId;
  return [id, { id, name: `P${id}`, teamId: id, team: `T${id}`, position, price, availability: null }] as const;
};
const BY_ID: PlayerLookup = new Map(
  [101, 102, 103, 201, 202, 203, 204, 205, 206, 301, 302, 303, 304, 305, 306, 401, 402, 403, 404].map((id) =>
    entry(id, id === 306 ? 90 : 50 + (id % 10)),
  ),
);
const FULL_SQUAD = [101, 102, 201, 202, 203, 204, 205, 301, 302, 303, 304, 305, 401, 402, 403];

const build = (ids: readonly number[]): PlannerState =>
  ids.reduce((s, id) => addPlayer(s, id, BY_ID), { ...EMPTY_STATE });
/** A full squad in a 4-4-2. */
const ready = (): PlannerState => {
  const s = build(FULL_SQUAD);
  return { ...s, starters: defaultStarters(s.squad, BY_ID) };
};

const show = (slot: PitchSlot) => (slot.kind === "empty" ? `+${slot.position}` : slot.kind === "open" ? `(${slot.id})` : String(slot.id));
const drawn = (s: PlannerState) => {
  const { lines, bench } = pitchLayout(s, BY_ID);
  return { lines: lines.map((line) => line.map(show)), bench: bench.map(show) };
};

describe("pitchLayout", () => {
  it("draws a full squad as its formation, with the bench by position", () => {
    expect(drawn(ready())).toEqual({
      lines: [["101"], ["201", "202", "203", "204"], ["301", "302", "303", "304"], ["401", "402"]],
      bench: ["102", "205", "305", "403"],
    });
  });

  it("follows the XI when players are benched and started", () => {
    let s = benchPlayer(ready(), 204);
    expect(drawn(s).lines[1]).toEqual(["201", "202", "203"]);
    expect(drawn(s).bench).toEqual(["102", "204", "205", "305", "403"]);
    s = startPlayer(s, 403, BY_ID);
    expect(drawn(s).lines[3]).toEqual(["401", "402", "403"]);
    expect(drawn(s).bench).toEqual(["102", "204", "205", "305"]);
  });

  it("draws an empty squad as 15 places to pick, in a 4-4-2 with one of each position on the bench", () => {
    expect(drawn({ ...EMPTY_STATE })).toEqual({
      lines: [["+1"], ["+2", "+2", "+2", "+2"], ["+3", "+3", "+3", "+3"], ["+4", "+4"]],
      bench: ["+1", "+2", "+3", "+4"],
    });
  });

  it("gives every empty place its own key", () => {
    const { lines, bench } = pitchLayout({ ...EMPTY_STATE }, BY_ID);
    const keys = [...lines.flat(), ...bench].map((slot) => (slot.kind === "empty" ? slot.key : ""));
    expect(new Set(keys).size).toBe(15);
  });

  it("always has 15 places while building, and never more than 11 on the pitch", () => {
    let s: PlannerState = { ...EMPTY_STATE };
    // Forwards and defenders first, so the XI is not a 4-4-2.
    for (const id of [401, 402, 403, 201, 202, 203, 204, 205, 301, 101, 302, 303, 304, 305, 102]) {
      s = addPlayer(s, id, BY_ID);
      const { lines, bench } = pitchLayout(s, BY_ID);
      expect(lines.flat().length + bench.length, `after ${id}`).toBe(15);
      expect(lines.flat().length, `after ${id}`).toBeLessThanOrEqual(XI_SIZE);
      // Every player picked is drawn once, where the state says he is.
      for (const picked of s.squad) {
        const onPitch = lines.flat().some((slot) => slot.kind === "player" && slot.id === picked);
        expect(onPitch, `${picked} after ${id}`).toBe(s.starters.includes(picked));
      }
    }
    expect(drawn(s).lines.flat().every((slot) => !slot.startsWith("+"))).toBe(true);
  });

  it("starts an empty place 4-4-2 has no room for when the XI is short", () => {
    // Five defenders all start, so only three more midfield places fit beside two forwards.
    const s = build([201, 202, 203, 204, 205]);
    const { lines } = drawn(s);
    expect(lines[1]).toHaveLength(5);
    expect(lines.flat()).toHaveLength(XI_SIZE);
    expect(lines[0]).toEqual(["+1"]);
  });

  it("keeps a sold player's place open, and marks his replacement", () => {
    let s = transferOut(startTransfers(ready(), BY_ID), 302);
    expect(drawn(s).lines[2]).toEqual(["301", "(302)", "303", "304"]);
    s = addPlayer(s, 306, BY_ID);
    expect(drawn(s).lines[2]).toEqual(["301", "306", "303", "304"]);
    const slot = pitchLayout(s, BY_ID).lines[2][1];
    expect(slot).toEqual({ kind: "player", id: 306, position: 3, replaces: 302 });
    // A bench player's place stays on the bench, and there are no empty places in this mode.
    s = transferOut(s, 205);
    expect(drawn(s).bench).toEqual(["102", "(205)", "305", "403"]);
  });
});

describe("pitchMove", () => {
  // Goalkeeper, 4 defenders, 4 midfielders, 2 forwards, 4 on the bench.
  const rows = [1, 4, 4, 2, 4];

  it("moves along a row and stops at its ends", () => {
    expect(pitchMove(rows, { row: 1, col: 1 }, "right")).toEqual({ row: 1, col: 2 });
    expect(pitchMove(rows, { row: 1, col: 3 }, "right")).toEqual({ row: 1, col: 3 });
    expect(pitchMove(rows, { row: 1, col: 0 }, "left")).toEqual({ row: 1, col: 0 });
    expect(pitchMove(rows, { row: 2, col: 2 }, "home")).toEqual({ row: 2, col: 0 });
    expect(pitchMove(rows, { row: 2, col: 2 }, "end")).toEqual({ row: 2, col: 3 });
  });

  it("moves between rows to the nearest slot on the screen", () => {
    expect(pitchMove(rows, { row: 0, col: 0 }, "down")).toEqual({ row: 1, col: 2 });
    expect(pitchMove(rows, { row: 1, col: 0 }, "up")).toEqual({ row: 0, col: 0 });
    expect(pitchMove(rows, { row: 1, col: 3 }, "down")).toEqual({ row: 2, col: 3 });
    expect(pitchMove(rows, { row: 2, col: 0 }, "down")).toEqual({ row: 3, col: 0 });
    expect(pitchMove(rows, { row: 2, col: 3 }, "down")).toEqual({ row: 3, col: 1 });
    expect(pitchMove(rows, { row: 3, col: 1 }, "down")).toEqual({ row: 4, col: 3 });
  });

  it("stops at the first and last rows, and skips empty ones", () => {
    expect(pitchMove(rows, { row: 0, col: 0 }, "up")).toEqual({ row: 0, col: 0 });
    expect(pitchMove(rows, { row: 4, col: 2 }, "down")).toEqual({ row: 4, col: 2 });
    expect(pitchMove([1, 0, 3, 0, 0], { row: 0, col: 0 }, "down")).toEqual({ row: 2, col: 1 });
    expect(pitchMove([1, 0, 3, 0, 0], { row: 2, col: 1 }, "down")).toEqual({ row: 2, col: 1 });
  });

  it("can reach every slot from the goalkeeper with the arrow keys", () => {
    const seen = new Set<string>();
    const walk = (at: { row: number; col: number }) => {
      const key = `${at.row}:${at.col}`;
      if (seen.has(key)) return;
      seen.add(key);
      for (const move of ["left", "right", "up", "down"] as const) walk(pitchMove(rows, at, move));
    };
    walk({ row: 0, col: 0 });
    expect(seen.size).toBe(15);
  });
});

describe("swapBlockReason and startBlockReason", () => {
  it("agree with swapPlayers, and say which rule a swap breaks", () => {
    const s = ready();
    const starters = s.starters;
    const bench = s.squad.filter((id) => !starters.includes(id));
    for (const a of starters) {
      for (const b of bench) {
        const allowed = swapPlayers(s, a, b, BY_ID) !== s;
        expect(swapBlockReason(s, a, b, BY_ID) === null, `${a} for ${b}`).toBe(allowed);
      }
    }
    expect(swapBlockReason(s, 101, 205, BY_ID)).toBe("an XI has exactly 1 goalkeeper");
    expect(swapBlockReason(s, 201, 102, BY_ID)).toBe("an XI has exactly 1 goalkeeper");
    expect(swapBlockReason(s, 201, 403, BY_ID)).toBeNull();
    expect(swapBlockReason(s, 201, 202, BY_ID)).toMatch(/one of them has to start/);
  });

  it("names the minimum and the maximum of a position", () => {
    // 3-5-2: a defender can't make way for a forward or a midfielder.
    let s = swapPlayers(ready(), 204, 305, BY_ID);
    expect(swapBlockReason(s, 201, 403, BY_ID)).toBe("an XI needs at least 3 defenders");
    expect(swapBlockReason(s, 401, 204, BY_ID)).toBeNull();
    // 5-4-1: the last forward can't make way for a midfielder.
    s = swapPlayers(swapPlayers(ready(), 402, 205, BY_ID), 401, 403, BY_ID);
    expect(swapBlockReason(s, 403, 305, BY_ID)).toBe("an XI needs at least 1 forward");
    // 4-5-1, with a defender on the bench: a sixth midfielder is not possible, there are only five.
    expect(swapBlockReason(s, 403, 402, BY_ID)).toBeNull();
  });

  it("says why a bench player can't simply start", () => {
    const full = ready();
    expect(startBlockReason(full, 403, BY_ID)).toMatch(/your XI is full/);
    expect(startBlockReason(full, 401, BY_ID)).toBe("he already starts");
    const ten = benchPlayer(full, 204);
    expect(startBlockReason(ten, 403, BY_ID)).toBeNull();
    expect(startPlayer(ten, 403, BY_ID)).not.toBe(ten);
    expect(startBlockReason(ten, 102, BY_ID)).toBe("an XI has exactly 1 goalkeeper");
    expect(startPlayer(ten, 102, BY_ID)).toBe(ten);
  });
});

describe("replacementBudget", () => {
  it("is the sold player's price plus the bank after the transfers made", () => {
    let s = startTransfers(ready(), BY_ID);
    const bank = s.bank;
    s = transferOut(s, 302);
    expect(replacementBudget(s, 302, BY_ID)).toBe(bank + 52);
    // 306 costs 90: the bank is 38 down, and the next sale has that much less.
    s = transferOut(addPlayer(s, 306, BY_ID), 401);
    expect(replacementBudget(s, 401, BY_ID)).toBe(bank - 38 + 51);
  });
});

describe("averageDifficulty", () => {
  it("averages every fixture, counting a double twice and a blank not at all", () => {
    expect(averageDifficulty([[{ difficulty: 2 }], [], [{ difficulty: 4 }, { difficulty: 3 }]])).toBe(3);
    expect(averageDifficulty([[], []])).toBeNull();
  });
});
