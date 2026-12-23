// The work behind `npm run archive:deadline` (scripts/archive-deadline.ts),
// with the FPL client, the clock and the folder passed in so the tests can run
// it against recorded data. See docs/deadline-archive.md.

import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import path from "node:path";
import { gzipSync } from "node:zlib";
import { consensusOf, creatorCallsFileSchema, creatorCallsPath, managerTeamsSchema, ownershipHistory, teamStats } from "../src/lib/creators";
import {
  buildDeadlineArchive,
  SNAPSHOT_VERSION,
  deadlineArchivePath,
  deadlineToolsPath,
  emptyPlayerColumns,
  justPassedDeadline,
  planDeadlineCapture,
  seasonOfEvents,
  secondsUntilNextCapture,
  serializeDeadlineArchive,
  snapshotSchema,
  type ArchiveBootstrap,
  type ArchivedCreators,
  type ArchivedProjection,
  type ArchivedProjectionInfo,
  type ArchivedManagers,
  type DeadlineArchive,
  type FplArchiveClient,
  type Fixture,
  type FplClient,
  type Snapshot,
} from "../src/lib/fpl";
import { PROJECTION_MODEL, projectSnapshot, publish, type Projections } from "../src/lib/stats/projections";
import type { ToolsDataFile, ToolsEliteFile } from "../src/lib/stats/tools";
import { buildToolsData } from "../src/lib/stats/tools-data";
import { loadDeadlineArchive } from "./deadline-archive-store";

export interface ArchiveRunArgs {
  client: Pick<FplClient, "getFixtures"> & FplArchiveClient;
  /** The current time. Called again after FPL has answered, so a slow response can't carry a capture past the deadline. */
  clock: () => Date;
  /** A checkout of the data branch. */
  dir: string;
  dryRun?: boolean;
  force?: boolean;
  /** The tracked managers' teams (.data/managers.json), if the file is there. */
  managersFile?: string;
  /** The published creator calls (content/creator-calls). */
  callsDir?: string;
  /** The deploy's last snapshot (.data/snapshot.json), if the file is there: see toolsDataForArchive. */
  snapshotFile?: string;
  log?: (line: string) => void;
  warn?: (line: string) => void;
}

export interface ArchiveRunResult {
  status: "captured" | "skipped";
  reason: string;
  season?: string;
  gameweek?: number;
  /** The record's path (written unless `dryRun`). */
  file?: string;
  archive?: DeadlineArchive;
  /** The file's text, and its size as written and gzipped. */
  text?: string;
  bytes?: number;
  gzipBytes?: number;
  /** The site's tools data built from the same capture, and where it goes; null when it couldn't be built. */
  tools?: ToolsDataFile | null;
  toolsFile?: string;
  toolsBytes?: number;
  toolsGzipBytes?: number;
  /** Seconds to wait before running again in the same job; null to end. */
  againInSeconds: number | null;
}

function readJson(file: string): unknown {
  try {
    return JSON.parse(readFileSync(file, "utf8"));
  } catch {
    return null;
  }
}

/**
 * The tracked managers' squads as they stand before the deadline: the last
 * gameweek played. Null when the file is missing, invalid, from another
 * season, or already holds this gameweek (then it was fetched after the
 * deadline and isn't a view from before it).
 */
export function managersForArchive(file: string | undefined, season: string, gameweek: number): ArchivedManagers | null {
  if (!file || !existsSync(file)) return null;
  const parsed = managerTeamsSchema.safeParse(readJson(file));
  if (!parsed.success) return null;
  const teams = parsed.data;
  if (teams.season !== season || teams.gameweek >= gameweek) return null;
  const week = ownershipHistory(teams).at(-1);
  if (!week) return null;
  const fielded = new Map(week.rows.map((r) => [r.element, r]));
  const ids = [...new Set([...week.held.keys(), ...fielded.keys()])].sort((a, b) => a - b);
  return {
    gameweek: week.gameweek,
    generatedAt: teams.generatedAt,
    managers: week.managers,
    holders: week.holders,
    rows: ids.map((id) => ({
      id,
      held: week.held.get(id) ?? 0,
      owned: fielded.get(id)?.owned ?? 0,
      started: fielded.get(id)?.started ?? 0,
      captained: fielded.get(id)?.captained ?? 0,
    })),
  };
}

/** What the captured creators agree on for this gameweek. Null without a valid calls file for it. */
export function creatorsForArchive(callsDir: string | undefined, season: string, gameweek: number): ArchivedCreators | null {
  if (!callsDir) return null;
  const file = creatorCallsPath(callsDir, season, gameweek);
  if (!existsSync(file)) return null;
  const parsed = creatorCallsFileSchema.safeParse(readJson(file));
  if (!parsed.success || parsed.data.season !== season || parsed.data.gameweek !== gameweek) return null;
  const consensus = consensusOf(parsed.data.calls);
  const rows = new Map<number, { id: number; bought: number; sold: number; captained: number }>();
  const row = (id: number) => {
    if (!rows.has(id)) rows.set(id, { id, bought: 0, sold: 0, captained: 0 });
    return rows.get(id)!;
  };
  for (const p of consensus.bought) row(p.id).bought = p.count;
  for (const p of consensus.sold) row(p.id).sold = p.count;
  for (const p of consensus.captains) row(p.id).captained = p.count;
  return {
    updatedAt: parsed.data.updatedAt,
    calls: parsed.data.calls.length,
    captainCalls: consensus.captainCalls,
    rows: [...rows.values()].sort((a, b) => a.id - b.id),
  };
}

/**
 * The tracked managers' ownership as /tools/data.json carries it (the route in
 * src/app/tools/data.json/route.ts: their teams as fielded in the last
 * gameweek played). Null on the same conditions as managersForArchive.
 */
export function toolsEliteForArchive(file: string | undefined, season: string, gameweek: number): ToolsEliteFile | null {
  if (!file || !existsSync(file)) return null;
  const parsed = managerTeamsSchema.safeParse(readJson(file));
  if (!parsed.success || parsed.data.season !== season || parsed.data.gameweek >= gameweek) return null;
  const stats = teamStats(parsed.data);
  if (stats.managers === 0) return null;
  return { gameweek: stats.gameweek, managers: stats.managers, owned: stats.ownership.map((o) => [o.element, o.owned]) };
}

export interface ToolsDataArgs {
  bootstrap: ArchiveBootstrap;
  fixtures: readonly Fixture[];
  now: Date;
  snapshotFile?: string;
  elite: ToolsEliteFile | null;
  /** The model's run made for this capture (projectionsForArchive), so the copy carries the planner's expected points too; none when it couldn't be made. */
  projections?: Projections | null;
}

/**
 * The site's /tools/data.json as a build at this moment would write it, made
 * by the site's own buildToolsData so the copy follows whatever the tools
 * data gains later. The players and fixtures are the ones just read from FPL.
 * Anything else buildToolsData reads from a snapshot (per-match histories,
 * say) comes from the deploy's last snapshot when that file is at hand and
 * from this season; without it those parts are empty.
 */
export function toolsDataForArchive({ bootstrap, fixtures, now, snapshotFile, elite, projections = null }: ToolsDataArgs): ToolsDataFile {
  let base: Snapshot | null = null;
  if (snapshotFile && existsSync(snapshotFile)) {
    const parsed = snapshotSchema.safeParse(readJson(snapshotFile));
    if (parsed.success && seasonOfEvents(parsed.data.bootstrap.events) === seasonOfEvents(bootstrap.events)) base = parsed.data;
  }
  const snapshot: Snapshot = {
    ...(base ?? { version: SNAPSHOT_VERSION, mode: "full", summaries: {}, dreamTeams: {}, live: null }),
    generatedAt: now.toISOString(),
    bootstrap,
    fixtures: [...fixtures],
  };
  return buildToolsData(snapshot, elite, projections);
}

export interface ProjectionsForArchive {
  info: ArchivedProjectionInfo;
  players: Map<number, ArchivedProjection>;
  /** The model's run itself, for the tools data kept beside the record. */
  run: Projections;
}

/**
 * The site's projections for the coming gameweek (docs/projections.md), run
 * on the players and fixtures just read from FPL with the match histories of
 * the deploy's last snapshot, so the record freezes what the site said before
 * the deadline. The same code the build runs.
 *
 * Returns a reason instead when they can't be made honestly: no snapshot at
 * hand, one from another season, or one that is missing a finished match of
 * an earlier gameweek (it was fetched before that match's stats arrived, so
 * the projections would be built on less than the site shows).
 */
export function projectionsForArchive(
  args: Pick<ToolsDataArgs, "bootstrap" | "fixtures" | "snapshotFile">,
): ProjectionsForArchive | { reason: string } {
  const { bootstrap, fixtures, snapshotFile } = args;
  if (!snapshotFile || !existsSync(snapshotFile)) return { reason: "no snapshot file was at hand" };
  const parsed = snapshotSchema.safeParse(readJson(snapshotFile));
  if (!parsed.success) return { reason: "the snapshot file isn't a valid snapshot" };
  const base = parsed.data;
  if (seasonOfEvents(base.bootstrap.events) !== seasonOfEvents(bootstrap.events)) return { reason: "the snapshot is from another season" };
  const next = bootstrap.events.find((e) => e.is_next);
  if (!next) return { reason: "FPL names no next gameweek" };
  const inHistory = new Set<number>();
  for (const summary of Object.values(base.summaries)) for (const row of summary.history) inHistory.add(row.fixture);
  const missing = fixtures.find((f) => f.event !== null && f.event < next.id && f.finished && !inHistory.has(f.id));
  if (missing) return { reason: `the snapshot (${base.generatedAt}) has no player rows for fixture ${missing.id} of gameweek ${missing.event}` };
  const projections = projectSnapshot({ bootstrap, fixtures: [...fixtures], summaries: base.summaries });
  if (!projections || projections.gameweek !== next.id) return { reason: "the model had nothing to project" };
  return {
    run: projections,
    info: { model: PROJECTION_MODEL, historyAt: base.generatedAt },
    players: new Map(
      projections.players.map((p) => {
        const out = publish(p);
        return [p.id, { startChance: out.startChance, xMins: out.minutes, xPts: out.points, xPts3: out.points3 }];
      }),
    ),
  };
}

/**
 * One run: reads FPL, decides whether a capture is due and writes the next
 * gameweek's record. Safe to run any number of times. It only ever writes the
 * file of the gameweek FPL calls next, and only while that deadline is ahead.
 */
export async function runDeadlineArchive(args: ArchiveRunArgs): Promise<ArchiveRunResult> {
  const { client, clock, dir, dryRun = false, force = false } = args;
  const log = args.log ?? (() => {});
  const warn = args.warn ?? log;

  const bootstrap = await client.getArchiveBootstrap();
  let now = clock();
  const season = seasonOfEvents(bootstrap.events);
  if (!season) return { status: "skipped", reason: "Can't tell which season this is: gameweek 1 has no deadline.", againInSeconds: null };

  // A deadline that has just gone by with nothing kept is lost for good: say so.
  const passed = justPassedDeadline(bootstrap.events, now);
  if (passed && !existsSync(deadlineArchivePath(dir, season, passed.gameweek))) {
    warn(`Gameweek ${passed.gameweek}'s deadline (${passed.deadline.toISOString()}) passed with no record kept. It can't be made now: FPL has overwritten the figures.`);
  }

  const next = bootstrap.events.find((e) => e.is_next);
  let previous: DeadlineArchive | null = null;
  if (next) {
    try {
      previous = loadDeadlineArchive(season, next.id, dir);
    } catch (error) {
      // Git keeps the unreadable file; a good capture is worth more than its earlier captures.
      warn(`${error instanceof Error ? error.message : String(error)} A new capture will replace it.`);
    }
  }

  const plan = planDeadlineCapture({ events: bootstrap.events, now, previous, force });
  if (plan.action === "skip") {
    return {
      status: "skipped",
      reason: plan.reason,
      season,
      gameweek: plan.gameweek,
      againInSeconds: plan.deadline && !plan.passed ? secondsUntilNextCapture(plan.deadline, now) : null,
    };
  }
  log(plan.reason);

  const fixtures = await client.getFixtures();
  // The time after FPL has answered: buildDeadlineArchive refuses if the deadline has gone by meanwhile.
  now = clock();
  // The site's own projections, to be graded once the gameweek is played. The record matters more: without them it is still written.
  let projections: ProjectionsForArchive | null = null;
  try {
    const made = projectionsForArchive({ bootstrap, fixtures, snapshotFile: args.snapshotFile });
    if ("reason" in made) warn(`No projections in this capture: ${made.reason}. Their columns are null (docs/projections.md).`);
    else projections = made;
  } catch (error) {
    warn(`The projections couldn't be made (${error instanceof Error ? error.message : String(error)}): their columns are null in this capture.`);
  }
  const archive = buildDeadlineArchive({
    bootstrap,
    fixtures,
    now,
    slot: plan.slot,
    previous,
    managers: managersForArchive(args.managersFile, season, plan.gameweek),
    creators: creatorsForArchive(args.callsDir, season, plan.gameweek),
    projections,
  });
  const empty = emptyPlayerColumns(archive);
  if (empty.length) warn(`FPL sent nothing for: ${empty.join(", ")}. Those columns are null in this capture (docs/deadline-archive.md).`);

  // The site's own tools data from the same capture. The record matters more: if this can't be built, it is still written.
  let tools: ToolsDataFile | null = null;
  try {
    tools = toolsDataForArchive({
      bootstrap,
      fixtures,
      now,
      snapshotFile: args.snapshotFile,
      elite: toolsEliteForArchive(args.managersFile, season, plan.gameweek),
      projections: projections?.run ?? null,
    });
  } catch (error) {
    warn(`The tools data couldn't be built (${error instanceof Error ? error.message : String(error)}): this capture has none.`);
  }

  const text = serializeDeadlineArchive(archive);
  const file = deadlineArchivePath(dir, season, plan.gameweek);
  const toolsFile = deadlineToolsPath(dir, season, plan.gameweek);
  const toolsText = tools ? `${JSON.stringify(tools)}\n` : null;
  const write = (target: string, content: string) => {
    const temporary = `${target}.tmp`;
    writeFileSync(temporary, content);
    renameSync(temporary, target);
  };
  if (!dryRun) {
    mkdirSync(path.dirname(file), { recursive: true });
    // An older capture's tools data is left in place when this one has none: older is better than nothing.
    if (toolsText) write(toolsFile, toolsText);
    write(file, text);
  }
  return {
    status: "captured",
    reason: plan.reason,
    season,
    gameweek: plan.gameweek,
    file,
    archive,
    text,
    bytes: Buffer.byteLength(text),
    gzipBytes: gzipSync(text).length,
    tools,
    toolsFile,
    ...(toolsText ? { toolsBytes: Buffer.byteLength(toolsText), toolsGzipBytes: gzipSync(toolsText).length } : {}),
    againInSeconds: secondsUntilNextCapture(plan.deadline, now),
  };
}
