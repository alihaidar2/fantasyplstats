// Which calls a capture keeps, once every creator in the run has been read.
// Worked out for all of them together, so the order they are read in, and who
// else has published, changes nothing.
//
// - An ordinary run only adds: a call from an episode not read before. A saved
//   call stays as it is, and a new one that clashes with it is refused.
// - A forced run reads episodes again, so its word replaces the saved call's:
//   when it finds no call, or one that can't be trusted, the old call from
//   that episode goes too.
//
// Two calls clash when they can't both be right about who was speaking
// (clash, below). Nothing says which is wrong, so neither new one is kept.

import { mergeCall, sharedQuoteConflicts, sharedSpeakerConflicts, type CreatorCall } from "./calls";

/** One creator's episode as read in this run. `call` is null when it gave none, or none that passed the check. */
export interface Reading {
  creatorId: string;
  episodeUrl: string;
  call: CreatorCall | null;
}

export interface Settled {
  calls: CreatorCall[];
  /** Creators with a new or replaced call. */
  added: string[];
  /** Saved calls that went, and why. */
  removed: { creatorId: string; reason: string }[];
  /** Creators whose new call clashed with another. */
  refused: string[];
}

const labelled = (call: CreatorCall) => call.evidence.some((q) => q.speaker !== undefined);
const idsOf = (players: readonly { id: number }[]) => players.map((p) => p.id).sort((a, b) => a - b).join();

/**
 * The same transfers from the same episode, one read with speaker labels and
 * one without. The call without them could be the other host's words, which
 * comparing quotes doesn't show when the two readings quote different ones.
 */
const sameMoves = (a: CreatorCall, b: CreatorCall) =>
  a.episode.url === b.episode.url &&
  labelled(a) !== labelled(b) &&
  a.transfersIn.length + a.transfersOut.length > 0 &&
  idsOf(a.transfersIn) === idsOf(b.transfersIn) &&
  idsOf(a.transfersOut) === idsOf(b.transfersOut);

/** Whether two creators' calls can't both be right about who was speaking. */
export const clash = (a: CreatorCall, b: CreatorCall): boolean =>
  sharedQuoteConflicts([a, b]).length > 0 || sharedSpeakerConflicts([a, b]).length > 0 || sameMoves(a, b);

export function settleCalls(saved: readonly CreatorCall[], readings: readonly Reading[], { force }: { force: boolean }): Settled {
  const reasons = new Map<string, string>();
  const refused = new Set<string>();
  const proposed = readings.flatMap((r) => (r.call ? [r.call] : []));
  const readUrl = new Map(readings.map((r) => [r.creatorId, r.episodeUrl]));
  /** The saved call is from the episode this run has read again. */
  const reread = (call: CreatorCall) => readUrl.get(call.creatorId) === call.episode.url;
  if (force) {
    for (const r of readings) {
      if (!r.call && saved.some((c) => c.creatorId === r.creatorId && reread(c))) reasons.set(r.creatorId, "reading the episode again gave no call");
    }
  }

  /** The list with the new calls still standing. */
  const current = () =>
    proposed.filter((c) => !refused.has(c.creatorId)).reduce<CreatorCall[]>(mergeCall, saved.filter((c) => !reasons.has(c.creatorId)));
  // Refusing a call can bring back the creator's older one, so look again until nothing changes.
  for (;;) {
    const calls = current();
    const fresh = calls.filter((c) => proposed.includes(c));
    const clashes = fresh.flatMap((a) => calls.flatMap((b) => (a !== b && clash(a, b) ? [[a, b] as const] : [])));
    if (clashes.length === 0) break;
    for (const pair of clashes) {
      for (const call of pair) {
        if (proposed.includes(call)) {
          refused.add(call.creatorId);
          if (force && saved.some((c) => c.creatorId === call.creatorId && reread(c))) reasons.set(call.creatorId, "its new reading clashes with another creator's");
        } else if (force) reasons.set(call.creatorId, "another creator's new reading has the same words, voice or moves");
      }
    }
  }

  const calls = current();
  return {
    calls,
    added: calls.filter((c) => proposed.includes(c)).map((c) => c.creatorId),
    removed: [...reasons].map(([creatorId, reason]) => ({ creatorId, reason })),
    refused: [...refused].sort(),
  };
}
