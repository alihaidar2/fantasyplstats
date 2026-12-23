// What two large groups of FPL's best managers own, counted, with nobody
// named: the managers ranked 1 to 1,000 overall, and "proven" managers with
// several top-10k finishes in earlier seasons. docs/top-managers.md.
//
// One small file per gameweek holds counts per player and nothing about any
// manager: no names, team names or entry ids. The ids are needed while
// counting, so they live in a separate members file (membersSchema) that is
// kept out of the repository, the data branch and the site.
//
// Pure apart from the client passed in: scripts/fetch-top-managers.ts does the
// reading and writing.

import { z } from "zod";
import { FplRequestError, seasonOfEvents, STANDINGS_PAGE_SIZE, type Bootstrap, type EntryHistory, type EntryPicks, type FplEntryClient, type FplLeagueClient } from "../fpl";
import { movesOf } from "./team-stats";
import { toManagerGameweek, type ManagerGameweek } from "./teams";

export const TOP_MANAGERS_VERSION = 1;
/** The folder on the data branch. */
export const TOP_MANAGERS_FOLDER = "top-managers";

/** FPL's Overall league: every team in the game, in rank order. Checked against `league.name` on every read. */
export const OVERALL_LEAGUE_ID = 314;
export const TOP_GROUP_SIZE = 1000;

/**
 * The proven group is found among the first teams registered for the season:
 * entry ids 1 to this. FPL numbers teams in the order they sign up, so these
 * were made in the first minute the game was open, four weeks before a ball
 * was kicked. That makes the pool blind to how anyone is doing this season
 * (a pool taken from the current leaders would not be), and it is a rich
 * one, because people who care sign up first.
 */
export const PROVEN_POOL_SIZE = 2500;
/** A finish this high, in this many earlier seasons, counts as proven. */
export const PROVEN_RANK = 10_000;
export const PROVEN_MIN_FINISHES = 3;

/** A file is written only when at least this share of a group could be read. */
export const MIN_GROUP_COVERAGE = 0.95;
/** FPL opens the new teams some minutes after a deadline: wait this long before asking. */
export const CAPTURE_DELAY_MINUTES = 40;

/** After reading a gameweek's teams and failing to keep the result, wait this long before the next 2,700 requests. */
export const RETRY_HOURS = 6;

export const TOP_GROUPS = ["top1000", "proven"] as const;
export type TopGroupId = (typeof TOP_GROUPS)[number];

// ─── The members (working state, never published) ───────────────────────────

export const membersSchema = z.object({
  version: z.literal(1),
  season: z.string().regex(/^\d{4}-\d{2}$/),
  /** The rule the proven list was made with: a changed rule finds it again. */
  provenRule: z.string(),
  proven: z.array(z.number().int().positive()),
  /** The top 1,000 going into `gameweek`, and going into the one before it (to look up what that week finally scored). */
  top: z.array(z.object({ gameweek: z.number().int().min(1).max(38), takenAt: z.iso.datetime(), ids: z.array(z.number().int().positive()) })).max(2),
  /** The last time the teams were read for a gameweek. If the result couldn't be kept, the next try waits (RETRY_HOURS). */
  attempt: z.object({ gameweek: z.number().int(), at: z.iso.datetime() }).nullable(),
});
export type TopMembers = z.infer<typeof membersSchema>;

export const PROVEN_RULE = `ids 1-${PROVEN_POOL_SIZE}, ${PROVEN_MIN_FINISHES}+ finishes in the top ${PROVEN_RANK}`;

/** Whether an entry's earlier seasons make it proven. `past` never includes the season being played. */
export function isProven(history: Pick<EntryHistory, "past">): boolean {
  return history.past.filter((s) => s.rank !== null && s.rank > 0 && s.rank <= PROVEN_RANK).length >= PROVEN_MIN_FINISHES;
}

// ─── The file ───────────────────────────────────────────────────────────────

export const TOP_PLAYER_FIELDS = ["id", "owned", "started", "captained", "tripled", "benched", "bought", "sold"] as const;

const count = z.number().int().min(0);
const chipCounts = z.object({ wildcard: count, freehit: count, bboost: count, "3xc": count });

const pointsSchema = z.object({
  /** Teams averaged. */
  teams: count,
  /** Average points in the gameweek, before and after points paid for extra transfers. */
  gross: z.number(),
  net: z.number(),
});

const groupSchema = z.object({
  id: z.enum(TOP_GROUPS),
  /** Teams counted. */
  teams: count,
  /** Members whose team couldn't be read, or who had none. */
  missing: count,
  /** For the top 1,000: whether the ranks were read before the gameweek's first match ("before") or after ("after", when they are partly a result of it). "past" is the proven group: earlier seasons only. */
  ranked: z.enum(["before", "after", "past"]),
  /** Teams whose transfers are counted in bought and sold; null when they weren't looked up. */
  movers: count.nullable(),
  chips: chipCounts,
  /** Filled in once the gameweek has settled; null until then. */
  points: pointsSchema.nullable(),
  /** One row per player, in the order of `fields`. */
  players: z.array(z.array(count).length(TOP_PLAYER_FIELDS.length)),
});

export const topManagersFileSchema = z.object({
  version: z.literal(TOP_MANAGERS_VERSION),
  season: z.string().regex(/^\d{4}-\d{2}$/),
  gameweek: z.number().int().min(1).max(38),
  deadline: z.iso.datetime(),
  capturedAt: z.iso.datetime(),
  fields: z.array(z.string()).refine((f) => f.join() === TOP_PLAYER_FIELDS.join(), `fields must be ${TOP_PLAYER_FIELDS.join(", ")}`),
  groups: z.array(groupSchema).min(1),
});

export type TopManagersFile = z.infer<typeof topManagersFileSchema>;
export type TopGroup = TopManagersFile["groups"][number];
export type TopPoints = z.infer<typeof pointsSchema>;

export interface TopPlayerRow {
  id: number;
  owned: number;
  started: number;
  /** Captained, Triple Captains included. */
  captained: number;
  tripled: number;
  benched: number;
  bought: number;
  sold: number;
}

export const topPlayerRow = (row: readonly number[]): TopPlayerRow =>
  Object.fromEntries(TOP_PLAYER_FIELDS.map((field, i) => [field, row[i]])) as unknown as TopPlayerRow;

/**
 * Effective ownership, 0 to 300: the share starting him plus the share
 * captaining him, a Triple Captain counting twice. It is how many times over
 * the average team in the group gets his points.
 */
export const effectiveOwnership = (row: Pick<TopPlayerRow, "started" | "captained" | "tripled">, teams: number): number =>
  teams > 0 ? (100 * (row.started + row.captained + row.tripled)) / teams : 0;

/** `<dir>/top-managers/2026-27/gw17.json`, where `dir` is a checkout of the data branch. */
export function topManagersPath(dir: string, season: string, gameweek: number): string {
  return `${dir}/${TOP_MANAGERS_FOLDER}/${season}/gw${String(gameweek).padStart(2, "0")}.json`;
}

/** The file's text: one player per line, so one gameweek compares well with the next. Throws when it isn't valid. */
export function serializeTopManagers(file: TopManagersFile): string {
  const { groups, ...head } = topManagersFileSchema.parse(file);
  const body = groups.map(({ players, ...group }) => {
    const open = JSON.stringify(group).slice(0, -1);
    return `${open},"players":[\n${players.map((row) => JSON.stringify(row)).join(",\n")}\n]}`;
  });
  return `${JSON.stringify(head).slice(0, -1)},"groups":[\n${body.join(",\n")}\n]}\n`;
}

// ─── Counting ───────────────────────────────────────────────────────────────

/** A team as its manager left it at the deadline. */
export interface PickedTeam {
  owned: number[];
  started: Set<number>;
  captain: number | null;
  tripled: boolean;
  chip: string | null;
}

/**
 * The team as picked. FPL's answer changes once the matches are over: players
 * who didn't play are swapped out and a captain who didn't play loses the
 * armband. Undoing that means the counts are the same whenever they are made.
 */
export function asPicked(picks: Pick<EntryPicks, "picks" | "active_chip" | "automatic_subs">): PickedTeam {
  const owned = picks.picks.map((p) => p.element);
  const started = new Set(picks.picks.filter((p) => p.position <= 11).map((p) => p.element));
  for (const sub of [...(picks.automatic_subs ?? [])].reverse()) {
    if (!started.delete(sub.element_in)) continue;
    started.add(sub.element_out);
  }
  return {
    owned,
    started: picks.active_chip === "bboost" ? new Set(owned) : started,
    captain: picks.picks.find((p) => p.is_captain)?.element ?? null,
    tripled: picks.active_chip === "3xc",
    chip: picks.active_chip,
  };
}

export interface CountedManager {
  team: PickedTeam;
  /** Null when the squad before isn't known, or this one is a Free Hit (handed back next week). */
  moves: { in: readonly number[]; out: readonly number[] } | null;
}

/** Adds a group up. The result has nothing in it that belongs to one manager. */
export function countGroup(
  id: TopGroupId,
  managers: readonly CountedManager[],
  options: { missing: number; ranked: TopGroup["ranked"]; points?: TopPoints | null; withMoves?: boolean },
): TopGroup {
  const { missing, ranked, points = null, withMoves = true } = options;
  const rows = new Map<number, TopPlayerRow>();
  const row = (player: number) => {
    let r = rows.get(player);
    if (!r) rows.set(player, (r = { id: player, owned: 0, started: 0, captained: 0, tripled: 0, benched: 0, bought: 0, sold: 0 }));
    return r;
  };
  const chips = { wildcard: 0, freehit: 0, bboost: 0, "3xc": 0 };
  let movers = 0;
  for (const { team, moves } of managers) {
    for (const player of team.owned) {
      const r = row(player);
      r.owned++;
      if (team.started.has(player)) r.started++;
      else r.benched++;
    }
    if (team.captain !== null) {
      row(team.captain).captained++;
      if (team.tripled) row(team.captain).tripled++;
    }
    if (team.chip !== null && team.chip in chips) chips[team.chip as keyof typeof chips]++;
    if (!moves || !withMoves) continue;
    movers++;
    for (const player of moves.in) row(player).bought++;
    for (const player of moves.out) row(player).sold++;
  }
  const players = [...rows.values()]
    .sort((a, b) => b.owned - a.owned || a.id - b.id)
    .map((r) => TOP_PLAYER_FIELDS.map((field) => r[field]));
  return { id, teams: managers.length, missing, ranked, movers: withMoves ? movers : null, chips, points, players };
}

/** The average of teams' points in one gameweek; null without any. */
export function averagePoints(weeks: readonly Pick<ManagerGameweek, "points" | "transferCost">[]): TopPoints | null {
  if (!weeks.length) return null;
  const mean = (pick: (w: (typeof weeks)[number]) => number) => Math.round((10 * weeks.reduce((sum, w) => sum + pick(w), 0)) / weeks.length) / 10;
  return { teams: weeks.length, gross: mean((w) => w.points), net: mean((w) => w.points - w.transferCost) };
}

// ─── Reading FPL ────────────────────────────────────────────────────────────

export type TopManagersClient = FplEntryClient & Pick<FplLeagueClient, "getLeagueStandings">;

/** The entries ranked 1 to 1,000 overall, best first. */
export async function readTopEntries(client: Pick<FplLeagueClient, "getLeagueStandings">, size = TOP_GROUP_SIZE): Promise<number[]> {
  const pages = await Promise.all(
    Array.from({ length: Math.ceil(size / STANDINGS_PAGE_SIZE) }, (_, i) => client.getLeagueStandings(OVERALL_LEAGUE_ID, i + 1)),
  );
  if (pages.some((p) => p.league.name !== "Overall")) throw new Error(`League ${OVERALL_LEAGUE_ID} isn't FPL's Overall league any more: its id has changed.`);
  const rows = pages.flatMap((p) => p.standings.results).sort((a, b) => a.rank_sort - b.rank_sort);
  // A page read while the table was being rebuilt can repeat a team.
  const ids = [...new Set(rows.map((r) => r.entry))].slice(0, size);
  if (ids.length < size * MIN_GROUP_COVERAGE) throw new Error(`The Overall league gave ${ids.length} teams instead of ${size}.`);
  return ids;
}

const isMissing = (error: unknown) => error instanceof FplRequestError && error.status === 404;

/** The proven managers in the pool: one request per team in it. An id nobody has is skipped; any other failure stops the search, so a list is never quietly short. */
export async function findProven(client: Pick<FplEntryClient, "getEntryHistory">, poolSize = PROVEN_POOL_SIZE): Promise<number[]> {
  const found = await Promise.all(
    Array.from({ length: poolSize }, async (_, i) => {
      try {
        return isProven(await client.getEntryHistory(i + 1)) ? i + 1 : null;
      } catch (error) {
        if (isMissing(error)) return null;
        throw error;
      }
    }),
  );
  return found.filter((id): id is number => id !== null);
}

type Events = Bootstrap["events"];

/** Reads teams, each at most once however many groups ask for it. */
export function createTeamReader(client: Pick<FplEntryClient, "getEntryPicks">, events: Events) {
  const settled = new Set(events.filter((e) => e.finished && e.data_checked).map((e) => e.id));
  const reads = new Map<string, Promise<{ picks: EntryPicks; week: ManagerGameweek } | null>>();
  return function read(entry: number, gameweek: number) {
    const key = `${entry}:${gameweek}`;
    let promise = reads.get(key);
    if (!promise) {
      promise = client.getEntryPicks(entry, gameweek).then(
        (picks) => ({ picks, week: toManagerGameweek(picks, settled.has(gameweek)) }),
        (error) => {
          // No team that week (joined later, or gone): normal. Anything else is a failure to count.
          if (isMissing(error)) return null;
          throw error;
        },
      );
      reads.set(key, promise);
    }
    return promise;
  };
}

export type TeamReader = ReturnType<typeof createTeamReader>;

/** One manager's team and what they changed to get it. Looks back past Free Hit weeks, whose squads are handed back. */
export async function readManager(read: TeamReader, entry: number, gameweek: number, withMoves = true): Promise<CountedManager | null> {
  const now = await read(entry, gameweek);
  if (!now) return null;
  const team = asPicked(now.picks);
  if (!withMoves || now.week.chip === "freehit") return { team, moves: null };
  const weeks: Record<number, ManagerGameweek> = { [gameweek]: now.week };
  for (let gw = gameweek - 1; gw >= 1; gw--) {
    const before = await read(entry, gw);
    if (!before) break;
    weeks[gw] = before.week;
    if (before.week.chip !== "freehit") break;
  }
  const moves = movesOf(weeks, gameweek);
  return { team, moves: moves.against === null ? null : moves };
}

export async function readGroup(
  read: TeamReader,
  id: TopGroupId,
  entries: readonly number[],
  gameweek: number,
  options: { ranked: TopGroup["ranked"]; withMoves?: boolean },
): Promise<TopGroup> {
  const managers = await Promise.all(entries.map((entry) => readManager(read, entry, gameweek, options.withMoves)));
  const found = managers.filter((m): m is CountedManager => m !== null);
  if (found.length < entries.length * MIN_GROUP_COVERAGE) {
    throw new Error(`Only ${found.length} of ${entries.length} teams in "${id}" have a Gameweek ${gameweek} team: FPL may not have opened them yet.`);
  }
  return countGroup(id, found, { missing: entries.length - found.length, ranked: options.ranked, withMoves: options.withMoves });
}

/** What a group scored in a settled gameweek. */
export async function readPoints(read: TeamReader, entries: readonly number[], gameweek: number): Promise<TopPoints | null> {
  const weeks = await Promise.all(entries.map(async (entry) => (await read(entry, gameweek))?.week));
  return averagePoints(weeks.filter((w): w is ManagerGameweek => w !== undefined));
}

// ─── When ───────────────────────────────────────────────────────────────────

export type TopManagersPlan =
  | { action: "capture"; gameweek: number; deadline: string; reason: string }
  | { action: "prepare"; gameweek: number; deadline: string; reason: string }
  | { action: "skip"; reason: string };

/**
 * What a run should do. After a deadline: capture that gameweek, once. Before
 * one: note who the top 1,000 are as soon as the gameweek before has settled,
 * because the table starts moving with the first match.
 */
export function planTopManagers(args: {
  events: Events;
  now: Date;
  /** Whether the gameweek's file is already on the data branch. */
  captured: (gameweek: number) => boolean;
  members: TopMembers | null;
  force?: boolean;
}): TopManagersPlan {
  const { events, now, captured, members, force = false } = args;
  const season = seasonOfEvents(events);
  const dated = events.filter((e): e is typeof e & { deadline_time: string } => Boolean(e.deadline_time));
  const past = dated.filter((e) => Date.parse(e.deadline_time) <= now.getTime());
  const latest = past.length ? past.reduce((a, b) => (b.id > a.id ? b : a)) : null;
  const minutes = latest ? (now.getTime() - Date.parse(latest.deadline_time)) / 60_000 : 0;
  if (latest && (force || !captured(latest.id))) {
    if (minutes < CAPTURE_DELAY_MINUTES) return { action: "skip", reason: `Gameweek ${latest.id}'s deadline passed ${Math.round(minutes)} minutes ago: FPL opens the teams a little later.` };
    const attempt = members?.season === season && members.attempt?.gameweek === latest.id ? Date.parse(members.attempt.at) : null;
    if (!force && attempt !== null && now.getTime() - attempt < RETRY_HOURS * 3_600_000) {
      return { action: "skip", reason: `Gameweek ${latest.id} was tried at ${members!.attempt!.at} and not kept: the next try is ${RETRY_HOURS} hours after that.` };
    }
    return { action: "capture", gameweek: latest.id, deadline: latest.deadline_time, reason: `Gameweek ${latest.id}'s deadline has passed and it isn't captured yet.` };
  }
  const next = dated.find((e) => e.id === (latest?.id ?? 0) + 1);
  if (!next) return { action: "skip", reason: "No deadline is ahead." };
  if (latest && !(latest.finished && latest.data_checked)) {
    return { action: "skip", reason: `Gameweek ${latest.id} is captured and still being played.` };
  }
  // Before Gameweek 1 nobody has a rank, and nobody has a history that needs finding early.
  if (!latest) return { action: "skip", reason: "The season hasn't started." };
  const ready = members?.season === season && members.provenRule === PROVEN_RULE && members.top.some((t) => t.gameweek === next.id);
  if (ready) return { action: "skip", reason: `Gameweek ${latest.id} is captured and Gameweek ${next.id}'s members are noted.` };
  return { action: "prepare", gameweek: next.id, deadline: next.deadline_time, reason: `Gameweek ${latest.id} has settled: noting who is in the groups for Gameweek ${next.id}.` };
}
