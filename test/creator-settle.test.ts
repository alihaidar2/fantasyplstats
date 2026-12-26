import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { creatorCallSchema, settleCalls, type CreatorCall, type Reading } from "../src/lib/creators";
import { loadCreatorCalls } from "../src/lib/creator-calls";

// Made-up calls: which ones a capture keeps, with and without force.

const POD = "https://a.b/pod.mp3";
const OLDER = "https://a.b/older.mp3";
interface Options {
  speaker?: string;
  text?: string;
  url?: string;
  published?: string;
  out?: number;
  in?: number;
}
const call = (creatorId: string, { speaker, text = `${creatorId} says so`, url = POD, published = "2026-12-24T09:00:00.000Z", out, in: into }: Options = {}): CreatorCall =>
  creatorCallSchema.parse({
    creatorId, status: "final", episode: { title: "Pod", url, published },
    transfersOut: out ? [{ id: out, name: `P${out}` }] : [], transfersIn: into ? [{ id: into, name: `P${into}` }] : [],
    captain: null, viceCaptain: null, chip: null, notes: "", evidence: [{ at: "10:00", text, ...(speaker ? { speaker } : {}) }],
  });
const read = (next: CreatorCall): Reading => ({ creatorId: next.creatorId, episodeUrl: next.episode.url, call: next });
const none = (creatorId: string, episodeUrl = POD): Reading => ({ creatorId, episodeUrl, call: null });
const ids = (calls: readonly { creatorId: string }[]) => calls.map((c) => c.creatorId).sort();
const other = call("zophar", { url: "https://a.b/zophar.mp3" });

describe("a forced re-read", () => {
  it("removes a call the new reading of the same episode no longer finds", () => {
    const { calls, removed } = settleCalls([call("joe-lepper"), call("tom-freeman"), other], [none("joe-lepper"), none("tom-freeman")], { force: true });
    expect(ids(calls)).toEqual(["zophar"]);
    expect(ids(removed)).toEqual(["joe-lepper", "tom-freeman"]);
  });

  it("keeps a call from another episode than the one read, and everyone not read", () => {
    const saved = [call("joe-lepper", { url: OLDER }), call("tom-freeman")];
    expect(settleCalls(saved, [none("joe-lepper")], { force: true })).toEqual({ calls: saved, added: [], removed: [], refused: [] });
  });

  it("drops both of two calls given one voice, the saved one too, whoever else has published", () => {
    const saved = [call("tom-freeman", { speaker: "S1" })];
    const joe = read(call("joe-lepper", { speaker: "S1" }));
    const alone = settleCalls(saved, [joe], { force: true });
    expect(alone.calls).toEqual([]);
    expect(ids(alone.removed)).toEqual(["tom-freeman"]);
    expect(alone.refused).toEqual(["joe-lepper"]);
    expect(settleCalls(saved, [joe, read(other)], { force: true }).calls).toEqual([other]);
    expect(settleCalls(saved, [read(other), joe], { force: true }).calls).toEqual([other]);
  });

  it("does not put back the old call of a creator whose new one clashes", () => {
    const saved = [call("tom-freeman"), call("joe-lepper")];
    const { calls, removed } = settleCalls(saved, [read(call("tom-freeman", { speaker: "S1" })), read(call("joe-lepper", { speaker: "S1", text: "another" }))], { force: true });
    expect(calls).toEqual([]);
    expect(ids(removed)).toEqual(["joe-lepper", "tom-freeman"]);
  });

  it("settles one transfer given to two hosts, one with a label and one without", () => {
    const joe = call("joe-lepper", { out: 5, in: 6 });
    const tom = call("tom-freeman", { out: 5, in: 6, speaker: "S1" });
    expect(settleCalls([joe], [read(tom)], { force: true }).calls).toEqual([]);
    // Read together, the labels tell them apart: Joe made no such call.
    expect(settleCalls([joe], [read(tom), none("joe-lepper")], { force: true }).calls).toEqual([tom]);
    // Or both really did make the move.
    const both = [read(tom), read(call("joe-lepper", { out: 5, in: 6, speaker: "S2" }))];
    expect(ids(settleCalls([joe], both, { force: true }).calls)).toEqual(["joe-lepper", "tom-freeman"]);
  });
});

describe("an ordinary run", () => {
  it("never removes or changes a saved call for the same episode", () => {
    const saved = [call("tom-freeman", { speaker: "S1", out: 5, in: 6 }), other];
    for (const readings of [
      [none("tom-freeman")],
      [read(call("joe-lepper", { speaker: "S1" }))],
      [read(call("joe-lepper", { text: "tom-freeman says so" }))],
      [read(call("joe-lepper", { out: 5, in: 6 }))],
      [read(call("joe-lepper", { speaker: "S1" })), read(call("pras", { url: "https://a.b/pras.mp3" }))],
    ]) {
      expect(settleCalls(saved, readings, { force: false }).calls).toEqual(expect.arrayContaining(saved));
      expect(settleCalls(saved, readings, { force: false }).removed).toEqual([]);
      expect(ids(settleCalls(saved, readings, { force: false }).calls)).not.toContain("joe-lepper");
    }
  });

  it("refuses both of two new calls that clash, and keeps what those creators had", () => {
    const old = call("tom-freeman", { url: OLDER, published: "2026-12-23T09:00:00.000Z" });
    const { calls, refused } = settleCalls([old], [read(call("tom-freeman", { speaker: "S1" })), read(call("joe-lepper", { speaker: "S1" })), read(other)], { force: false });
    expect(calls).toEqual([old, other]);
    expect(refused).toEqual(["joe-lepper", "tom-freeman"]);
  });

  it("takes a newer episode's call and not an older one's", () => {
    const old = call("tom-freeman", { url: OLDER, published: "2026-12-23T09:00:00.000Z" });
    const now = call("tom-freeman");
    expect(settleCalls([old], [read(now)], { force: false })).toMatchObject({ calls: [now], added: ["tom-freeman"] });
    expect(settleCalls([now], [read(old)], { force: false })).toMatchObject({ calls: [now], added: [] });
  });

  it("keeps two hosts' different moves, and the same move under two labels", () => {
    const readings = [read(call("tom-freeman", { speaker: "S1", out: 5, in: 6 })), read(call("joe-lepper", { speaker: "S2", out: 5, in: 6 })), read(call("pras", { out: 5, in: 7 }))];
    expect(ids(settleCalls([], readings, { force: false }).calls)).toEqual(["joe-lepper", "pras", "tom-freeman"]);
  });

  it("gives the same calls whatever order the creators are read in", () => {
    const readings = [read(call("tom-freeman", { speaker: "S1" })), read(call("joe-lepper", { speaker: "S1" })), read(call("pras", { speaker: "S3" })), read(other)];
    for (const force of [true, false]) {
      expect(ids(settleCalls([], readings, { force }).calls)).toEqual(ids(settleCalls([], [...readings].reverse(), { force }).calls));
    }
  });
});

describe("a gameweek whose last call was removed", () => {
  it("is no gameweek with calls to the pages", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "creator-calls-"));
    try {
      mkdirSync(path.join(dir, "2026-27"));
      writeFileSync(path.join(dir, "2026-27/gw17.json"), JSON.stringify({ version: 1, season: "2026-27", gameweek: 17, deadline: "2026-12-26T11:00:00Z", updatedAt: "2026-12-25T00:00:00Z", model: "m", calls: [] }));
      expect(loadCreatorCalls(dir)).toEqual([]);
    } finally {
      rmSync(dir, { recursive: true });
    }
  });
});
