import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { writeOldAddresses } from "../scripts/old-addresses";
import { loadCreatorCalls } from "../src/lib/creator-calls";
import { buildCreatorPage, buildCreatorsPage, creatorPageIds } from "../src/lib/creator-pages";
import { parseSnapshot, snapshotSchema, withoutLastSeasonsTotals, type Snapshot } from "../src/lib/fpl";
import { buildHomePage } from "../src/lib/home";
import { buildTeamsPage } from "../src/lib/manager-pages";
import { loadManagerTeams } from "../src/lib/manager-teams";
import { goneHtml, isMoved, movedHtml, oldAddresses, siteStyles, type OldAddress } from "../src/lib/old-addresses";
import { nextProjections } from "../src/lib/projection-pages";
import { loadRecaps } from "../src/lib/recaps";
import { buildRecapEntities } from "../src/lib/recap-pages";
import { archiveReminder, buildSeasonArchive, fillPlayerCodes, loadSeasonArchives, seasonArchiveSchema, seasonArchiveText, type SeasonArchive } from "../src/lib/seasons";
import { playerPath } from "../src/lib/site";
import { buildSitemap } from "../src/lib/sitemap";
import { FIRST_PROJECTED_GAMEWEEK, PROJECTIONS_SEASON, whyNoProjections } from "../src/lib/stats/projections";
import { buildGameweekSummaries, matchPageIds, startedGameweeks } from "../src/lib/stats/matches";
import { decodeToolsData, isOtherSeason } from "../src/lib/stats/tools";
import { buildToolsData } from "../src/lib/stats/tools-data";
import { buildClubs, buildLeagueTable } from "../src/lib/stats/teams";
import { buildFixtureSnapshot } from "./fixture-client";
import { nextSeason, seasonOver } from "./new-season";

const FIXTURES = join(__dirname, "fixtures");
const NOW = new Date("2026-11-21T12:00:00Z");

let snapshot: Snapshot;
let archive: SeasonArchive;
let august: ReturnType<typeof nextSeason>;
const recaps = loadRecaps(join(FIXTURES, "recaps"));
const calls = loadCreatorCalls(join(FIXTURES, "creator-calls"));

beforeAll(async () => {
  ({ snapshot } = await buildFixtureSnapshot(NOW));
  archive = buildSeasonArchive(snapshot);
  august = nextSeason(snapshot);
});

const byPath = (addresses: OldAddress[]) => new Map(addresses.map((a) => [a.path, a]));

describe("the season's file", () => {
  it("round-trips, and only grows", () => {
    expect(seasonArchiveSchema.parse(JSON.parse(seasonArchiveText(archive)))).toEqual(archive);
    const fewer = { ...snapshot, bootstrap: { ...snapshot.bootstrap, elements: snapshot.bootstrap.elements.slice(1) } };
    expect(buildSeasonArchive(fewer, archive).players).toEqual(archive.players);
    expect(() => buildSeasonArchive(august.snapshot, archive)).toThrow(/2026-27/);
  });

  it("is committed for 2026/27, with a code for every recorded player and all 380 matches", () => {
    const [file] = loadSeasonArchives().filter((a) => a.season === "2026-27");
    expect(file.matches).toHaveLength(380);
    expect(file.clubs).toHaveLength(20);
    const codes = new Map(file.players.map(([id, code]) => [id, code]));
    for (const e of snapshot.bootstrap.elements) expect(codes.get(e.id), e.web_name).toBe(e.code);
    // Codes are never low enough to be mistaken for one of the old ids.
    expect(Math.min(...codes.values())).toBeGreaterThan(Math.max(...codes.keys()));
  });

  it("gives a snapshot from before codes were kept its codes, in its own season only", () => {
    const bare = (s: Snapshot) => ({ ...s, bootstrap: { ...s.bootstrap, elements: s.bootstrap.elements.map((e) => ({ ...e, code: 0 })) } });
    expect(fillPlayerCodes(bare(snapshot), [archive])).toEqual(snapshot);
    expect(fillPlayerCodes(bare(august.snapshot), [archive]).bootstrap.elements.every((e) => e.code === 0)).toBe(true);
  });

  it("asks to be brought up to date at the end of the season, and not before", () => {
    expect(archiveReminder(snapshot, [])).toBeNull();
    const over = { ...snapshot, bootstrap: { ...snapshot.bootstrap, events: snapshot.bootstrap.events.map((e) => ({ ...e, id: e.id + 32, finished: true, deadline_time: e.deadline_time })) } };
    over.bootstrap.events.push({ ...snapshot.bootstrap.events[0] });
    expect(archiveReminder(over, [])).toMatch(/doesn't exist/);
    expect(archiveReminder(over, [archive])).toBeNull();
    expect(archiveReminder(over, [{ ...archive, players: archive.players.slice(2) }])).toMatch(/missing 2 players and 0 results/);
  });
});

describe("old addresses, this season", () => {
  it("lead to the player, match or gameweek they always meant", () => {
    const old = byPath(oldAddresses({ snapshot, archives: [archive] }));
    const raya = snapshot.bootstrap.elements.find((e) => e.id === 1)!;
    expect(old.get("/players/1/")).toEqual({ path: "/players/1/", to: `/players/${raya.code}/`, name: raya.web_name });
    expect(old.get("/matches/1/")).toMatchObject({ to: "/matches/2026-27/1/" });
    expect(old.get("/gameweeks/2/")).toMatchObject({ to: "/gameweeks/2026-27/2/" });
    expect([...old.values()].every(isMoved)).toBe(true);
    // Only what had a page: nothing for a match or gameweek that hasn't started.
    expect([...old.keys()].filter((p) => p.startsWith("/matches/"))).toHaveLength(matchPageIds(snapshot).length);
    expect([...old.keys()].filter((p) => p.startsWith("/gameweeks/"))).toHaveLength(startedGameweeks(snapshot.bootstrap.events, snapshot.fixtures).length);
  });
});

describe("old addresses, next August", () => {
  const plan = () => byPath(oldAddresses({ snapshot: august.snapshot, archives: [archive], recaps }));

  it("find a returning player under his new id, and never the player who has his old one", () => {
    const old = plan();
    let moved = 0;
    for (const e of snapshot.bootstrap.elements) {
      expect(old.get(`/players/${e.id}/`), e.web_name).toMatchObject({ to: playerPath(e) });
      const now = august.snapshot.bootstrap.elements.find((p) => p.code === e.code);
      if (now && now.id !== e.id) moved++;
      // Whoever has left gets a page that says so, at the address the old one leads to.
      if (!now) expect(old.get(playerPath(e))).toMatchObject({ title: expect.stringContaining(e.second_name) });
      else expect(old.has(playerPath(e))).toBe(false);
    }
    expect(moved).toBeGreaterThan(300);
    expect(august.left.length).toBeGreaterThan(0);
  });

  it("say what a match or gameweek was, with its recap", () => {
    const old = plan();
    expect(old.get("/matches/1/")).toMatchObject({ to: "/matches/2026-27/1/" });
    const match = old.get("/matches/2026-27/1/");
    expect(match).toMatchObject({ title: "Arsenal 3–0 Coventry City", text: expect.stringContaining("Gameweek 1 of 2026/27") });
    expect(old.get("/gameweeks/2026-27/4/")).toMatchObject({ links: [{ href: "/recap/2026-27/gw4/" }, { href: "/gameweeks/" }] });
    // Not played when the file was written: its gameweek may have changed, so it isn't claimed.
    const matches = archive.matches.map((m): typeof m => (m[0] === 1 ? [m[0], m[1], m[2], m[3], null, null] : m));
    const unplayed = byPath(oldAddresses({ snapshot: august.snapshot, archives: [{ ...archive, matches }], recaps })).get("/matches/2026-27/1/");
    expect(unplayed).toMatchObject({ title: "Arsenal v Coventry City", text: expect.stringMatching(/^This match was in 2026\/27\./) });
  });

  it("say that a relegated club isn't in the league, and leave the others alone", () => {
    const old = plan();
    const clubs = buildClubs(snapshot.bootstrap.teams);
    for (const club of clubs) expect(old.has(club.path), club.name).toBe(august.relegated.includes(club.code));
  });

  it("still work the season after, when the ids have changed twice", () => {
    const later = nextSeason(august.snapshot);
    const old = byPath(oldAddresses({ snapshot: later.snapshot, archives: [buildSeasonArchive(august.snapshot), archive] }));
    for (const e of snapshot.bootstrap.elements) expect(old.get(`/players/${e.id}/`)).toMatchObject({ to: playerPath(e) });
    const [id] = later.snapshot.fixtures.map((f) => f.id);
    expect(old.has(`/matches/2028-29/${id}/`)).toBe(false);
    expect(old.has(`/matches/2027-28/${id}/`)).toBe(true);
  });
});

describe("the files for old addresses", () => {
  it("redirect at once, with a canonical link, and keep the #section", () => {
    const page = movedHtml({ path: "/players/1/", to: "/players/154561/", name: "O'Riley & <Co>" });
    expect(page).toContain('<link rel="canonical" href="https://fantasyplstats.com/players/154561/">');
    expect(page).toContain('<meta http-equiv="refresh" content="0; url=/players/154561/">');
    expect(page).toContain('location.replace("/players/154561/"+location.search+location.hash)');
    expect(page).toContain("O'Riley &amp; &lt;Co&gt;");
    expect(page.length).toBeLessThan(900);
  });

  it("use the site's own stylesheets, one h1 and noindex when the page is gone", () => {
    const styles = siteStyles('<html lang="en" class="geist"><head><link rel="stylesheet" href="/_next/static/a.css" data-precedence="next"/>');
    expect(styles).toEqual({ className: "geist", stylesheets: ["/_next/static/a.css"] });
    const page = goneHtml({ path: "/x/", crumb: "c", title: "A v B", text: "t", links: [{ label: "l", href: "/" }] }, styles);
    expect(page).toContain('<link rel="stylesheet" href="/_next/static/a.css">');
    expect(page).toContain('<meta name="robots" content="noindex">');
    expect(page.match(/<h1/g)).toHaveLength(1);
  });

  it("are never written over a page, nor to lead nowhere", () => {
    const dir = mkdtempSync(join(tmpdir(), "old-"));
    const page = (path: string) => {
      mkdirSync(join(dir, path), { recursive: true });
      writeFileSync(join(dir, path, "index.html"), "real");
    };
    writeFileSync(join(dir, "404.html"), '<html class="g">');
    page("players/100");
    page("players/5");
    const gone = { path: "/players/300/", crumb: "", title: "", text: "", links: [] };
    const result = writeOldAddresses(dir, [
      { path: "/players/1/", to: "/players/100/", name: "" },
      { path: "/players/5/", to: "/players/100/", name: "" },
      { path: "/players/6/", to: "/players/200/", name: "" },
      { path: "/players/7/", to: "/players/300/", name: "" },
      gone,
    ]);
    expect(result).toMatchObject({ moved: 2, gone: 1, taken: ["/players/5/"], dead: ["/players/6/"] });
    expect(readFileSync(join(dir, "players/5/index.html"), "utf8")).toBe("real");
    expect(existsSync(join(dir, "players/6"))).toBe(false);
  });
});

describe("the site next August", () => {
  it("reads the new game as a valid snapshot with nobody's points", () => {
    expect(() => parseSnapshot(JSON.parse(JSON.stringify(august.snapshot)))).not.toThrow();
    const { bootstrap, fixtures } = august.snapshot;
    // FPL's list still has last season's totals, which would read as "this season".
    expect(bootstrap.elements.some((e) => e.total_points > 0)).toBe(true);
    const cleared = withoutLastSeasonsTotals(bootstrap, fixtures);
    expect(cleared.elements.every((e) => e.total_points === 0 && e.minutes === 0 && Number(e.expected_goals) === 0)).toBe(true);
    expect(cleared.elements.map((e) => [e.id, e.now_cost, e.selected_by_percent])).toEqual(bootstrap.elements.map((e) => [e.id, e.now_cost, e.selected_by_percent]));
    // From the first kick-off on, they are this season's.
    expect(withoutLastSeasonsTotals(bootstrap, fixtures.map((f, i) => ({ ...f, started: i === 0 })))).toBe(bootstrap);
  });

  it("builds every kind of page's data before a match has been played", () => {
    const next = august.snapshot;
    const home = buildHomePage(next, recaps);
    expect(home.gameweek).toBeNull();
    expect(home.latest).toMatchObject({ lastSeason: true, seasonLabel: "2026/27" });
    expect(buildHomePage(snapshot, recaps).latest).toMatchObject({ lastSeason: false });
    expect(buildGameweekSummaries(next)).toEqual([]);
    expect(buildLeagueTable(next).results).toBe(0);
    const urls = buildSitemap(next, recaps, calls).map((e) => new URL(e.url).pathname);
    expect(urls).toContain("/recap/2026-27/gw4/");
    expect(urls.filter((u) => /^\/(matches|gameweeks)\/./.test(u))).toEqual([]);
    expect(urls.filter((u) => /^\/players\/\d+\/$/.test(u))).toHaveLength(next.bootstrap.elements.length);
  });

  it("names last season's players in recaps and creator calls without linking to strangers", () => {
    const next = august.snapshot;
    expect(buildRecapEntities(next, recaps[0])).toEqual({ players: {}, clubs: {} });
    const page = buildCreatorsPage(next, calls);
    expect(page.latest).toMatchObject({ lastSeason: true });
    expect(page.records).toEqual([]);
    const players = [...page.latest!.bought, ...page.latest!.sold, ...page.latest!.captains];
    expect(players.length).toBeGreaterThan(0);
    for (const p of players) expect(p.path, p.name).toBeNull();
    for (const id of creatorPageIds(calls)) {
      for (const week of buildCreatorPage(next, calls, [], id)!.weeks) {
        for (const p of [...week.call.in, ...week.call.out]) expect(p.path, p.name).toBeNull();
      }
    }
  });

  it("shows no manager's team from last season's file", () => {
    expect(buildTeamsPage(august.snapshot, loadManagerTeams(join(FIXTURES, "managers.json")))).toBeNull();
  });

  it("waits with expected points: for the constants' check, then for enough matches", () => {
    expect(whyNoProjections(august.snapshot)).toBe("constants");
    expect(nextProjections(august.snapshot)).toBeNull();
    const at = (gameweek: number | null) => ({
      bootstrap: { ...snapshot.bootstrap, events: snapshot.bootstrap.events.map((e) => ({ ...e, is_next: e.id === gameweek })) },
    });
    expect(whyNoProjections(at(FIRST_PROJECTED_GAMEWEEK - 1))).toBe("early");
    expect(whyNoProjections(at(FIRST_PROJECTED_GAMEWEEK))).toBeNull();
    expect(whyNoProjections(at(null))).toBe("over");
    expect(PROJECTIONS_SEASON).toBe("2026-27"); // Changing it means the constants were checked: see docs/new-season.md.
  });

  it("gives the tools data the new season, so last season's squads and links aren't loaded", () => {
    const tools = decodeToolsData(JSON.parse(JSON.stringify(buildToolsData(august.snapshot))));
    expect(tools.season).toBe("2027-28");
    expect(tools.gameweeks[0]).toBe(1);
    expect(tools.players.every((p) => p.code! > 0)).toBe(true);
    for (const link of ["?squad=1.2&s=2026-27", "?squad=1.2", "?add=5", "?ids=1.2"]) expect(isOtherSeason(link, tools.season), link).toBe(true);
    for (const link of ["", "?squad=1.2&s=2027-28", "?utm_source=x"]) expect(isOtherSeason(link, tools.season), link).toBe(false);
  });
});

describe("the site between seasons", () => {
  it("keeps the finished season's pages and says there is nothing next", () => {
    const over = seasonOver(snapshot);
    expect(() => snapshotSchema.parse(JSON.parse(JSON.stringify(over)))).not.toThrow();
    expect(whyNoProjections(over)).toBe("over");
    expect(buildHomePage(over, recaps).gameweek).not.toBeNull();
    expect(matchPageIds(over)).toHaveLength(over.fixtures.length);
    const old = oldAddresses({ snapshot: over, archives: [archive] });
    expect(old.every(isMoved)).toBe(true);
    expect(decodeToolsData(JSON.parse(JSON.stringify(buildToolsData(over)))).gameweeks).toEqual([]);
  });
});
