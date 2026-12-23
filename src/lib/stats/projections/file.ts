// The projections as the build writes them to /projections.json: one compact
// row per player, with the column names beside them (like PLAYER_FIELDS in
// ../tools.ts). Anything that reads it treats it as optional: `decode` returns
// null for a missing, older or malformed file rather than throwing.

import { seasonOfEvents } from "../../fpl/deadline-archive";
import { FIRST_PROJECTED_GAMEWEEK, HORIZON_WEIGHTS, PROJECTION_MODEL, PROJECTIONS_SEASON } from "./constants";
import { project, type PlayerProjection, type Projections } from "./engine";
import { liveInput, type ProjectionSnapshot } from "./from-snapshot";

export const PROJECTIONS_FILE_VERSION = 1;
export const PROJECTIONS_FILE_PATH = "/projections.json";

export const PROJECTION_FIELDS = ["id", "start", "minutes", "points", "points3"] as const;

export interface ProjectionsFile {
  v: typeof PROJECTIONS_FILE_VERSION;
  /** The model's version (PROJECTION_MODEL). */
  model: string;
  generatedAt: string;
  /** The gameweek projected; null when FPL names no next gameweek. */
  gameweek: number | null;
  /** The gameweeks `points3` covers, and how much each counts. */
  gameweeks: number[];
  weights: number[];
  fields: readonly string[];
  /** `[id, start chance 0 to 1 or null in a blank, expected minutes, expected points, three-gameweek weighted points]`. */
  players: (number | null)[][];
}

/** One player's published projection. */
export interface PublishedProjection {
  id: number;
  /** Chance he starts, 0 to 1; null when his club has no match in the gameweek. */
  startChance: number | null;
  minutes: number;
  points: number;
  /** Weighted expected points over the next three gameweeks (HORIZON_WEIGHTS). */
  points3: number;
}

const round = (value: number, places: number) => {
  const scale = 10 ** places;
  return Math.round(value * scale) / scale;
};

/** A projection rounded the way it is published and archived: nobody should read meaning into more digits. */
export function publish(projection: PlayerProjection): PublishedProjection {
  return {
    id: projection.id,
    startChance: projection.next.startChance === null ? null : round(projection.next.startChance, 3),
    minutes: round(projection.next.minutes, 1),
    points: round(projection.next.points, 2),
    points3: round(projection.weighted, 2),
  };
}

/**
 * Why there are no expected points to show, or null when there are some:
 *
 * - `over`: FPL names no next gameweek.
 * - `constants`: the model's constants haven't been checked for this season
 *   (PROJECTIONS_SEASON). FPL changes its scoring in the summer, so last
 *   season's numbers may be wrong without looking it.
 * - `early`: too little of the season has been played to rate the clubs, and
 *   every player would read as the average for his position and price.
 */
export type NoProjectionsReason = "over" | "constants" | "early";

export function whyNoProjections({ bootstrap }: Pick<ProjectionSnapshot, "bootstrap">): NoProjectionsReason | null {
  const next = bootstrap.events.find((e) => e.is_next);
  if (!next) return "over";
  const season = seasonOfEvents(bootstrap.events);
  if (season !== null && season !== PROJECTIONS_SEASON) return "constants";
  return next.id < FIRST_PROJECTED_GAMEWEEK ? "early" : null;
}

/** The model run on the snapshot as it stands; null when there is nothing it can honestly project (whyNoProjections). */
export function projectSnapshot(snapshot: ProjectionSnapshot): Projections | null {
  if (whyNoProjections(snapshot)) return null;
  const input = liveInput(snapshot);
  return input ? project(input) : null;
}

export function buildProjectionsFile(projections: Projections | null, generatedAt: string): ProjectionsFile {
  return {
    v: PROJECTIONS_FILE_VERSION,
    model: PROJECTION_MODEL,
    generatedAt,
    gameweek: projections?.gameweek ?? null,
    gameweeks: projections?.gameweeks ?? [],
    weights: HORIZON_WEIGHTS.slice(0, projections?.gameweeks.length ?? 0),
    fields: PROJECTION_FIELDS,
    players: (projections?.players ?? []).map((p) => {
      const out = publish(p);
      return [out.id, out.startChance, out.minutes, out.points, out.points3];
    }),
  };
}

export interface DecodedProjections {
  model: string;
  generatedAt: string;
  gameweek: number | null;
  gameweeks: number[];
  weights: number[];
  players: Map<number, PublishedProjection>;
}

const isNumber = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);

/**
 * Reads /projections.json. Null when it isn't a projections file this code
 * understands: callers carry on without projections. Columns are found by
 * name, so a column added later doesn't break an older reader.
 */
export function decodeProjectionsFile(json: unknown): DecodedProjections | null {
  if (typeof json !== "object" || json === null) return null;
  const file = json as Partial<ProjectionsFile>;
  if (file.v !== PROJECTIONS_FILE_VERSION || !Array.isArray(file.fields) || !Array.isArray(file.players)) return null;
  const at = (name: string) => file.fields!.indexOf(name);
  const [id, start, minutes, points, points3] = PROJECTION_FIELDS.map(at);
  if (id < 0 || points < 0) return null;
  const players = new Map<number, PublishedProjection>();
  for (const row of file.players) {
    if (!Array.isArray(row) || !isNumber(row[id]) || !isNumber(row[points])) return null;
    players.set(row[id], {
      id: row[id],
      startChance: isNumber(row[start]) ? row[start] : null,
      minutes: isNumber(row[minutes]) ? row[minutes] : 0,
      points: row[points],
      points3: isNumber(row[points3]) ? row[points3] : row[points],
    });
  }
  return {
    model: typeof file.model === "string" ? file.model : "",
    generatedAt: typeof file.generatedAt === "string" ? file.generatedAt : "",
    gameweek: isNumber(file.gameweek) ? file.gameweek : null,
    gameweeks: Array.isArray(file.gameweeks) ? file.gameweeks.filter(isNumber) : [],
    weights: Array.isArray(file.weights) ? file.weights.filter(isNumber) : [],
    players,
  };
}

