// What the Expected points page (/projections/) shows, built from the
// snapshot and, when the build has a checkout of the `data` branch, the
// deadline archive. Relative imports, not `@/`, so the Vitest tests and the
// scripts can import it.

import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import {
  DEADLINE_ARCHIVE_FOLDER,
  deadlineArchivePath,
  parseDeadlineArchive,
  seasonOfEvents,
  settledGameweeks,
  type DeadlineArchive,
  type Snapshot,
} from "./fpl";
import {
  gradeGameweek,
  hasProjections,
  projectSnapshot,
  HORIZON,
  publish,
  summariseGrades,
  walkForward,
  type GameweekGrade,
  type GradeSummary,
  type Projections,
  type WalkForward,
} from "./stats/projections";

/** The first gameweek the walk-forward test scores: by then every club has played enough for the team model to be fitted. */
export const FIRST_TESTED_GAMEWEEK = 5;
/** How many players the page's table lists. */
export const TABLE_SIZE = 50;

/** The folder holding a checkout of the data branch: $DEADLINE_ARCHIVE_DIR, or .data/deadline-archive. */
export function projectionArchiveDir(): string {
  return path.resolve(process.env.DEADLINE_ARCHIVE_DIR?.trim() || ".data/deadline-archive");
}

/**
 * The season's deadline records in `dir`, oldest first. An empty list when
 * the folder isn't there (the build then simply has no graded record). A file
 * that can't be read is skipped with a warning rather than failing the build:
 * the records are written by a workflow, and a bad one mustn't take the site
 * down.
 */
export function loadDeadlineRecords(dir: string, season: string, warn: (line: string) => void = console.warn): DeadlineArchive[] {
  const folder = path.join(dir, DEADLINE_ARCHIVE_FOLDER, season);
  if (!existsSync(folder)) return [];
  const gameweeks = readdirSync(folder)
    .map((name) => /^gw(\d{2})\.json$/.exec(name)?.[1])
    .filter((n): n is string => n !== undefined)
    .map(Number)
    .sort((a, b) => a - b);
  return gameweeks.flatMap((gameweek) => loadDeadlineRecord(dir, season, gameweek, warn) ?? []);
}

/** One gameweek's deadline record, or null when it isn't there or can't be read (with a warning, as above). */
export function loadDeadlineRecord(dir: string, season: string, gameweek: number, warn: (line: string) => void = console.warn): DeadlineArchive | null {
  const file = deadlineArchivePath(dir, season, gameweek);
  if (!existsSync(file)) return null;
  try {
    const record = parseDeadlineArchive(JSON.parse(readFileSync(file, "utf8")));
    if (record.season !== season || record.gameweek !== gameweek) throw new Error(`it holds ${record.season} gameweek ${record.gameweek}`);
    return record;
  } catch (error) {
    warn(`Skipping the deadline record ${file}: ${error instanceof Error ? error.message : String(error)}`);
    return null;
  }
}

export interface GradedRecord {
  /** Graded gameweeks, oldest first. */
  grades: GameweekGrade[];
  summary: GradeSummary | null;
  /** Gameweeks whose projections are frozen in the archive but can't be graded yet (not settled). */
  waiting: number[];
}

/** Grades every record that has projections and whose gameweek is settled. */
export function gradeRecords(records: readonly DeadlineArchive[], snapshot: Pick<Snapshot, "bootstrap" | "summaries">): GradedRecord {
  const grades: GameweekGrade[] = [];
  const waiting: number[] = [];
  for (const record of records) {
    if (!hasProjections(record)) continue;
    const grade = gradeGameweek(record, snapshot);
    if (grade) grades.push(grade);
    else waiting.push(record.gameweek);
  }
  return { grades, summary: summariseGrades(grades), waiting };
}

/** The settled gameweeks the walk-forward test covers. */
export function testedGameweeks(snapshot: Pick<Snapshot, "bootstrap">): number[] {
  return settledGameweeks(snapshot.bootstrap.events).filter((gw) => gw >= FIRST_TESTED_GAMEWEEK);
}

/** One row of the page's table. Compact on purpose: it is a client component's props. */
export interface ProjectionRow {
  id: number;
  code: number;
  name: string;
  /** Club short name, position short name. */
  team: string;
  position: string;
  /** FPL's element type, 1 (goalkeeper) to 4 (forward): the position's colour. */
  positionId: number;
  /** Tenths of £1m. */
  price: number;
  /** "ARS (H)", two in a double, "No match" in a blank. */
  fixtures: string;
  /** The same matches as difficulty cells: none in a blank, two in a double. */
  week: { opponent: string; home: boolean; difficulty: number }[];
  /** 0 to 1; null in a blank. */
  startChance: number | null;
  minutes: number;
  points: number;
  points3: number;
  /** FPL's chance of playing, when it has flagged him (0 to 100). */
  flag: number | null;
}

/** The `count` players with the highest expected points next gameweek. */
export function projectionRows(snapshot: Pick<Snapshot, "bootstrap" | "fixtures">, projections: Projections, count = TABLE_SIZE): ProjectionRow[] {
  const elements = new Map(snapshot.bootstrap.elements.map((e) => [e.id, e]));
  const teams = new Map(snapshot.bootstrap.teams.map((t) => [t.id, t.short_name]));
  const positions = new Map(snapshot.bootstrap.element_types.map((t) => [t.id, t.singular_name_short]));
  const weekOf = (team: number) =>
    snapshot.fixtures
      .filter((f) => f.event === projections.gameweek && (f.team_h === team || f.team_a === team))
      .sort((a, b) => (a.kickoff_time ?? "").localeCompare(b.kickoff_time ?? "") || a.id - b.id)
      .map((f) =>
        f.team_h === team
          ? { opponent: teams.get(f.team_a) ?? "?", home: true, difficulty: f.team_h_difficulty }
          : { opponent: teams.get(f.team_h) ?? "?", home: false, difficulty: f.team_a_difficulty },
      );
  return projections.players
    .map(publish)
    .sort((a, b) => b.points - a.points || b.points3 - a.points3 || a.id - b.id)
    .slice(0, count)
    .flatMap((p) => {
      const element = elements.get(p.id);
      if (!element) return [];
      const week = weekOf(element.team);
      return [
        {
          id: p.id,
          code: element.code,
          name: element.web_name,
          team: teams.get(element.team) ?? "",
          position: positions.get(element.element_type) ?? "",
          positionId: element.element_type,
          price: element.now_cost,
          fixtures: week.map((f) => `${f.opponent} (${f.home ? "H" : "A"})`).join(", ") || "No match",
          week,
          startChance: p.startChance,
          minutes: Math.round(p.minutes),
          points: p.points,
          points3: p.points3,
          flag: element.chance_of_playing_next_round !== null && element.chance_of_playing_next_round < 100 ? element.chance_of_playing_next_round : null,
        },
      ];
    });
}

export interface ProjectionsPage {
  /** "2026-27"; null before the season's first deadline is known. */
  season: string | null;
  /** The model's run for the next gameweek; null when no gameweek is next. */
  projections: Projections | null;
  rows: ProjectionRow[];
  /** This season's walk-forward test; null until a gameweek from FIRST_TESTED_GAMEWEEK on is settled. */
  test: WalkForward | null;
  record: GradedRecord;
}

const runs = new WeakMap<object, Projections | null>();

/** The model's run for the next gameweek, made once per snapshot: the Expected points page, /projections.json, the tools data and the player pages all read this one. */
export function nextProjections(snapshot: Snapshot): Projections | null {
  if (!runs.has(snapshot)) runs.set(snapshot, projectSnapshot(snapshot));
  return runs.get(snapshot) ?? null;
}

/** What a player page shows of a projection (player-figures.tsx): the gameweek, its expected points, the three-gameweek figure, the start chance as a whole percent (null in a blank), and how many gameweeks the third figure covers when fewer than three are left. */
export type PlayerExpected = [gameweek: number, points: number, points3: number, start: number | null, weeks?: number];

const expected = new WeakMap<object, Map<number, PlayerExpected>>();

/** Every player's published figures for his own page, by id; empty when no gameweek is next. A player the model didn't project is absent. */
export function playerExpected(snapshot: Snapshot): ReadonlyMap<number, PlayerExpected> {
  let map = expected.get(snapshot);
  if (!map) {
    const projections = nextProjections(snapshot);
    map = new Map(
      (projections?.players ?? []).map((p) => {
        const out = publish(p);
        const figures: PlayerExpected = [projections!.gameweek, out.points, out.points3, out.startChance === null ? null : Math.round(out.startChance * 100)];
        // Left out in most of the season: there is a page per player.
        if (projections!.gameweeks.length < HORIZON) figures.push(projections!.gameweeks.length);
        return [p.id, figures];
      }),
    );
    expected.set(snapshot, map);
  }
  return map;
}

const pages = new WeakMap<object, ProjectionsPage>();

/** Everything the page shows, worked out once per snapshot. */
export function buildProjectionsPage(snapshot: Snapshot, archiveDir: string = projectionArchiveDir()): ProjectionsPage {
  const cached = pages.get(snapshot);
  if (cached) return cached;
  const season = seasonOfEvents(snapshot.bootstrap.events);
  const projections = nextProjections(snapshot);
  const tested = testedGameweeks(snapshot);
  const test = tested.length ? walkForward(snapshot, tested) : null;
  const page: ProjectionsPage = {
    season,
    projections,
    rows: projections ? projectionRows(snapshot, projections) : [],
    test: test && test.gameweeks.length ? test : null,
    record: gradeRecords(season ? loadDeadlineRecords(archiveDir, season) : [], snapshot),
  };
  pages.set(snapshot, page);
  return page;
}
