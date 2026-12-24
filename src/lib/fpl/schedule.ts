// Time rules for refreshing FPL data. Premier League "days" are UK days, so
// everything here works in Europe/London time, whatever the host's zone.

import type { Fixture } from "./schemas";

export const UK_TIME_ZONE = "Europe/London";

const ukParts = new Intl.DateTimeFormat("en-GB", {
  timeZone: UK_TIME_ZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hourCycle: "h23",
});

function partsOf(date: Date) {
  const parts = Object.fromEntries(
    ukParts.formatToParts(date).map((p) => [p.type, p.value]),
  );
  return {
    year: Number(parts.year),
    month: Number(parts.month),
    day: Number(parts.day),
    hour: Number(parts.hour),
    minute: Number(parts.minute),
    second: Number(parts.second),
  };
}

/** UK calendar date as YYYY-MM-DD. */
export function ukDateKey(date: Date): string {
  const { year, month, day } = partsOf(date);
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

/** Minutes the UK is ahead of UTC at `date`: 0 in winter (GMT), 60 in summer (BST). */
export function ukOffsetMinutes(date: Date): number {
  const p = partsOf(date);
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  return Math.round((asUtc - Math.floor(date.getTime() / 1000) * 1000) / 60_000);
}

/** The instant the UK calendar day containing `date` began. */
export function startOfUkDay(date: Date): Date {
  const { year, month, day } = partsOf(date);
  const utcMidnight = new Date(Date.UTC(year, month - 1, day));
  // UK clocks change at 01:00 UTC, so the offset at UTC midnight is the
  // offset in force at UK midnight.
  return new Date(utcMidnight.getTime() - ukOffsetMinutes(utcMidnight) * 60_000);
}

/** The fixture fields the schedule reads, so it works from any snapshot version's fixtures. */
export type ScheduleFixture = Pick<Fixture, "kickoff_time" | "team_h" | "team_a">;

function kickoff(fixture: ScheduleFixture): Date | null {
  if (!fixture.kickoff_time) return null;
  const date = new Date(fixture.kickoff_time);
  return Number.isNaN(date.getTime()) ? null : date;
}

/** True when any fixture kicks off on the UK calendar day of `now`. */
export function isMatchDay(fixtures: readonly ScheduleFixture[], now: Date): boolean {
  const today = ukDateKey(now);
  return fixtures.some((f) => {
    const k = kickoff(f);
    return k !== null && ukDateKey(k) === today;
  });
}

/** Teams with a fixture that kicked off in [since, now]. */
export function teamsThatPlayed(
  fixtures: readonly ScheduleFixture[],
  since: Date,
  now: Date,
): Set<number> {
  const teams = new Set<number>();
  for (const f of fixtures) {
    const k = kickoff(f);
    if (k && k >= since && k <= now) {
      teams.add(f.team_h);
      teams.add(f.team_a);
    }
  }
  return teams;
}

/**
 * Scheduled triggers in the deploy workflow, keyed by their cron expression
 * (GitHub cron is UTC). A test checks the workflow uses exactly these.
 */
export const SCHEDULES = {
  /** Every 30 minutes; builds when the data is stale for a match day. */
  "5,35 * * * *": "match-day",
  /** Every 2 hours; builds when the data is stale for a day without matches. */
  "20 */2 * * *": "two-hourly",
  /** 01:40 UK during BST, shortly after the nightly price change. */
  "40 0 * * *": "price-change-bst",
  /** 01:40 UK during GMT. */
  "40 1 * * *": "price-change-gmt",
} as const;

export type ScheduleRole = (typeof SCHEDULES)[keyof typeof SCHEDULES];

export interface RunDecision {
  run: boolean;
  reason: string;
}

/**
 * Longest the data may be before a scheduled run rebuilds, by kind of day. A
 * run that arrives while the data is younger than the limit skips.
 *
 * The match-day limit sits below the 30-minute cadence (a run's own setup
 * time makes the data a few minutes younger than the gap between runs), so a
 * run that arrives on time always builds. The other-day limit sits just below
 * the two-hourly cadence for the same reason.
 */
export const MAX_DATA_AGE_MINUTES = {
  matchDay: 20,
  otherDay: 110,
} as const;

/** What the decisions need from the previous snapshot. */
export interface PreviousSnapshot {
  /** When the previous snapshot was generated (ISO 8601). */
  generatedAt: string;
  fixtures: readonly ScheduleFixture[];
}

function formatAge(minutes: number): string {
  return minutes < 90 ? `${Math.max(0, Math.round(minutes))} min` : `${(minutes / 60).toFixed(1)} h`;
}

function formatLimit(minutes: number): string {
  return minutes % 60 === 0 ? `${minutes / 60} h` : `${minutes} min`;
}

/**
 * Whether a scheduled run should go ahead. `previous` is the previous
 * snapshot, or null when there is none (or it can't be read).
 *
 * The time-based crons all ask the same question: is the data older than the
 * limit for today (see MAX_DATA_AGE_MINUTES)? It doesn't matter which cron
 * fired, so when GitHub drops or delays runs, any run that does arrive
 * catches the site up. The price-change crons build whenever their slot
 * matches the UK clock.
 */
export function planScheduledRun(
  cron: string,
  now: Date,
  previous: PreviousSnapshot | null,
): RunDecision {
  const role = (SCHEDULES as Record<string, ScheduleRole>)[cron];
  if (!role) return { run: true, reason: `unknown schedule "${cron}", running to be safe` };

  const bst = ukOffsetMinutes(now) !== 0;
  switch (role) {
    case "price-change-bst":
      return bst
        ? { run: true, reason: "price-change run (BST)" }
        : { run: false, reason: "BST price-change slot, but the UK is on GMT" };
    case "price-change-gmt":
      // The night the clocks go forward it is already BST by this slot, and was still GMT at the other: one of them must run.
      return bst && ukOffsetMinutes(startOfUkDay(now)) !== 0
        ? { run: false, reason: "GMT price-change slot, but the UK is on BST" }
        : { run: true, reason: "price-change run (GMT)" };
    case "match-day":
    case "two-hourly": {
      if (previous === null) return { run: true, reason: "no previous snapshot to check the data's age" };
      const generated = new Date(previous.generatedAt).getTime();
      if (Number.isNaN(generated)) return { run: true, reason: "previous snapshot has no usable timestamp" };
      const age = Math.max(0, (now.getTime() - generated) / 60_000);
      const matchDay = isMatchDay(previous.fixtures, now);
      const limit = matchDay ? MAX_DATA_AGE_MINUTES.matchDay : MAX_DATA_AGE_MINUTES.otherDay;
      const kind = matchDay ? "match days" : "non-match days";
      return age > limit
        ? { run: true, reason: `data is ${formatAge(age)} old, limit ${formatLimit(limit)} on ${kind}` }
        : { run: false, reason: `data is ${formatAge(age)} old, within the ${formatLimit(limit)} limit on ${kind}` };
    }
  }
}

/**
 * Whether a run started by hand or by another workflow should go ahead.
 * `olderThan` is the deploy workflow's `only_if_older_than` input:
 * - empty: always build (a person's run, the freshness check's rebuild);
 * - "limit": only when the data is past today's age limit, like a scheduled run;
 * - an ISO time: only when the data was fetched before that moment.
 * The clock (clock.ts) always sends one of the last two, so a request too many
 * costs a minute and no FPL request.
 */
export function planDispatchedRun(olderThan: string, now: Date, previous: PreviousSnapshot | null): RunDecision {
  const wanted = olderThan.trim();
  if (wanted === "") return { run: true, reason: "asked for" };
  const moment = Date.parse(wanted);
  // Anything unreadable gets the ordinary rule rather than an unconditional build.
  if (Number.isNaN(moment)) return planScheduledRun(ANY_TIME_CRON, now, previous);
  const generated = previous ? Date.parse(previous.generatedAt) : NaN;
  if (Number.isNaN(generated)) return { run: true, reason: "no previous snapshot to check the data's age" };
  return generated < moment
    ? { run: true, reason: `data is from ${previous!.generatedAt}, before ${wanted}` }
    : { run: false, reason: `data is from ${previous!.generatedAt}, already newer than ${wanted}` };
}

/** The cron whose rule is only about the data's age. */
const ANY_TIME_CRON: keyof typeof SCHEDULES = "5,35 * * * *";
