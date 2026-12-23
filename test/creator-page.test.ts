import path from "node:path";
import { describe, expect, it } from "vitest";
import { loadCreatorCalls } from "../src/lib/creator-calls";
import { buildCreatorPage, buildCreatorsPage, creatorPageIds } from "../src/lib/creator-pages";
import { CREATORS } from "../src/lib/creators/sources";
import { creatorMetadata } from "../src/lib/metadata";
import { sectionOf } from "../src/lib/nav";
import { creatorPath, PATHS } from "../src/lib/site";
import { buildSitemap } from "../src/lib/sitemap";
import { buildFixtureSnapshot } from "./fixture-client";

const files = loadCreatorCalls(path.join(__dirname, "fixtures", "creator-calls"));
const NOW = new Date("2026-09-05T12:00:00Z");

describe("creator pages", () => {
  it("exist for everyone with a call, tracked creators in order, and for nobody without calls", () => {
    expect(creatorPageIds([])).toEqual([]);
    expect(creatorPageIds(files)).toEqual(["fpl-general", "fpl-harry", "pras", "zophar", "fpl-focal"]);
    expect(creatorPageIds([{ calls: [{ creatorId: "gone" }, { creatorId: "pras" }] }])).toEqual(["pras", "gone"]);
  });

  it("never clash with the Elite teams page", () => {
    for (const { id } of CREATORS) {
      expect(id).toMatch(/^[a-z0-9-]+$/);
      expect(creatorPath(id)).not.toBe(PATHS.creatorTeams);
    }
  });

  it("show every call newest first, with how the settled ones went", async () => {
    const { snapshot } = await buildFixtureSnapshot(NOW);
    const page = buildCreatorPage(snapshot, files, ["fpl-harry"], "fpl-harry")!;
    expect(page).toMatchObject({
      name: "FPL Harry",
      show: { name: "Fantasy Football Scout", feedUrl: expect.stringContaining("https://") },
      team: { path: "/creators/teams/fpl-harry/" },
      record: { gameweeks: 1, captainAverage: { text: "11" } },
    });
    expect(page.weeks.map((w) => w.gameweek)).toEqual([4, 2]);
    expect(page.weeks[0]).toMatchObject({ result: "pending", call: { status: "final", chip: "Wildcard", path: "/creators/fpl-harry/" } });
    // GW2: Saka (11) against the consensus captain, Gabriel (8); Saka in for J.Timber (0). Three gameweeks aren't settled yet.
    expect(page.weeks[1].result).toEqual({
      captain: { points: 11, delta: { text: "+3", sign: 1, n: 1 } },
      transfers: [{ horizon: 1, gain: { text: "+11", sign: 1, n: 1 } }],
      transferNote: null,
    });
    expect(JSON.stringify(page)).not.toContain("never shown on the site");
  });

  it("give the same record as the Creator calls page, and none from early thoughts", async () => {
    const { snapshot } = await buildFixtureSnapshot(NOW);
    const { records } = buildCreatorsPage(snapshot, files);
    for (const id of creatorPageIds(files)) {
      expect(buildCreatorPage(snapshot, files, [], id)!.record).toEqual(records.find((r) => r.creatorId === id) ?? null);
    }
    expect(buildCreatorPage(snapshot, files, [], "fpl-focal")!.record).toBeNull();
  });

  it("link no team without a manager page, grade no other season, and handle an unknown creator", async () => {
    const { snapshot } = await buildFixtureSnapshot(NOW);
    expect(buildCreatorPage(snapshot, files, [], "fpl-harry")!.team).toBeNull();
    expect(buildCreatorPage(snapshot, files, [], "none")).toBeNull();
    const old = files.map((f) => ({ ...f, season: "2025-26", calls: f.calls.map((c) => ({ ...c, creatorId: `x-${c.creatorId}` })) }));
    const page = buildCreatorPage(snapshot, old, [], "x-pras")!;
    expect(page).toMatchObject({ name: "x-pras", show: null, record: null });
    expect(page.weeks.every((w) => w.result === null)).toBe(true);
  });

  it("are in the sitemap, dated from the newest file with their call or its grading, and in the Creators section", async () => {
    const { snapshot } = await buildFixtureSnapshot(NOW);
    const entries = buildSitemap(snapshot, [], files);
    const dated = (id: string) => entries.find((e) => e.url === `https://fantasyplstats.com/creators/${id}/`)?.lastModified;
    expect(dated("fpl-harry")).toBe(files[0].updatedAt);
    // zophar's only file is older than Gameweek 2 settling, which graded its calls: the page changed then.
    const zophar = files.find((f) => f.calls.some((c) => c.creatorId === "zophar"))!.updatedAt;
    const gw2 = entries.find((e) => e.url.endsWith("/gameweeks/2/"))!.lastModified as string;
    expect(Date.parse(zophar)).toBeLessThan(Date.parse(gw2));
    expect(dated("zophar")).toBe(gw2);
    expect(buildSitemap(snapshot).some((e) => /\/creators\/[^/]+\/$/.test(e.url))).toBe(false);
    expect(sectionOf("/creators/fpl-harry/")).toBe("creators");
    expect(creatorMetadata({ id: "pras", name: "Pras", gameweek: 4 })).toMatchObject({
      title: "Pras: FPL transfers and captain picks, Gameweek 4",
      alternates: { canonical: "/creators/pras/" },
    });
  });
});
