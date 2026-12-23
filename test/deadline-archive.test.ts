import { mkdtempSync, readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { gunzipSync, gzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import {
  ARCHIVE_PLAYER_FIELDS,
  CAPTURE_SLOTS,
  DeadlineArchiveError,
  archiveBootstrapSchema,
  buildDeadlineArchive,
  deadlineArchivePath,
  emptyPlayerColumns,
  justPassedDeadline,
  parseDeadlineArchive,
  planDeadlineCapture,
  seasonOfEvents,
  secondsUntilNextCapture,
  serializeDeadlineArchive,
  type ArchiveBootstrap,
  type DeadlineArchive,
} from "../src/lib/fpl";
import { listDeadlineArchives, loadDeadlineArchive, loadDeadlineToolsData } from "../scripts/deadline-archive-store";
import { creatorsForArchive, managersForArchive, runDeadlineArchive, toolsDataForArchive, toolsEliteForArchive } from "../scripts/deadline-archiver";
import { buildFixtureSnapshot } from "./fixture-client";
import { deadlineToolsPath } from "../src/lib/fpl";
import { decodeToolsData } from "../src/lib/stats/tools";
import { buildToolsData } from "../src/lib/stats/tools-data";
import { transferIdeas } from "../src/lib/stats/transfer-ideas";
import { loadFixtures, loadRaw } from "./helpers";

// The recorded bootstrap: gameweek 3 in play, gameweek 4 next, deadline 2026-09-12T12:30Z.
const bootstrap = (): ArchiveBootstrap => archiveBootstrapSchema.parse(loadRaw("bootstrap-static.json"));
const DEADLINE = new Date("2026-09-12T12:30:00Z");
const before = (hours: number) => new Date(DEADLINE.getTime() - hours * 3_600_000);
const FIXTURES_DIR = path.join(__dirname, "fixtures");

/** The recorded fixtures were taken later than the bootstrap: put gameweek 4 onwards back to before kickoff. */
const upcomingFixtures = () =>
  loadFixtures().map((f) =>
    f.event !== null && f.event >= 4
      ? { ...f, started: false, finished: false, finished_provisional: false, minutes: 0, team_h_score: null, team_a_score: null, stats: [] }
      : f,
  );

const build = (overrides: Partial<Parameters<typeof buildDeadlineArchive>[0]> = {}): DeadlineArchive =>
  buildDeadlineArchive({ bootstrap: bootstrap(), fixtures: upcomingFixtures(), now: before(70), slot: 72, previous: null, ...overrides });

const client = (data: ArchiveBootstrap = bootstrap()) => {
  const calls = { bootstrap: 0, fixtures: 0 };
  return {
    calls,
    getArchiveBootstrap: async () => (calls.bootstrap++, data),
    getFixtures: async () => (calls.fixtures++, upcomingFixtures()),
  };
};

describe("building a record", () => {
  it("keeps the forward-looking fields as numbers", () => {
    const archive = build();
    expect(archive).toMatchObject({ version: 1, season: "2026-27", gameweek: 4, deadline: "2026-09-12T12:30:00.000Z" });
    expect(archive.generatedAt).toBe(before(70).toISOString());
    const raw = bootstrap().elements.find((e) => e.id === 1)!;
    const player = archive.players.find((p) => p.id === 1)!;
    expect(player.epNext).toBe(Number(raw.ep_next));
    expect(player.epThis).toBe(Number(raw.ep_this));
    expect(player.selectedByPercent).toBe(Number(raw.selected_by_percent));
    expect(player.form).toBe(Number(raw.form));
    expect(player.nowCost).toBe(raw.now_cost);
    expect(player.transfersInEvent).toBe(raw.transfers_in_event);
    expect(player.transfersOutEvent).toBe(raw.transfers_out_event);
    expect(player.chanceNext).toBe(raw.chance_of_playing_next_round);
    expect(player.status).toBe(raw.status);
    expect(player.news).toBe(raw.news);
    expect(player.xg).toBe(Number(raw.expected_goals));
    expect(player.penaltiesOrder).toBe(raw.penalties_order);
    expect(player.priceChangeProjections).toHaveLength(raw.price_change_projections!.length);
    expect(typeof player.priceChangePercent).toBe("number");
    expect(emptyPlayerColumns(archive)).toEqual([]);
  });

  it("keeps the gameweek's fixtures with difficulty and kickoff, and later ones after them", () => {
    const archive = build();
    const mine = archive.fixtures.filter((f) => f.event === 4);
    expect(mine).toHaveLength(10);
    expect(archive.fixtures.slice(0, 10)).toEqual(mine);
    for (const f of mine) {
      expect(f.kickoff).toMatch(/^2026-09-/);
      expect(f.difficultyH).toBeGreaterThanOrEqual(1);
      expect(f.difficultyA).toBeLessThanOrEqual(5);
    }
    expect(archive.fixtures.every((f) => f.event === null || f.event >= 4)).toBe(true);
    expect(archive.teams).toHaveLength(bootstrap().teams.length);
  });

  it("keeps the first capture of each mark and carries earlier ones over", () => {
    const first = build();
    expect(first.series.map((c) => c.slot)).toEqual([72]);
    expect(first.series[0].rows).toHaveLength(first.players.length);

    const changed = bootstrap();
    changed.elements[0].transfers_in_event += 5000;
    const second = build({ bootstrap: changed, now: before(20), slot: 24, previous: first });
    expect(second.series.map((c) => c.slot)).toEqual([72, 24]);
    const id = changed.elements[0].id;
    const at72 = second.series[0].rows.find((r) => r.id === id)!;
    const at24 = second.series[1].rows.find((r) => r.id === id)!;
    expect(at24.transfersInEvent - at72.transfersInEvent).toBe(5000);
    expect(second.players.find((p) => p.id === id)!.transfersInEvent).toBe(at24.transfersInEvent);

    // No new mark: the record is refreshed, the series is untouched.
    const third = build({ now: before(1), slot: null, previous: second });
    expect(third.series).toEqual(second.series);
    expect(third.generatedAt).toBe(before(1).toISOString());
    // A mark already kept is never replaced.
    expect(build({ now: before(19), slot: 24, previous: second }).series).toEqual(second.series);
  });

  it("ignores a previous record of another gameweek", () => {
    const other = { ...build(), gameweek: 3 };
    expect(build({ previous: other, slot: null }).series).toEqual([]);
  });

  it("refuses once the deadline has passed or the gameweek has started", () => {
    expect(() => build({ now: DEADLINE })).toThrow(/has passed/);
    expect(() => build({ now: new Date(DEADLINE.getTime() + 1000) })).toThrow(DeadlineArchiveError);
    expect(() => build({ fixtures: loadFixtures() })).toThrow(/already started/);
    const none = bootstrap();
    for (const e of none.events) e.is_next = false;
    expect(() => build({ bootstrap: none })).toThrow(/no next gameweek/);
  });

  it("still builds when FPL drops an optional field, and names the empty column", () => {
    const raw = loadRaw("bootstrap-static.json") as { elements: Record<string, unknown>[]; teams: Record<string, unknown>[] };
    for (const e of raw.elements) {
      delete e.ep_next;
      delete e.price_change_projections;
    }
    for (const t of raw.teams) delete t.strength_attack_home;
    const archive = build({ bootstrap: archiveBootstrapSchema.parse(raw) });
    expect(archive.players.every((p) => p.epNext === null)).toBe(true);
    expect(archive.teams.every((t) => t.strengthAttackHome === null)).toBe(true);
    expect(emptyPlayerColumns(archive)).toEqual(["priceChangeProjections", "epNext"]);
  });
});

describe("the file", () => {
  it("round-trips", () => {
    const archive = build({
      managers: managersForArchive(path.join(FIXTURES_DIR, "managers.json"), "2026-27", 4),
      creators: creatorsForArchive(path.join(FIXTURES_DIR, "creator-calls"), "2026-27", 4),
    });
    expect(archive.managers).not.toBeNull();
    expect(archive.creators).not.toBeNull();
    const text = serializeDeadlineArchive(archive);
    expect(parseDeadlineArchive(JSON.parse(text))).toEqual(archive);
    expect(JSON.parse(gunzipSync(gzipSync(text)).toString()).playerFields).toEqual(ARCHIVE_PLAYER_FIELDS);
    // One row per line.
    expect(text.split("\n").filter((line) => line.startsWith("[1,")).length).toBeGreaterThanOrEqual(1);
  });

  it("reads an older file that lacks a column, and ignores a column it doesn't know", () => {
    const stored = JSON.parse(serializeDeadlineArchive(build()));
    const drop = stored.playerFields.indexOf("risks");
    stored.playerFields.splice(drop, 1);
    for (const row of stored.players) row.splice(drop, 1);
    stored.playerFields.push("somethingNewer");
    for (const row of stored.players) row.push(42);
    // Columns in another order read the same too.
    stored.teamFields.reverse();
    for (const row of stored.teams) row.reverse();

    const archive = parseDeadlineArchive(stored);
    expect(archive.players.every((p) => p.risks === null)).toBe(true);
    expect(archive.players[0]).not.toHaveProperty("somethingNewer");
    expect(archive.players[0].epNext).toBe(build().players[0].epNext);
    expect(archive.teams).toEqual(build().teams);
  });

  it("rejects what isn't a record", () => {
    const stored = JSON.parse(serializeDeadlineArchive(build()));
    expect(() => parseDeadlineArchive({ ...stored, version: 2 })).toThrow(DeadlineArchiveError);
    expect(() => parseDeadlineArchive({ ...stored, players: [[1, 2]] })).toThrow(/values for/);
    const bad = structuredClone(stored);
    bad.players[0][bad.playerFields.indexOf("nowCost")] = "6.2";
    expect(() => parseDeadlineArchive(bad)).toThrow(/nowCost/);
    const noId = structuredClone(stored);
    noId.playerFields[0] = "identifier";
    expect(() => parseDeadlineArchive(noId)).toThrow(/players row 0, id/);
  });
});

describe("when to capture", () => {
  const events = bootstrap().events;
  const plan = (hours: number, slots: number[] = [], force = false) =>
    planDeadlineCapture({ events, now: before(hours), previous: { gameweek: 4, series: slots.map((slot) => ({ slot, at: "", rows: [] })) }, force });

  it("waits for the first mark", () => {
    expect(plan(100)).toMatchObject({ action: "skip", gameweek: 4 });
    expect(planDeadlineCapture({ events, now: before(100), previous: null, force: true })).toMatchObject({ action: "capture", slot: null });
  });

  it("captures once per mark", () => {
    expect(CAPTURE_SLOTS).toEqual([72, 24, 6]);
    expect(plan(71.5)).toMatchObject({ action: "capture", gameweek: 4, slot: 72 });
    expect(plan(50, [72])).toMatchObject({ action: "skip" });
    expect(plan(23, [72])).toMatchObject({ action: "capture", slot: 24 });
    expect(plan(5.9, [72, 24])).toMatchObject({ action: "capture", slot: 6 });
    expect(plan(4, [72, 24, 6])).toMatchObject({ action: "skip" });
    // A record of another gameweek doesn't count.
    expect(planDeadlineCapture({ events, now: before(50), previous: { gameweek: 3, series: [{ slot: 72, at: "", rows: [] }] } })).toMatchObject({ action: "capture", slot: 72 });
    // A late start (a midweek round, or the workflow was off) takes the mark it lands in.
    expect(plan(30)).toMatchObject({ action: "capture", slot: 72 });
    expect(plan(10)).toMatchObject({ action: "capture", slot: 24 });
  });

  it("captures on every run in the final three hours", () => {
    expect(plan(3, [72, 24, 6])).toMatchObject({ action: "capture", slot: null });
    expect(plan(0.05, [72, 24, 6])).toMatchObject({ action: "capture", slot: null });
    expect(plan(2, [72, 24])).toMatchObject({ action: "capture", slot: 6 });
  });

  it("never captures at or after the deadline, even when forced", () => {
    expect(plan(0, [], true)).toMatchObject({ action: "skip", passed: true, gameweek: 4 });
    expect(plan(-0.01, [], true)).toMatchObject({ action: "skip", passed: true });
    expect(plan(-30, [])).toMatchObject({ action: "skip", passed: true });
  });

  it("skips when FPL names no next gameweek", () => {
    const over = events.map((e) => ({ ...e, is_next: false }));
    expect(planDeadlineCapture({ events: over, now: before(1), previous: null, force: true }).action).toBe("skip");
    const unset = events.map((e) => (e.is_next ? { ...e, deadline_time: null } : e));
    expect(planDeadlineCapture({ events: unset, now: before(1), previous: null }).action).toBe("skip");
  });

  it("stays alive near the deadline and aims the last capture four minutes before it", () => {
    const wait = (minutes: number) => secondsUntilNextCapture(DEADLINE, new Date(DEADLINE.getTime() - minutes * 60_000));
    expect(wait(5 * 60)).toBeNull();
    expect(wait(3.5 * 60)).toBe(30 * 60 + 1);
    expect(wait(180)).toBe(20 * 60);
    expect(wait(60)).toBe(20 * 60);
    expect(wait(24)).toBe(20 * 60);
    expect(wait(14)).toBe(10 * 60);
    expect(wait(4.5)).toBeNull();
    expect(wait(1)).toBeNull();
    expect(wait(-5)).toBeNull();
  });

  it("names the season and a deadline that has just passed", () => {
    expect(seasonOfEvents(events)).toBe("2026-27");
    expect(seasonOfEvents([{ id: 1, deadline_time: null }])).toBeNull();
    expect(justPassedDeadline(events, new Date(DEADLINE.getTime() + 60_000))).toMatchObject({ gameweek: 4 });
    expect(justPassedDeadline(events, before(1))).toBeNull();
    expect(justPassedDeadline(events, new Date(DEADLINE.getTime() + 25 * 3_600_000))).toBeNull();
  });
});

describe("the tracked managers and creators", () => {
  it("counts the managers' squads of the last gameweek played", () => {
    const managers = managersForArchive(path.join(FIXTURES_DIR, "managers.json"), "2026-27", 4)!;
    expect(managers.gameweek).toBe(3);
    expect(managers.managers).toBeGreaterThan(0);
    expect(managers.rows.reduce((sum, r) => sum + r.owned, 0)).toBe(managers.managers * 15);
    expect(managers.rows.every((r) => r.started <= r.owned && r.captained <= r.started)).toBe(true);
  });

  it("leaves the managers out when their file is missing or not from before this deadline", () => {
    const file = path.join(FIXTURES_DIR, "managers.json");
    expect(managersForArchive(undefined, "2026-27", 4)).toBeNull();
    expect(managersForArchive(path.join(FIXTURES_DIR, "nope.json"), "2026-27", 4)).toBeNull();
    expect(managersForArchive(file, "2025-26", 4)).toBeNull();
    // The file already holds gameweek 3's teams: it was fetched after that deadline.
    expect(managersForArchive(file, "2026-27", 3)).toBeNull();
    expect(managersForArchive(path.join(FIXTURES_DIR, "fixtures.json"), "2026-27", 4)).toBeNull();
  });

  it("counts the creators' calls for this gameweek only", () => {
    const dir = path.join(FIXTURES_DIR, "creator-calls");
    const creators = creatorsForArchive(dir, "2026-27", 4)!;
    const calls = JSON.parse(readFileSync(path.join(dir, "2026-27", "gw04.json"), "utf8")).calls as { captain: unknown; transfersIn: unknown[] }[];
    expect(creators.calls).toBe(calls.length);
    expect(creators.captainCalls).toBe(calls.filter((c) => c.captain).length);
    expect(creators.rows.reduce((sum, r) => sum + r.captained, 0)).toBe(creators.captainCalls);
    expect(creatorsForArchive(dir, "2026-27", 9)).toBeNull();
    expect(creatorsForArchive(undefined, "2026-27", 4)).toBeNull();
  });
});

describe("the site's tools data", () => {
  const managersFile = path.join(FIXTURES_DIR, "managers.json");

  it("is what the site's own builder makes of the same players and fixtures", () => {
    const now = before(5);
    const elite = toolsEliteForArchive(managersFile, "2026-27", 4);
    expect(elite).toMatchObject({ gameweek: 3 });
    const tools = toolsDataForArchive({ bootstrap: bootstrap(), fixtures: upcomingFixtures(), now, elite });
    const snapshot = {
      version: 4 as const,
      mode: "full" as const,
      generatedAt: now.toISOString(),
      bootstrap: bootstrap(),
      fixtures: upcomingFixtures(),
      summaries: {},
      dreamTeams: {},
      live: null,
    };
    expect(tools).toEqual(buildToolsData(snapshot, elite));
    expect(tools.gameweeks[0]).toBe(4);
    expect(tools.generatedAt).toBe(now.toISOString());
    expect(tools.elite).toEqual(elite);
    // Every club's fixtures carry FPL's difficulty as it stood.
    expect(Object.values(tools.fixtures).flat(2).every(([, , difficulty]) => difficulty >= 1 && difficulty <= 5)).toBe(true);
  });

  it("takes the rest of a snapshot from the deploy's last one, with the fresh players and fixtures on top", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "deadline-snapshot-"));
    const file = path.join(dir, "snapshot.json");
    const { snapshot } = await buildFixtureSnapshot();
    writeFileSync(file, JSON.stringify(snapshot));
    const fresh = bootstrap();
    fresh.elements[0].now_cost += 1;
    const tools = toolsDataForArchive({ bootstrap: fresh, fixtures: upcomingFixtures(), now: before(5), snapshotFile: file, elite: null });
    const price = tools.fields.indexOf("price");
    expect(tools.players.find((p) => p[0] === fresh.elements[0].id)![price]).toBe(fresh.elements[0].now_cost);
    expect(tools.players).toHaveLength(fresh.elements.length);
    // The snapshot gives the players' histories, which the minutes in each club's latest matches are counted from.
    // Without it (missing or unreadable) those are left out and everything else is the same.
    const bare = toolsDataForArchive({ bootstrap: fresh, fixtures: upcomingFixtures(), now: before(5), snapshotFile: path.join(dir, "nope.json"), elite: null });
    expect(bare).not.toHaveProperty("recentMatches");
    const recent = tools.fields.indexOf("recentMinutes");
    const withoutRecent = (t: typeof tools) => ({ ...t, recentMatches: undefined, players: t.players.map((p) => p.slice(0, recent)) });
    expect(withoutRecent(bare)).toEqual(withoutRecent(tools));
  });

  it("leaves the elite ownership out on the same conditions as the record's managers", () => {
    expect(toolsEliteForArchive(undefined, "2026-27", 4)).toBeNull();
    expect(toolsEliteForArchive(managersFile, "2026-27", 3)).toBeNull();
    expect(toolsEliteForArchive(managersFile, "2025-26", 4)).toBeNull();
  });
});

describe("a run", () => {
  const run = (dir: string, now: Date, extra: Partial<Parameters<typeof runDeadlineArchive>[0]> = {}) => {
    const warnings: string[] = [];
    const fpl = client();
    return runDeadlineArchive({ client: fpl, clock: () => now, dir, warn: (line) => warnings.push(line), ...extra }).then((result) => ({
      result,
      warnings,
      calls: fpl.calls,
    }));
  };
  const newDir = () => mkdtempSync(path.join(tmpdir(), "deadline-archive-"));

  it("writes the next gameweek's record, and the reader loads it", async () => {
    const dir = newDir();
    expect(loadDeadlineArchive("2026-27", 4, dir)).toBeNull();
    expect(listDeadlineArchives("2026-27", dir)).toEqual([]);
    const { result, calls } = await run(dir, before(70));
    expect(result).toMatchObject({ status: "captured", season: "2026-27", gameweek: 4, againInSeconds: null });
    expect(result.file).toBe(deadlineArchivePath(dir, "2026-27", 4));
    expect(calls).toEqual({ bootstrap: 1, fixtures: 1 });
    expect(loadDeadlineArchive("2026-27", 4, dir)).toEqual(result.archive);
    expect(listDeadlineArchives("2026-27", dir)).toEqual([4]);
    expect(result.gzipBytes).toBeLessThan(result.bytes!);

    // The tools data from the same capture is beside it, and the planner's rules run on it.
    expect(result.toolsFile).toBe(deadlineToolsPath(dir, "2026-27", 4));
    expect(result.toolsFile).toMatch(/gw04-tools\.json$/);
    const tools = loadDeadlineToolsData("2026-27", 4, dir)!;
    expect(tools.generatedAt).toBe(result.archive!.generatedAt);
    expect(tools.gameweeks[0]).toBe(4);
    expect(tools.players.length).toBe(result.archive!.players.length);
    expect(decodeToolsData(JSON.parse(readFileSync(result.toolsFile!, "utf8"))).players).toEqual(tools.players);
    expect(transferIdeas({ squad: tools.players.map((p) => p.id), bank: 0 }, tools)).toEqual({ ideas: [], stuck: [], hardRuns: [] });
    expect(loadDeadlineToolsData("2026-27", 5, dir)).toBeNull();
  });

  it("asks FPL once and writes nothing when no capture is due", async () => {
    const dir = newDir();
    const early = await run(dir, before(200));
    expect(early.result.status).toBe("skipped");
    expect(early.calls).toEqual({ bootstrap: 1, fixtures: 0 });
    await run(dir, before(70));
    const again = await run(dir, before(60));
    expect(again.result.status).toBe("skipped");
    expect(again.calls.fixtures).toBe(0);
    expect(loadDeadlineArchive("2026-27", 4, dir)!.generatedAt).toBe(before(70).toISOString());
  });

  it("replaces the record before the deadline and keeps the earlier captures", async () => {
    const dir = newDir();
    await run(dir, before(70));
    await run(dir, before(23));
    const last = await run(dir, before(0.1));
    expect(last.result.status).toBe("captured");
    const kept = loadDeadlineArchive("2026-27", 4, dir)!;
    expect(kept.generatedAt).toBe(before(0.1).toISOString());
    expect(kept.series.map((c) => [c.slot, c.at])).toEqual([
      [72, before(70).toISOString()],
      [24, before(23).toISOString()],
      [6, before(0.1).toISOString()],
    ]);
  });

  it("never touches the record once the deadline has passed", async () => {
    const dir = newDir();
    await run(dir, before(1));
    const file = deadlineArchivePath(dir, "2026-27", 4);
    const toolsFile = deadlineToolsPath(dir, "2026-27", 4);
    const keptTools = readFileSync(toolsFile, "utf8");
    const kept = readFileSync(file, "utf8");
    for (const now of [DEADLINE, new Date(DEADLINE.getTime() + 1000), new Date(DEADLINE.getTime() + 3 * 3_600_000)]) {
      const { result, calls, warnings } = await run(dir, now, { force: true });
      expect(result).toMatchObject({ status: "skipped", gameweek: 4, againInSeconds: null });
      expect(result.reason).toMatch(/has passed/);
      expect(calls.fixtures).toBe(0);
      expect(warnings).toEqual([]);
    }
    expect(readFileSync(file, "utf8")).toBe(kept);
    expect(readFileSync(toolsFile, "utf8")).toBe(keptTools);
  });

  it("refuses when the deadline passes while FPL is answering", async () => {
    const dir = newDir();
    const times = [before(0.001), new Date(DEADLINE.getTime() + 2000)];
    await expect(runDeadlineArchive({ client: client(), clock: () => times.shift()!, dir })).rejects.toThrow(/has passed/);
    expect(listDeadlineArchives("2026-27", dir)).toEqual([]);
  });

  it("says so when a deadline passed with nothing kept, and writes nothing", async () => {
    const dir = newDir();
    const { result, warnings } = await run(dir, new Date(DEADLINE.getTime() + 60_000));
    expect(result.status).toBe("skipped");
    expect(warnings.join(" ")).toMatch(/Gameweek 4's deadline .* passed with no record kept/);
    expect(listDeadlineArchives("2026-27", dir)).toEqual([]);
  });

  it("writes nothing on a dry run", async () => {
    const dir = newDir();
    const { result } = await run(dir, before(70), { dryRun: true });
    expect(result.status).toBe("captured");
    expect(result.text).toContain('"playerFields"');
    expect(result.tools).not.toBeNull();
    expect(listDeadlineArchives("2026-27", dir)).toEqual([]);
    expect(loadDeadlineToolsData("2026-27", 4, dir)).toBeNull();
  });

  it("replaces an unreadable record with a warning, and rejects one filed under the wrong gameweek", async () => {
    const dir = newDir();
    const file = deadlineArchivePath(dir, "2026-27", 4);
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, "{ not json");
    expect(() => loadDeadlineArchive("2026-27", 4, dir)).toThrow(DeadlineArchiveError);
    const { result, warnings } = await run(dir, before(70));
    expect(result.status).toBe("captured");
    expect(warnings.join(" ")).toMatch(/is not JSON/);
    expect(loadDeadlineArchive("2026-27", 4, dir)).not.toBeNull();

    writeFileSync(deadlineArchivePath(dir, "2026-27", 4).replace("gw04", "gw05"), readFileSync(file, "utf8"));
    expect(() => loadDeadlineArchive("2026-27", 5, dir)).toThrow(/holds 2026-27 gameweek 4/);
  });

  it("reads the folder from DEADLINE_ARCHIVE_DIR", async () => {
    const dir = newDir();
    await run(dir, before(70));
    const old = process.env.DEADLINE_ARCHIVE_DIR;
    process.env.DEADLINE_ARCHIVE_DIR = dir;
    try {
      expect(loadDeadlineArchive("2026-27", 4)?.gameweek).toBe(4);
    } finally {
      if (old === undefined) delete process.env.DEADLINE_ARCHIVE_DIR;
      else process.env.DEADLINE_ARCHIVE_DIR = old;
    }
  });
});
