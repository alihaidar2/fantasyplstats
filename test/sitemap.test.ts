import { describe, expect, it } from "vitest";
import type { Snapshot } from "../src/lib/fpl";
import { PATHS } from "../src/lib/site";
import { buildRobots, buildSitemap, SITEMAP_URL } from "../src/lib/sitemap";
import { EVERGREEN_PAGE_DATES } from "../src/lib/sitemap-dates";
import { matchPageIds, startedGameweeks } from "../src/lib/stats/matches";
import { buildClubs } from "../src/lib/stats/teams";
import { buildFixtureSnapshot } from "./fixture-client";
import { loadBootstrap } from "./helpers";

const SITE = "https://fantasyplstats.com";
const NOW = new Date("2026-11-21T12:00:00Z");

/** Looks up a page's lastmod by path. */
function datesOf(snapshot: Pick<Snapshot, "generatedAt" | "bootstrap" | "fixtures">) {
  const dates = new Map(buildSitemap(snapshot).map((e) => [e.url, e.lastModified]));
  return (path: string) => dates.get(`${SITE}${path}`) as string | undefined;
}

describe("sitemap", () => {
  it("lists the fixed pages, every club, gameweek, match and player once", async () => {
    const { snapshot } = await buildFixtureSnapshot(NOW);
    const urls = buildSitemap(snapshot).map((e) => e.url);
    const players = snapshot.bootstrap.elements;
    expect(players.length).toBeGreaterThan(loadBootstrap().elements.length);

    expect(urls.slice(0, 4)).toEqual([`${SITE}/`, `${SITE}/fixtures/`, `${SITE}/players/`, `${SITE}/teams/`]);
    for (const path of Object.values(PATHS).filter((p) => p !== PATHS.recaps && p !== PATHS.creators && p !== PATHS.creatorTeams && p !== PATHS.topManagers && p !== PATHS.watchlist)) {
      expect(urls, path).toContain(`${SITE}${path}`);
    }
    expect(urls).toContain(`${SITE}/fixtures/swings/`);
    expect(urls).toContain(`${SITE}/fixtures/rotation/`);
    expect(urls).toContain(`${SITE}/players/suspensions/`);
    const clubs = buildClubs(snapshot.bootstrap.teams);
    const gameweeks = startedGameweeks(snapshot.bootstrap.events, snapshot.fixtures);
    const matches = matchPageIds(snapshot);
    expect(clubs).toHaveLength(20);
    expect(gameweeks.length).toBeGreaterThan(0);
    expect(matches.length).toBeGreaterThan(0);
    for (const club of clubs) expect(urls).toContain(`${SITE}${club.path}`);
    for (const gw of gameweeks) expect(urls).toContain(`${SITE}/gameweeks/2026-27/${gw}/`);
    for (const id of matches) expect(urls).toContain(`${SITE}/matches/2026-27/${id}/`);
    expect(urls).not.toContain(`${SITE}/tools/data.json`);

    const fixed = Object.keys(PATHS).length - 5; // the recap archive, Creator calls, Elite teams and Top managers are listed only once they have content, and the visitor's own watchlist never
    expect(urls).toHaveLength(fixed + clubs.length + gameweeks.length + matches.length + players.length);
    for (const p of players) {
      expect(urls.filter((u) => u === `${SITE}/players/${p.code}/`), `player ${p.id}`).toHaveLength(1);
    }
  });

  it("leaves out a player who can't be picked and hasn't played, as his page asks to be", async () => {
    const { snapshot } = await buildFixtureSnapshot(NOW);
    const [gone, played, ...rest] = snapshot.bootstrap.elements;
    const elements = [{ ...gone, status: "u", minutes: 0 }, { ...played, status: "u", minutes: 1 }, ...rest];
    const urls = buildSitemap({ ...snapshot, bootstrap: { ...snapshot.bootstrap, elements } }).map((e) => e.url);
    expect(urls).not.toContain(`${SITE}/players/${gone.code}/`);
    expect(urls).toContain(`${SITE}/players/${played.code}/`);
  });

  it("dates each kind of page from what it shows, not from the build", async () => {
    const { snapshot } = await buildFixtureSnapshot(NOW);
    const date = datesOf(snapshot);
    const first = snapshot.fixtures.find((f) => f.id === 1)!;
    expect(first).toMatchObject({ event: 1, kickoff_time: "2026-08-21T19:00:00Z", finished: true });

    // Three hours after the day's last kickoff, and the end of the day after the gameweek's last match.
    expect(date("/matches/2026-27/1/")).toBe("2026-08-21T22:00:00.000Z");
    expect(date("/gameweeks/2026-27/1/")).toBe("2026-08-25T23:00:00.000Z");
    const lastMatchOf = (team: number) =>
      snapshot.fixtures
        .filter((f) => f.finished && (f.team_h === team || f.team_a === team))
        .map((f) => date(`/matches/2026-27/${f.id}/`)!)
        .sort()
        .at(-1);
    for (const club of buildClubs(snapshot.bootstrap.teams)) expect(date(club.path), club.name).toBe(lastMatchOf(club.id));
    for (const path of [PATHS.home, PATHS.live, PATHS.briefing, PATHS.fixtures, PATHS.players, PATHS.prices]) {
      expect(date(path), path).toBe(NOW.toISOString());
    }
    const newest = snapshot.fixtures.filter((f) => f.finished).map((f) => date(`/matches/2026-27/${f.id}/`)!).sort().at(-1);
    expect(date(PATHS.teams)).toBe(newest);
  });

  it("gives the same dates to a later build of the same data, except on pages that show the build's own data", async () => {
    const { snapshot } = await buildFixtureSnapshot(NOW);
    const before = buildSitemap({ ...snapshot, generatedAt: "2027-02-01T12:00:00.000Z" });
    const after = buildSitemap({ ...snapshot, generatedAt: "2027-02-01T18:00:00.000Z" });
    const moved = after.filter((e, i) => e.lastModified !== before[i].lastModified).map((e) => new URL(e.url).pathname);
    const dated: string[] = [PATHS.teams, PATHS.gameweeks, PATHS.points, PATHS.recaps, PATHS.creators, PATHS.creatorTeams, PATHS.topManagers, PATHS.watchlist];
    const everyBuild = Object.values<string>(PATHS).filter((p) => !dated.includes(p) && !(p in EVERGREEN_PAGE_DATES));
    expect(moved.sort()).toEqual(everyBuild.sort());
  });

  it("dates a player from the club's latest match or newer news about the player", async () => {
    const { snapshot } = await buildFixtureSnapshot(NOW);
    const [player] = snapshot.bootstrap.elements;
    const withNews = (news_added: string | null) =>
      datesOf({ ...snapshot, bootstrap: { ...snapshot.bootstrap, elements: [{ ...player, news_added }] } })(`/players/${player.code}/`);
    const club = datesOf(snapshot)(buildClubs(snapshot.bootstrap.teams).find((c) => c.id === player.team)!.path);
    expect(withNews(null)).toBe(club);
    expect(withNews("2026-07-01T09:00:00Z")).toBe(club);
    expect(withNews("not a date")).toBe(club);
    expect(withNews("2026-11-20T19:00:05.753960Z")).toBe("2026-11-20T19:00:05.753Z");
    expect(withNews("2026-11-22T09:00:00Z")).toBe(NOW.toISOString()); // never in the future
  });

  it("moves a match and its gameweek only forwards, from kickoff until they are final", async () => {
    const { snapshot } = await buildFixtureSnapshot(NOW);
    const at = (generatedAt: string, played: boolean, isSettled: boolean) => {
      const fixtures = snapshot.fixtures.filter((f) => f.event === 1 || f.event === 2);
      const last = fixtures.filter((f) => f.event === 1).map((f) => f.kickoff_time!).sort().at(-1);
      expect(last).toBe("2026-08-24T19:00:00Z");
      const date = datesOf({
        generatedAt,
        bootstrap: {
          ...snapshot.bootstrap,
          events: snapshot.bootstrap.events.map((e) => (e.id === 1 ? { ...e, finished: isSettled, data_checked: isSettled } : e)),
        },
        fixtures: fixtures.map((f) =>
          f.event === 2
            ? { ...f, started: false, finished: false, finished_provisional: false }
            : f.kickoff_time === last
              ? { ...f, started: true, finished: played, finished_provisional: played }
              : f,
        ),
      });
      const match = fixtures.find((f) => f.kickoff_time === last)!;
      return [date(`/matches/2026-27/${match.id}/`), date("/gameweeks/2026-27/1/")];
    };
    const final = "2026-08-24T22:00:00.000Z";
    expect(at("2026-08-24T20:00:00.000Z", false, false)).toEqual(["2026-08-24T20:00:00.000Z", "2026-08-24T20:00:00.000Z"]);
    expect(at("2026-08-24T21:10:00.000Z", true, false)).toEqual(["2026-08-24T21:10:00.000Z", "2026-08-24T21:10:00.000Z"]);
    expect(at("2026-08-25T09:00:00.000Z", true, false)).toEqual([final, final]);
    expect(at("2026-08-25T14:00:00.000Z", true, true)).toEqual([final, "2026-08-25T14:00:00.000Z"]);
    expect(at("2026-08-29T09:00:00.000Z", true, true)).toEqual([final, "2026-08-25T23:00:00.000Z"]);
  });

  it("leaves out dates it can't know before the season's first match", async () => {
    const { snapshot } = await buildFixtureSnapshot(NOW);
    const date = datesOf({
      generatedAt: "2026-08-01T12:00:00.000Z",
      bootstrap: {
        ...snapshot.bootstrap,
        events: snapshot.bootstrap.events.map((e) => ({ ...e, finished: false, data_checked: false, is_current: false, is_previous: false })),
        elements: snapshot.bootstrap.elements.map((e) => ({ ...e, news_added: null })),
      },
      fixtures: snapshot.fixtures.map((f) => ({ ...f, started: false, finished: false, finished_provisional: false })),
    });
    expect(date(`/players/${snapshot.bootstrap.elements[0].code}/`)).toBeUndefined();
    expect(date("/teams/arsenal/")).toBeUndefined();
    expect(date(PATHS.teams)).toBeUndefined();
    expect(date(PATHS.home)).toBe("2026-08-01T12:00:00.000Z");
  });

  it("dates evergreen pages by hand, with real days that have passed", async () => {
    const { snapshot } = await buildFixtureSnapshot(NOW);
    const date = datesOf({ ...snapshot, generatedAt: "2027-02-01T12:00:00.000Z" });
    for (const [path, day] of Object.entries(EVERGREEN_PAGE_DATES)) {
      expect(day, path).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(Date.parse(day), path).toBeLessThanOrEqual(Date.now());
      expect(Object.values<string>(PATHS)).toContain(path);
      expect(date(path)).toBe(day);
    }
  });

  it("dates creator and elite pages from their files, never later than the build", async () => {
    const { snapshot } = await buildFixtureSnapshot(NOW);
    const build = (calls: string, teams: string) => {
      const entries = buildSitemap(snapshot, [], [{ updatedAt: calls, calls: [{ creatorId: "fpl-harry" }] }], teams, ["fpl-harry"], new Date("2026-11-21T13:00:00Z"));
      return (path: string) => entries.find((e) => e.url === `${SITE}${path}`)?.lastModified;
    };
    const normal = build("2026-11-20T10:00:00Z", "2026-11-21T12:30:00Z"); // teams are fetched after the snapshot
    expect(normal(PATHS.creators)).toBe("2026-11-20T10:00:00Z");
    expect(normal("/creators/fpl-harry/")).toBe("2026-11-20T10:00:00Z");
    expect(normal(PATHS.creatorTeams)).toBe("2026-11-21T12:30:00Z");
    expect(normal("/creators/teams/fpl-harry/")).toBe("2026-11-21T12:30:00Z");
    // Calls older than the last gameweek to settle: the page changed when it graded them.
    expect(build("2026-08-20T10:00:00Z", "2026-08-20T10:00:00Z")(PATHS.creators)).toBe(datesOf(snapshot)("/gameweeks/2026-27/2/"));
    expect(build("2027-01-01T00:00:00Z", "2027-01-01T00:00:00Z")(PATHS.creators)).toBe("2026-11-21T13:00:00.000Z");
  });

  it("uses unique absolute URLs on the site that end in a slash", async () => {
    const { snapshot } = await buildFixtureSnapshot(NOW);
    const urls = buildSitemap(snapshot).map((e) => e.url);

    expect(new Set(urls).size).toBe(urls.length);
    for (const url of urls) {
      const parsed = new URL(url);
      expect(parsed.origin, url).toBe(SITE);
      expect(url, url).toMatch(/\/$/);
      expect(parsed.search + parsed.hash, url).toBe("");
    }
  });

  it("dates every entry no later than the snapshot", async () => {
    const { snapshot } = await buildFixtureSnapshot(NOW);
    for (const entry of buildSitemap(snapshot)) {
      expect(String(entry.lastModified), entry.url).toMatch(/^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}:\d{2}(\.\d+)?Z)?$/);
      expect(Date.parse(String(entry.lastModified))).toBeLessThanOrEqual(NOW.getTime());
      expect(entry.priority).toBeGreaterThan(0);
      expect(entry.priority).toBeLessThanOrEqual(1);
    }
  });
});

describe("robots", () => {
  it("allows everything and points at the sitemap", () => {
    const robots = buildRobots();
    expect(SITEMAP_URL).toBe(`${SITE}/sitemap.xml`);
    expect(robots.sitemap).toBe(SITEMAP_URL);
    expect(robots.host).toBe(SITE);
    expect(robots.rules).toEqual({ userAgent: "*", allow: "/" });
  });
});
