// Dates and names for what the site says about a saved squad.

import { deadlineSince, type GameweekDeadline } from "@/lib/stats/saved-squad";

const DAY = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", day: "numeric", month: "short" });

/** "20 Dec", in UK time like every other date on the site. */
export const savedDay = (iso: string) => DAY.format(new Date(iso));

/**
 * How old the squad is, and what to do about it. A squad saved before the last
 * deadline may be missing the transfers made for it. `how` finishes "To be
 * sure, ..." on a page that can't import one itself.
 */
export function savedLine(at: string | undefined, deadlines: readonly GameweekDeadline[], now: number): string {
  if (at === undefined) return "From the squad saved in this browser.";
  const missed = deadlineSince(at, deadlines, now);
  return missed
    ? `Saved on ${savedDay(at)}, before the Gameweek ${missed.gameweek} deadline. If you have made transfers since, import your team again.`
    : `Saved on ${savedDay(at)}.`;
}

/** "Saka, Palmer and 2 more": as many names as two short lines hold. */
export function someNames(names: readonly string[], most = 3): string {
  if (names.length === 0) return "";
  const shown = names.slice(0, names.length > most ? most - 1 : most);
  const more = names.length - shown.length;
  return more > 0 ? `${shown.join(", ")} and ${more} more` : shown.join(", ");
}

export const count = (n: number, thing: string) => `${n} ${thing}${n === 1 ? "" : "s"}`;
