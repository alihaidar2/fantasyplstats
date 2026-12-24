// Deadlines and kickoffs in words, fixed to UK time so a static page is the
// same wherever it's built. Its own module so src/lib/stats/ can use it
// without importing the home page's view model.

import { UK_TIME_ZONE } from "./fpl/schedule";

const deadlineFormat = new Intl.DateTimeFormat("en-GB", {
  timeZone: UK_TIME_ZONE,
  weekday: "short",
  day: "numeric",
  month: "short",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

/** "Sat 12 Sep, 11:30 UK time". Fixed to UK time so the static page is the same wherever it's built. */
export function formatDeadline(iso: string): string {
  return `${deadlineFormat.format(new Date(iso))} UK time`;
}

const shortDeadlineFormat = new Intl.DateTimeFormat("en-GB", {
  timeZone: UK_TIME_ZONE,
  weekday: "short",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

/** "Sat 11:30", in UK time. */
export function formatShortDeadline(iso: string): string {
  return shortDeadlineFormat.format(new Date(iso)).replace(",", "");
}
