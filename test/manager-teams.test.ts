import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { loadCreatorCalls } from "../src/lib/creator-calls";
import type { CreatorCall } from "../src/lib/creators/calls";
import { MANAGERS, type TrackedManager } from "../src/lib/creators/managers";
import { CREATORS } from "../src/lib/creators/sources";
import { comparisonGameweek, movesOf, saidAndDid, teamStats } from "../src/lib/creators/team-stats";
import { buildManagerTeams, isFresh, latestStartedGameweek, managerTeamsSchema, type ManagerTeams } from "../src/lib/creators/teams";
import type { EntryPicks, FplEntryClient } from "../src/lib/fpl";
import { buildTeamsPage, eliteMoves, eliteStandings } from "../src/lib/manager-pages";
import { loadManagerTeams, managerTeamsFile } from "../src/lib/manager-teams";
import { creatorTeamsMetadata } from "../src/lib/metadata";
import { buildNav, sectionOf } from "../src/lib/nav";
import { buildSitemap } from "../src/lib/sitemap";
import { buildFixtureSnapshot } from "./fixture-client";

const FIXTURE = path.join(__dirname, "fixtures", "managers.json");
const CALLS = path.join(__dirname, "fixtures", "creator-calls");
const NOW = new Date("2026-09-05T12:00:00Z");

const EVENTS = [
  { id: 1, deadline_time: "2026-08-21T17:30:00Z", finished: true, data_checked: true },
  { id: 2, deadline_time: "2026-08-28T17:30:00Z", finished: true, data_checked: true },
  { id: 3, deadline_time: "2026-09-04T17:30:00Z", finished: false, data_checked: false },
  { id: 4, deadline_time: "2026-09-12T12:30:00Z", finished: false, data_checked: false },
];

/** A 15-man squad of the ids given (padded with 900+), captain first. */
function entryPicks(ids: number[], chip: string | null = null): EntryPicks {
  const squad = [...ids, ...Array.from({ length: 15 - ids.length }, (_, i) => 900 + i)];
  return {
    active_chip: chip,
    entry_history: { event: 1, points: 50, total_points: 100, overall_rank: 1000, bank: 5, value: 1000, event_transfers: 0, event_transfers_cost: 0 },
    picks: squad.map((element, i) => ({ element, position: i + 1, multiplier: i === 0 ? 2 : i < 11 ? 1 : 0, is_captain: i === 0, is_vice_captain: i === 1 })),
  };
}

const TWO: TrackedManager[] = [
  { id: "a", name: "A", entryId: 11 },
  { id: "b", name: "B", entryId: 22 },
];

function fakeClient(teams: Record<string, EntryPicks | Error>): FplEntryClient & { calls: string[] } {
  const calls: string[] = [];
  return {
    calls,
    getEntryPicks: async (entryId, gameweek) => {
      const key = `${entryId}/${gameweek}`;
      calls.push(key);
      const team = teams[key];
      if (!team) throw new Error(`HTTP 404 for ${key}`);
      if (team instanceof Error) throw team;
      return team;
    },
  };
}

describe("the tracked managers", () => {
  it("have unique ids and entry ids, and include every creator with a team", () => {
    expect(new Set(MANAGERS.map((m) => m.id)).size).toBe(MANAGERS.length);
    expect(new Set(MANAGERS.map((m) => m.entryId)).size).toBe(MANAGERS.length);
    for (const creator of CREATORS.filter((c) => c.fplEntryId)) {
      expect(MANAGERS.find((m) => m.creatorId === creator.id)?.entryId).toBe(creator.fplEntryId);
    }
  });
});

describe("which gameweek to fetch", () => {
  it("is the newest whose deadline has passed", () => {
    expect(latestStartedGameweek(EVENTS, NOW)).toBe(3);
    expect(latestStartedGameweek(EVENTS, new Date("2026-08-01T00:00:00Z"))).toBeNull();
    expect(latestStartedGameweek(EVENTS, new Date("2026-09-12T12:30:00Z"))).toBe(4);
  });

  it("reuses a file for the same gameweek while it is recent, and for good once settled", () => {
    const file = { season: "2026-27", gameweek: 3, settled: false, generatedAt: "2026-09-05T11:00:00Z" } as ManagerTeams;
    const args = { season: "2026-27", gameweek: 3, settled: false, now: NOW };
    expect(isFresh(file, args)).toBe(true);
    expect(isFresh({ ...file, generatedAt: "2026-09-05T09:00:00Z" }, args)).toBe(false);
    expect(isFresh(file, { ...args, settled: true })).toBe(false); // settled since: fetch the final points once
    expect(isFresh({ ...file, settled: true, generatedAt: "2026-09-01T00:00:00Z" }, { ...args, settled: true })).toBe(true);
    expect(isFresh(file, { ...args, gameweek: 4 })).toBe(false);
    expect(isFresh(file, { ...args, season: "2027-28" })).toBe(false);
    expect(isFresh(null, args)).toBe(false);
  });
});

describe("fetching the teams", () => {
  it("fetches this gameweek and the one before, and skips a manager who fails", async () => {
    const client = fakeClient({ "11/3": entryPicks([1, 2]), "11/2": entryPicks([1, 3]), "22/3": new Error("HTTP 500") });
    const { teams, requests, failed } = await buildManagerTeams({ client, events: EVENTS, season: "2026-27", now: NOW, managers: TWO });
    expect(failed).toEqual(["b"]);
    expect(requests).toBe(3);
    expect(teams).toMatchObject({ gameweek: 3, settled: false, season: "2026-27" });
    expect(Object.keys(teams!.managers[0].gameweeks)).toEqual(["2", "3"]);
    expect(managerTeamsSchema.safeParse(teams).success).toBe(true);
  });

  it("reuses earlier gameweeks from the previous file", async () => {
    const first = await buildManagerTeams({
      client: fakeClient({ "11/3": entryPicks([1, 2]), "11/2": entryPicks([1, 3]) }),
      events: EVENTS,
      season: "2026-27",
      now: NOW,
      managers: TWO.slice(0, 1),
    });
    const client = fakeClient({ "11/3": entryPicks([1, 4]) });
    const second = await buildManagerTeams({ client, events: EVENTS, season: "2026-27", now: NOW, managers: TWO.slice(0, 1), previous: first.teams });
    expect(client.calls).toEqual(["11/3"]);
    expect(second.teams!.managers[0].gameweeks[2]).toEqual(first.teams!.managers[0].gameweeks[2]);
    // Another season's file is not reused: entry ids change.
    const other = fakeClient({ "11/3": entryPicks([1, 4]), "11/2": entryPicks([1, 3]) });
    await buildManagerTeams({ client: other, events: EVENTS, season: "2027-28", now: NOW, managers: TWO.slice(0, 1), previous: first.teams });
    expect(other.calls).toEqual(["11/3", "11/2"]);
  });

  it("looks a week further back when last week was a Free Hit", async () => {
    const client = fakeClient({ "11/3": entryPicks([1, 2]), "11/2": entryPicks([7, 8], "freehit"), "11/1": entryPicks([1, 3]) });
    const { teams } = await buildManagerTeams({ client, events: EVENTS, season: "2026-27", now: NOW, managers: TWO.slice(0, 1) });
    const { gameweeks } = teams!.managers[0];
    expect(Object.keys(gameweeks)).toEqual(["1", "2", "3"]);
    expect(comparisonGameweek(gameweeks, 3)).toBe(1);
    expect(movesOf(gameweeks, 3)).toEqual({ in: [2], out: [3], against: 1 });
  });

  it("keeps a manager with no earlier team, and gives up when nobody can be fetched", async () => {
    const late = await buildManagerTeams({ client: fakeClient({ "11/3": entryPicks([1, 2]) }), events: EVENTS, season: "2026-27", now: NOW, managers: TWO.slice(0, 1) });
    expect(Object.keys(late.teams!.managers[0].gameweeks)).toEqual(["3"]);
    expect(movesOf(late.teams!.managers[0].gameweeks, 3)).toEqual({ in: [], out: [], against: null });
    const none = await buildManagerTeams({ client: fakeClient({}), events: EVENTS, season: "2026-27", now: NOW, managers: TWO });
    expect(none).toMatchObject({ teams: null, failed: ["a", "b"] });
    const early = await buildManagerTeams({ client: fakeClient({}), events: EVENTS, season: "2026-27", now: new Date("2026-08-01T00:00:00Z"), managers: TWO });
    expect(early).toEqual({ teams: null, requests: 0, failed: [] });
  });
});

describe("what the teams say", () => {
  const teams = loadManagerTeams(FIXTURE)!;
  const stats = teamStats(teams);

  it("counts ownership, starts and captains", () => {
    expect(stats).toMatchObject({ gameweek: 3, managers: 3, movers: 3 });
    const of = (element: number) => stats.ownership.find((o) => o.element === element);
    expect(of(4)).toEqual({ element: 4, owned: 3, started: 3, captained: 1 }); // Gabriel
    expect(of(12)).toMatchObject({ owned: 3, captained: 2 }); // Saka
    expect(stats.ownership[0].owned).toBe(3);
  });

  it("finds each manager's moves from last week's squad", () => {
    const row = (id: string) => stats.rows.find((r) => r.id === id)!;
    expect(row("fpl-general").moves).toEqual({ in: [430], out: [7], against: 2 });
    expect(row("fpl-harry").moves).toEqual({ in: [], out: [], against: 2 });
    expect(row("pras")).toMatchObject({ points: 48, transferCost: 4, captain: 12 }); // 52 minus a 4-point hit
    expect(stats.bought.map((b) => b.element)).toContain(430);
  });

  it("leaves a Free Hit team's moves out of the tallies", () => {
    const freeHit: ManagerTeams = {
      ...teams,
      managers: teams.managers.map((m) => (m.id === "fpl-general" ? { ...m, gameweeks: { ...m.gameweeks, 3: { ...m.gameweeks[3], chip: "freehit" } } } : m)),
    };
    const s = teamStats(freeHit);
    expect(s.movers).toBe(2);
    expect(s.bought.map((b) => b.element)).not.toContain(430);
  });

  it("sets a creator's call beside what they did", () => {
    const row = stats.rows.find((r) => r.id === "fpl-general")!;
    const ref = (id: number) => ({ id, name: `P${id}` });
    const call = (over: Partial<CreatorCall>): CreatorCall => ({
      creatorId: "fpl-general",
      status: "final",
      episode: { title: "t", url: "https://example.com/a.mp3", published: "2026-09-03T08:00:00Z" },
      transfersOut: [ref(7)],
      transfersIn: [ref(430)],
      captain: ref(4),
      viceCaptain: null,
      chip: "none",
      notes: "",
      evidence: [{ at: "00:01", text: "three word quote" }],
      ...over,
    });
    expect(saidAndDid(call({}), row)).toMatchObject({ asSaid: true, made: { in: [430], out: [7] }, captain: { same: true } });
    const changed = saidAndDid(call({ transfersIn: [ref(99)], captain: ref(12) }), row)!;
    expect(changed).toMatchObject({ asSaid: false, notMade: { in: [99], out: [] }, unannounced: { in: [430], out: [] }, captain: { said: 12, did: 4, same: false } });
    expect(saidAndDid(call({ transfersOut: [], transfersIn: [], captain: null }), row)).toMatchObject({ asSaid: false, captain: null, unannounced: { in: [430], out: [7] } });
    // Chip weeks change the whole squad: no comparison.
    expect(saidAndDid(call({ chip: "wildcard" }), row)).toBeNull();
    expect(saidAndDid(call({}), { ...row, chip: "freehit" })).toBeNull();
    expect(saidAndDid(call({}), { ...row, moves: { in: [], out: [], against: null } })).toBeNull();
  });
});

describe("loading the teams file", () => {
  it("is null when missing, and throws when invalid", () => {
    expect(loadManagerTeams(path.join(__dirname, "fixtures", "nope.json"))).toBeNull();
    const dir = mkdtempSync(path.join(tmpdir(), "managers-"));
    writeFileSync(path.join(dir, "bad.json"), "{ nope");
    writeFileSync(path.join(dir, "old.json"), JSON.stringify({ version: 0 }));
    expect(() => loadManagerTeams(path.join(dir, "bad.json"))).toThrow(/not valid JSON/);
    expect(() => loadManagerTeams(path.join(dir, "old.json"))).toThrow(/don't match the schema/);
    expect(managerTeamsFile({ MANAGER_TEAMS_FILE: "x.json" }, "/repo")).toBe("/repo/x.json");
    expect(managerTeamsFile({}, "/repo")).toBe("/repo/.data/managers.json");
  });
});

describe("the Elite teams page", () => {
  it("shows ownership beside overall ownership, each manager's week, and said and did", async () => {
    const { snapshot } = await buildFixtureSnapshot(NOW);
    const page = buildTeamsPage(snapshot, loadManagerTeams(FIXTURE), loadCreatorCalls(CALLS))!;
    expect(page).toMatchObject({ gameweek: 3, seasonLabel: "2026/27", managers: 3, movers: 3 });

    const gabriel = page.owned.find((p) => p.name === "Gabriel")!;
    expect(gabriel).toMatchObject({ path: "/players/4/", club: "ARS", position: "DEF", count: 3, elite: 100, started: 3, captained: 1 });
    expect(gabriel.gap).toBe(`+${Math.round(100 - gabriel.overall)}`);
    for (const p of page.owned) expect(p.count).toBeGreaterThanOrEqual(2);
    for (const p of page.backed) expect(p.elite).toBeGreaterThan(p.overall);
    for (const p of page.avoided) expect(p.elite).toBeLessThan(p.overall);
    expect(page.captains[0]).toMatchObject({ name: "Saka", count: 2, percent: 67 });

    // The browser's comparison gets every owned player as [id, owned, captained].
    expect(page.ownership).toMatchObject({ gameweek: 3, managers: 3 });
    expect(page.ownership.owned).toContainEqual([4, 3, 1]);

    // Best overall rank first.
    expect(page.lines.map((l) => l.name)).toEqual(["FPL Harry", "FPL General", "Pras"]);
    expect(page.lines[0]).toMatchObject({ rank: "12,140", chip: "Bench Boost", hit: 0, url: "https://fantasy.premierleague.com/entry/3054/event/3" });
    expect(page.lines[1]).toMatchObject({ in: [{ name: "Mount", path: "/players/430/" }], out: [{ name: "Lewis-Skelly" }] });
    expect(page.lines[2]).toMatchObject({ points: 48, hit: 4 });

    // The sample GW3 calls: FPL General said Lewis-Skelly to Mount with Gabriel captain, and did. Pras said Mount in and Gabriel captain.
    expect(page.saidDid.map((s) => [s.creator, s.verdict])).toEqual([
      ["FPL General", "Did what they said"],
      ["Pras", "Changed plans"],
    ]);
    expect(page.saidDid[0]).toMatchObject({ made: "out Lewis-Skelly; in Mount", notMade: null, unannounced: null, captain: "Gabriel, as said" });
    expect(page.saidDid[1]).toMatchObject({ notMade: "in Mount", captain: "said Gabriel, went Saka" });
  });

  it("gives each player's standing for their page, and the home page's moves", async () => {
    const { snapshot } = await buildFixtureSnapshot(NOW);
    const teams = loadManagerTeams(FIXTURE);
    const standings = eliteStandings(snapshot, teams)!;
    expect(standings).toMatchObject({ managers: 3, gameweek: 3 });
    expect(standings.byPlayer.get(4)).toEqual({ owned: 3, captained: 1, managers: 3, gameweek: 3 });
    expect(standings.byPlayer.get(7)).toBeUndefined(); // sold by the only manager who had him
    expect(eliteStandings(snapshot, null)).toBeNull();
    expect(eliteStandings(snapshot, { ...teams!, season: "2025-26" })).toBeNull();

    const moves = eliteMoves(buildTeamsPage(snapshot, teams))!;
    expect(moves).toMatchObject({ gameweek: 3, managers: 3 });
    expect(moves.bought.length).toBeLessThanOrEqual(3);
    expect(moves.bought.map((p) => p.name)).toContain("Mount");
    expect(moves.sold.map((p) => p.name)).toContain("Lewis-Skelly");
    expect(eliteMoves(null)).toBeNull();
    // Nobody moved: no panel.
    const still = { ...teams!, managers: teams!.managers.map((m) => ({ ...m, gameweeks: { ...m.gameweeks, 2: m.gameweeks[3] } })) };
    expect(eliteMoves(buildTeamsPage(snapshot, still))).toBeNull();
  });

  it("has nothing to show without a file or from another season", async () => {
    const { snapshot } = await buildFixtureSnapshot(NOW);
    expect(buildTeamsPage(snapshot, null)).toBeNull();
    expect(buildTeamsPage(snapshot, { ...loadManagerTeams(FIXTURE)!, season: "2025-26" })).toBeNull();
    expect(buildTeamsPage(snapshot, { ...loadManagerTeams(FIXTURE)!, managers: [] })).toBeNull();
  });

  it("is in the menu and the sitemap only with teams, and noindex without", async () => {
    const base = { latest: 11, teamOfTheWeek: 10, recaps: false };
    expect(buildNav({ ...base, creators: true, teams: true }).at(-1)!.links.map((l) => l.href)).toEqual(["/creators/", "/creators/teams/"]);
    expect(buildNav({ ...base, creators: false, teams: true }).at(-1)).toMatchObject({ href: "/creators/teams/", links: [{ label: "Elite teams" }] });
    expect(buildNav({ ...base, creators: false, teams: false }).some((s) => s.id === "creators")).toBe(false);
    expect(sectionOf("/creators/teams/")).toBe("creators");

    const { snapshot } = await buildFixtureSnapshot(NOW);
    const url = "https://fantasyplstats.com/creators/teams/";
    expect(buildSitemap(snapshot).some((e) => e.url === url)).toBe(false);
    expect(buildSitemap(snapshot, [], [], "2026-09-05T12:00:00Z").find((e) => e.url === url)?.lastModified).toBe("2026-09-05T12:00:00Z");
    expect(creatorTeamsMetadata(false).robots).toEqual({ index: false });
    expect(creatorTeamsMetadata(true).alternates?.canonical).toBe("/creators/teams/");
  });
});
