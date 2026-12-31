import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { creatorCallsContentDir, CreatorCallsContentError, loadCreatorCalls } from "../src/lib/creator-calls";
import { buildCreatorsPage, levelTop, signed } from "../src/lib/creator-pages";
import { MANAGERS } from "../src/lib/creators/managers";
import { CREATORS } from "../src/lib/creators/sources";
import { creatorsMetadata } from "../src/lib/metadata";
import { buildNav, sectionOf } from "../src/lib/nav";
import { buildSitemap } from "../src/lib/sitemap";
import { buildFixtureSnapshot } from "./fixture-client";

const FIXTURES = path.join(__dirname, "fixtures", "creator-calls");
const NOW = new Date("2026-09-05T12:00:00Z");

describe("loading creator calls", () => {
  it("reads the sample files newest first", () => {
    const files = loadCreatorCalls(FIXTURES);
    expect(files.map((f) => f.gameweek)).toEqual([4, 3, 2]);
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
    // Ties are in name order. Each player carries their club and position, for the shirt beside the name.
    expect(latest!.bought).toEqual([
      { name: "Lewis-Skelly", path: "/players/499169/", club: "ARS", pos: "mid", count: 2, percent: 50 },
      { name: "Saka", path: "/players/223340/", club: "ARS", pos: "mid", count: 2, percent: 50 },
    ]);
    expect(latest!.sold.map((p) => `${p.name} ${p.count}`)).toEqual(["J.Timber 2", "Mount 2"]);
    // Captains are a share of the creators who named one (3), not of all 4.
    expect(latest!.captains).toEqual([
      { name: "Saka", path: "/players/223340/", club: "ARS", pos: "mid", count: 2, percent: 67 },
      { name: "Gabriel", path: "/players/226597/", club: "ARS", pos: "def", count: 1, percent: 33 },
    ]);
    expect(latest!.calls[1].chip).toBe("Wildcard");
    expect(latest!.calls[3]).toMatchObject({ captain: null, chip: null });
    expect(latest!.missing).toContain("Zophar");
    expect(latest!.missing).not.toContain("Pras");
    expect(JSON.stringify(latest)).not.toContain("never shown on the site");

    expect(earlier.map((e) => e.gameweek)).toEqual([3, 2]);
    expect(earlier.slice(0, 1)).toEqual([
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

  it("names every captain level at the top of an earlier gameweek", async () => {
    const { snapshot } = await buildFixtureSnapshot(NOW);
    const [newest, older] = loadCreatorCalls(FIXTURES);
    const [a, b] = older.calls;
    const split = { ...older, calls: [{ ...a, captain: { id: 12, name: "Saka" } }, { ...b, captain: { id: 4, name: "Gabriel" } }] };
    expect(buildCreatorsPage(snapshot, [newest, split]).earlier[0].topCaptain).toBe("Gabriel, Saka (1 each of 2)");
    const { latest } = buildCreatorsPage(snapshot, [split]);
    expect(levelTop(latest!.captains).map((c) => c.name)).toEqual(["Gabriel", "Saka"]);
    expect(levelTop([])).toEqual([]);
  });

  it("no longer waits for a creator we stopped listening to, and keeps their published calls and team", async () => {
    const retired = CREATORS.filter((c) => c.retired);
    expect(retired.map((c) => c.id)).toEqual(["joe-lepper"]);
    const { snapshot } = await buildFixtureSnapshot(NOW);
    const [file] = loadCreatorCalls(FIXTURES);
    const { latest } = buildCreatorsPage(snapshot, [{ ...file, calls: [{ ...file.calls[0], creatorId: "joe-lepper" }] }]);
    expect(latest!.calls[0].creator).toBe("Joe Lepper");
    expect(buildCreatorsPage(snapshot, [file]).latest!.missing).not.toContain("Joe Lepper");
    expect(MANAGERS.some((m) => m.name === "Joe Lepper")).toBe(true);
  });

  it("is empty with no files", async () => {
    const { snapshot } = await buildFixtureSnapshot(NOW);
    expect(buildCreatorsPage(snapshot, [])).toEqual({ latest: null, earlier: [], graded: null, records: [] });
  });

  it("grades the newest settled gameweek and keeps each creator's record", async () => {
    // GW1 and GW2 are settled in the fixture snapshot. GW2 points: Raya 6, Gabriel 8, Saka 11, Lewis-Skelly 3, J.Timber 0, Mount 0.
    const { snapshot } = await buildFixtureSnapshot(NOW);
    const { graded, records } = buildCreatorsPage(snapshot, loadCreatorCalls(FIXTURES));

    expect(graded).toMatchObject({ gameweek: 2, consensusCaptain: { name: "Gabriel", points: 8 } });
    const row = (creator: string) => graded!.calls.find((c) => c.creator === creator)!;
    expect(row("FPL General")).toMatchObject({ captainDelta: { text: "0", sign: 0 }, transferGain: { text: "+8" } });
    expect(row("FPL Harry")).toMatchObject({ captain: { name: "Saka", points: 11 }, captainDelta: { text: "+3", sign: 1 } });
    expect(row("Pras")).toMatchObject({ transferGain: null, transferNote: "no transfers" });
    expect(row("Zophar")).toMatchObject({ captainDelta: { text: "−2", sign: -1 }, transferNote: "chip week" });
    expect(row("FPL Focal")).toMatchObject({ status: "provisional", captain: null, captainDelta: null });

    // Final teams only: FPL Focal's early thoughts aren't in the records.
    expect(records.map((r) => r.creator)).toEqual(["FPL General", "FPL Harry", "Pras", "Zophar"]);
    expect(records[1]).toMatchObject({
      gameweeks: 1,
      captainAverage: { text: "11", n: 1 },
      captainDelta: { text: "+3", split: "1–0–0" },
      transfers: { 1: { text: "+11", n: 1 }, 3: null, 6: null },
    });
    expect(records[3].transfers[1]).toBeNull();
  });

  it("grades nothing from another season's calls", async () => {
    const { snapshot } = await buildFixtureSnapshot(NOW);
    const files = loadCreatorCalls(FIXTURES).map((f) => ({ ...f, season: "2025-26" }));
    expect(buildCreatorsPage(snapshot, files)).toMatchObject({ graded: null, records: [] });
  });
});

describe("signed numbers", () => {
  it("uses a real minus sign and at most one decimal", () => {
    expect([4, -2.54, 0, 0.04, -0.04, 1.25].map(signed)).toEqual(["+4", "−2.5", "0", "0", "0", "+1.3"]);
  });
});

describe("the Creator calls page in the menu, sitemap and metadata", () => {
  it("is in the menu only once calls are captured", () => {
    const base = { season: "2026-27", latest: 11, teamOfTheWeek: 10, recaps: true, teams: false };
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
