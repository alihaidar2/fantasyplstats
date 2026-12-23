// The deadline archive: what FPL showed just before each gameweek's deadline.
//
// FPL's API only ever holds today's figures. Its own expected points, the
// injury flags and news, prices, ownership, the transfers made since the last
// deadline, set-piece orders and fixture difficulty are all overwritten as the
// season moves on, so a forecast can only be graded honestly against a copy
// taken before the deadline. This file defines that copy: one record per
// gameweek, written by scripts/archive-deadline.ts and kept on the `data`
// branch (docs/deadline-archive.md).
//
// The record is compact: players, clubs and fixtures are rows of plain values
// with the column names written once beside them (like PLAYER_FIELDS in
// src/lib/stats/tools.ts). A reader looks columns up by name in the file's own
// list, so a column added later never breaks an older record: it reads as null.
//
// Framework-free and without file access, like the rest of this folder.

import { z } from "zod";
import { bootstrapSchema, decimalString, elementSchema, teamSchema, type Fixture, type FplEvent } from "./schemas";

export const DEADLINE_ARCHIVE_VERSION = 1;

/** The branch the records are kept on, and the folder inside it. */
export const DEADLINE_ARCHIVE_BRANCH = "data";
export const DEADLINE_ARCHIVE_FOLDER = "deadlines";

// ─── What is read from FPL ──────────────────────────────────────────────────

const optionalDecimal = decimalString.nullable().optional();
const optionalInt = z.number().int().nullable().optional();

/**
 * A player as the archive reads it: everything the site's own schema checks,
 * plus the forward-looking fields the site doesn't keep. The extra ones are
 * optional, so the day FPL drops or renames one the archive still writes the
 * rest (that column is null, and the script warns).
 */
export const archiveElementSchema = elementSchema.extend({
  code: optionalInt,
  chance_of_playing_this_round: z.number().int().min(0).max(100).nullable().optional(),
  ep_this: optionalDecimal,
  ep_next: optionalDecimal,
  event_points: optionalInt,
  /** Season totals; the `_event` pair counts since the last deadline. */
  transfers_in: optionalInt,
  transfers_out: optionalInt,
  /** FPL's own price-change gauge (2026/27). Undocumented: kept as sent, to study later. */
  price_change_percent: optionalDecimal,
  price_change_hourly_rate: z.number().nullable().optional(),
  price_change_projections: z
    .array(z.object({ offset: z.number().int(), projected_percent: decimalString, likelihood: z.number() }))
    .nullable()
    .optional(),
  price_change_locked_until: z.string().nullable().optional(),
  scout_risks: z.array(z.object({ property: z.string() })).nullable().optional(),
});

export const archiveTeamSchema = teamSchema.extend({
  strength: optionalInt,
  strength_overall_home: optionalInt,
  strength_overall_away: optionalInt,
  strength_attack_home: optionalInt,
  strength_attack_away: optionalInt,
  strength_defence_home: optionalInt,
  strength_defence_away: optionalInt,
});

export const archiveBootstrapSchema = bootstrapSchema.extend({
  teams: z.array(archiveTeamSchema).min(2),
  elements: z.array(archiveElementSchema).min(1),
  /** How many managers are playing: turns an ownership percentage into a count. */
  total_players: optionalInt,
});

export type ArchiveElement = z.infer<typeof archiveElementSchema>;
export type ArchiveTeam = z.infer<typeof archiveTeamSchema>;
export type ArchiveBootstrap = z.infer<typeof archiveBootstrapSchema>;

// ─── Tables: rows of values, with the column names beside them ──────────────

export type Columns = Record<string, z.ZodType>;
export type Row<C extends Columns> = { [K in keyof C]: z.infer<C[K]> };

export interface Table<C extends Columns> {
  fields: (keyof C & string)[];
  encode(rows: readonly Row<C>[]): unknown[][];
  /** Reads rows written with `fileFields`. A column the file lacks is null; one this code doesn't know is ignored. */
  decode(fileFields: readonly string[], rows: readonly (readonly unknown[])[], what: string): Row<C>[];
}

/** Also used by the daily price record (price-record.ts). */
export function table<C extends Columns>(columns: C): Table<C> {
  const fields = Object.keys(columns) as (keyof C & string)[];
  const schema = z.object(columns);
  return {
    fields,
    encode: (rows) => rows.map((row) => fields.map((field) => row[field])),
    decode: (fileFields, rows, what) => {
      const index = fields.map((field) => fileFields.indexOf(field));
      return rows.map((values, i) => {
        if (values.length !== fileFields.length) {
          throw new DeadlineArchiveError(`${what} row ${i} has ${values.length} values for ${fileFields.length} fields.`);
        }
        const row: Record<string, unknown> = {};
        fields.forEach((field, f) => {
          row[field] = index[f] < 0 ? null : values[index[f]];
        });
        const parsed = schema.safeParse(row);
        if (!parsed.success) {
          const issue = parsed.error.issues[0];
          throw new DeadlineArchiveError(`${what} row ${i}, ${issue.path.join(".")}: ${issue.message}`);
        }
        return parsed.data as Row<C>;
      });
    },
  };
}

export class DeadlineArchiveError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "DeadlineArchiveError";
  }
}

const int = z.number().int();
const num = z.number();
const nInt = int.nullable();
const nNum = num.nullable();
const nStr = z.string().nullable();

// Rules for these lists (docs/deadline-archive.md): add new columns at the end
// and make them nullable; never reuse a name for a different meaning; never
// remove one without raising DEADLINE_ARCHIVE_VERSION.

/** One row per player in bootstrap-static. Prices are FPL's integers (tenths of £1m); decimals are numbers. */
const PLAYERS = table({
  id: int.positive(),
  /** FPL's `code`: the same player across seasons. */
  code: nInt,
  webName: z.string(),
  team: int,
  /** `element_type`: 1 GK, 2 DEF, 3 MID, 4 FWD. */
  position: int,
  status: z.string(),
  news: z.string(),
  newsAdded: nStr,
  chanceThis: nInt,
  chanceNext: nInt,
  nowCost: int,
  costChangeEvent: int,
  costChangeStart: int,
  selectedByPercent: num,
  /** Season totals. */
  transfersIn: nInt,
  transfersOut: nInt,
  /** Since the previous deadline: the crowd's moves for this gameweek. */
  transfersInEvent: int,
  transfersOutEvent: int,
  priceChangePercent: nNum,
  priceChangeHourlyRate: nNum,
  /** FPL's `price_change_projections`, in `offset` order, each `[projected_percent, likelihood]`. */
  priceChangeProjections: z.array(z.tuple([num, num])).nullable(),
  priceChangeLockedUntil: nStr,
  /** FPL's own expected points: `ep_this` for the gameweek in play, `ep_next` for the one this record is for. */
  epThis: nNum,
  epNext: nNum,
  form: num,
  pointsPerGame: num,
  totalPoints: int,
  eventPoints: nInt,
  minutes: int,
  starts: int,
  goals: int,
  assists: int,
  cleanSheets: int,
  goalsConceded: int,
  yellowCards: int,
  redCards: int,
  saves: int,
  bonus: int,
  bps: int,
  defensiveContribution: int,
  influence: num,
  creativity: num,
  threat: num,
  ictIndex: num,
  xg: num,
  xa: num,
  xgi: num,
  xgc: num,
  /** 1 = first choice; null = no duty. */
  penaltiesOrder: nInt,
  directFreekicksOrder: nInt,
  cornersOrder: nInt,
  /** `scout_risks[].property`, such as "suspension_risk". */
  risks: z.array(z.string()).nullable(),
  /**
   * The site's own projection for this gameweek (docs/projections.md), frozen
   * here so it can be graded afterwards: chance of starting (0 to 1; null in
   * a blank), expected minutes, expected points, and the weighted expected
   * points of this gameweek and the two after. Null in records from before
   * they were added, and when a capture couldn't work them out.
   */
  startChance: nNum,
  xMins: nNum,
  xPts: nNum,
  xPts3: nNum,
});

const TEAMS = table({
  id: int.positive(),
  code: int,
  shortName: z.string(),
  strength: nInt,
  strengthOverallHome: nInt,
  strengthOverallAway: nInt,
  strengthAttackHome: nInt,
  strengthAttackAway: nInt,
  strengthDefenceHome: nInt,
  strengthDefenceAway: nInt,
});

/** Every fixture not yet started, this gameweek's first. `event` is null while a fixture is unscheduled. */
const FIXTURES = table({
  id: int.positive(),
  event: nInt,
  kickoff: nStr,
  teamH: int,
  teamA: int,
  /** FPL's difficulty rating (1 to 5) of the fixture for the home side, and for the away side. */
  difficultyH: int,
  difficultyA: int,
});

/** The fast-moving figures, kept from each earlier capture (see CAPTURE_SLOTS). */
const SERIES = table({
  id: int.positive(),
  transfersInEvent: int,
  transfersOutEvent: int,
  nowCost: int,
  selectedByPercent: num,
  status: z.string(),
  chanceNext: nInt,
  epNext: nNum,
  priceChangePercent: nNum,
});

/** The tracked managers' squads, counted per player. */
const MANAGER_ROWS = table({
  id: int.positive(),
  /** Managers who own the player (a Free Hit counts as the squad it hands back). */
  held: int,
  /** In the gameweek named beside the rows: managers who fielded him in their 15, started him, captained him. */
  owned: int,
  started: int,
  captained: int,
});

/** How many captured creators named each player. */
const CREATOR_ROWS = table({
  id: int.positive(),
  bought: int,
  sold: int,
  captained: int,
});

export const ARCHIVE_PLAYER_FIELDS = PLAYERS.fields;
export const ARCHIVE_TEAM_FIELDS = TEAMS.fields;
export const ARCHIVE_FIXTURE_FIELDS = FIXTURES.fields;
export const ARCHIVE_SERIES_FIELDS = SERIES.fields;

export type ArchivedPlayer = Parameters<typeof PLAYERS.encode>[0][number];
export type ArchivedTeam = Parameters<typeof TEAMS.encode>[0][number];
export type ArchivedFixture = Parameters<typeof FIXTURES.encode>[0][number];
export type ArchivedSeriesRow = Parameters<typeof SERIES.encode>[0][number];
export type ArchivedManagerRow = Parameters<typeof MANAGER_ROWS.encode>[0][number];
export type ArchivedCreatorRow = Parameters<typeof CREATOR_ROWS.encode>[0][number];

// ─── The record ─────────────────────────────────────────────────────────────

/** One earlier capture of the fast-moving figures. */
export interface SeriesCapture {
  /** Which of CAPTURE_SLOTS this is: the capture was the first taken at or inside that many hours before the deadline. */
  slot: number;
  at: string;
  rows: ArchivedSeriesRow[];
}

export interface ArchivedManagers {
  /** The gameweek the squads are from: the last one played. The next gameweek's teams aren't public before its deadline. */
  gameweek: number;
  /** When the teams were fetched. */
  generatedAt: string;
  /** Managers with a team that gameweek, and those whose standing squad is known. */
  managers: number;
  holders: number;
  rows: ArchivedManagerRow[];
}

export interface ArchivedCreators {
  /** When the calls file was last written. */
  updatedAt: string;
  /** Creators captured, and those who named a captain. */
  calls: number;
  captainCalls: number;
  rows: ArchivedCreatorRow[];
}

export interface DeadlineArchive {
  version: typeof DEADLINE_ARCHIVE_VERSION;
  /** "2026-27" */
  season: string;
  /** The gameweek whose deadline this was taken before. */
  gameweek: number;
  deadline: string;
  /** When the players, clubs and fixtures below were read from FPL: the last capture before the deadline. */
  generatedAt: string;
  game: {
    /** Managers playing FPL. */
    totalManagers: number | null;
    /** Transfers made, and chips activated, for this gameweek so far. */
    transfersMade: number | null;
    chipPlays: Record<string, number>;
  };
  players: ArchivedPlayer[];
  teams: ArchivedTeam[];
  fixtures: ArchivedFixture[];
  managers: ArchivedManagers | null;
  creators: ArchivedCreators | null;
  /** Earlier captures of the fast-moving figures, oldest first. */
  series: SeriesCapture[];
  /** Which model made the players' `startChance`, `xMins`, `xPts` and `xPts3`; null or absent when they are null. */
  projections?: ArchivedProjectionInfo | null;
}

export interface ArchivedProjectionInfo {
  /** The model's version (PROJECTION_MODEL in src/lib/stats/projections/constants.ts). */
  model: string;
  /** When the match histories it read were fetched (the deploy's last snapshot); the rest was read at `generatedAt`. */
  historyAt: string;
}

/** One player's projection as the record keeps it. */
export interface ArchivedProjection {
  startChance: number | null;
  xMins: number;
  xPts: number;
  xPts3: number;
}

const isoTime = z.iso.datetime({ offset: true });
const rows = z.array(z.array(z.unknown()));
const fields = z.array(z.string().min(1)).min(1);

/** The file as written: the same record with every table as rows of values. */
const storedSchema = z.object({
  version: z.literal(DEADLINE_ARCHIVE_VERSION),
  season: z.string().regex(/^\d{4}-\d{2}$/),
  gameweek: z.number().int().min(1).max(38),
  deadline: isoTime,
  generatedAt: isoTime,
  game: z.object({
    totalManagers: nInt,
    transfersMade: nInt,
    chipPlays: z.record(z.string(), int),
  }),
  playerFields: fields,
  players: rows,
  teamFields: fields,
  teams: rows,
  fixtureFields: fields,
  fixtures: rows,
  managers: z
    .object({ gameweek: int, generatedAt: isoTime, managers: int, holders: int, fields, rows })
    .nullable(),
  creators: z.object({ updatedAt: isoTime, calls: int, captainCalls: int, fields, rows }).nullable(),
  seriesFields: fields,
  series: z.array(z.object({ slot: num, at: isoTime, rows })),
  projections: z.object({ model: z.string().min(1), historyAt: isoTime }).nullable().optional(),
});

/** `<dir>/deadlines/2026-27/gw17.json`, where `dir` is a checkout of the data branch. */
export function deadlineArchivePath(dir: string, season: string, gameweek: number): string {
  return `${dir}/${DEADLINE_ARCHIVE_FOLDER}/${season}/gw${String(gameweek).padStart(2, "0")}.json`;
}

/**
 * `<dir>/deadlines/2026-27/gw17-tools.json`: the site's own /tools/data.json
 * as it would have been built at the same moment (src/lib/stats/tools-data.ts),
 * kept whole so the planner's sums can be run again on it.
 */
export function deadlineToolsPath(dir: string, season: string, gameweek: number): string {
  return deadlineArchivePath(dir, season, gameweek).replace(/\.json$/, "-tools.json");
}

/**
 * The file's text: one row per line, so the file reads well, and one capture
 * differs from the next only in the lines that changed (which is what Git
 * stores).
 */
export function serializeDeadlineArchive(archive: DeadlineArchive): string {
  const lines = (table: unknown[][], indent = "") =>
    table.length ? `[\n${table.map((row) => `${indent}${JSON.stringify(row)}`).join(",\n")}\n${indent}]` : "[]";
  const head = (value: unknown) => JSON.stringify(value);
  const managers = archive.managers
    ? `{"gameweek":${archive.managers.gameweek},"generatedAt":${head(archive.managers.generatedAt)},"managers":${archive.managers.managers},"holders":${archive.managers.holders},"fields":${head(MANAGER_ROWS.fields)},"rows":${lines(MANAGER_ROWS.encode(archive.managers.rows))}}`
    : "null";
  const creators = archive.creators
    ? `{"updatedAt":${head(archive.creators.updatedAt)},"calls":${archive.creators.calls},"captainCalls":${archive.creators.captainCalls},"fields":${head(CREATOR_ROWS.fields)},"rows":${lines(CREATOR_ROWS.encode(archive.creators.rows))}}`
    : "null";
  const series = archive.series.length
    ? `[\n${archive.series
        .map((c) => `{"slot":${c.slot},"at":${head(c.at)},"rows":${lines(SERIES.encode(c.rows))}}`)
        .join(",\n")}\n]`
    : "[]";
  return [
    "{",
    `"version":${archive.version},`,
    `"season":${head(archive.season)},`,
    `"gameweek":${archive.gameweek},`,
    `"deadline":${head(archive.deadline)},`,
    `"generatedAt":${head(archive.generatedAt)},`,
    `"game":${head(archive.game)},`,
    `"playerFields":${head(PLAYERS.fields)},`,
    `"players":${lines(PLAYERS.encode(archive.players))},`,
    `"teamFields":${head(TEAMS.fields)},`,
    `"teams":${lines(TEAMS.encode(archive.teams))},`,
    `"fixtureFields":${head(FIXTURES.fields)},`,
    `"fixtures":${lines(FIXTURES.encode(archive.fixtures))},`,
    `"managers":${managers},`,
    `"creators":${creators},`,
    `"seriesFields":${head(SERIES.fields)},`,
    `"series":${series},`,
    `"projections":${head(archive.projections ?? null)}`,
    "}",
    "",
  ].join("\n");
}

/** Reads a record from parsed JSON. Throws DeadlineArchiveError when it isn't one. */
export function parseDeadlineArchive(json: unknown): DeadlineArchive {
  const parsed = storedSchema.safeParse(json);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    throw new DeadlineArchiveError(`Not a deadline archive record: ${issue.path.join(".") || "(root)"}: ${issue.message}`);
  }
  const file = parsed.data;
  return {
    version: file.version,
    season: file.season,
    gameweek: file.gameweek,
    deadline: file.deadline,
    generatedAt: file.generatedAt,
    game: file.game,
    players: PLAYERS.decode(file.playerFields, file.players, "players"),
    teams: TEAMS.decode(file.teamFields, file.teams, "teams"),
    fixtures: FIXTURES.decode(file.fixtureFields, file.fixtures, "fixtures"),
    managers: file.managers && {
      gameweek: file.managers.gameweek,
      generatedAt: file.managers.generatedAt,
      managers: file.managers.managers,
      holders: file.managers.holders,
      rows: MANAGER_ROWS.decode(file.managers.fields, file.managers.rows, "managers"),
    },
    creators: file.creators && {
      updatedAt: file.creators.updatedAt,
      calls: file.creators.calls,
      captainCalls: file.creators.captainCalls,
      rows: CREATOR_ROWS.decode(file.creators.fields, file.creators.rows, "creators"),
    },
    series: file.series.map((capture) => ({
      slot: capture.slot,
      at: capture.at,
      rows: SERIES.decode(file.seriesFields, capture.rows, `series ${capture.slot}`),
    })),
    projections: file.projections ?? null,
  };
}

// ─── When to capture ────────────────────────────────────────────────────────

/**
 * Hours before the deadline at which the fast-moving figures are kept. The
 * first capture at or inside each mark is stored in `series`; the record's own
 * tables are always the newest capture.
 *
 * Why these: three days out most of the week's news has yet to land, one day
 * out the press conferences are done, and six hours out is the morning of the
 * deadline. With the record itself (the last capture, minutes before the
 * deadline) that gives four points on each player's transfer curve. Each kept
 * capture adds about 8 KB gzipped (nine values a player) to a record of about
 * 62 KB, so three keep a gameweek near 80 KB; a fourth and fifth would not
 * tell a model much more. Every capture, including each one of the final
 * stretch, also stays in the data branch's Git history.
 */
export const CAPTURE_SLOTS = [72, 24, 6] as const;

/** From this many hours before the deadline, every run captures. */
export const FINAL_WINDOW_HOURS = 3;
/** A run that starts this close to the deadline waits for the final stretch instead of ending. */
export const HOLD_WINDOW_HOURS = 4;
export const FINAL_INTERVAL_MINUTES = 20;
/** The last capture is aimed this long before the deadline (bootstrap-static is cached for 5 minutes). */
export const FINAL_LEAD_MINUTES = 4;

const HOUR = 3_600_000;
const MINUTE = 60_000;

type DeadlineEvent = Pick<FplEvent, "id" | "deadline_time" | "is_next" | "is_current">;

/** "2026-27", from the first deadline of the season. Null when gameweek 1 has no deadline. */
export function seasonOfEvents(events: readonly Pick<FplEvent, "id" | "deadline_time">[]): string | null {
  const first = events.find((e) => e.id === 1)?.deadline_time;
  if (!first) return null;
  const start = new Date(first).getUTCFullYear();
  return `${start}-${String((start + 1) % 100).padStart(2, "0")}`;
}

/** The gameweek FPL says is next, with its deadline. Null at the end of the season or while it has no deadline. */
export function nextDeadline(events: readonly DeadlineEvent[]): { gameweek: number; deadline: Date } | null {
  const next = events.find((e) => e.is_next);
  if (!next?.deadline_time) return null;
  const deadline = new Date(next.deadline_time);
  return Number.isNaN(deadline.getTime()) ? null : { gameweek: next.id, deadline };
}

export type CapturePlan =
  | {
      action: "capture";
      gameweek: number;
      deadline: Date;
      hoursLeft: number;
      /** The mark this capture is the first for, to add to `series`; null when that mark already has one. */
      slot: number | null;
      reason: string;
    }
  | {
      action: "skip";
      /** Set when FPL names a next gameweek. */
      gameweek?: number;
      deadline?: Date;
      /** The deadline has passed: nothing may be written for this gameweek any more. */
      passed?: boolean;
      reason: string;
    };

export interface PlanArgs {
  events: readonly DeadlineEvent[];
  now: Date;
  /** The record already kept for the next gameweek, if any. */
  previous: Pick<DeadlineArchive, "gameweek" | "series"> | null;
  /** Capture now whatever the marks say. Never after the deadline. */
  force?: boolean;
}

/**
 * Whether to capture now. The rule that matters most: only for the gameweek
 * FPL still calls next, and only while its deadline is ahead. Once it has
 * passed, FPL's figures describe the gameweek in play, and writing them would
 * destroy the record.
 */
export function planDeadlineCapture({ events, now, previous, force = false }: PlanArgs): CapturePlan {
  const next = nextDeadline(events);
  if (!next) return { action: "skip", reason: "FPL names no next gameweek with a deadline (the season is over, or not yet set up)." };
  const { gameweek, deadline } = next;
  const left = deadline.getTime() - now.getTime();
  if (left <= 0) {
    return {
      action: "skip",
      gameweek,
      deadline,
      passed: true,
      reason: `Gameweek ${gameweek}'s deadline (${deadline.toISOString()}) has passed and FPL hasn't moved to the next gameweek yet: nothing is written.`,
    };
  }
  const hoursLeft = left / HOUR;
  const taken = new Set(previous?.gameweek === gameweek ? previous.series.map((c) => c.slot) : []);
  // The mark this moment falls under: the smallest one not yet behind us.
  const current = [...CAPTURE_SLOTS].sort((a, b) => a - b).find((slot) => hoursLeft <= slot) ?? null;
  const slot = current !== null && !taken.has(current) ? current : null;
  const about = `${hoursLeft.toFixed(1)} hours before gameweek ${gameweek}'s deadline`;

  if (force) return { action: "capture", gameweek, deadline, hoursLeft, slot, reason: `${about}: forced.` };
  if (current === null) {
    return { action: "skip", gameweek, deadline, reason: `${about}: the first capture is taken ${CAPTURE_SLOTS[0]} hours before.` };
  }
  if (hoursLeft <= FINAL_WINDOW_HOURS) {
    return { action: "capture", gameweek, deadline, hoursLeft, slot, reason: `${about}: the final stretch, every run captures.` };
  }
  if (slot !== null) {
    return { action: "capture", gameweek, deadline, hoursLeft, slot, reason: `${about}: the ${slot}-hour capture.` };
  }
  return { action: "skip", gameweek, deadline, reason: `${about}: the ${current}-hour capture is already kept.` };
}

/**
 * How long a run should wait before capturing again, in seconds, or null to
 * end. GitHub's schedule is hourly at best and often late, so a run that finds
 * the deadline close stays alive instead: it waits for the final stretch,
 * captures every FINAL_INTERVAL_MINUTES, and aims its last capture
 * FINAL_LEAD_MINUTES before the deadline.
 */
export function secondsUntilNextCapture(deadline: Date, now: Date): number | null {
  const left = deadline.getTime() - now.getTime();
  if (left > HOLD_WINDOW_HOURS * HOUR) return null;
  if (left > FINAL_WINDOW_HOURS * HOUR) return Math.ceil((left - FINAL_WINDOW_HOURS * HOUR) / 1000) + 1;
  const untilLast = left - FINAL_LEAD_MINUTES * MINUTE;
  // Less than a minute to the last slot: the capture just taken is the last.
  if (untilLast < MINUTE) return null;
  return Math.ceil(Math.min(FINAL_INTERVAL_MINUTES * MINUTE, untilLast) / 1000);
}

/**
 * A gameweek whose deadline passed in the last day, for the caller to check a
 * record exists: once it has passed, a missing record can't be made.
 */
export function justPassedDeadline(events: readonly DeadlineEvent[], now: Date): { gameweek: number; deadline: Date } | null {
  const passed = events
    .filter((e) => e.deadline_time)
    .map((e) => ({ gameweek: e.id, deadline: new Date(e.deadline_time!) }))
    .filter((e) => e.deadline <= now && now.getTime() - e.deadline.getTime() <= 24 * HOUR)
    .sort((a, b) => b.deadline.getTime() - a.deadline.getTime());
  return passed[0] ?? null;
}

// ─── Building a record ──────────────────────────────────────────────────────

const toNumber = (value: string | null | undefined): number | null => (value == null ? null : Number(value));

export function toArchivedPlayer(e: ArchiveElement): ArchivedPlayer {
  return {
    id: e.id,
    code: e.code ?? null,
    webName: e.web_name,
    team: e.team,
    position: e.element_type,
    status: e.status,
    news: e.news,
    newsAdded: e.news_added ?? null,
    chanceThis: e.chance_of_playing_this_round ?? null,
    chanceNext: e.chance_of_playing_next_round,
    nowCost: e.now_cost,
    costChangeEvent: e.cost_change_event,
    costChangeStart: e.cost_change_start,
    selectedByPercent: Number(e.selected_by_percent),
    transfersIn: e.transfers_in ?? null,
    transfersOut: e.transfers_out ?? null,
    transfersInEvent: e.transfers_in_event,
    transfersOutEvent: e.transfers_out_event,
    priceChangePercent: toNumber(e.price_change_percent),
    priceChangeHourlyRate: e.price_change_hourly_rate ?? null,
    priceChangeProjections: e.price_change_projections
      ? [...e.price_change_projections]
          .sort((a, b) => a.offset - b.offset)
          .map((p): [number, number] => [Number(p.projected_percent), p.likelihood])
      : null,
    priceChangeLockedUntil: e.price_change_locked_until ?? null,
    epThis: toNumber(e.ep_this),
    epNext: toNumber(e.ep_next),
    form: Number(e.form),
    pointsPerGame: Number(e.points_per_game),
    totalPoints: e.total_points,
    eventPoints: e.event_points ?? null,
    minutes: e.minutes,
    starts: e.starts,
    goals: e.goals_scored,
    assists: e.assists,
    cleanSheets: e.clean_sheets,
    goalsConceded: e.goals_conceded,
    yellowCards: e.yellow_cards,
    redCards: e.red_cards,
    saves: e.saves,
    bonus: e.bonus,
    bps: e.bps,
    defensiveContribution: e.defensive_contribution,
    influence: Number(e.influence),
    creativity: Number(e.creativity),
    threat: Number(e.threat),
    ictIndex: Number(e.ict_index),
    xg: Number(e.expected_goals),
    xa: Number(e.expected_assists),
    xgi: Number(e.expected_goal_involvements),
    xgc: Number(e.expected_goals_conceded),
    penaltiesOrder: e.penalties_order,
    directFreekicksOrder: e.direct_freekicks_order,
    cornersOrder: e.corners_and_indirect_freekicks_order,
    risks: e.scout_risks ? e.scout_risks.map((r) => r.property) : null,
    // Filled by buildDeadlineArchive when the capture has projections.
    startChance: null,
    xMins: null,
    xPts: null,
    xPts3: null,
  };
}

function toArchivedTeam(t: ArchiveTeam): ArchivedTeam {
  return {
    id: t.id,
    code: t.code,
    shortName: t.short_name,
    strength: t.strength ?? null,
    strengthOverallHome: t.strength_overall_home ?? null,
    strengthOverallAway: t.strength_overall_away ?? null,
    strengthAttackHome: t.strength_attack_home ?? null,
    strengthAttackAway: t.strength_attack_away ?? null,
    strengthDefenceHome: t.strength_defence_home ?? null,
    strengthDefenceAway: t.strength_defence_away ?? null,
  };
}

function toSeriesRow(p: ArchivedPlayer): ArchivedSeriesRow {
  return {
    id: p.id,
    transfersInEvent: p.transfersInEvent,
    transfersOutEvent: p.transfersOutEvent,
    nowCost: p.nowCost,
    selectedByPercent: p.selectedByPercent,
    status: p.status,
    chanceNext: p.chanceNext,
    epNext: p.epNext,
    priceChangePercent: p.priceChangePercent,
  };
}

/** Fixtures still to start: this gameweek's first, then later ones by gameweek and kickoff, unscheduled last. */
function toArchivedFixtures(fixtures: readonly Fixture[], gameweek: number): ArchivedFixture[] {
  const rank = (f: Fixture) => (f.event === null ? 99 : f.event);
  return fixtures
    .filter((f) => !f.started && !f.finished && !f.finished_provisional && (f.event === null || f.event >= gameweek))
    .sort((a, b) => rank(a) - rank(b) || (a.kickoff_time ?? "").localeCompare(b.kickoff_time ?? "") || a.id - b.id)
    .map((f) => ({
      id: f.id,
      event: f.event,
      kickoff: f.kickoff_time,
      teamH: f.team_h,
      teamA: f.team_a,
      difficultyH: f.team_h_difficulty,
      difficultyA: f.team_a_difficulty,
    }));
}

export interface BuildArgs {
  bootstrap: ArchiveBootstrap;
  fixtures: readonly Fixture[];
  /** When FPL was read. Must be before the deadline. */
  now: Date;
  /** From planDeadlineCapture: the mark to add to `series`, or null. */
  slot: number | null;
  /** The gameweek's record so far: its earlier captures are carried over. */
  previous: DeadlineArchive | null;
  managers?: ArchivedManagers | null;
  creators?: ArchivedCreators | null;
  /**
   * The site's projections for this gameweek, by player id, worked out from
   * the same read of FPL (scripts/deadline-archiver.ts). Null or absent
   * leaves the four projection columns null.
   */
  projections?: { info: ArchivedProjectionInfo; players: ReadonlyMap<number, ArchivedProjection> } | null;
}

/**
 * The record for the gameweek FPL calls next, from data read at `now`. Throws
 * DeadlineArchiveError rather than build a record that isn't a view from
 * before the deadline: no next gameweek, the deadline passed, or one of the
 * gameweek's matches already under way.
 */
export function buildDeadlineArchive(args: BuildArgs): DeadlineArchive {
  const { bootstrap, fixtures, now, slot } = args;
  const next = nextDeadline(bootstrap.events);
  if (!next) throw new DeadlineArchiveError("FPL names no next gameweek with a deadline.");
  const { gameweek, deadline } = next;
  if (now >= deadline) {
    throw new DeadlineArchiveError(`Gameweek ${gameweek}'s deadline (${deadline.toISOString()}) has passed.`);
  }
  const started = fixtures.find((f) => f.event === gameweek && (f.started || f.finished_provisional || f.finished));
  if (started) throw new DeadlineArchiveError(`Gameweek ${gameweek} has already started (fixture ${started.id}).`);
  const season = seasonOfEvents(bootstrap.events);
  if (!season) throw new DeadlineArchiveError("Can't tell which season this is: gameweek 1 has no deadline.");

  const event = bootstrap.events.find((e) => e.id === gameweek)!;
  const projected = args.projections ?? null;
  const players = [...bootstrap.elements]
    .sort((a, b) => a.id - b.id)
    .map(toArchivedPlayer)
    .map((player) => ({ ...player, ...(projected?.players.get(player.id) ?? {}) }));
  const previous =
    args.previous && args.previous.season === season && args.previous.gameweek === gameweek ? args.previous : null;
  const series = [...(previous?.series ?? [])];
  if (slot !== null && !series.some((c) => c.slot === slot)) {
    series.push({ slot, at: now.toISOString(), rows: players.map(toSeriesRow) });
  }
  series.sort((a, b) => a.at.localeCompare(b.at));

  return {
    version: DEADLINE_ARCHIVE_VERSION,
    season,
    gameweek,
    deadline: deadline.toISOString(),
    generatedAt: now.toISOString(),
    game: {
      totalManagers: bootstrap.total_players ?? null,
      transfersMade: event.transfers_made ?? null,
      chipPlays: Object.fromEntries(event.chip_plays.map((c) => [c.chip_name, c.num_played])),
    },
    players,
    teams: [...bootstrap.teams].sort((a, b) => a.id - b.id).map(toArchivedTeam),
    fixtures: toArchivedFixtures(fixtures, gameweek),
    managers: args.managers ?? null,
    creators: args.creators ?? null,
    series,
    projections: projected?.info ?? null,
  };
}

/** Player columns that are null for every player: FPL has stopped sending them, or renamed them. */
export function emptyPlayerColumns(archive: Pick<DeadlineArchive, "players">): string[] {
  // Null for some players by design.
  // The projection columns are the site's own, not FPL's: the capture says so itself when it has none.
  const sparse = new Set([
    "newsAdded",
    "chanceThis",
    "chanceNext",
    "priceChangeLockedUntil",
    "penaltiesOrder",
    "directFreekicksOrder",
    "cornersOrder",
    "startChance",
    "xMins",
    "xPts",
    "xPts3",
  ]);
  return ARCHIVE_PLAYER_FIELDS.filter(
    (field) => !sparse.has(field) && archive.players.length > 0 && archive.players.every((p) => p[field] === null),
  );
}
