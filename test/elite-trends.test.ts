import path from "node:path";
import { describe, expect, it } from "vitest";
import { areaPath, linePath, linearScale, logScale, rankTicks, spreadLabels } from "../src/lib/stats/chart-geometry";
import { chipTracker, openSet } from "../src/lib/creators/chips";
import type { ManagerTeams } from "../src/lib/creators/teams";
import { buildChipSections, buildEliteTrends, buildOwnershipTrends, buildRankChart, chipsLeft, RANK_PLOT, SPARK } from "../src/lib/elite-trends";
import { loadManagerTeams } from "../src/lib/manager-teams";
import { buildFixtureSnapshot } from "./fixture-client";

const NOW = new Date("2026-09-05T12:00:00Z");
const FIXTURE = path.join(__dirname, "fixtures", "managers.json");

type Manager = ManagerTeams["managers"][number];
type Week = { rank?: number | null; chip?: string; points?: number; cost?: number; owns?: number[]; /** No team in the file for this week. */ missing?: boolean };

/** A manager whose first gameweek is `first`; each owns the players given, padded to 15. */
function manager(id: string, weeks: Week[], first = 1): Manager {
  const numbered = weeks.map((w, i) => ({ ...w, gameweek: first + i }));
  return {
    id,
    entryId: id.length,
    past: [],
    season: numbered.map((w) => ({
      gameweek: w.gameweek,
      points: w.points ?? 50,
      totalPoints: 100,
      overallRank: w.rank === undefined ? 1000 : w.rank,
      transferCost: w.cost ?? 0,
      benchPoints: 0,
      chip: w.chip ?? null,
    })),
    gameweeks: Object.fromEntries(
      numbered
        .filter((w) => !w.missing)
        .map((w) => [
          w.gameweek,
          {
            chip: w.chip ?? null,
            points: 50,
            totalPoints: 100,
            overallRank: 1000,
            transfers: 0,
            transferCost: 0,
            final: true,
            picks: [...(w.owns ?? []), ...Array.from({ length: 15 - (w.owns?.length ?? 0) }, (_, i) => 90_000 + i)].map((element, i) => ({
              element,
              position: i + 1,
              multiplier: i < 11 ? 1 : 0,
              captain: i === 0,
              vice: i === 1,
            })),
          },
        ]),
    ),
  };
}

const teamsOf = (gameweek: number, managers: Manager[], season = "2026-27"): ManagerTeams => ({
  version: 3,
  season,
  gameweek,
  generatedAt: NOW.toISOString(),
  settled: true,
  managers,
});

const EVENTS = [{ id: 19, deadline_time: "2027-01-01T18:30:00Z" }];
const BOOTSTRAP = {
  bootstrap: { elements: [{ id: 7, code: 499169, web_name: "Seven", team: 1 }], teams: [{ id: 1, short_name: "ARS" }], events: EVENTS },
} as unknown as Parameters<typeof buildOwnershipTrends>[0];

describe("scales", () => {
  it("map the ends of the domain to the ends of the range", () => {
    const y = linearScale([0, 18], [52, 4]);
    expect([y(0), y(9), y(18)]).toEqual([52, 28, 4]);
    expect(linearScale([3, 3], [4, 100])(3)).toBe(4);
  });

  it("give each power of ten the same room, with rank 1's end at the top", () => {
    const y = logScale([1_000, 100_000], [0, 200]);
    expect(y(1_000)).toBeCloseTo(0);
    expect(y(10_000)).toBeCloseTo(100);
    expect(y(100_000)).toBeCloseTo(200);
  });

  it("tick at the powers of ten around the ranks", () => {
    expect(rankTicks([1_302, 8_727_755])).toEqual([1_000, 10_000, 100_000, 1_000_000, 10_000_000]);
    expect(rankTicks([1_000, 1_000])).toEqual([1_000, 10_000]);
    expect(rankTicks([1])).toEqual([1, 10]);
    expect(rankTicks([])).toEqual([]);
  });
});

describe("paths", () => {
  it("round to one decimal and break at a gap", () => {
    expect(linePath([[0, 1.26], [10, 2], null, [30, 4], [40, 5.04]])).toBe("M0 1.3L10 2M30 4L40 5");
    expect(areaPath([[0, 1], [10, 2], null, [30, 4]], 52)).toBe("M0 52L0 1 10 2V52Z");
  });

  it("keep a lone point as a dot, and are empty with no points", () => {
    expect(linePath([null, [10, 2], null])).toBe("M10 2h0");
    expect(linePath([null])).toBe("");
  });
});

describe("end labels", () => {
  it("stay put when they already fit", () => {
    expect(spreadLabels([80, 10, 40], 16, [0, 100])).toEqual([80, 10, 40]);
  });

  it("move apart evenly around where they want to be, in order", () => {
    expect(spreadLabels([50, 50, 50], 10, [0, 100])).toEqual([40, 50, 60]);
    expect(spreadLabels([52, 50], 10, [0, 100])).toEqual([56, 46]);
  });

  it("stay inside the chart, closing up when there isn't room", () => {
    expect(spreadLabels([99, 100], 10, [0, 100])).toEqual([90, 100]);
    expect(spreadLabels([0, 1], 10, [0, 100])).toEqual([0, 10]);
    expect(spreadLabels([5, 5, 5], 80, [0, 100])).toEqual([0, 50, 100]);
  });
});

describe("ownership trends", () => {
  const has = { owns: [7] };

  it("draw each player from 0 to every manager, risers first and nobody twice", () => {
    const teams = teamsOf(3, [manager("a", [{}, has, has]), manager("b", [{}, {}, has])]);
    const trends = buildOwnershipTrends(BOOTSTRAP, teams)!;
    expect(trends).toMatchObject({ from: 1, to: 3, managers: 2 });
    const seven = trends.groups[0].charts[0];
    expect(trends.groups[0].title).toBe("Biggest risers since GW1");
    expect(seven).toMatchObject({ name: "Seven", club: "ARS", path: "/players/499169/", start: 0, end: 2 });
    expect(seven.line).toBe(`M4 52L80 28 ${SPARK.width - 4} 4`);
    expect(seven.dot).toEqual([156, 4]);
    expect(seven.label).toContain("GW1 0, GW2 1, GW3 2.");
    const names = trends.groups.flatMap((g) => g.charts.map((c) => c.name));
    expect(new Set(names).size).toBe(names.length);
  });

  it("leave a gap, not a zero, for a gameweek with nobody's team", () => {
    const teams = teamsOf(4, [manager("a", [has, { missing: true }, has, has]), manager("b", [has, { missing: true }, has, has])]);
    const seven = buildOwnershipTrends(BOOTSTRAP, teams)!.groups.flatMap((g) => g.charts).find((c) => c.name === "Seven")!;
    expect(seven.line.match(/M/g)).toHaveLength(2);
    expect(seven.label).toContain("GW2 not known");
  });

  it("draw a player sold and bought back down to zero in between", () => {
    const teams = teamsOf(3, [manager("a", [has, {}, has])]);
    const seven = buildOwnershipTrends(BOOTSTRAP, teams)!.groups.flatMap((g) => g.charts).find((c) => c.name === "Seven")!;
    expect(seven.line).toBe("M4 4L80 52 156 4");
  });

  it("need two gameweeks", () => {
    expect(buildOwnershipTrends(BOOTSTRAP, teamsOf(1, [manager("a", [has])]))).toBeNull();
  });
});

describe("the rank chart", () => {
  it("starts a late joiner's line at their first gameweek", () => {
    const teams = teamsOf(4, [
      manager("early", [{ rank: 100_000 }, { rank: 50_000 }, { rank: 20_000 }, { rank: 10_000 }]),
      manager("late", [{ rank: 900_000 }, { rank: 90_000 }], 3),
    ]);
    const chart = buildRankChart(teams)!;
    expect(chart).toMatchObject({ from: 1, to: 4, highlighted: 1 });
    const [early, late] = chart.lines;
    expect(early).toMatchObject({ id: "early", group: "top", now: "10k", rank: "10,000", first: "100,000 (GW1)", best: "10,000 (GW4)" });
    expect(late).toMatchObject({ id: "late", group: "bottom", first: "900,000 (GW3)", worst: "900,000 (GW3)" });
    // Two thirds of the way across: Gameweek 3 of 1 to 4.
    expect(late.line).toMatch(/^M397\.3 /);
    expect(late.end[0]).toBe(RANK_PLOT.width - RANK_PLOT.pad);
  });

  it("breaks the line where FPL gave no rank, and needs two managers with two ranks", () => {
    const gap = manager("a", [{ rank: 100 }, { rank: null }, { rank: 300 }, { rank: 200 }]);
    const chart = buildRankChart(teamsOf(4, [gap, manager("b", [{}, {}, {}, {}])]))!;
    expect(chart.lines[0].line).toMatch(/^M8 \S+h0M/);
    expect(buildRankChart(teamsOf(4, [gap]))).toBeNull();
    expect(buildRankChart(teamsOf(1, [manager("a", [{}]), manager("b", [{}])]))).toBeNull();
  });
});

describe("the chip tracker", () => {
  const idle = (n: number): Week[] => Array.from({ length: n }, () => ({}));

  it("says which of the first set each manager has played or still holds", () => {
    const teams = teamsOf(3, [
      manager("b", [{ chip: "bboost", points: 90, cost: 4 }, {}, { rank: 2000 }]),
      manager("a", [{}, { chip: "wildcard" }, { chip: "3xc", rank: 500 }]),
    ]);
    const tracker = chipTracker(teams)!;
    expect(tracker.set).toEqual({ from: 1, to: 19 });
    expect(tracker.managers.map((m) => m.id)).toEqual(["a", "b"]);
    // Wildcard, Free Hit, Bench Boost, Triple Captain.
    expect(tracker.managers[1].chips).toEqual([{ state: "left" }, { state: "left" }, { state: "played", gameweek: 1, points: 86 }, { state: "left" }]);
    expect(tracker.counts.map((c) => [c.played, c.left])).toEqual([[1, ["b"]], [0, ["a", "b"]], [1, ["a"]], [1, ["b"]]]);
    expect(tracker.counts[0].byGameweek).toHaveLength(19);
    expect(tracker.counts[0].byGameweek[1]).toBe(1);
    expect(chipsLeft(teams, "a")).toBe("Free Hit, Bench Boost (by GW19)");
    expect(chipsLeft(teams, "nobody")).toBeNull();
  });

  it("drops the first set at the Gameweek 19 deadline, when the second opens", () => {
    expect([openSet(18), openSet(19), openSet(20)]).toEqual([0, 1, 1]);
    const weeks = [...idle(18), { chip: "freehit" }];
    const [second, first] = buildChipSections(BOOTSTRAP, teamsOf(19, [manager("a", weeks)]));
    expect(second).toMatchObject({ title: "Second set", from: 20, to: 38 });
    expect(second.rows[0].chips.map((c) => c.state)).toEqual(["left", "left", "left", "left"]);
    expect(first.rows[0].chips.map((c) => c.state)).toEqual(["lapsed", "played", "lapsed", "lapsed"]);
    expect(first.panels[0].summary).toBe("1 of 1 never played it");
    expect(buildChipSections(BOOTSTRAP, teamsOf(18, [manager("a", idle(18))]))).toHaveLength(1);
  });

  it("counts a second Wildcard in the second set only", () => {
    const weeks = [{}, { chip: "wildcard" }, ...idle(18), { chip: "wildcard", points: 70 }];
    const teams = teamsOf(21, [manager("a", weeks)]);
    expect(chipTracker(teams, 0)!.managers[0].chips[0]).toMatchObject({ gameweek: 2 });
    expect(chipTracker(teams, 1)!.managers[0].chips[0]).toEqual({ state: "played", gameweek: 21, points: 70 });
  });

  it("gives a late joiner the chips of the sets still open", () => {
    const late = manager("late", [{}, { chip: "3xc" }], 9);
    expect(chipTracker(teamsOf(10, [late]))!.managers[0].chips.map((c) => c.state)).toEqual(["left", "left", "left", "played"]);
  });

  it("claims nothing without a history, or in a season whose rules weren't checked", () => {
    const unknown = { ...manager("x", idle(3)), season: [] };
    expect(chipTracker(teamsOf(3, [unknown, manager("a", idle(3))]))!.managers.map((m) => m.id)).toEqual(["a"]);
    expect(chipTracker(teamsOf(3, [unknown]))).toBeNull();
    expect(chipTracker(teamsOf(3, [manager("a", idle(3))], "2027-28"))).toBeNull();
  });

  it("words the summary, the deadline and the histogram", () => {
    const teams = teamsOf(3, [manager("a", [{ chip: "bboost" }, {}, {}]), manager("b", [{ chip: "bboost" }, {}, { chip: "wildcard" }])]);
    const [section] = buildChipSections(BOOTSTRAP, teams);
    expect(section.note).toBe("To be played by the Gameweek 19 deadline (Fri 1 Jan, 18:30 UK time), or lost. Everyone gets a second set from Gameweek 20.");
    expect(section.panels.map((p) => p.summary)).toEqual(["1 of 2 still has it", "2 of 2 still have it", "All 2 have played it", "2 of 2 still have it"]);
    expect(section.panels[2].barsLabel).toBe("When they played it: 2 in GW1.");
    expect(section.panels[1].barsLabel).toBe("Nobody has played it yet.");
    expect(section.tallest).toBe(2);
  });
});

describe("the Elite teams page's charts", () => {
  it("are built from the sample teams, and absent without them", async () => {
    const { snapshot } = await buildFixtureSnapshot(NOW);
    const trends = buildEliteTrends(snapshot, loadManagerTeams(FIXTURE))!;
    expect(trends.ownership!.groups[0].charts[0]).toMatchObject({ name: "Haaland", start: 0 });
    expect(trends.ranks!.lines.map((l) => l.name)[0]).toBe("FPL Harry");
    expect(trends.chips[0].panels.find((p) => p.name === "bboost")).toMatchObject({ summary: "2 of 3 still have it" });
    expect(buildEliteTrends(snapshot, null)).toBeNull();
    expect(buildEliteTrends(snapshot, teamsOf(3, [manager("a", [{}])], "2025-26"))).toBeNull();
  });
});
