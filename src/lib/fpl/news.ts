// The few fields of `bootstrap-static/` that change between two builds and
// matter before a deadline: FPL's flags, its news and prices. A schema of its
// own, so a change to a field the news doesn't use can't stop it, and so the
// API keeps none of the rest.

import { z } from "zod";

/** Far above FPL's own (about 700 players, 20 clubs), so an answer that isn't the game can't fill the API's memory. */
const MAX_PLAYERS = 2_000;
const MAX_PLAYER_ID = 5_000;

const newsElementSchema = z.object({
  id: z.number().int().positive().max(MAX_PLAYER_ID),
  code: z.number().int().positive(),
  web_name: z.string(),
  team: z.number().int().positive(),
  element_type: z.number().int().positive(),
  status: z.string().min(1).max(8),
  news: z.string(),
  news_added: z.string().nullable().optional(),
  chance_of_playing_next_round: z.number().int().min(0).max(100).nullable(),
  now_cost: z.number().int().positive(),
  selected_by_percent: z.string().regex(/^\d+(\.\d+)?$/),
});

export const newsBootstrapSchema = z.object({
  events: z.array(z.object({ id: z.number().int().positive(), deadline_time: z.string().nullable() })).min(1).max(100),
  teams: z.array(z.object({ id: z.number().int().positive(), short_name: z.string().min(1).max(8) })).min(1).max(100),
  elements: z.array(newsElementSchema).min(1).max(MAX_PLAYERS),
});

export type NewsBootstrap = z.infer<typeof newsBootstrapSchema>;
export type NewsElement = NewsBootstrap["elements"][number];
