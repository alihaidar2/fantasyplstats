import { describe, expect, it } from "vitest";
import type { CreatorCall, CreatorCallsFile } from "../src/lib/creators/calls";
import { buildRecords, consensusCaptain, scoreFile, type ScoreInputs } from "../src/lib/creators/score";

const NAMES: Record<number, string> = { 1: "A", 2: "B", 3: "C", 4: "D" };
const ref = (id: number) => ({ id, name: NAMES[id] ?? `P${id}` });

function call(creatorId: string, over: Partial<Record<"out" | "in", number[]>> & { captain?: number | null; chip?: CreatorCall["chip"]; status?: CreatorCall["status"] } = {}): CreatorCall {
  return {
    creatorId,
    status: over.status ?? "final",
    episode: { title: "t", url: "https://example.com/a.mp3", published: "2026-08-20T00:00:00Z" },
    transfersOut: (over.out ?? []).map(ref),
    transfersIn: (over.in ?? []).map(ref),
    captain: over.captain ? ref(over.captain) : null,
    viceCaptain: null,
    chip: over.chip ?? "none",
    notes: "",
    evidence: [{ at: "00:01", text: "three word quote" }],
  };
}

const file = (gameweek: number, calls: CreatorCall[]): CreatorCallsFile => ({
  version: 1,
  season: "2026-27",
  gameweek,
  deadline: "2026-08-21T17:30:00Z",
  updatedAt: "2026-08-21T12:00:00Z",
  model: "test",
  calls,
});

// Points by player, for gameweeks 1 to 6 (index 0 is gameweek 1).
const POINTS: Record<number, number[]> = {
  1: [10, 2, 2, 2, 2, 2],
  2: [4, 6, 6, 6, 6, 6],
  3: [1, 1, 1, 1, 1, 1],
  4: [8, 0, 9, 0, 0, 0],
};
const inputs = (settled: number[]): ScoreInputs => ({
  settled: new Set(settled),
  points: (id, gw) => (POINTS[id] ? (POINTS[id][gw - 1] ?? 0) : null),
});

describe("the consensus captain", () => {
  it("is the most-named captain, the lower id on a tie, and needs two creators", () => {
    expect(consensusCaptain([call("a", { captain: 2 }), call("b", { captain: 1 }), call("c", { captain: 2 })])).toEqual(ref(2));
    expect(consensusCaptain([call("a", { captain: 2 }), call("b", { captain: 1 })])).toEqual(ref(1));
    expect(consensusCaptain([call("a", { captain: 2 }), call("b")])).toBeNull();
  });
});

describe("grading a gameweek's calls", () => {
  const gw1 = file(1, [
    call("a", { captain: 1, out: [3], in: [2] }),
    call("b", { captain: 2, out: [1], in: [4] }),
    call("c", { captain: 2 }),
  ]);

  it("grades nothing before the gameweek settles", () => {
    for (const score of scoreFile(gw1, inputs([]))) {
      expect(score).toMatchObject({ captain: null, transfers: null });
    }
  });

  it("grades captains against the consensus, and transfers over the settled horizons only", () => {
    const [a, b, c] = scoreFile(gw1, inputs([1, 2, 3]));
    // Consensus is B (2 of 3), who scored 4.
    expect(a.captain).toEqual({ player: ref(1), points: 10, consensus: { ...ref(2), points: 4 }, delta: 6 });
    expect(b.captain).toMatchObject({ points: 4, delta: 0 });
    // a: B for C. GW1 4-1; GW1-3 16-3. GW4-6 aren't settled.
    expect(a.transfers).toEqual({ moves: 1, gains: { 1: 3, 3: 13, 6: null } });
    // b: D for A. GW1 8-10; GW1-3 17-14.
    expect(b.transfers?.gains).toEqual({ 1: -2, 3: 3, 6: null });
    expect(c).toMatchObject({ transfers: null, skipped: "none" });
  });

  it("fills the six-gameweek horizon once all six are settled", () => {
    const [a] = scoreFile(gw1, inputs([1, 2, 3, 4, 5, 6]));
    expect(a.transfers?.gains[6]).toBe(34 - 6);
  });

  it("doesn't grade chip weeks, uneven moves or unknown players", () => {
    const scores = scoreFile(
      file(1, [
        call("wc", { captain: 1, out: [3], in: [2], chip: "wildcard" }),
        call("fh", { out: [3], in: [2], chip: "freehit" }),
        call("uneven", { out: [3, 1], in: [2] }),
        call("unknown", { captain: 99, out: [3], in: [99] }),
        call("bb", { out: [3], in: [2], chip: "bboost" }),
      ]),
      inputs([1]),
    );
    expect(scores.map((s) => [s.creatorId, s.skipped, s.transfers?.gains[1] ?? null])).toEqual([
      ["wc", "chip", null],
      ["fh", "chip", null],
      ["uneven", "uneven", null],
      ["unknown", null, null],
      ["bb", null, 3],
    ]);
    // An unknown captain isn't graded.
    expect(scores[0].captain).toMatchObject({ points: 10, delta: 0 });
    expect(scores[3].captain).toBeNull();
  });

  it("gives a lone captain points but nothing to compare with", () => {
    const [only] = scoreFile(file(1, [call("a", { captain: 1 }), call("b")]), inputs([1]));
    expect(only.captain).toMatchObject({ points: 10, consensus: null, delta: null });
  });
});

describe("creators' records", () => {
  const scores = [
    ...scoreFile(file(1, [call("a", { captain: 1, out: [3], in: [2] }), call("b", { captain: 2 }), call("c", { captain: 2, status: "provisional" })]), inputs([1, 2, 3])),
    ...scoreFile(file(2, [call("a", { captain: 1, out: [1], in: [4] }), call("b", { captain: 2 }), call("c", { captain: 2 })]), inputs([1, 2, 3])),
    ...scoreFile(file(4, [call("a", { captain: 1 })]), inputs([1, 2, 3])),
  ];

  it("adds up final teams, with counts", () => {
    const [a, b, c] = buildRecords(scores);
    expect(a.creatorId).toBe("a");
    expect(a.gameweeks).toBe(2); // GW4 isn't settled
    expect(a.captain).toEqual({ n: 2, total: 12, mean: 6 });
    // GW1: 10 v 4 (+6). GW2: 2 v 6 (-4).
    expect(a.captainDelta).toEqual({ n: 2, total: 2, mean: 1, beat: 1, matched: 0, lost: 1 });
    // GW1: +3. GW2: D for A, 0-2.
    expect(a.transfers[1]).toEqual({ n: 2, total: 1, mean: 0.5 });
    expect(a.transfers[3]).toEqual({ n: 1, total: 13, mean: 13 });
    expect(a.transfers[6]).toEqual({ n: 0, total: 0, mean: null });
    expect(b.captainDelta).toMatchObject({ n: 2, matched: 2 });
    expect(b.transfers[1].n).toBe(0);
    expect(c.gameweeks).toBe(1); // its GW1 call was provisional
  });

  it("can count early thoughts too", () => {
    const c = buildRecords(scores, { finalOnly: false }).find((r) => r.creatorId === "c")!;
    expect(c.gameweeks).toBe(2);
  });
});
