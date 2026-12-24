// Build-time access to the FPL snapshot and the published recaps for pages.
// Server-only: it reads the file system, so importing it from a client
// component fails the build.

import { readFileSync } from "node:fs";
import path from "node:path";
import { DEFAULT_SNAPSHOT_FILE, parseSnapshot, type Snapshot } from "@/lib/fpl";
import { creatorCallsContentDir, loadCreatorCalls } from "@/lib/creator-calls";
import type { CreatorCallsFile } from "@/lib/creators/calls";
import type { ManagerTeams } from "@/lib/creators/teams";
import { eliteStandings } from "@/lib/manager-pages";
import { buildOpinionsPage, type OpinionsPage } from "@/lib/opinion-pages";
import { loadManagerTeams, managerTeamsFile } from "@/lib/manager-teams";
import { buildTopManagersPage, groupOwnership, loadTopManagersFiles, provenOwnership, type GroupOwnership, type TopManagersPage } from "@/lib/top-managers";
import type { TopManagersFile } from "@/lib/creators/top-managers";
import { loadDeadlineRecord, projectionArchiveDir } from "@/lib/projection-pages";
import { seasonOf } from "@/lib/recap/context";
import { loadRecaps, recapContentDir, type PublishedRecap } from "@/lib/recaps";
import { fillPlayerCodes, loadSeasonArchives } from "@/lib/seasons";

let cached: Snapshot | undefined;

/** The validated snapshot written by `npm run fetch`, read once per process. */
export function getSnapshot(): Snapshot {
  if (cached) return cached;
  const file = path.join(process.cwd(), DEFAULT_SNAPSHOT_FILE);
  let raw: string;
  try {
    raw = readFileSync(file, "utf8");
  } catch {
    throw new Error(`No FPL snapshot at ${file}. Run \`npm run fetch\` before building.`);
  }
  cached = fillPlayerCodes(parseSnapshot(JSON.parse(raw)), loadSeasonArchives());
  return cached;
}

let cachedRecaps: PublishedRecap[] | undefined;

/**
 * Every published recap, newest first, read once per process from
 * content/recaps/ (or $RECAP_CONTENT_DIR). An invalid recap file throws, which
 * fails the build.
 */
export function getRecaps(): PublishedRecap[] {
  cachedRecaps ??= loadRecaps(recapContentDir());
  return cachedRecaps;
}

let cachedCreatorCalls: CreatorCallsFile[] | undefined;

/**
 * Every gameweek's captured creator calls, newest first, read once per process
 * from content/creator-calls/ (or $CREATOR_CALLS_CONTENT_DIR). An invalid file
 * throws, which fails the build.
 */
export function getCreatorCalls(): CreatorCallsFile[] {
  cachedCreatorCalls ??= loadCreatorCalls(creatorCallsContentDir());
  return cachedCreatorCalls;
}

let cachedManagerTeams: ManagerTeams | null | undefined;

/**
 * The tracked managers' real teams from .data/managers.json (or
 * $MANAGER_TEAMS_FILE), read once per process, or null when the file isn't
 * there: it is optional. An invalid file throws, which fails the build.
 */
export function getManagerTeams(): ManagerTeams | null {
  if (cachedManagerTeams === undefined) cachedManagerTeams = loadManagerTeams(managerTeamsFile());
  return cachedManagerTeams;
}

let cachedStandings: ReturnType<typeof eliteStandings> | undefined;

/** Each owned player's standing among the tracked managers, worked out once per process; null without their teams. */
export function getEliteStandings(): ReturnType<typeof eliteStandings> {
  if (cachedStandings === undefined) cachedStandings = eliteStandings(getSnapshot(), getManagerTeams());
  return cachedStandings;
}

let cachedTopManagers: TopManagersFile[] | undefined;
let cachedTopManagersPage: TopManagersPage | null | undefined;
let cachedProven: ReturnType<typeof provenOwnership> | undefined;

/** The two newest gameweeks' counts of the top managers' groups, from the data branch's checkout; empty without one. */
function getTopManagersFiles(): TopManagersFile[] {
  cachedTopManagers ??= loadTopManagersFiles(undefined, seasonOf(getSnapshot()), { last: 2 });
  return cachedTopManagers;
}

/** The Top managers page's data, worked out once per process; null until a gameweek has been counted. */
export function getTopManagersPage(): TopManagersPage | null {
  if (cachedTopManagersPage === undefined) cachedTopManagersPage = buildTopManagersPage(getSnapshot(), getTopManagersFiles());
  return cachedTopManagersPage;
}

/** The share of the proven managers who own each player; null until a gameweek has been counted. */
export function getProvenOwnership(): ReturnType<typeof provenOwnership> {
  if (cachedProven === undefined) cachedProven = provenOwnership(getSnapshot(), getTopManagersFiles());
  return cachedProven;
}

/** What share of the proven managers and of the top 1,000 own each player, and the gameweek they were counted for; no groups without a file. */
export function getGroupOwnership(): { gameweek: number | null; groups: GroupOwnership[] } {
  const files = getTopManagersFiles();
  return { gameweek: files.at(-1)?.gameweek ?? null, groups: groupOwnership(getSnapshot(), files) };
}

let cachedOpinions: OpinionsPage | null | undefined;

/** The Second opinions page's data, worked out once per process; null with fewer than two sources for the next gameweek. */
export function getOpinions(): OpinionsPage | null {
  if (cachedOpinions === undefined) {
    const snapshot = getSnapshot();
    const next = snapshot.bootstrap.events.find((e) => e.is_next)?.id;
    cachedOpinions = buildOpinionsPage(snapshot, {
      managerTeams: getManagerTeams(),
      creatorCalls: getCreatorCalls(),
      deadlineRecord: next === undefined ? null : loadDeadlineRecord(projectionArchiveDir(), seasonOf(snapshot), next),
    });
  }
  return cachedOpinions;
}
