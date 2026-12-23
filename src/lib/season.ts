// Which season some matches are in, from their dates alone. Its own file, with
// no imports beyond types, because it is in the live pages' JavaScript and in
// the API. With a whole snapshot at hand, use seasonOf (recap/context.ts).

import type { Fixture } from "./fpl";

/** "2026-27", from the first match with a date. A season runs from July to June. Null when none has a date. */
export function seasonOfKickoffs(fixtures: readonly Pick<Fixture, "kickoff_time">[]): string | null {
  const kickoff = fixtures.find((f) => f.kickoff_time !== null)?.kickoff_time;
  if (!kickoff) return null;
  const at = new Date(kickoff);
  const start = at.getUTCMonth() >= 6 ? at.getUTCFullYear() : at.getUTCFullYear() - 1;
  return `${start}-${String((start + 1) % 100).padStart(2, "0")}`;
}
