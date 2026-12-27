import { readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { activeTab, buildNav, currentHref, currentTopLink, FOOTER_LINKS, navState, normalisePath, NOT_FOUND_SEGMENT, sectionOf, TAB_BAR, TOP_LINKS } from "../src/lib/nav";

const APP = join(__dirname, "..", "src", "app");

/** Whether a fixed path like /players/value/ has a page.tsx under src/app. */
const hasPage = (path: string) => {
  try {
    return statSync(join(APP, ...path.split("/").filter(Boolean), "page.tsx")).isFile();
  } catch {
    return false;
  }
};

describe("main navigation", () => {
  const nav = buildNav({ season: "2026-27", latest: 11, teamOfTheWeek: 10, recaps: true, creators: false, teams: false });

  it("has six sections, with every link pointing at a page that exists", () => {
    expect(nav.map((s) => s.label)).toEqual(["Fixtures", "Players", "Clubs", "Gameweeks", "Tools", "Recaps"]);
    for (const link of nav.flatMap((s) => s.links)) {
      const path = link.href.split("#")[0];
      if (path.startsWith("/gameweeks/2026-27/")) {
        expect(statSync(join(APP, "gameweeks", "[season]", "[gw]", "page.tsx")).isFile()).toBe(true);
      } else {
        expect(hasPage(path), link.href).toBe(true);
      }
      expect(path.endsWith("/"), link.href).toBe(true);
    }
  });

  it("lists the fixture pages, swings included, under Fixtures", () => {
    expect(nav.find((s) => s.id === "fixtures")!.links.map((l) => l.href)).toEqual([
      "/fixtures/",
      "/fixtures/schedule/",
      "/fixtures/swings/",
      "/fixtures/rotation/",
    ]);
    expect(sectionOf("/fixtures/swings/")).toBe("fixtures");
    expect(currentHref(nav, "/fixtures/swings")).toBe("/fixtures/swings/");
  });

  it("links the latest gameweek and the latest team of the week", () => {
    const hrefs = nav.find((s) => s.id === "gameweeks")!.links.map((l) => l.href);
    expect(hrefs).toContain("/gameweeks/2026-27/11/");
    expect(hrefs).toContain("/gameweeks/2026-27/10/#team-of-the-week");
  });

  it("lists the Captain comparison under Tools", () => {
    expect(nav.find((s) => s.id === "tools")!.links.map((l) => l.href)).toContain("/tools/captain/");
    expect(sectionOf("/tools/captain/")).toBe("tools");
  });

  it("lists Suspension watch under Players, after Injuries", () => {
    const hrefs = nav.find((s) => s.id === "players")!.links.map((l) => l.href);
    expect(hrefs.indexOf("/players/suspensions/")).toBe(hrefs.indexOf("/players/availability/") + 1);
    expect(currentHref(nav, "/players/suspensions")).toBe("/players/suspensions/");
  });

  it("leaves the gameweek links out before the season starts", () => {
    const pre = buildNav({ season: "2026-27", latest: null, teamOfTheWeek: null, recaps: true, creators: false, teams: false });
    const hrefs = pre.find((s) => s.id === "gameweeks")!.links.map((l) => l.href);
    expect(hrefs).toEqual(["/live/", "/gameweeks/", "/points/"]);
  });

  it("covers every top-level route folder in src/app", () => {
    const routes = readdirSync(APP).filter((f) => statSync(join(APP, f)).isDirectory() && !f.startsWith("_"));
    const unlisted = routes.filter((r) => !sectionOf(`/${r}/`) && !["health.json", "search.json", "feed.xml", "deadlines.ics", "shirts.svg", "projections.json", "opengraph-image", "share", "icons", ...FOOTER_LINKS.map((l) => l.href.slice(1, -1)), ...TOP_LINKS.map((l) => l.href.slice(1, -1))].includes(r));
    expect(unlisted).toEqual([]);
  });

  it("puts each page in its section", () => {
    expect(sectionOf("/")).toBeNull();
    expect(sectionOf("/fixtures/schedule")).toBe("fixtures");
    expect(sectionOf("/players/123/")).toBe("players");
    expect(sectionOf("/players/value/")).toBe("players");
    expect(sectionOf("/teams/arsenal/")).toBe("teams");
    expect(sectionOf("/matches/2026-27/45/")).toBe("gameweeks");
    expect(sectionOf("/live/")).toBe("gameweeks");
    expect(sectionOf("/points/")).toBe("gameweeks");
    expect(sectionOf("/tools/compare/")).toBe("tools");
    expect(sectionOf("/recap/2026-27/gw4/")).toBe("recap");
  });

  it("marks only exact pages as current", () => {
    expect(normalisePath("/players")).toBe("/players/");
    expect(currentHref(nav, "/players")).toBe("/players/");
    expect(currentHref(nav, "/players/123/")).toBeNull();
    // The results link comes before the team of the week when both point at the same page.
    const same = buildNav({ season: "2026-27", latest: 10, teamOfTheWeek: 10, recaps: true, creators: false, teams: false });
    expect(currentHref(same, "/gameweeks/2026-27/10/")).toBe("/gameweeks/2026-27/10/");
    expect(currentHref(nav, "/gameweeks/2026-27/10/")).toBe("/gameweeks/2026-27/10/#team-of-the-week");
  });
});

describe("the links above the sections", () => {
  it("are the overview and the Deadline briefing, each marked only on its own page", () => {
    expect(TOP_LINKS.map((l) => l.href)).toEqual(["/", "/briefing/"]);
    expect(hasPage("/briefing/")).toBe(true);
    expect(currentTopLink("/", null)).toBe("/");
    expect(currentTopLink("/briefing", "briefing")).toBe("/briefing/");
    expect(currentTopLink("/players/", "players")).toBeNull();
    expect(currentTopLink("/", NOT_FOUND_SEGMENT)).toBeNull();
    expect(activeTab("/briefing/", "briefing")).toBe("more");
  });
});

describe("section links and the not-found page", () => {
  const nav = buildNav({ season: "2026-27", latest: 11, teamOfTheWeek: 10, recaps: true, creators: false, teams: false });

  it("gives every section a main page that exists and is one of its links", () => {
    for (const section of nav) {
      expect(hasPage(section.href), section.id).toBe(true);
      expect(section.links.map((l) => l.href), section.id).toContain(section.href);
    }
    expect(nav.map((s) => s.href)).toEqual(["/fixtures/", "/players/", "/teams/", "/gameweeks/", "/tools/", "/recap/"]);
  });

  it("leaves the Recap item out until a recap is published", () => {
    const none = buildNav({ season: "2026-27", latest: 11, teamOfTheWeek: 10, recaps: false, creators: false, teams: false });
    expect(none.map((s) => s.id)).toEqual(["fixtures", "players", "teams", "gameweeks", "tools"]);
  });

  it("marks no section or page as current on the not-found page, whatever URL was asked for", () => {
    expect(navState(nav, "/players/", "players")).toEqual({ active: "players", current: "/players/" });
    expect(navState(nav, "/players/", NOT_FOUND_SEGMENT)).toEqual({ active: null, current: null });
    expect(navState(nav, "/tools/compare/", NOT_FOUND_SEGMENT)).toEqual({ active: null, current: null });
  });
});

describe("the phone's tab bar", () => {
  it("links Home, Fixtures, Players and Live to pages that exist", () => {
    expect(TAB_BAR.map((t) => t.label)).toEqual(["Home", "Fixtures", "Players", "Live"]);
    for (const tab of TAB_BAR) {
      expect(tab.href === "/" || hasPage(tab.href), tab.href).toBe(true);
    }
  });

  it("highlights the tab for the page's section, and More for the rest", () => {
    expect(activeTab("/", null)).toBe("home");
    expect(activeTab("/fixtures/schedule", "fixtures")).toBe("fixtures");
    expect(activeTab("/players/123/", "players")).toBe("players");
    expect(activeTab("/players/value/", "players")).toBe("players");
    expect(activeTab("/live", "live")).toBe("live");
    expect(activeTab("/points/", "points")).toBe("more");
    expect(activeTab("/teams/arsenal/", "teams")).toBe("more");
    expect(activeTab("/recap/2026-27/gw4/", "recap")).toBe("more");
  });

  it("highlights nothing on the not-found page", () => {
    expect(activeTab("/players/", NOT_FOUND_SEGMENT)).toBeNull();
  });
});
