import path from "node:path";
import { describe, expect, it } from "vitest";
import { parseSnapshot, type Snapshot } from "../src/lib/fpl";
import { loadManagerTeams } from "../src/lib/manager-teams";
import { buildSeasonData, buildSeasonExample, buildSeasonPage, EXAMPLE_TEAM } from "../src/lib/season-pages";
import { isSeasonAnswer, isSeasonData, seasonContext } from "../src/lib/stats/season-review";
import { MAX_PER_CLUB, POSITION_RULES } from "../src/lib/stats/tools";
import { buildFixtureSnapshot } from "./fixture-client";
import { loadRecapRaw } from "./recap/helpers";

const teams = loadManagerTeams(path.join(__dirname, "fixtures", "managers.json"));
/** GW3 current, GW1 and GW2 settled: what CI builds from. */
const small = async () => (await buildFixtureSnapshot(new Date("2026-09-05T12:00:00Z"))).snapshot;
/** The recorded snapshot with full player data. */
const full = (): Snapshot => parseSnapshot(loadRecapRaw("snapshot.json"));

describe("the season's data file", () => {
  it("has every started gameweek, and each player's points in them from his history", async () => {
    const snapshot = await small();
    const data = buildSeasonData(snapshot);
    expect(isSeasonData(data)).toBe(true);
    expect(data.gameweeks.map((g) => [g[0], g[1]])).toEqual([[1, 1], [2, 1], [3, 0]]);
    // An unsettled gameweek's average isn't final, so it isn't given.
    expect(data.gameweeks[2][2]).toBeNull();
    expect(data.gameweeks[0][2]).toBe(snapshot.bootstrap.events[0].average_entry_score);
    for (const player of data.players) expect(player).toHaveLength(4 + data.gameweeks.length);
    const context = seasonContext(data);
    const [id, summary] = Object.entries(snapshot.summaries).find(([, s]) => s.history.some((h) => h.round === 2 && h.total_points > 0))!;
    expect(context.points(Number(id), 2)).toBe(summary.history.filter((h) => h.round === 2).reduce((sum, h) => sum + h.total_points, 0));
  });
});

describe("the example season", () => {
  it("is a legal made-up squad whose scores add up from the players' real points", () => {
    const snapshot = full();
    const data = buildSeasonData(snapshot);
    const context = seasonContext(data);
    const example = buildSeasonExample(snapshot, data)!;
    expect(isSeasonAnswer(example)).toBe(true);
    expect(example).toMatchObject({ id: 0, team: EXAMPLE_TEAM, missing: 0 });
    const elements = new Map(snapshot.bootstrap.elements.map((e) => [e.id, e]));
    for (const [gameweek, , picks] of example.teams) {
      const squad = picks.map((p) => elements.get(p[0])!);
      expect(new Set(picks.map((p) => p[0])).size).toBe(15);
      for (const rule of POSITION_RULES) expect(squad.filter((e) => e.element_type === rule.id)).toHaveLength(rule.squad);
      for (const e of squad) expect(squad.filter((o) => o.team === e.team).length).toBeLessThanOrEqual(MAX_PER_CLUB);
      expect(picks.filter((p) => p[2] === 1)).toHaveLength(1);
      expect(picks.filter((p) => p[2] === 2)).toHaveLength(1);
      const week = example.weeks.find((w) => w[0] === gameweek)!;
      expect(week[1]).toBe(picks.reduce((sum, [id, multiplier]) => sum + (context.points(id, gameweek) ?? 0) * multiplier, 0));
    }
    // The same data makes the same example.
    expect(buildSeasonExample(snapshot, data)).toEqual(example);
  });

  it("is on the page as a review, with the tracked managers' figures when the build has them", async () => {
    const snapshot = await small();
    const page = buildSeasonPage(snapshot, teams);
    expect(page.example).toMatchObject({ team: EXAMPLE_TEAM, counted: 2, through: 2, pending: 3, small: true });
    expect(page.example!.captains!.rows).toHaveLength(2);
    expect(page.benchmark).toMatchObject({ managers: teams!.managers.length, through: 2 });
    expect(page.example!.compare).not.toBeNull();

    const without = buildSeasonPage(snapshot, null);
    expect(without.benchmark).toBeNull();
    expect(without.example!.compare).toBeNull();
  });

  it("names nobody real: the example's team and the page's text carry no entry id", async () => {
    const page = buildSeasonPage(await small(), teams);
    const text = JSON.stringify(page);
    for (const manager of teams!.managers) expect(text).not.toContain(String(manager.entryId).padStart(4, "x"));
    expect(text).not.toMatch(/entryId/);
  });

  it("has no example before a gameweek has settled", async () => {
    const snapshot = await small();
    const unplayed = { ...snapshot, bootstrap: { ...snapshot.bootstrap, events: snapshot.bootstrap.events.map((e) => ({ ...e, finished: false, data_checked: false })) } };
    expect(buildSeasonExample(unplayed)).toBeNull();
    expect(buildSeasonPage(unplayed, null).example).toBeNull();
  });
});
