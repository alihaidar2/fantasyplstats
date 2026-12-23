// Deadlines and kickoffs in words, fixed to UK time so a static page is the
// same wherever it's built. Its own module so src/lib/stats/ can use it
// without importing the home page's view model.

import { UK_TIME_ZONE } from "./fpl";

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

const MINUTE = 60_000;

/**
 * How long until a deadline, in words: "3 days 6 hours to go", "5 hours 12
 * minutes to go", "12 minutes to go", then "Deadline passed". Rounded down to
 * the minute, with the two biggest units only.
 */
export function formatCountdown(iso: string, now: number): string {
  const minutes = Math.floor((new Date(iso).getTime() - now) / MINUTE);
  if (!(minutes >= 0)) return "Deadline passed";
  if (minutes < 1) return "Less than a minute to go";
  const unit = (n: number, name: string) => `${n} ${name}${n === 1 ? "" : "s"}`;
  const days = Math.floor(minutes / 1440);
  const hours = Math.floor((minutes % 1440) / 60);
  const parts =
    days > 0
      ? [unit(days, "day"), hours > 0 && unit(hours, "hour")]
      : hours > 0
        ? [unit(hours, "hour"), minutes % 60 > 0 && unit(minutes % 60, "minute")]
        : [unit(minutes, "minute")];
  return `${parts.filter(Boolean).join(" ")} to go`;
}
