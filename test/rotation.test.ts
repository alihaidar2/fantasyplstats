// The rotation planner's rules (rotation.ts), its choices in the address
// (rotation-view.ts) and its data in ordinary and unusual weeks
// (rotation-data.ts on test/scenarios.ts).

import { describe, expect, it } from "vitest";
import { nextProjections } from "../src/lib/projection-pages";
import { bestAlone, figuresOf, isRegular, pickStarts, rankRotations, rotationOf, weekWorth, type RotationFixture } from "../src/lib/stats/rotation";
import { buildRotationData } from "../src/lib/stats/rotation-data";
import {
  buildRotationView,
  decodeRotation,
  defaultState,
  encodeRotation,
  isOut,
  packWeeks,
  unpackWeeks,
  type RotationData,
  type RotationState,
} from "../src/lib/stats/rotation-view";
import { buildScenario, SCENARIO_NAMES, type ScenarioName } from "./scenarios";

/** "h2.30" is a home match, difficulty 2, 30% clean sheet. */
const f = (text: string): RotationFixture => ({ opponent: "XXX", home: text[0] === "h", difficulty: Number(text[1]), cleanSheet: Number(text.slice(3)) });
const weeks = (...list: string[]) => list.map((w) => (w === "" ? [] : w.split("+").map(f)));

describe("who to start", () => {
  it("is the club with the better week by the chosen measure", () => {
    const a = weeks("h2.20", "a4.30");
    const b = weeks("a3.30", "h2.10");
    expect(pickStarts([a, b], "cs")).toEqual([1, 0]);
    expect(pickStarts([a, b], "fdr")).toEqual([0, 1]);
  });

  it("never prefers a blank to a match, however hard, and starts nobody when both have one", () => {
    expect(pickStarts([weeks("", ""), weeks("a5.05", "")], "cs")).toEqual([1, null]);
    expect(pickStarts([weeks("", ""), weeks("a5.05", "")], "fdr")).toEqual([1, null]);
    expect(weekWorth([], "fdr")).toBe(0);
  });

  it("counts a double as two chances", () => {
    expect(pickStarts([weeks("h2.30"), weeks("a4.18+a4.17")], "cs")).toEqual([1]);
    expect(pickStarts([weeks("h2.30"), weeks("a3.18+a4.17")], "fdr")).toEqual([1]);
  });

  it("settles level weeks by home matches, then the better fixtures overall, then the first club", () => {
    expect(pickStarts([weeks("a3.20"), weeks("h3.20")], "fdr")).toEqual([1]);
    expect(pickStarts([weeks("h3.20", "h4.20"), weeks("h3.20", "h2.20")], "fdr")).toEqual([1, 1]);
    expect(pickStarts([weeks("h3.20"), weeks("h3.20")], "fdr")).toEqual([0]);
  });
});

describe("a rotation's figures", () => {
  it("add up the started matches, a blank being a hard week and a 5 in the average", () => {
    const r = rotationOf([0, 1], [weeks("h2.30", "a4.12", "", "h3.22"), weeks("a4.10", "a5.08", "", "a2.26+h2.30")], "cs");
    expect(r.starts).toEqual([0, 0, null, 1]);
    expect(r.figures).toEqual({ cleanSheets: 98, difficulty: (2 + 4 + 5 + 2 + 2) / 5, matches: 4, good: 3, hardWeeks: 2, home: 2, away: 2 });
    expect(r.alone[0]).toMatchObject({ cleanSheets: 64, good: 1, hardWeeks: 2 });
    expect(bestAlone(r, "cs")).toBe(r.alone[1]);
  });

  it("never has fewer expected clean sheets than either club alone", () => {
    const all = [weeks("h2.30", "a4.12", ""), weeks("a4.10", "a5.08", "h3.21"), weeks("", "h2.33+a3.20", "a4.11")];
    for (const r of [...rankRotations(all, { by: "cs" }), ...rankRotations(all, { by: "cs", size: 3 })])
      for (const own of r.alone) expect(r.figures.cleanSheets!).toBeGreaterThanOrEqual(own.cleanSheets!);
  });

  it("has no average when there is no match at all", () => {
    expect(figuresOf(weeks("", ""), "fdr")).toMatchObject({ difficulty: null, matches: 0, hardWeeks: 2 });
  });
});

describe("the ranking", () => {
  const all = Array.from({ length: 20 }, (_, i) => weeks(`h${(i % 4) + 2}.${10 + i}`, `a${((i + 1) % 4) + 2}.${30 - i}`));
  it("holds every pair and every three once", () => {
    expect(new Set(rankRotations(all, { by: "cs" }).map((r) => r.clubs.join())).size).toBe(190);
    expect(new Set(rankRotations(all, { by: "fdr", size: 3 }).map((r) => r.clubs.join())).size).toBe(1140);
  });
  it("keeps to the clubs allowed, and to the fixed club even when it isn't one of them", () => {
    expect(rankRotations(all, { by: "cs", among: [1, 2, 3] })).toHaveLength(3);
    const fixed = rankRotations(all, { by: "cs", among: [1, 2, 3], fixed: 9 });
    expect(fixed.map((r) => r.clubs).sort()).toEqual([[1, 9], [2, 9], [3, 9]]);
  });
  it("puts the most expected clean sheets first, or the most easy matches", () => {
    const cs = rankRotations(all, { by: "cs" }).map((r) => r.figures.cleanSheets!);
    expect(cs).toEqual([...cs].sort((a, b) => b - a));
    const easy = rankRotations(all, { by: "fdr" }).map((r) => r.figures.good);
    expect(easy).toEqual([...easy].sort((a, b) => b - a));
  });
});

it("calls a player a regular from three starts in his last four matches", () => {
  expect(isRegular([90, 90, 90])).toBe(true);
  expect(isRegular([90, 90])).toBe(false);
  expect(isRegular([90, 90, 90, 0, 90, 59])).toBe(false);
  expect(isRegular([0, 0, 60, 90, 0, 90])).toBe(true);
});

it("packs and unpacks a club's weeks", () => {
  const codes = ["ARS", "XXX"];
  const list = [weeks("h2.30")[0], [], weeks("a5.08+h3.21")[0], [{ ...f("h2.00"), cleanSheet: null }]];
  expect(unpackWeeks(packWeeks(list, codes), codes)).toEqual(list);
});

const dataOf = async (name: ScenarioName) => {
  const s = await buildScenario(name);
  return buildRotationData(s, nextProjections(s));
};
const viewOf = (data: RotationData, change: Partial<RotationState> = {}) =>
  buildRotationView(data, data.weeks.map((w) => unpackWeeks(w, data.clubs.map((c) => c[0]))), { ...defaultState(data), ...change });
const clubIn = (data: RotationData, short: string) => data.clubs.findIndex((c) => c[0] === short);

describe("the page's data", () => {
  it.each(SCENARIO_NAMES)("has every gameweek left and no broken number: %s", async (name) => {
    const s = await buildScenario(name);
    const data = buildRotationData(s, nextProjections(s));
    const next = s.bootstrap.events.find((e) => e.is_next)?.id ?? null;
    expect(data.next).toBe(next);
    if (next === null) {
      expect(data).toMatchObject({ clubs: [], weeks: [], players: [] });
      expect(defaultState(data)).toMatchObject({ own: null, open: null });
      return;
    }
    expect(data.clubs).toHaveLength(20);
    for (const w of data.weeks) expect(w.split(",")).toHaveLength(6 - next + 1);
    expect(JSON.stringify(data)).not.toMatch(/NaN|undefined|Infinity/);
    for (const by of ["cs", "fdr"] as const)
      for (const position of [1, 2] as const) {
        const { rotations } = viewOf(data, { by, position, max: null });
        expect(rotations.length).toBeGreaterThan(0);
        for (const r of rotations) for (const [i, place] of r.starts.entries()) if (place !== null) expect(viewOf(data).weeks[r.clubs[place]][i].length).toBeGreaterThan(0);
      }
  });

  it("starts the club with a match when the other has a blank, and values a double as two", async () => {
    const data = await dataOf("double-gameweek");
    const [bre, che] = [clubIn(data, "BRE"), clubIn(data, "CHE")];
    const view = viewOf(data, { max: null });
    expect(view.gameweeks).toEqual([4, 5, 6]);
    expect(view.weeks[che].map((w) => w.length)).toEqual([2, 0, 1]);
    expect(rotationOf([bre, che], view.weeks, "cs").starts[1]).toBeNull();
    const ars = clubIn(data, "ARS");
    expect(rotationOf([ars, che].sort((a, b) => a - b), view.weeks, "fdr").starts[1]).toBe(ars < che ? 0 : 1);
  });

  it("names a postponed match with no date and counts it nowhere", async () => {
    const data = await dataOf("postponed-match");
    expect(data.unscheduled.map((m) => m.map((c) => data.clubs[c][0]))).toEqual([["LEE", "NEW"]]);
    expect(viewOf(data).weeks[clubIn(data, "LEE")][0]).toEqual([]);
  });

  it("shortens the range to the gameweeks left", async () => {
    const data = await dataOf("after-deadline");
    expect(defaultState(data)).toMatchObject({ from: 5, to: 6 });
  });

  it("lists regulars only, at the price asked for, and keeps the player he owns whatever he costs", async () => {
    const data = await dataOf("postponed-match");
    const view = viewOf(data, { position: 2, max: 45 });
    for (const c of view.among) {
      expect(view.playersOf(c).length).toBeGreaterThan(0);
      for (const p of view.playersOf(c)) expect(p[4] <= 45 && !isOut(p) && p[3] === 2).toBe(true);
    }
    const dear = data.players.find((p) => p[3] === 2 && p[4] > 50)!;
    const own = viewOf(data, { position: 2, max: 45, own: { club: dear[2], code: dear[0] } });
    expect(own.playersOf(dear[2])).toEqual([dear]);
    expect(own.rotations.length).toBeGreaterThan(0);
    for (const r of own.rotations) expect(r.clubs).toContain(dear[2]);
  });

  it("works from FPL's difficulty alone when there are no team figures or regulars", async () => {
    const s = await buildScenario("postponed-match");
    const data = buildRotationData({ ...s, summaries: {} }, null);
    expect(data).toMatchObject({ cleanSheets: false, projected: [], players: [] });
    expect(defaultState(data).by).toBe("fdr");
    const view = viewOf(data);
    expect(view.hasPlayers).toBe(false);
    expect(view.rotations).toHaveLength(190);
    expect(view.rotations[0].figures.cleanSheets).toBeNull();
  });
});

describe("the address", () => {
  it("is empty for the page's own choices and gives every other one back", async () => {
    const data = await dataOf("postponed-match");
    const usual = defaultState(data);
    expect(encodeRotation(usual, data)).toBe("");
    const player = data.players.find((p) => p[3] === 2)!;
    const changed: RotationState = { from: 5, to: 6, position: 2, max: null, by: "fdr", size: 3, own: { club: player[2], code: player[0] }, open: "ARS-CHE-LEE" };
    const search = encodeRotation(changed, data);
    expect(search).toMatch(/s=2026-27$/);
    expect(decodeRotation(`?${search}`, data)).toEqual({ state: changed, stale: false });
    const club: RotationState = { ...usual, own: { club: 3, code: null } };
    expect(decodeRotation(encodeRotation(club, data), data).state).toEqual(club);
  });

  it("drops what it can't use: past gameweeks, unknown clubs, and another season's gameweeks and clubs", async () => {
    const data = await dataOf("postponed-match");
    const usual = defaultState(data);
    expect(decodeRotation("?gw=2-5&s=2026-27", data).state).toMatchObject({ from: 4, to: 5 });
    expect(decodeRotation("?gw=1-3&own=XYZ&pair=ARS-XYZ&max=12&by=no&s=2026-27", data)).toEqual({ state: usual, stale: false });
    expect(decodeRotation("?gw=5-6&pos=def&own=ARS&s=2025-26", data)).toEqual({ state: { ...usual, position: 2, max: 45 }, stale: true });
  });
});
