// A manager's team for one gameweek: entry/{team_id}/event/{gw}/picks/ (see
// docs/fpl-api.md). FPL answers 404 until the gameweek's deadline has passed.
// The entry's own endpoint (entry/{team_id}/) has the manager's real name and
// region; nothing here reads it.

import { z } from "zod";

export const ENTRY_CHIPS = ["wildcard", "freehit", "bboost", "3xc"] as const;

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
  }),
  picks: z.array(entryPickSchema).min(11).max(15),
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

export type EntryHistory = z.infer<typeof entryHistorySchema>;
export type EntryPick = z.infer<typeof entryPickSchema>;
export type EntryPicks = z.infer<typeof entryPicksSchema>;
