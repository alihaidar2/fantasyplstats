// How long until a deadline, in words. Its own module with no imports: the
// countdown runs in the browser (src/components/features/home/countdown.tsx),
// and importing it must not pull the FPL schemas into the page's JavaScript.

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
