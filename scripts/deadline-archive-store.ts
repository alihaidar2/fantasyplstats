// Reads the deadline archive (src/lib/fpl/deadline-archive.ts) from a folder
// on disk: a checkout of the `data` branch. See docs/deadline-archive.md.
//
//   git fetch origin data
//   git worktree add .data/deadline-archive origin/data
//
// The folder is DEADLINE_ARCHIVE_DIR, or .data/deadline-archive.

import { existsSync, readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import {
  DEADLINE_ARCHIVE_FOLDER,
  DeadlineArchiveError,
  deadlineArchivePath,
  deadlineToolsPath,
  parseDeadlineArchive,
  type DeadlineArchive,
} from "../src/lib/fpl/deadline-archive";

import { decodeToolsData, type ToolsData } from "../src/lib/stats/tools";

export const DEFAULT_DEADLINE_ARCHIVE_DIR = ".data/deadline-archive";

/** The folder holding a checkout of the data branch. */
export function deadlineArchiveDir(dir?: string): string {
  return path.resolve(dir ?? (process.env.DEADLINE_ARCHIVE_DIR?.trim() || DEFAULT_DEADLINE_ARCHIVE_DIR));
}

/**
 * What FPL showed before `gameweek`'s deadline in `season` ("2026-27"), or
 * null when no record was kept. Throws DeadlineArchiveError when the file is
 * there but isn't a valid record, or is filed under the wrong gameweek.
 */
export function loadDeadlineArchive(season: string, gameweek: number, dir?: string): DeadlineArchive | null {
  const file = deadlineArchivePath(deadlineArchiveDir(dir), season, gameweek);
  if (!existsSync(file)) return null;
  let json: unknown;
  try {
    json = JSON.parse(readFileSync(file, "utf8"));
  } catch (error) {
    throw new DeadlineArchiveError(`${file} is not JSON: ${error instanceof Error ? error.message : String(error)}`);
  }
  let archive: DeadlineArchive;
  try {
    archive = parseDeadlineArchive(json);
  } catch (error) {
    throw new DeadlineArchiveError(`${file}: ${error instanceof Error ? error.message : String(error)}`);
  }
  if (archive.season !== season || archive.gameweek !== gameweek) {
    throw new DeadlineArchiveError(`${file} holds ${archive.season} gameweek ${archive.gameweek}.`);
  }
  return archive;
}

/** The gameweeks of `season` with a record, in order. */
export function listDeadlineArchives(season: string, dir?: string): number[] {
  const folder = path.join(deadlineArchiveDir(dir), DEADLINE_ARCHIVE_FOLDER, season);
  if (!existsSync(folder)) return [];
  return readdirSync(folder)
    .map((name) => /^gw(\d{2})\.json$/.exec(name)?.[1])
    .filter((n): n is string => n !== undefined)
    .map(Number)
    .sort((a, b) => a - b);
}

/**
 * The site's tools data (/tools/data.json) as it stood before `gameweek`'s
 * deadline, decoded as the planner decodes it: pass it to `transferIdeas` to
 * see what the planner would have suggested then. Null when none was kept.
 * Throws when the file is from a tools data version this code can't read.
 */
export function loadDeadlineToolsData(season: string, gameweek: number, dir?: string): ToolsData | null {
  const file = deadlineToolsPath(deadlineArchiveDir(dir), season, gameweek);
  if (!existsSync(file)) return null;
  try {
    return decodeToolsData(JSON.parse(readFileSync(file, "utf8")));
  } catch (error) {
    throw new DeadlineArchiveError(`${file}: ${error instanceof Error ? error.message : String(error)}`);
  }
}
