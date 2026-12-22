import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { creatorCallsContentDir, CreatorCallsContentError, loadCreatorCalls } from "../src/lib/creator-calls";
import { buildCreatorsPage } from "../src/lib/creator-pages";
import { creatorsMetadata } from "../src/lib/metadata";
import { buildNav, sectionOf } from "../src/lib/nav";
import { buildSitemap } from "../src/lib/sitemap";
import { buildFixtureSnapshot } from "./fixture-client";

const FIXTURES = path.join(__dirname, "fixtures", "creator-calls");
const NOW = new Date("2026-09-05T12:00:00Z");

describe("loading creator calls", () => {
  it("reads the sample files newest first", () => {
    const files = loadCreatorCalls(FIXTURES);
    expect(files.map((f) => f.gameweek)).toEqual([4, 3]);
  });

  it("has none when the folder is missing, and reads the published folder", () => {
    expect(loadCreatorCalls(path.join(FIXTURES, "nope"))).toEqual([]);
    expect(() => loadCreatorCalls(creatorCallsContentDir({}, path.join(__dirname, "..")))).not.toThrow();
  });

  it("uses $CREATOR_CALLS_CONTENT_DIR when set", () => {
    expect(creatorCallsContentDir({ CREATOR_CALLS_CONTENT_DIR: "x/y" }, "/repo")).toBe("/repo/x/y");
    expect(creatorCallsContentDir({}, "/repo")).toBe("/repo/content/creator-calls");
  });

  it("rejects misplaced, invalid and mislabelled files, naming each", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "calls-"));
    mkdirSync(path.join(dir, "2026-27"));
    const good = loadCreatorCalls(FIXTURES)[0];
    writeFileSync(path.join(dir, "stray.json"), "{}");
    writeFileSync(path.join(dir, "2026-27", "gw05.json"), JSON.stringify(good));
    writeFileSync(path.join(dir, "2026-27", "gw06.json"), "{ not json");
    writeFileSync(path.join(dir, "2026-27", "gw07.json"), JSON.stringify({ ...good, calls: "none" }));
    writeFileSync(path.join(dir, "2026-27", "notes.md"), "ignored");
    let message = "";
    try {
      loadCreatorCalls(dir);
    } catch (error) {
      expect(error).toBeInstanceOf(CreatorCallsContentError);
      message = (error as Error).message;
    }
    expect(message).toContain("stray.json: expected <season>/gw<NN>.json");
    expect(message).toContain("gw05.json: it holds gameweek 4, not 5");
    expect(message).toContain("gw06.json: not valid JSON");
    expect(message).toContain("gw07.json: does not match the schema");
    expect(message).not.toContain("notes.md");
  });
});

describe("the Creator calls page", () => {
  it("shows the newest gameweek's calls, final teams first, with the consensus", async () => {
    const { snapshot } = await buildFixtureSnapshot(NOW);
    const { latest, earlier } = buildCreatorsPage(snapshot, loadCreatorCalls(FIXTURES));

    expect(latest).toMatchObject({ gameweek: 4, seasonLabel: "2026/27", finalCount: 3, provisionalCount: 1 });
    expect(latest!.deadline.passed).toBe(false);
    expect(latest!.calls.map((c) => [c.creator, c.status])).toEqual([
      ["FPL General", "final"],
      ["FPL Harry", "final"],
      ["Pras", "final"],
      ["FPL Focal", "provisional"],
    ]);
    // Ties are in name order.
    expect(latest!.bought).toEqual([
      { name: "Lewis-Skelly", path: "/players/7/", count: 2, percent: 50 },
      { name: "Saka", path: "/players/12/", count: 2, percent: 50 },
    ]);
    expect(latest!.sold.map((p) => `${p.name} ${p.count}`)).toEqual(["J.Timber 2", "Mount 2"]);
    // Captains are a share of the creators who named one (3), not of all 4.
    expect(latest!.captains).toEqual([
      { name: "Saka", path: "/players/12/", count: 2, percent: 67 },
      { name: "Gabriel", path: "/players/4/", count: 1, percent: 33 },
    ]);
    expect(latest!.calls[1].chip).toBe("Wildcard");
    expect(latest!.calls[3]).toMatchObject({ captain: null, chip: null });
    expect(latest!.missing).toContain("Zophar");
    expect(latest!.missing).not.toContain("Pras");
    expect(JSON.stringify(latest)).not.toContain("never shown on the site");

    expect(earlier).toEqual([
      {
        season: "2026-27",
        seasonLabel: "2026/27",
        gameweek: 3,
        creators: 2,
        topCaptain: "Gabriel (2 of 2)",
        topBought: "Mount (2 of 2)",
        topSold: "Lewis-Skelly (1 of 2)",
      },
    ]);
  });

  it("marks a passed deadline and doesn't link players the snapshot lacks", async () => {
    const { snapshot } = await buildFixtureSnapshot(NOW);
    const [file] = loadCreatorCalls(FIXTURES);
    const gone = { ...file, calls: [{ ...file.calls[0], captain: { id: 999999, name: "Gone" } }] };
    const { latest } = buildCreatorsPage({ ...snapshot, generatedAt: "2026-09-13T00:00:00Z" }, [gone]);
    expect(latest!.deadline.passed).toBe(true);
    expect(latest!.calls[0].captain).toEqual({ name: "Gone", path: null });
  });

  it("is empty with no files", async () => {
    const { snapshot } = await buildFixtureSnapshot(NOW);
    expect(buildCreatorsPage(snapshot, [])).toEqual({ latest: null, earlier: [] });
  });
});

describe("the Creator calls page in the menu, sitemap and metadata", () => {
  it("is in the menu only once calls are captured", () => {
    const base = { latest: 11, teamOfTheWeek: 10, recaps: true };
    expect(buildNav({ ...base, creators: true }).at(-1)).toMatchObject({ id: "creators", href: "/creators/" });
    expect(buildNav({ ...base, creators: false }).some((s) => s.id === "creators")).toBe(false);
    expect(sectionOf("/creators/")).toBe("creators");
  });

  it("is in the sitemap only once calls are captured, dated from the newest file", async () => {
    const { snapshot } = await buildFixtureSnapshot(NOW);
    const url = "https://fantasyplstats.com/creators/";
    expect(buildSitemap(snapshot).some((e) => e.url === url)).toBe(false);
    const entry = buildSitemap(snapshot, [], loadCreatorCalls(FIXTURES)).find((e) => e.url === url);
    expect(entry?.lastModified).toBe("2026-09-11T20:00:00Z");
  });

  it("is noindex until there are calls", () => {
    expect(creatorsMetadata(0).robots).toEqual({ index: false });
    expect(creatorsMetadata(2).robots).toBeUndefined();
    expect(creatorsMetadata(2).alternates?.canonical).toBe("/creators/");
  });
});
