// The work behind `npm run archive:deadline` (scripts/archive-deadline.ts),
// with the FPL client, the clock and the folder passed in so the tests can run
// it against recorded data. See docs/deadline-archive.md.

import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import path from "node:path";
import { gzipSync } from "node:zlib";
import { consensusOf, creatorCallsFileSchema, creatorCallsPath, managerTeamsSchema, ownershipHistory } from "../src/lib/creators";
import {
  buildDeadlineArchive,
  deadlineArchivePath,
  emptyPlayerColumns,
  justPassedDeadline,
  planDeadlineCapture,
  seasonOfEvents,
  secondsUntilNextCapture,
  serializeDeadlineArchive,
  type ArchivedCreators,
  type ArchivedManagers,
  type DeadlineArchive,
  type FplArchiveClient,
  type FplClient,
} from "../src/lib/fpl";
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
  const archive = buildDeadlineArchive({
    bootstrap,
    fixtures,
    now,
    slot: plan.slot,
    previous,
    managers: managersForArchive(args.managersFile, season, plan.gameweek),
    creators: creatorsForArchive(args.callsDir, season, plan.gameweek),
  });
  const empty = emptyPlayerColumns(archive);
  if (empty.length) warn(`FPL sent nothing for: ${empty.join(", ")}. Those columns are null in this capture (docs/deadline-archive.md).`);

  const text = serializeDeadlineArchive(archive);
  const file = deadlineArchivePath(dir, season, plan.gameweek);
  if (!dryRun) {
    mkdirSync(path.dirname(file), { recursive: true });
    const temporary = `${file}.tmp`;
    writeFileSync(temporary, text);
    renameSync(temporary, file);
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
    againInSeconds: secondsUntilNextCapture(plan.deadline, now),
  };
}
