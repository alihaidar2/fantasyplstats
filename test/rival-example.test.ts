import { describe, expect, it } from "vitest";
import { buildRivalExample, EXAMPLE_RIVALS } from "../src/lib/rival-example";
import { parseSnapshot } from "../src/lib/fpl";
import { loadRecapRaw } from "./recap/helpers";

describe("the rival analysis's example", () => {
  // The recorded snapshot with full player data.
  const { bootstrap } = parseSnapshot(loadRecapRaw("snapshot.json"));

  it("uses real players, each in one list only, with counts the made-up league can have", () => {
    const example = buildRivalExample(bootstrap)!;
    const { theyHave, youHave, captains } = example;
    expect([theyHave.length, youHave.length, captains.length]).toEqual([3, 3, 2]);
    const all = [...theyHave, ...youHave, ...captains];
    expect(new Set(all.map((p) => p.id)).size).toBe(all.length);
    for (const p of all) {
      expect(bootstrap.elements.find((e) => e.id === p.id)?.web_name).toBe(p.name);
      expect(p.count).toBeGreaterThanOrEqual(0);
      expect(p.count).toBeLessThanOrEqual(EXAMPLE_RIVALS);
    }
    // Every rival captained one of the two.
    expect(captains.reduce((sum, p) => sum + p.count, 0)).toBe(EXAMPLE_RIVALS);
    // The players "they" have are the popular ones.
    const owned = (id: number) => Number(bootstrap.elements.find((e) => e.id === id)!.selected_by_percent);
    expect(Math.min(...theyHave.map((p) => owned(p.id)))).toBeGreaterThan(Math.max(...youHave.map((p) => owned(p.id))));
  });

  it("is left out before anyone owns anyone", () => {
    const elements = bootstrap.elements.map((e) => ({ ...e, selected_by_percent: "0.0" }));
    expect(buildRivalExample({ ...bootstrap, elements })).toBeNull();
  });
});
