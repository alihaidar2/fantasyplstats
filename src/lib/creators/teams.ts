// The tracked managers' real teams, fetched from FPL after each deadline
// (`npm run fetch:managers`) into .data/managers.json. It is separate from the
// snapshot and optional: the site builds without it.
//
// For each manager the file keeps every gameweek from the first they played to
// the newest whose deadline has passed, so the site can show how ownership
// moves over the season. A finished gameweek's team never changes, so later
// runs reuse it from the previous file and fetch only what is missing.
//
// In the file each pick is a short tuple (PICK_ROLES below), which keeps 18
// managers' whole season in a few hundred KB. Code only ever sees the readable
// form: managerTeamsSchema decodes the file, serializeManagerTeams writes it.

import { z } from "zod";
import type { EntryHistory, EntryPicks, FplEntryClient } from "../fpl";
import { MANAGERS, type TrackedManager } from "./managers";

export const MANAGER_TEAMS_VERSION = 3;
export const DEFAULT_MANAGER_TEAMS_FILE = ".data/managers.json";

const pickSchema = z.object({
  element: z.number().int().positive(),
  /** 1 to 15; 12 to 15 is the bench. */
  position: z.number().int().min(1).max(15),
  multiplier: z.number().int().min(0).max(3),
  captain: z.boolean(),
  vice: z.boolean(),
});

/** The last number of a stored pick. */
const PICK_ROLES = { none: 0, captain: 1, vice: 2 } as const;

/** A pick in the file: [element, multiplier, role]. Its place in the list is its position. */
const storedPickSchema = z.tuple([z.number().int().positive(), z.number().int().min(0).max(3), z.number().int().min(0).max(2)]);

const picksCodec = z.codec(z.array(storedPickSchema).min(11).max(15), z.array(pickSchema).min(11).max(15), {
  decode: (stored) =>
    stored.map(([element, multiplier, role], i) => ({
      element,
      position: i + 1,
      multiplier,
      captain: role === PICK_ROLES.captain,
      vice: role === PICK_ROLES.vice,
    })),
  encode: (picks) =>
    [...picks]
      .sort((a, b) => a.position - b.position)
      .map((p): [number, number, number] => [p.element, p.multiplier, p.captain ? PICK_ROLES.captain : p.vice ? PICK_ROLES.vice : PICK_ROLES.none]),
});

export const managerGameweekSchema = z.object({
  /** "wildcard", "freehit", "bboost", "3xc", or null. */
  chip: z.string().nullable(),
  points: z.number().int(),
  totalPoints: z.number().int(),
  overallRank: z.number().int().nullable(),
  transfers: z.number().int(),
  /** Points taken for extra transfers. */
  transferCost: z.number().int(),
  /**
   * Whether the gameweek had settled when this was fetched. Until then its
   * points, and the multipliers automatic subs change, can still move, so a
   * later run fetches it again; after that it is kept for good.
   */
  final: z.boolean(),
  picks: picksCodec,
});

/** One gameweek of a manager's season, from their history. */
export const managerWeekSchema = z.object({
  gameweek: z.number().int().min(1).max(38),
  /** Points before any transfer cost. */
  points: z.number().int(),
  totalPoints: z.number().int(),
  overallRank: z.number().int().nullable(),
  transferCost: z.number().int(),
  benchPoints: z.number().int(),
  chip: z.string().nullable(),
});

/** An earlier season's finish: "2024/25" and the overall rank. */
export const pastSeasonSchema = z.object({ season: z.string(), rank: z.number().int().nullable() });

export const managerTeamsSchema = z.object({
  version: z.literal(MANAGER_TEAMS_VERSION),
  season: z.string().regex(/^\d{4}-\d{2}$/),
  /** The newest gameweek whose deadline has passed. */
  gameweek: z.number().int().min(1).max(38),
  generatedAt: z.iso.datetime(),
  /** Whether that gameweek's points were final when this was fetched. */
  settled: z.boolean(),
  managers: z.array(
    z.object({
      id: z.string().min(1),
      entryId: z.number().int().positive(),
      /** Keyed by gameweek. One is missing when they hadn't joined yet or it couldn't be fetched. */
      gameweeks: z.record(z.string().regex(/^\d{1,2}$/), managerGameweekSchema),
      /** Every gameweek so far, oldest first; empty when their history couldn't be fetched. */
      season: z.array(managerWeekSchema),
      /** Earlier seasons' finishes, oldest first. */
      past: z.array(pastSeasonSchema),
    }),
  ),
});

export type ManagerPick = z.infer<typeof pickSchema>;
export type ManagerGameweek = z.infer<typeof managerGameweekSchema>;
export type ManagerTeams = z.infer<typeof managerTeamsSchema>;
export type ManagerWeek = z.infer<typeof managerWeekSchema>;

/** The teams file's text: compact JSON with picks as tuples. Throws when the teams aren't valid. */
export function serializeManagerTeams(teams: ManagerTeams): string {
  return JSON.stringify(z.encode(managerTeamsSchema, teams));
}

export function toManagerSeason(history: EntryHistory): { season: ManagerWeek[]; past: { season: string; rank: number | null }[] } {
  const chips = new Map(history.chips.map((c) => [c.event, c.name]));
  return {
    season: [...history.current]
      .sort((a, b) => a.event - b.event)
      .filter((w) => w.event >= 1 && w.event <= 38)
      .map((w) => ({
        gameweek: w.event,
        points: w.points,
        totalPoints: w.total_points,
        overallRank: w.overall_rank,
        transferCost: w.event_transfers_cost,
        benchPoints: w.points_on_bench,
        chip: chips.get(w.event) ?? null,
      })),
    past: history.past.map((p) => ({ season: p.season_name, rank: p.rank })),
  };
}

export function toManagerGameweek(picks: EntryPicks, final: boolean): ManagerGameweek {
  const ordered = [...picks.picks].sort((a, b) => a.position - b.position);
  // The file stores a pick's position as its place in the list.
  if (ordered.some((p, i) => p.position !== i + 1)) throw new Error("the picks' positions don't run from 1");
  return {
    chip: picks.active_chip,
    points: picks.entry_history.points,
    totalPoints: picks.entry_history.total_points,
    overallRank: picks.entry_history.overall_rank,
    transfers: picks.entry_history.event_transfers,
    transferCost: picks.entry_history.event_transfers_cost,
    final,
    picks: ordered.map((p) => ({
      element: p.element,
      position: p.position,
      multiplier: p.multiplier,
      captain: p.is_captain,
      vice: p.is_vice_captain,
    })),
  };
}

type EventLike = { id: number; deadline_time: string | null; finished: boolean; data_checked: boolean };

/** The newest gameweek whose deadline has passed, or null before the season starts. */
export function latestStartedGameweek(events: readonly EventLike[], now: Date): number | null {
  const started = events.filter((e) => e.deadline_time && Date.parse(e.deadline_time) <= now.getTime());
  return started.length ? Math.max(...started.map((e) => e.id)) : null;
}

/** How long a fetch stands while its gameweek is still being played. */
export const MANAGER_TEAMS_MAX_AGE_MINUTES = 110;

/**
 * Whether the previous file still stands: same season and gameweek, and either
 * it was fetched once the gameweek had settled (nothing changes after that) or
 * it is recent enough.
 */
export function isFresh(previous: ManagerTeams | null, args: { season: string; gameweek: number; settled: boolean; now: Date }): boolean {
  if (!previous || previous.season !== args.season || previous.gameweek !== args.gameweek) return false;
  if (previous.settled) return true;
  if (args.settled) return false;
  return args.now.getTime() - Date.parse(previous.generatedAt) < MANAGER_TEAMS_MAX_AGE_MINUTES * 60_000;
}

export interface BuildManagerTeamsArgs {
  client: FplEntryClient;
  events: readonly EventLike[];
  season: string;
  now: Date;
  /** The last file written, to reuse the gameweeks that had settled when it was fetched. */
  previous?: ManagerTeams | null;
  managers?: readonly TrackedManager[];
  log?: (message: string) => void;
}

export interface BuildManagerTeamsResult {
  /** Null before the season's first deadline, or when every manager failed. */
  teams: ManagerTeams | null;
  requests: number;
  /** Managers whose team couldn't be fetched this time (left out of the file). */
  failed: string[];
}

/**
 * Fetches each manager's team for the newest started gameweek, their season's
 * history, and every earlier gameweek the previous file doesn't have in its
 * final form. An earlier gameweek that can't be fetched is left out (and tried
 * again next time); one manager failing doesn't stop the rest.
 */
export async function buildManagerTeams(args: BuildManagerTeamsArgs): Promise<BuildManagerTeamsResult> {
  const { client, events, season, now, previous = null, managers = MANAGERS, log = () => {} } = args;
  const gameweek = latestStartedGameweek(events, now);
  if (gameweek === null) return { teams: null, requests: 0, failed: [] };
  const event = events.find((e) => e.id === gameweek);
  const settled = Boolean(event?.finished && event.data_checked);
  const settledGameweeks = new Set(events.filter((e) => e.finished && e.data_checked).map((e) => e.id));
  const reusable = previous && previous.season === season ? previous : null;
  let requests = 0;

  const results = await Promise.all(
    managers.map(async (manager) => {
      const kept = reusable?.managers.find((m) => m.id === manager.id && m.entryId === manager.entryId)?.gameweeks ?? {};
      const fetchGameweek = async (gw: number): Promise<ManagerGameweek> => {
        requests++;
        return toManagerGameweek(await client.getEntryPicks(manager.entryId, gw), settledGameweeks.has(gw));
      };
      try {
        // The newest first: without it the manager is left out, so nothing else is worth asking for.
        const gameweeks: Record<string, ManagerGameweek> = { [gameweek]: await fetchGameweek(gameweek) };
        // Their season so far is a bonus: without it the manager's team still counts.
        let history: ReturnType<typeof toManagerSeason> = { season: [], past: [] };
        try {
          requests++;
          history = toManagerSeason(await client.getEntryHistory(manager.entryId));
        } catch (error) {
          log(`${manager.name}: no season history (${error instanceof Error ? error.message : error}).`);
        }
        // Someone who joined late has no team before their first gameweek: asking would be a 404 on every run.
        const first = history.season[0]?.gameweek ?? 1;
        const earlier = Array.from({ length: gameweek - 1 }, (_, i) => i + 1).filter((gw) => gw >= first);
        await Promise.all(
          earlier.map(async (gw) => {
            if (kept[gw]?.final) {
              gameweeks[gw] = kept[gw];
              return;
            }
            try {
              gameweeks[gw] = await fetchGameweek(gw);
            } catch (error) {
              // A team fetched mid-gameweek beats none; not being final, it is tried again next time.
              if (kept[gw]) gameweeks[gw] = kept[gw];
              log(`${manager.name}: ${kept[gw] ? "kept the earlier copy of" : "no team for"} GW${gw} (${error instanceof Error ? error.message : error}).`);
            }
          }),
        );
        return { id: manager.id, entryId: manager.entryId, gameweeks, ...history };
      } catch (error) {
        log(`${manager.name}: skipped (${error instanceof Error ? error.message : error}).`);
        return manager.id;
      }
    }),
  );

  const fetched = results.filter((r) => typeof r !== "string");
  const failed = results.filter((r) => typeof r === "string");
  if (fetched.length === 0) return { teams: null, requests, failed };
  return {
    teams: { version: MANAGER_TEAMS_VERSION, season, gameweek, generatedAt: now.toISOString(), settled, managers: fetched },
    requests,
    failed,
  };
}
