// The page calculations in the situations of test/scenarios.ts: doubles,
// blanks, a postponed match, live matches, the hours after a deadline and the
// end of the season.

import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { gameweekAt } from "../api/src/live";
import { buildBriefing } from "../src/lib/briefing";
import { packLiveRows, rowsInMatch, unpackLiveRows } from "../src/components/features/live/live-table-data";
import { nextFixtures } from "../src/components/features/players/player-stat-groups";
import { averageDifficulty, BLANK_DIFFICULTY, buildFixtureMatrix, buildHealth, isSeasonFinished, rankRuns, runAverage, type Snapshot } from "../src/lib/fpl";
import { buildHomePage } from "../src/lib/home";
import { buildOpinionsPage } from "../src/lib/opinion-pages";
import { nextProjections, playerExpected, projectionRows } from "../src/lib/projection-pages";
import { buildFixtureSwings } from "../src/lib/stats/fixture-swings";
import { buildLivePage, provisionalBonus } from "../src/lib/stats/live";
import { livePhase, openKickoffs, packLiveFeed, unpackLiveFeed } from "../src/lib/stats/live-feed";
import { buildPointsPage } from "../src/lib/stats/live-points";
import { buildGameweekPage, buildMatchPage, buildSchedulePlanner, matchPageIds } from "../src/lib/stats/matches";
import { buildSuspensionWatch } from "../src/lib/stats/players-hub";

import { compareRivals, type RivalPick, type RivalTeam } from "../src/lib/stats/rivals";
import { expectedRows } from "../src/lib/stats/compare-expected";
import { scoresGameweek, scoreTiles } from "../src/lib/stats/score-tiles";
import { buildClubPage, buildLeagueTable } from "../src/lib/stats/teams";
import { decodeToolsData, EMPTY_STATE, expectedTotal, fixtureOutlook, nothingToPlanNote, type PlannerState, type PositionId, type ToolPlayer, type ToolsData } from "../src/lib/stats/tools";
import { buildToolsData } from "../src/lib/stats/tools-data";
import { planIdeas } from "../src/lib/stats/transfer-ideas";
import { buildScenario, CLUB, LIVE_MINUTE, MATCH, SCENARIO_NAMES } from "./scenarios";

const toolsOf = (s: Snapshot) => decodeToolsData(JSON.parse(JSON.stringify(buildToolsData(s, null, nextProjections(s)))));
const playersOf = (s: Snapshot, club: number) => s.bootstrap.elements.filter((e) => e.team === club).map((e) => e.id);
const clubNames = (rows: readonly { team: { short: string } }[]) => rows.map((r) => r.team.short);

/** A legal squad of 15 (positions and three per club; money doesn't matter here), taking `first` before everyone else. */
function squadOf(tools: ToolsData, first: (p: ToolPlayer) => boolean): PlannerState {
  const left: Record<PositionId, number> = { 1: 2, 2: 5, 3: 5, 4: 3 };
  const clubs = new Map<number, number>();
  const squad: number[] = [];
  const byForm = [...tools.players].filter((p) => !p.availability).sort((a, b) => Number(first(b)) - Number(first(a)) || b.starts - a.starts || a.id - b.id);
  for (const p of byForm) {
    if (left[p.position] === 0 || (clubs.get(p.teamId) ?? 0) >= 3) continue;
    left[p.position]--;
    clubs.set(p.teamId, (clubs.get(p.teamId) ?? 0) + 1);
    squad.push(p.id);
  }
  return { ...EMPTY_STATE, mode: "transfers", squad, bank: 200 };
}

describe.each(SCENARIO_NAMES)("every page's figures: %s", (name) => {
  it("have no broken number and agree with each other", async () => {
    const s = await buildScenario(name);
    const next = s.bootstrap.events.find((e) => e.is_next)?.id ?? null;
    const current = s.bootstrap.events.find((e) => e.is_current)!.id;
    const tools = toolsOf(s);
    const table = buildLeagueTable(s);
    const clubs = table.rows.map((r) => buildClubPage(s, r.club.slug, table)!);
    const home = buildHomePage(s, []);
    const live = buildLivePage(s)!;
    const matches = matchPageIds(s).map((id) => buildMatchPage(s, id)!);
    const opinions = buildOpinionsPage(s);
    const pages = { home, clubs, live, matches, tools: tools.players, opinions, briefing: buildBriefing(s), swings: buildFixtureSwings(s), points: buildPointsPage(s), schedule: buildSchedulePlanner(s), watch: buildSuspensionWatch(s.bootstrap, s.fixtures) };
    // JSON writes NaN and Infinity as null, so look before it does.
    JSON.stringify(pages, (key, value) => {
      if (typeof value === "number" && !Number.isFinite(value)) throw new Error(`${name}: ${key} is ${value}`);
      if (typeof value === "string" && /\b(NaN|undefined|Infinity|Invalid Date)\b/.test(value)) throw new Error(`${name}: ${key} is "${value}"`);
      return value;
    });

    expect(live.gameweek).toBe(current);
    expect(home.thisWeek.deadline?.gameweek ?? null).toBe(next);
    expect(nextProjections(s)?.gameweek ?? null).toBe(next);
    expect(opinions?.gameweek ?? null).toBe(next);
    expect(tools.gameweeks[0] ?? null).toBe(next);
    // Each club's matches are the same number wherever they are counted.
    for (const { club, row, results, inProgress, upcoming } of clubs) {
      expect(results.length + inProgress.length + upcoming.length).toBe(s.fixtures.filter((f) => f.team_h === club.id || f.team_a === club.id).length);
      expect(row.played).toBe(results.length);
      expect(tools.teams.get(club.id)!.played).toBe(results.length + inProgress.length);
    }
    // Live points without provisional bonus are FPL's own, and a provisional match's bonus is the same on its page.
    for (const p of live.players) expect(p.projected).toBe(p.points + p.provisionalBonus);
    for (const m of live.matches.filter((m) => m.bonusSource === "provisional")) {
      const page = matches.find((x) => x.id === m.id)!;
      const total = (list: readonly { value: number }[]) => list.reduce((n, b) => n + b.value, 0);
      expect(page.bonusSource).toBe("provisional");
      expect(total(m.bonus)).toBe(total(page.home.bonus) + total(page.away.bonus));
    }
  });
});

// Regression: a blank was left out of the averages on /fixtures/, the home page, the club pages and the
// planner, and counted 5 in fixture swings, so a club with no match could top "Easiest fixtures".
describe("one rule for a blank in every average", () => {
  it.each(SCENARIO_NAMES)("gives a club the same average on every page: %s", async (name) => {
    const s = await buildScenario(name);
    const matrix = buildFixtureMatrix(s.bootstrap, s.fixtures);
    const tools = toolsOf(s);
    const table = buildLeagueTable(s);
    if (matrix.next === null) return;
    const [from, to] = matrix.defaultRange;
    for (const { club } of table.rows) {
      const row = matrix.rows.find((r) => r.team === club.shortName)!;
      const weeks = row.weeks.slice(from - 1, to);
      const matches = weeks.flat();
      const blanks = weeks.filter((w) => w.length === 0).length;
      const expected = (matches.reduce((n, f) => n + f.difficulty, 0) + blanks * BLANK_DIFFICULTY) / (matches.length + blanks);
      expect(averageDifficulty(row, from, to)).toBeCloseTo(expected, 9);
      expect(fixtureOutlook(tools.teams.get(club.id)).averageDifficulty).toBeCloseTo(expected, 2);
      const page = buildClubPage(s, club.slug, table)!;
      if (page.nextWeeks[0]?.gameweek === from) expect(page.nextWeeksDifficulty).toBeCloseTo(expected, 2);
    }
    const swings = buildFixtureSwings(s);
    if (swings.horizon?.from !== from || swings.horizon.to !== to) return;
    for (const run of swings.runs.filter((r) => r.from === from && r.to === to)) {
      expect(run.average).toBeCloseTo(averageDifficulty(matrix.rows.find((r) => r.team === run.club.shortName)!, from, to)!, 2);
    }
  });

  it("never makes a run easier by taking a match away", async () => {
    const before = await buildScenario("after-deadline");
    const { rows, defaultRange } = buildFixtureMatrix(before.bootstrap, before.fixtures);
    for (const row of rows) {
      const weeks = row.weeks.slice(defaultRange[0] - 1, defaultRange[1]);
      weeks.forEach((_, i) => {
        const blanked = runAverage(weeks.map((w, j) => (i === j ? [] : w)));
        if (blanked !== undefined) expect(blanked).toBeGreaterThanOrEqual(runAverage(weeks)!);
      });
    }
  });

  it("keeps a club with a blank from topping the easiest fixtures", async () => {
    const s = await buildScenario("blank-gameweek");
    // The kindest matches of all, but none in gameweek 4.
    for (const f of s.fixtures) {
      if (f.team_h === CLUB.MCI) f.team_h_difficulty = 2;
      if (f.team_a === CLUB.MCI) f.team_a_difficulty = 2;
    }
    const { rows, defaultRange } = buildFixtureMatrix(s.bootstrap, s.fixtures);
    const city = rankRuns(rows, ...defaultRange).find((r) => r.team === "MCI")!;
    expect(city).toMatchObject({ average: 2.75, matches: 3, blanks: 1, doubles: 1 });
    expect(city.weeks[0]).toEqual([]);
    const { easiestFixtures } = buildHomePage(s, []).thisWeek;
    expect(easiestFixtures[0].average).toBeLessThan(2.75);
    expect(easiestFixtures[0].team).not.toBe("MCI");
  });

  it("puts a double before a single match on the same average, and leaves out a club with no match to rate", async () => {
    const s = await buildScenario("double-gameweek");
    for (const f of s.fixtures) Object.assign(f, { team_h_difficulty: 3, team_a_difficulty: 3 });
    const { rows } = buildFixtureMatrix(s.bootstrap, s.fixtures);
    expect(rankRuns(rows, 4, 4).slice(0, 2).map((r) => r.team)).toEqual(["BRE", "CHE"]);
    expect(rankRuns(rows, 5, 5).map((r) => r.team)).not.toContain("CHE");
    expect(rankRuns(rows, 5, 5)).toHaveLength(18);
  });

  it("shows a blank as one in a player's next fixtures", async () => {
    // Regression: the list went from one match to the next, so a blank gameweek was only a missing number.
    const s = await buildScenario("blank-gameweek");
    expect(nextFixtures(s, CLUB.MUN).map((f) => [f[0], f.length > 1])).toEqual([[4, false], [5, true], [6, true], [6, true]]);
    expect(nextFixtures(await buildScenario("last-gameweek"), CLUB.NEW)).toEqual([]);
  });
});

describe("a double gameweek", () => {
  it("gives both clubs two matches everywhere, and a blank where one came from", async () => {
    const s = await buildScenario("double-gameweek");
    const { weeks } = buildSchedulePlanner(s);
    expect(clubNames(weeks[0].doubles)).toEqual(["BRE", "CHE"]);
    expect(weeks[1].blanks.map((t) => t.short)).toEqual(["BRE", "CHE"]);
    expect(buildFixtureMatrix(s.bootstrap, s.fixtures).rows.find((r) => r.team === "CHE")!.weeks.slice(3).map((w) => w.length)).toEqual([2, 0, 1]);
    expect(buildClubPage(s, "chelsea")!.nextWeeks.map((w) => [w.gameweek, w.fixtures.length])).toEqual([[4, 2], [5, 0], [6, 1]]);
    expect(buildBriefing(s).fixtures!.schedule!.doubles.map((d) => d.team.short)).toEqual(["BRE", "CHE"]);
  });

  it("projects both matches, each with its own opponent", async () => {
    const s = await buildScenario("double-gameweek");
    const single = await buildScenario("blank-gameweek");
    const run = nextProjections(s)!;
    const once = new Map(nextProjections(single)!.players.map((p) => [p.id, p.next]));
    for (const id of playersOf(s, CLUB.CHE)) {
      const { next } = run.players.find((p) => p.id === id)!;
      const one = once.get(id)!;
      expect(next.fixtures).toBe(2);
      // The minutes model is told it is a double, so the forecast is close to a single gameweek's, not equal to it.
      expect(Math.abs(next.startChance! - one.startChance!)).toBeLessThan(0.2);
      expect(Math.abs(next.minutes - 2 * one.minutes)).toBeLessThan(30);
      if (one.points > 1) expect(next.points).toBeGreaterThan(1.3 * one.points);
    }
    const top = projectionRows(s, run)[0];
    expect(top).toMatchObject({ team: "CHE", fixtures: "HUL (H), BRE (A)" });
    expect(top.week).toHaveLength(2);
  });

  it("counts twice in the planner's run, and is never sold for its fixtures", async () => {
    const tools = toolsOf(await buildScenario("double-gameweek"));
    expect(fixtureOutlook(tools.teams.get(CLUB.BRE)).matches).toBe(3);
    const doubled = (p: ToolPlayer) => p.teamId === CLUB.BRE || p.teamId === CLUB.CHE;
    // Sunderland and Bournemouth have hard runs with no double.
    const squad = squadOf(tools, (p) => doubled(p) || p.teamId === CLUB.SUN || p.teamId === CLUB.BOU);
    const { ideas } = planIdeas(squad, tools);
    expect(squad.squad.filter((id) => doubled(tools.byId.get(id)!)).length).toBeGreaterThan(3);
    expect(ideas.filter((i) => i.fixturesOnly).length).toBeGreaterThan(0);
    for (const i of ideas.filter((i) => doubled(i.out))) expect(i.fixturesOnly).toBe(false);
  });
});

describe("a blank gameweek", () => {
  it("leaves the clubs out of the gameweek without dropping them from any list", async () => {
    const s = await buildScenario("blank-gameweek");
    expect(buildSchedulePlanner(s).weeks[0].blanks.map((t) => t.short)).toEqual(["MCI", "MUN"]);
    expect(buildClubPage(s, "manchester-city")!.nextWeeks.map((w) => [w.gameweek, w.fixtures.length])).toEqual([[4, 0], [5, 1], [6, 2]]);
    expect(buildSuspensionWatch(s.bootstrap, s.fixtures).oneAway.find((r) => r.teamId === CLUB.MUN)!.nextFixture).toEqual({ gameweek: 5, opponent: "FUL", home: false });
  });

  it("expects nothing of their players, gives no start chance, and reads them low", async () => {
    const s = await buildScenario("blank-gameweek");
    const [haaland] = s.bootstrap.elements.filter((e) => e.web_name === "Haaland");
    const [gameweek, points, points3, start] = playerExpected(s).get(haaland.id)!;
    expect([gameweek, points, start]).toEqual([4, 0, null]);
    expect(points3).toBeGreaterThan(5);
    const page = buildOpinionsPage(s)!;
    const model = page.rows.find((r) => r[0] === haaland.id)![5][page.sources.findIndex((x) => x.id === "model")];
    expect(model[0]).toBe(-1);

    // In the planner a blank adds nothing and isn't pointed out as a doubt.
    const tools = toolsOf(s);
    const lineup = { ...EMPTY_STATE, squad: [haaland.id], starters: [haaland.id], captain: haaland.id };
    expect(expectedTotal(lineup, tools.byId)).toMatchObject({ points: 0, captain: 0, doubts: [] });
  });

  it("is a reason to sell in transfer ideas", async () => {
    const tools = toolsOf(await buildScenario("busy-week"));
    // Leeds and Sunderland have no match in GW4 and a hard one after it.
    const { ideas } = planIdeas(squadOf(tools, (p) => p.teamId === CLUB.SUN || p.teamId === CLUB.LEE), tools);
    const sold = ideas.filter((i) => i.out.teamId === CLUB.SUN || i.out.teamId === CLUB.LEE);
    expect(sold.length).toBeGreaterThan(0);
    for (const i of sold) expect(i.reasons.find((r) => r.about === "out" && r.text.startsWith("No match in GW4"))).toBeDefined();
  });
});

describe("a postponed match", () => {
  it("is listed as postponed, belongs to no gameweek and gets no page", async () => {
    const s = await buildScenario("postponed-match");
    const planner = buildSchedulePlanner(s);
    expect(planner.postponed.map((f) => [f.home.short, f.away.short])).toEqual([["LEE", "NEW"]]);
    expect(planner.weeks[0]).toMatchObject({ matches: 9, blanks: [{ short: "LEE" }, { short: "NEW" }] });
    expect(matchPageIds(s)).not.toContain(MATCH.leedsNewcastle);

    const leeds = buildClubPage(s, "leeds-united")!;
    expect(leeds.nextWeeks.map((w) => w.fixtures.length)).toEqual([0, 1, 1]);
    expect(leeds.upcoming.at(-1)).toMatchObject({ fixtureId: MATCH.leedsNewcastle, gameweek: null, kickoff: null });
    expect(nextProjections(s)!.players.find((p) => p.id === playersOf(s, CLUB.LEE)[0])!.next.fixtures).toBe(0);
  });
});

describe("matches in progress", () => {
  it("adds provisional bonus to matches without FPL's, and counts neither result as final", async () => {
    const s = await buildScenario("live-match");
    const live = buildLivePage(s)!;
    expect(live.counts).toEqual({ upcoming: 0, live: 1, finished: 1, confirmed: 8 });
    expect(live.matches.filter((m) => m.bonusSource === "provisional").map((m) => [m.id, m.state, m.minutes])).toEqual([
      [MATCH.evertonUnited, "finished", 90],
      [MATCH.arsenalChelsea, "live", LIVE_MINUTE],
    ]);
    const [first] = provisionalBonus(s.fixtures.find((f) => f.id === MATCH.arsenalChelsea)!);
    expect(live.players.find((p) => p.id === first.element)).toMatchObject({ provisionalBonus: 3, bonus: 3 });
    expect(live.allBonusAdded).toBe(false);

    // The league table counts the final whistle, not the match being played.
    const table = buildLeagueTable(s);
    expect([table.provisional, table.inProgress]).toEqual([1, 1]);
    expect(buildGameweekPage(s, 3)!.summary.matches).toEqual({ played: 9, total: 10 });
  });

  it("doesn't call the gameweek a club is playing in a blank", async () => {
    // Regression: the club page's strip began "GW3 No match" while the club was playing.
    const s = await buildScenario("live-match");
    const arsenal = buildClubPage(s, "arsenal")!;
    expect(arsenal.inProgress.map((m) => m.gameweek)).toEqual([3]);
    expect(arsenal.nextWeeks.map((w) => [w.gameweek, w.fixtures.length])).toEqual([[4, 1], [5, 1], [6, 1]]);

    // A real blank next week still shows, first.
    const double = buildClubPage(await buildScenario("double-in-play"), "arsenal")!;
    expect(double.nextWeeks.map((w) => [w.gameweek, w.fixtures.length])).toEqual([[4, 0], [5, 1], [6, 1]]);
  });

  it("adds a second match to the first, and keeps the first one's bonus", async () => {
    const s = await buildScenario("double-in-play");
    const live = buildLivePage(s)!;
    const raya = live.players.find((p) => p.name === "Raya")!;
    expect(raya.matches).toEqual([MATCH.arsenalChelsea, MATCH.sunderlandArsenal]);
    expect(raya).toMatchObject({ minutes: 90 + LIVE_MINUTE, points: 14, provisionalBonus: 3, projected: 17 });
    // Bonus FPL gave in the first match isn't worked out again.
    const odegaard = live.players.find((p) => p.name === "Ødegaard")!;
    // Regression: filtered to one match, the table showed both matches' points and minutes together.
    const table = unpackLiveRows(JSON.parse(JSON.stringify(packLiveRows(live.players))));
    const inMatch = (match: number, name: string) => rowsInMatch(table, match).rows.find((p) => p.name === name)!;
    expect(inMatch(MATCH.sunderlandArsenal, "Raya")).toMatchObject({ minutes: LIVE_MINUTE, provisionalBonus: 3 });
    expect(inMatch(MATCH.arsenalChelsea, "Raya")).toMatchObject({ minutes: 90, provisionalBonus: 0 });
    expect(inMatch(MATCH.arsenalChelsea, "Ødegaard")).toMatchObject({ bonus: 3 });
    expect(inMatch(MATCH.sunderlandArsenal, "Ødegaard")).toMatchObject({ bonus: 0 });
    for (const match of [MATCH.arsenalChelsea, MATCH.sunderlandArsenal]) {
      const { rows, totals } = rowsInMatch(table, match);
      expect(totals).toBe(0);
      const twice = rows.filter((p) => p.matches.length > 1);
      expect(twice.length).toBeGreaterThan(8);
      for (const p of twice) {
        const all = table.find((x) => x.id === p.id)!;
        const second = inMatch(p.matches.find((id) => id !== match)!, p.name);
        for (const key of ["points", "projected", "bonus", "minutes", "goals", "assists", "bps"] as const) expect(p[key] + second[key], `${p.name} ${key}`).toBe(all[key]);
        if (p.cleanSheets !== null) expect(p.cleanSheets + second.cleanSheets!).toBe(all.cleanSheets);
      }
    }
    // A breakdown that doesn't add up to the total isn't split.
    const odd = structuredClone(s);
    odd.live!.elements.find((e) => e.id === raya.id)!.stats.total_points += 1;
    const oddRows = unpackLiveRows(packLiveRows(buildLivePage(odd)!.players));
    expect(rowsInMatch(oddRows, MATCH.arsenalChelsea).totals).toBe(1);
    expect(odegaard).toMatchObject({ bonus: 3, provisionalBonus: 0 });

    expect(buildHomePage(s, []).gameweek!.topScorers.find((p) => p.name === "Raya")!.points).toBe(14);
    expect(buildPointsPage(s).examples.find((e) => e.name === "Raya")!.matches.map((m) => m.label)).toEqual(["ARS 2–1 CHE", "SUN 0–2 ARS"]);
    // The model learns from finished matches only.
    const run = nextProjections(s)!;
    const single = nextProjections(await buildScenario("live-match"))!;
    const inputs = (p: typeof run) => p.players.find((x) => x.id === raya.id)!.inputs;
    expect(run.team.matches).toBe(30);
    expect(inputs(run).startRateLong).toBe(inputs(single).startRateLong);
  });
});

describe("after a deadline, before the first kickoff", () => {
  it("opens the new gameweek with nothing in it and plans for the one after", async () => {
    const s = await buildScenario("after-deadline");
    const live = buildLivePage(s)!;
    expect([live.gameweek, live.counts.upcoming, live.players]).toEqual([4, 10, []]);
    const home = buildHomePage(s, []);
    expect(home.gameweek).toMatchObject({ gameweek: 4, kpis: [], topScorers: [], chips: [], lead: "Next up, Gameweek 5." });
    expect(home.thisWeek).toMatchObject({ fixtureRange: [5, 6], risers: [], fallers: [], mostTransferredIn: [] });
    expect(buildSchedulePlanner(s).gameweeks).toEqual([5, 6]);
    // The club still has this gameweek to play.
    expect(buildClubPage(s, "arsenal")!.nextWeeks[0]).toMatchObject({ gameweek: 4, fixtures: [{ fixtureId: MATCH.sunderlandArsenal }] });
    expect(buildGameweekPage(s, 4)!.summary).toMatchObject({ state: "in-progress", averageScore: null, matches: { played: 0, total: 10 } });
  });

  it("keeps the points page on the last gameweek FPL awarded points in", async () => {
    const page = buildPointsPage(await buildScenario("after-deadline"));
    expect(page.gameweek).toBe(3);
    expect(page.examples).toHaveLength(3);
  });
});

describe("the last gameweeks", () => {
  it("say how many gameweeks the later expected points cover", async () => {
    // Regression: every page said "Next 3" with one or two gameweeks left.
    for (const [name, weeks] of [["live-match", 3], ["after-deadline", 2], ["one-gameweek-left", 1]] as const) {
      const s = await buildScenario(name);
      const run = nextProjections(s)!;
      expect(run.gameweeks).toHaveLength(weeks);
      const [figures] = [...playerExpected(s).values()];
      expect(figures[4]).toBe(weeks === 3 ? undefined : weeks);
      const tools = toolsOf(s);
      expect(tools.projections!.gameweeks).toHaveLength(weeks);
      expect(nothingToPlanNote(tools)).toBeNull();
      const labels = expectedRows(tools.players.slice(0, 2), tools.projections).map((r) => r.label);
      expect(labels).toEqual(["Start chance", "Expected points", ...(weeks > 1 ? [`Expected points, next ${weeks}`] : [])]);
    }
  });
});

describe("the end of the season", () => {
  it("ranks no runs of fixtures after the last deadline, and only then calls the season over in the planner", async () => {
    // Regressions: /fixtures/ ranked the last gameweek's played matches, and the planner said the season was over while it was on.
    const playing = await buildScenario("last-gameweek");
    expect(buildFixtureMatrix(playing.bootstrap, playing.fixtures).next).toBeNull();
    expect(nothingToPlanNote(toolsOf(playing))).toContain("Gameweek 6 is the season's last and its deadline has passed");
    const over = await buildScenario("season-over");
    expect(buildFixtureMatrix(over.bootstrap, over.fixtures).next).toBeNull();
    expect(nothingToPlanNote(toolsOf(over))).toContain("The season is over");
    const ahead = await buildScenario("one-gameweek-left");
    expect(buildFixtureMatrix(ahead.bootstrap, ahead.fixtures)).toMatchObject({ next: 6, defaultRange: [6, 6] });
  });

  it("has nothing left to plan for from the last deadline on", async () => {
    for (const name of ["last-gameweek", "season-over"] as const) {
      const s = await buildScenario(name);
      const tools = toolsOf(s);
      expect(tools.gameweeks).toEqual([]);
      expect(tools.projections).toBeNull();
      expect(planIdeas(squadOf(tools, () => true), tools)).toEqual({ ideas: [], stuck: [] });
      expect(nextProjections(s)).toBeNull();
      expect(playerExpected(s).size).toBe(0);
      expect(buildOpinionsPage(s)).toBeNull();
      expect(buildFixtureSwings(s)).toMatchObject({ horizon: null, improving: [], worsening: [], runs: [] });
      expect(buildSchedulePlanner(s)).toMatchObject({ gameweeks: [], rows: expect.any(Array), hasDoublesOrBlanks: false });
      expect(buildBriefing(s)).toMatchObject({ deadline: null, fixtures: null, prices: null });
      // Regression: the home page listed the last gameweek's fixtures, already played, as the easiest runs ahead.
      expect(buildHomePage(s, []).thisWeek).toMatchObject({ deadline: null, fixtureRange: null, easiestFixtures: [] });
    }
  });

  it("isn't over while the last gameweek is being played", async () => {
    const playing = await buildScenario("last-gameweek");
    expect(isSeasonFinished(playing.bootstrap.events)).toBe(false);
    expect(buildHealth(playing)).toMatchObject({ currentGameweek: 6, nextGameweek: null, seasonFinished: false });
    expect(buildLivePage(playing)!.counts).toEqual({ upcoming: 1, live: 1, finished: 0, confirmed: 8 });
    expect(buildClubPage(playing, "newcastle-united")!.nextWeeks).toMatchObject([{ gameweek: 6, fixtures: [{ fixtureId: MATCH.coventryNewcastle }] }]);
    expect(buildClubPage(playing, "liverpool")!.nextWeeks).toEqual([]);

    const over = await buildScenario("season-over");
    expect(buildHealth(over).seasonFinished).toBe(true);
    expect(buildGameweekPage(over, 6)).toMatchObject({ summary: { state: "settled" }, next: null, teamOfTheWeek: { formation: "3-5-2" } });
  });
});

// The feed's own rules (doubles, a match postponed after the build, bonus) are in live-feed.test.ts.
describe("the live feed and the build", () => {
  it.each(SCENARIO_NAMES)("agree on the gameweek and every figure of the live page: %s", async (name) => {
    const s = await buildScenario(name);
    const live = s.live!;
    const now = Date.parse(s.generatedAt);
    expect(gameweekAt(s.fixtures, now)).toBe(live.gameweek);
    const feed = { ...packLiveFeed({ gameweek: live.gameweek, fixtures: s.fixtures.filter((f) => f.event === live.gameweek), live, status: live.status, fetchedAt: now }), sentAt: now };
    expect(buildLivePage({ bootstrap: s.bootstrap, ...unpackLiveFeed(feed) })).toEqual(buildLivePage(s));
  });

  it("know when there is something to follow", async () => {
    const at = async (name: (typeof SCENARIO_NAMES)[number]) => {
      const s = await buildScenario(name);
      const { gameweek } = s.live!;
      const now = Date.parse(s.generatedAt);
      return {
        phase: livePhase(s.fixtures.filter((f) => f.event === gameweek), now),
        kickoffs: openKickoffs(s.fixtures, [gameweek, gameweek + 1]).map((k) => new Date(k).toISOString()),
        scores: scoresGameweek(s.bootstrap.events, s.fixtures, now),
      };
    };
    // Nothing is on yet, and the first kickoff to wake up for is the new gameweek's.
    const passed = await at("after-deadline");
    expect(passed).toMatchObject({ phase: "idle", scores: 4 });
    expect(passed.kickoffs[0]).toBe("2026-09-12T14:00:00.000Z");
    // With no next gameweek the last one is still followed to its end, and then nothing is.
    expect(await at("last-gameweek")).toEqual({ phase: "live", kickoffs: ["2026-10-11T15:30:00.000Z", "2026-10-12T19:00:00.000Z"], scores: 6 });
    expect(await at("season-over")).toEqual({ phase: "idle", kickoffs: [], scores: null });
  });

  it("give a club in a double two score tiles, and a postponed match none", async () => {
    const s = await buildScenario("busy-week");
    const clubs = Object.fromEntries(s.bootstrap.teams.map((t) => [t.id, t.short_name]));
    const tiles = (gameweek: number) => scoreTiles(s.fixtures, gameweek, clubs, matchPageIds(s), "2026-27");
    const playing = (club: string, gameweek: number) => tiles(gameweek).filter((t) => t.home === club || t.away === club);
    expect(playing("ARS", 3).map((t) => [t.when, t.score])).toEqual([["Confirmed", [2, 1]], [`${LIVE_MINUTE}′`, [0, 2]]]);
    expect(playing("CHE", 4)).toHaveLength(2);
    expect(playing("LEE", 4)).toEqual([]);
  });
});

describe("rival analysis", () => {
  it("compares a Bench Boost and a Triple Captain in a double, and a team whose captain had a blank", async () => {
    const s = await buildScenario("busy-week");
    const [a, b, c] = playersOf(s, CLUB.ARS);
    const team = (entry: number, chip: string | null, picks: RivalPick[]): RivalTeam => ({ entry, team: `Team ${entry}`, rank: entry, total: 100 - entry, chip, picks });
    const result = compareRivals({
      you: team(1, null, [[a, 2], [b, 1]]),
      // FPL moves the armband off a captain who doesn't play: his multiplier is 0.
      rivals: [team(2, "3xc", [[a, 3], [c, 1]]), team(3, "bboost", [[a, 0], [b, 1], [c, 1]])],
    });
    expect(result.captains).toEqual([{ id: a, rivals: 1, yours: true }]);
    expect(result.ownership.find((p) => p.id === a)).toMatchObject({ owned: 2, started: 1, share: 100, effective: 150 });
    expect(result.lines.map((l) => l.captain)).toEqual([a, null]);
  });
});

describe("the scenarios", () => {
  it("are fresh copies, so one test can't change another's", async () => {
    const first = await buildScenario("busy-week");
    first.fixtures.length = 0;
    expect((await buildScenario("busy-week")).fixtures).toHaveLength(60);
  });

  it("stay out of production: only the fixtures script uses them, and no deploy runs it", () => {
    const root = path.resolve(__dirname, "..");
    const files = (dir: string): string[] =>
      readdirSync(path.join(root, dir), { withFileTypes: true }).flatMap((f) => (f.isDirectory() ? files(`${dir}/${f.name}`) : /\.(ts|tsx|mts|yml)$/.test(f.name) ? [`${dir}/${f.name}`] : []));
    const using = (dirs: string[], text: RegExp) => dirs.flatMap(files).filter((f) => text.test(readFileSync(path.join(root, f), "utf8")));
    expect(using(["src", "scripts", "api/src"], /test\/scenarios/)).toEqual(["scripts/fixture-snapshot.ts"]);
    expect(using([".github/workflows"], /fetch:fixtures|fixture-snapshot/)).toEqual([".github/workflows/ci.yml", ".github/workflows/cross-browser.yml"]);
  });
});
