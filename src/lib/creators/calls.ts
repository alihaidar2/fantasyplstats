// The saved creator calls: content/creator-calls/<season>/gw<NN>.json, one file
// per gameweek, holding each creator's transfers, captain and chip as they
// said them on their podcast before the deadline. Every player is an FPL id
// checked against the snapshot, and every call keeps the transcript quotes it
// was read from.

import { z } from "zod";
import { SPEAKER_LABEL } from "./speakers";

export const CREATOR_CALLS_VERSION = 1;

/** Where captured calls live, relative to the project root. */
export const DEFAULT_CREATOR_CALLS_DIR = "content/creator-calls";

export const CHIPS = ["none", "wildcard", "freehit", "bboost", "3xc"] as const;
export type Chip = (typeof CHIPS)[number];

export const playerRefSchema = z.object({
  id: z.number().int().positive(),
  /** FPL's web_name when the call was captured, for readers of the file. */
  name: z.string().min(1),
});
export type PlayerRef = z.infer<typeof playerRefSchema>;

export const quoteSchema = z.object({
  /** Where in the episode, "mm:ss". */
  at: z.string().regex(/^\d{1,3}:\d{2}$/),
  text: z.string().min(1).max(400),
  /** The voice that says it, "S1", "S2" ..., when the transcript had speaker labels (see speakers.ts). */
  speaker: z.string().regex(SPEAKER_LABEL).optional(),
});

export const creatorCallSchema = z.object({
  creatorId: z.string().min(1),
  /** "final" when the creator has settled on the moves; "provisional" when they're still deciding. */
  status: z.enum(["final", "provisional"]),
  episode: z.object({
    title: z.string().min(1),
    url: z.url(),
    published: z.iso.datetime({ offset: true }),
  }),
  transfersOut: z.array(playerRefSchema),
  transfersIn: z.array(playerRefSchema),
  captain: playerRefSchema.nullable(),
  viceCaptain: playerRefSchema.nullable(),
  /** null when the episode doesn't say. */
  chip: z.enum(CHIPS).nullable(),
  /** One or two plain sentences: alternatives they're weighing, conditions on the moves. */
  notes: z.string().max(400),
  evidence: z.array(quoteSchema).min(1),
});
export type CreatorCall = z.infer<typeof creatorCallSchema>;

export const creatorCallsFileSchema = z
  .object({
    version: z.literal(CREATOR_CALLS_VERSION),
    season: z.string().regex(/^\d{4}-\d{2}$/),
    gameweek: z.number().int().min(1).max(38),
    deadline: z.iso.datetime({ offset: true }),
    updatedAt: z.iso.datetime({ offset: true }),
    /** The model that read the transcripts. */
    model: z.string().min(1),
    calls: z.array(creatorCallSchema),
  })
  .superRefine((file, ctx) => {
    const seen = new Set<string>();
    file.calls.forEach((call, i) => {
      if (seen.has(call.creatorId)) {
        ctx.addIssue({ code: "custom", path: ["calls", i, "creatorId"], message: `Two calls for ${call.creatorId}.` });
      }
      seen.add(call.creatorId);
      if (new Date(call.episode.published) >= new Date(file.deadline)) {
        ctx.addIssue({ code: "custom", path: ["calls", i, "episode"], message: "Episode published after the deadline." });
      }
    });
  });
export type CreatorCallsFile = z.infer<typeof creatorCallsFileSchema>;

/** content/creator-calls/2026-27/gw07.json */
export function creatorCallsPath(dir: string, season: string, gameweek: number): string {
  return `${dir}/${season}/gw${String(gameweek).padStart(2, "0")}.json`;
}

/**
 * Adds a call to the file's list, replacing the creator's previous call when
 * the new one comes from a newer episode, or the same episode re-read.
 * A final call is never replaced by a provisional one from an older episode.
 */
export function mergeCall(calls: readonly CreatorCall[], next: CreatorCall): CreatorCall[] {
  const i = calls.findIndex((c) => c.creatorId === next.creatorId);
  if (i < 0) return [...calls, next];
  const prev = calls[i];
  const newer = new Date(next.episode.published) >= new Date(prev.episode.published);
  if (!newer) return [...calls];
  return calls.map((c, j) => (j === i ? next : c));
}

/**
 * Creators whose calls quote the same words from the same episode. One
 * sentence has one speaker, so when a shared pod yields the same quote for two
 * of its hosts, at least one attribution is wrong and nothing says which:
 * neither call is kept. This is the only guard for a transcript without
 * speaker labels; sharedSpeakerConflicts is stricter when there are some.
 */
export function sharedQuoteConflicts(calls: readonly CreatorCall[]): string[] {
  const owners = new Map<string, Set<string>>();
  for (const call of calls) {
    for (const quote of call.evidence) {
      const key = `${call.episode.url}\n${quote.at}\n${quote.text.trim().toLowerCase()}`;
      owners.set(key, (owners.get(key) ?? new Set()).add(call.creatorId));
    }
  }
  const conflicted = new Set<string>();
  for (const creators of owners.values()) if (creators.size > 1) for (const id of creators) conflicted.add(id);
  return calls.map((c) => c.creatorId).filter((id) => conflicted.has(id));
}

/**
 * Creators whose calls from the same episode quote the same speaker label.
 * One voice is one person, so as with a shared quote at least one of them is
 * wrong, even when the quotes differ: neither call is kept. Calls without
 * labels never conflict here.
 *
 * Labels belong to one download of an episode: its adverts can change, and the
 * voices in them are numbered too. Calls read weeks or a lost cache apart
 * could therefore clash by accident, which drops good calls but never keeps a
 * bad one; reading the episode's creators again together (the force option) settles it (settle.ts).
 */
export function sharedSpeakerConflicts(calls: readonly CreatorCall[]): string[] {
  const owners = new Map<string, Set<string>>();
  for (const call of calls) {
    for (const { speaker } of call.evidence) {
      if (!speaker) continue;
      const key = `${call.episode.url}\n${speaker}`;
      owners.set(key, (owners.get(key) ?? new Set()).add(call.creatorId));
    }
  }
  const conflicted = new Set<string>();
  for (const creators of owners.values()) if (creators.size > 1) for (const id of creators) conflicted.add(id);
  return calls.map((c) => c.creatorId).filter((id) => conflicted.has(id));
}
