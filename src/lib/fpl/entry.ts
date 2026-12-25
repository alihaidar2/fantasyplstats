// A manager's team for one gameweek: entry/{team_id}/event/{gw}/picks/ (see
// docs/fpl-api.md). FPL answers 404 until the gameweek's deadline has passed.
// The entry's own endpoint (entry/{team_id}/) and the league tables have
// managers' real names: the schemas keep one only for the visitor's own team,
// so the rival analysis can say whose team it found.

import { z } from "zod";

export const entryPickSchema = z.object({
  element: z.number().int().positive(),
  /** 1 to 15; 12 to 15 is the bench. */
  position: z.number().int().min(1).max(15),
  /** 0 on the bench, 1 playing, 2 captain, 3 triple captain. */
  multiplier: z.number().int().min(0).max(3),
  is_captain: z.boolean(),
  is_vice_captain: z.boolean(),
});

export const entryPicksSchema = z.object({
  /** A chip FPL adds later would be a string we don't know: keep it rather than fail. */
  active_chip: z.string().nullable(),
  entry_history: z.object({
    event: z.number().int(),
    points: z.number().int(),
    total_points: z.number().int(),
    overall_rank: z.number().int().nullable(),
    bank: z.number().int(),
    value: z.number().int(),
    event_transfers: z.number().int(),
    event_transfers_cost: z.number().int(),
    /** Seen in every answer of December 2026; optional because nothing depended on it before the season review. */
    points_on_bench: z.number().int().optional(),
  }),
  picks: z.array(entryPickSchema).min(11).max(15),
  /** Swaps FPL made after the matches. `picks` already has them applied, so this is what it takes to see the team as it was picked. */
  automatic_subs: z.array(z.object({ element_in: z.number().int(), element_out: z.number().int() })).optional(),
});

/** A manager's season so far and earlier seasons: entry/{team_id}/history/. */
export const entryHistorySchema = z.object({
  current: z.array(
    z.object({
      event: z.number().int(),
      /** The gameweek's points before any transfer cost. */
      points: z.number().int(),
      total_points: z.number().int(),
      overall_rank: z.number().int().nullable(),
      event_transfers: z.number().int(),
      event_transfers_cost: z.number().int(),
      points_on_bench: z.number().int(),
    }),
  ),
  past: z.array(z.object({ season_name: z.string(), total_points: z.number().int(), rank: z.number().int().nullable() })),
  chips: z.array(z.object({ name: z.string(), event: z.number().int() })),
});

/** One of a manager's classic leagues, in entry/{team_id}/. */
export const entryLeagueSchema = z.object({
  id: z.number().int().positive(),
  name: z.string(),
  /** "x" for a league someone created, "s" for FPL's own (Overall, a country, a club). */
  league_type: z.string(),
  /** Teams in the league. */
  rank_count: z.number().int().nullish(),
  /** The manager's place; null or 0 before the league has a table. */
  entry_rank: z.number().int().nullable(),
});

/** A manager's team and leagues: entry/{team_id}/. Only what the site reads. */
export const entrySchema = z.object({
  id: z.number().int().positive(),
  name: z.string(),
  player_first_name: z.string(),
  player_last_name: z.string(),
  /** When the team was entered this season; a team's id lasts one season. */
  joined_time: z.string().nullish(),
  /** The newest gameweek the team has played in; null before its first. */
  current_event: z.number().int().nullable(),
  /** The first gameweek the team played in. */
  started_event: z.number().int().nullish(),
  leagues: z.object({ classic: z.array(entryLeagueSchema) }),
});

/** Teams on a page of a classic league's table. */
export const STANDINGS_PAGE_SIZE = 50;

/** One page of a classic league's table: leagues-classic/{league_id}/standings/. Managers' real names are dropped. */
export const leagueStandingsSchema = z.object({
  league: z.object({
    id: z.number().int().positive(),
    name: z.string(),
    league_type: z.string(),
    /** The first gameweek whose points count in the table. */
    start_event: z.number().int().nullish(),
  }),
  standings: z.object({
    has_next: z.boolean(),
    page: z.number().int(),
    results: z.array(
      z.object({
        entry: z.number().int().positive(),
        entry_name: z.string(),
        /** Shared by teams level on points; rank_sort is each team's own place. */
        rank: z.number().int(),
        rank_sort: z.number().int(),
        total: z.number().int(),
      }),
    ),
  }),
});

export type Entry = z.infer<typeof entrySchema>;
export type EntryLeague = z.infer<typeof entryLeagueSchema>;
export type LeagueStandings = z.infer<typeof leagueStandingsSchema>;
export type EntryHistory = z.infer<typeof entryHistorySchema>;
export type EntryPicks = z.infer<typeof entryPicksSchema>;
