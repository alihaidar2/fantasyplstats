import { describe, expect, it } from "vitest";
import { captainOf, elevenFromTeam, elevenOf, elevenPoints, isSquadBefore, nextRival, playedFreeHit, splitSquads } from "../src/lib/stats/head-to-head";
import { farBack, lineChart, PLOT_WIDTH } from "../src/lib/stats/league-chart";
import type { RivalPick, RivalTeam } from "../src/lib/stats/rivals";
import type { TeamAnswer } from "../src/lib/stats/team-import";

const team = (first: number, chip: string | null = null, captain = first): RivalTeam => ({
  entry: first,
  team: `T${first}`,
  rank: 1,
  total: 0,
  chip,
  picks: Array.from({ length: 15 }, (_, i): RivalPick => [first + i, first + i === captain ? (chip === "3xc" ? 3 : 2) : i < 11 || chip === "bboost" ? 1 : 0]),
});

describe("two squads", () => {
  it("splits them into shared players and each side's own", () => {
    const split = splitSquads(team(1), team(6));
    expect(split.shared).toEqual([6, 7, 8, 9, 10, 11, 12, 13, 14, 15]);
    expect(split.yours).toEqual([1, 2, 3, 4, 5]);
    expect(split.theirs).toEqual([16, 17, 18, 19, 20]);
  });

  it("takes the first eleven as the team, whatever chip was on", () => {
    expect(elevenOf(team(1, "bboost"))).toEqual({ starters: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], captain: 1 });
    expect(captainOf(team(1, null, 99))).toBeNull();
    // Automatic subs and the vice-captain changed what counted: expected points are for the team as named.
    const named = { xi: [12, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], captain: 12 };
    expect(elevenOf({ ...team(1), named })).toEqual({ starters: named.xi, captain: 12 });
  });

  it("adds up expected points with the captain twice, a Triple Captain's too, and counts starters without a figure", () => {
    const xp = (id: number) => (id === 11 ? undefined : 2);
    expect(elevenPoints(elevenOf(team(1)), xp)).toEqual({ points: 22, unknown: 1 });
    expect(elevenPoints(elevenOf(team(1, "3xc")), xp)!.points).toBe(22);
    expect(elevenPoints(elevenOf(team(1)), () => undefined)).toBeNull();
  });

  it("goes back to the squad before a Free Hit, and only to that gameweek's", () => {
    const before = { gameweek: 5, squadGameweek: 4, freeHit: true, season: "2026-27", picks: Array.from({ length: 15 }, (_, i) => 30 + i), captain: 31 } as TeamAnswer;
    expect(playedFreeHit(team(1, "freehit"))).toBe(true);
    expect(isSquadBefore(before, 5, "2026-27")).toBe(true);
    expect(isSquadBefore(before, 6, "2026-27")).toBe(false);
    expect(isSquadBefore({ ...before, season: "2025-26" }, 5, "2026-27")).toBe(false);
    expect(isSquadBefore({ ...before, freeHit: false }, 5, "2026-27")).toBe(false);
    expect(elevenFromTeam(before)).toEqual({ starters: [30, 31, 32, 33, 34, 35, 36, 37, 38, 39, 40], captain: 31 });
  });

  it("starts with the rival next above, or next below for the leader", () => {
    const rivals = [2, 3, 5].map((rank) => ({ entry: rank * 10, rank }));
    expect(nextRival({ rank: 4 }, rivals)).toBe(30);
    expect(nextRival({ rank: 3 }, rivals)).toBe(30);
    expect(nextRival({ rank: 1 }, rivals)).toBe(20);
    expect(nextRival({ rank: 1 }, [])).toBeNull();
  });
});

describe("the hub's line charts", () => {
  const weeks = [1, 2, 3, 4];

  it("puts the leader at the top, and starts a late team's line late", () => {
    const chart = lineChart([{ id: 1, values: [0, 0, 0, 0] }, { id: 2, values: [null, null, 40, 20] }], weeks, { height: 300, kind: "gap" });
    expect(chart.yTicks[0].value).toBe(0);
    expect(chart.lines[0].end[1]).toBeLessThan(chart.lines[1].end[1]);
    expect(chart.lines[1].path.startsWith(`M${Math.round(chart.xs[2] * 10) / 10} `)).toBe(true);
    expect(chart.xs[3]).toBeLessThan(PLOT_WIDTH);
  });

  it("leaves out a late team hundreds of points back, but never a picked-out one", () => {
    const series = [{ id: 1, values: [0, 20, 60] }, { id: 2, values: [null, 300, 310] }, { id: 3, values: [null, 90, 100] }];
    expect(farBack(series, () => true)).toEqual([2]);
    expect(farBack(series, (l) => l.id !== 2)).toEqual([]);
  });

  it("keeps twenty names apart and inside the plot", () => {
    const series = Array.from({ length: 20 }, (_, i) => ({ id: i, values: [i + 1, i + 1, 20 - i, i % 2 ? 3 : i + 1] }));
    const chart = lineChart(series, weeks, { height: 380, kind: "place" });
    const ys = chart.lines.map((l) => l.labelY).sort((a, b) => a - b);
    for (let i = 1; i < ys.length; i++) expect(ys[i] - ys[i - 1]).toBeGreaterThanOrEqual(16.9);
    expect(ys[0]).toBeGreaterThan(0);
    expect(ys[19]).toBeLessThanOrEqual(380 - 12);
    expect(chart.yTicks.map((t) => t.value)).toEqual([1, 5, 10, 15, 20]);
  });

  it("always shows the line between ahead and behind", () => {
    const chart = lineChart([{ id: 1, values: [12, 30, 25, 40] }], weeks, { height: 200, kind: "lead" });
    expect(chart.yTicks[0].value).toBe(0);
    expect(chart.y(40)).toBeLessThan(chart.y(0));
  });

  it("draws one team, one gameweek and a whole season", () => {
    expect(lineChart([{ id: 1, values: [1] }], [1], { height: 200, kind: "place" }).lines[0].path).toMatch(/h0$/);
    expect(lineChart([], weeks, { height: 200, kind: "gap" }).lines).toEqual([]);
    const season = Array.from({ length: 38 }, (_, i) => i + 1);
    const ticks = lineChart([{ id: 1, values: season }], season, { height: 200, kind: "gap" }).xTicks;
    expect(ticks.length).toBeLessThanOrEqual(7);
    expect(ticks.at(-1)!.label).toBe("GW38");
  });
});
