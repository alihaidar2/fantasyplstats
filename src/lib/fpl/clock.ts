// The clock's timetable: which of the repository's jobs are due at a given
// moment, and the hours the clock is up for.
//
// GitHub starts scheduled workflows hours late (docs/clock.md has the
// measurements), so .github/workflows/clock.yml stays running through
// deadlines and matches, and only then, and starts the other workflows itself. This file
// decides; scripts/clock-runner.ts sleeps and dispatches. Everything here is a
// pure function of the fixtures, the time and what has run already, so asking
// twice is safe: a job that ran, or is running, is not due again.
//
// All wall-clock times are UK times, like the rest of the schedule.

import { CAPTURE_SLOTS, HOLD_WINDOW_HOURS } from "./deadline-archive";
import { PRICE_READ_FROM_UK_HOUR, priceSeasonOpen } from "./price-record";
import type { FplEvent } from "./schemas";
import { MAX_DATA_AGE_MINUTES, startOfUkDay, ukDateKey, ukOffsetMinutes, type ScheduleFixture } from "./schedule";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/**
 * Whether the clock also starts the deadline archive when a capture is due and
 * no run is under way. OFF for now. To turn it on, set this to true in a pull
 * request, after Saturday 26 December 2026 12:00 UTC (Gameweek 17's capture
 * must run as it is). Nothing else has to change: the slots and their tests
 * are here already, and the archive ignores a run that has nothing to capture.
 */
export const CLOCK_STARTS_DEADLINE_ARCHIVE: boolean = false;

export const CLOCK_LIMITS = {
  /**
   * A run that starts at most this long before a window waits for it. GitHub's
   * schedule can't be told when to come, so this gives each window more than
   * one chance to begin on time. Shorter than any window.
   */
  waitHours: 2,
  /** The window opens this long before a deadline ... */
  beforeDeadlineHours: 3,
  /** ... or, on a match day without one, from this long before the first kickoff ... */
  beforeKickoffHours: 1,
  /** ... until this long after the day's last kickoff at most: time for the last build, and one more try. */
  afterKickoffMinutes: 170,
  /** The day's last build comes this long after the last kickoff: the match is over and its bonus points are in or near. */
  lastBuildMinutes: 140,
  /** No build for the data's age this soon before the last one. */
  beforeLastBuildMinutes: 30,
  /** Injuries and prices matter most in these last hours before a deadline. */
  finalHours: 2,
  /** The nightly price change is no reason for a build after this UK hour: the crons have had their chance. */
  priceChangeUntilHour: 7,
  /** At most one deploy is requested in this many minutes, whatever the data's age. */
  deployGapMinutes: 25,
  /** ... and in this many once the last three deploys have all failed (FPL is down, say). */
  deployFailingGapMinutes: 120,
  /** A job that failed is tried again after this many minutes, if its slot allows another try. */
  retryMinutes: 30,
  /** A run still "under way" after this long is taken for lost. */
  stuckHours: 6,
} as const;

/**
 * The data's age at which the clock asks for a rebuild. Each is over the limit
 * the deploy workflow applies itself (scripts/plan-run.ts), so a run the clock
 * starts always finds the data old enough. The fetch comes about two minutes
 * after the request, so 28 makes a build every 30 minutes and 58 one an hour.
 * Scores and points don't wait for a build: the browser gets them from
 * /api/live.
 */
export const CLOCK_DATA_AGE_MINUTES = {
  beforeDeadline: MAX_DATA_AGE_MINUTES.matchDay + 8,
  matchWindow: 58,
} as const;

export type ClockJob = "deploy" | "prices" | "topManagers" | "creators" | "recap" | "dataJobs" | "archive";

export interface ClockRun {
  createdAt: Date;
  /** When it last changed: when it ended, for a finished run. */
  updatedAt: Date;
  status: "running" | "success" | "failure";
  /** Started by workflow_dispatch: the clock, the freshness check or a person. */
  dispatched: boolean;
}

export interface ClockState {
  /** When the live site's data was fetched; null when that isn't known. */
  dataAt: Date | null;
  /** Recent runs on the default branch, whatever started them, in any order. */
  runs: Partial<Record<ClockJob, readonly ClockRun[]>>;
}

export type ClockEvent = Pick<FplEvent, "id" | "deadline_time" | "is_next" | "is_current" | "finished" | "data_checked">;

export interface ClockGame {
  events: readonly ClockEvent[];
  fixtures: readonly (ScheduleFixture & { event: number | null })[];
}

export interface DueJob {
  job: ClockJob;
  reason: string;
  /**
   * For a deploy: build only if the data is older than this. "limit" is the
   * day's own age limit; a time is that moment (planDispatchedRun).
   */
  olderThan?: string;
}

/** A moment from which a job is due, until a run of it has done the work. */
interface Slot {
  job: ClockJob;
  at: Date;
  until: Date;
  reason: string;
  /** A run started from here on counts as this slot's. Default: `at`. */
  countsFrom?: Date;
  /** How many failed runs are followed by another try. */
  retries: number;
}

/** The instant of a UK wall-clock time on the UK day containing `date`. Not for 01:00 to 02:00, which the clock changes skip or repeat. */
export function ukTimeOn(date: Date, hour: number, minute = 0): Date {
  const asUtc = Date.parse(`${ukDateKey(date)}T00:00:00Z`) + (hour * 60 + minute) * MINUTE;
  return new Date(asUtc - ukOffsetMinutes(new Date(asUtc)) * MINUTE);
}

/**
 * 01:40 on the UK day containing `date`, shortly after the nightly price
 * change: 100 minutes into the day. On the spring clock change that is 02:40
 * by the new time, and in autumn the first of the two 01:40s.
 */
const priceChangeOn = (date: Date): Date => new Date(startOfUkDay(date).getTime() + 100 * MINUTE);

const shift = (date: Date, ms: number) => new Date(date.getTime() + ms);

/** The next deadline after `now`, by the time alone: `is_next` lags behind while FPL updates the game. */
function deadlinesOf(events: readonly ClockEvent[]): { gameweek: number; at: Date }[] {
  return events
    .filter((e) => e.deadline_time && Number.isFinite(Date.parse(e.deadline_time)))
    .map((e) => ({ gameweek: e.id, at: new Date(e.deadline_time!) }))
    .sort((a, b) => a.at.getTime() - b.at.getTime());
}

export interface ClockWindow {
  from: Date;
  /** When the day's last build is due. */
  lastBuild: Date;
  to: Date;
  /** The day's deadline, if it has one. */
  deadline: Date | null;
}

/** The window `now` is in: the hours the clock is for. Null outside, and on a day without a match. */
export function matchWindowAt({ events, fixtures }: ClockGame, now: Date): ClockWindow | null {
  // Only kickoffs near enough to matter, grouped by UK day.
  const days = new Map<string, number[]>();
  for (const f of fixtures) {
    const at = f.kickoff_time ? Date.parse(f.kickoff_time) : NaN;
    if (!(Math.abs(at - now.getTime()) <= 2 * DAY)) continue;
    const key = ukDateKey(new Date(at));
    days.set(key, [...(days.get(key) ?? []), at]);
  }
  for (const [day, kickoffs] of days) {
    const deadline = deadlinesOf(events).find((d) => ukDateKey(d.at) === day)?.at ?? null;
    const last = new Date(Math.max(...kickoffs));
    const from = deadline
      ? shift(deadline, -CLOCK_LIMITS.beforeDeadlineHours * HOUR)
      : new Date(Math.min(...kickoffs) - CLOCK_LIMITS.beforeKickoffHours * HOUR);
    const to = shift(last, CLOCK_LIMITS.afterKickoffMinutes * MINUTE);
    if (now >= from && now < to) return { from, lastBuild: shift(last, CLOCK_LIMITS.lastBuildMinutes * MINUTE), to, deadline };
  }
  return null;
}

/**
 * How old the data may get at `now`, or null when no rebuild is wanted for its
 * age alone. Other days are left to the deploy's crons: without matches a
 * build asks FPL for every player, about 690 requests.
 */
function rebuildRule(game: ClockGame, now: Date): { minutes: number; why: string } | null {
  const window = matchWindowAt(game, now);
  if (!window) return null;
  const { deadline, lastBuild } = window;
  if (deadline && now < deadline && now >= shift(deadline, -CLOCK_LIMITS.finalHours * HOUR)) {
    return { minutes: CLOCK_DATA_AGE_MINUTES.beforeDeadline, why: "just before the deadline" };
  }
  if (now >= shift(lastBuild, -CLOCK_LIMITS.beforeLastBuildMinutes * MINUTE)) return null;
  return { minutes: CLOCK_DATA_AGE_MINUTES.matchWindow, why: "around today's matches" };
}

/** The window `now` is in, or the one that opens soon enough to wait for: the only hours a clock stays up. */
function windowToServe(game: ClockGame, now: Date): ClockWindow | null {
  return matchWindowAt(game, now) ?? matchWindowAt(game, shift(now, CLOCK_LIMITS.waitHours * HOUR));
}

/** Every slot that is open at `now`, for the jobs that run at set times. */
function openSlots({ events, fixtures }: ClockGame, now: Date, withArchive: boolean): Slot[] {
  const slots: Slot[] = [];
  const add = (slot: Slot) => {
    if (slot.at <= now && now < slot.until) slots.push(slot);
  };
  const deadlines = deadlinesOf(events);
  const next = deadlines.find((d) => d.at > now);
  const passed = deadlines.filter((d) => d.at <= now).at(-1);

  if (priceSeasonOpen(events, now)) {
    // Two minutes past, so the run never reads the hour before by its own clock.
    // It writes nothing just before a deadline, so it isn't started then.
    if (!next || next.at.getTime() - now.getTime() > 15 * MINUTE) {
      add({
        job: "prices",
        at: ukTimeOn(now, PRICE_READ_FROM_UK_HOUR, 2),
        countsFrom: ukTimeOn(now, PRICE_READ_FROM_UK_HOUR),
        until: startOfUkDay(shift(ukTimeOn(now, 12), DAY)),
        reason: "the night's price changes are in",
        retries: 3,
      });
    }

    if (passed) {
      const after = (minutes: number) => shift(passed.at, minutes * MINUTE);
      // FPL opens the teams 40 minutes or more after a deadline. The job sees
      // for itself whether that has happened and whether it has them already.
      for (const [from, until] of [[45, 90], [90, 180], [180, 360]]) {
        add({ job: "topManagers", at: after(from), until: after(until), reason: `Gameweek ${passed.gameweek}'s teams should be open`, retries: 0 });
      }
      add({ job: "dataJobs", at: after(15), until: after(60), reason: `check Gameweek ${passed.gameweek}'s record`, retries: 0 });
    }

    if (next) {
      const before = (hours: number) => shift(next.at, -hours * HOUR);
      const about = (hours: number) => `${hours} hours before Gameweek ${next.gameweek}'s deadline`;
      // Who the top managers are is noted before the deadline, once the last gameweek has settled.
      add({ job: "topManagers", at: before(20), until: before(4), reason: about(20), retries: 0 });
      add({ job: "topManagers", at: before(4), countsFrom: before(8), until: before(0), reason: about(4), retries: 0 });
      add({ job: "dataJobs", at: before(3.4), until: before(2), reason: about(3.4), retries: 0 });

      // The workflow's own times, less the one in the night. A run reads only
      // episodes it hasn't read, but it calls a paid model: no second try
      // before the next slot, and none within three hours of the last run.
      if (now >= before(96) && now < before(1)) {
        for (const [hour, end] of [[8, 14], [14, 20], [20, 23]]) {
          const at = ukTimeOn(now, hour, 23);
          add({ job: "creators", at, countsFrom: shift(at, -3 * HOUR), until: ukTimeOn(now, end, 23), reason: about(Math.round((next.at.getTime() - now.getTime()) / HOUR)), retries: 0 });
        }
      }

      if (withArchive) {
        const marks = [...CAPTURE_SLOTS, HOLD_WINDOW_HOURS].sort((a, b) => b - a);
        marks.forEach((mark, i) =>
          add({ job: "archive", at: before(mark), until: before(marks[i + 1] ?? 0.2), reason: about(mark), retries: 3 }),
        );
      }
    }
  }

  // Recaps, also after the season's last gameweek. Only once the points are
  // final, and for three days: each run without anything to write is short.
  const settled = events.filter((e) => e.finished && e.data_checked).sort((a, b) => b.id - a.id)[0];
  if (settled) {
    const kickoffs = fixtures.filter((f) => f.event === settled.id && f.kickoff_time).map((f) => Date.parse(f.kickoff_time!));
    if (kickoffs.length && now.getTime() < Math.max(...kickoffs) + 3 * DAY) {
      for (const [hour, end] of [[7, 13], [13, 19], [19, 23]]) {
        const at = ukTimeOn(now, hour, 37);
        add({ job: "recap", at, countsFrom: shift(at, -3 * HOUR), until: ukTimeOn(now, end, 37), reason: `Gameweek ${settled.id} has settled`, retries: 0 });
      }
    }
  }
  return slots;
}

const isRunning = (run: ClockRun, now: Date) => run.status === "running" && now.getTime() - run.createdAt.getTime() < CLOCK_LIMITS.stuckHours * HOUR;

/** Whether a slot still needs a run, going by the runs made since it opened. */
function slotIsDue(slot: Slot, runs: readonly ClockRun[], now: Date): boolean {
  if (runs.some((r) => isRunning(r, now))) return false;
  const since = runs.filter((r) => r.createdAt >= (slot.countsFrom ?? slot.at));
  if (since.some((r) => r.status === "success")) return false;
  if (since.length > slot.retries) return false;
  return since.every((r) => now.getTime() - r.updatedAt.getTime() >= CLOCK_LIMITS.retryMinutes * MINUTE);
}

function deployDue(game: ClockGame, state: ClockState, now: Date): DueJob | null {
  if (!priceSeasonOpen(game.events, now)) return null;
  const runs = [...(state.runs.deploy ?? [])].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
  if (runs.some((r) => isRunning(r, now))) return null;
  const finished = runs.filter((r) => r.status !== "running").slice(0, 3);
  const failing = finished.length === 3 && finished.every((r) => r.status === "failure");
  const gap = (failing ? CLOCK_LIMITS.deployFailingGapMinutes : CLOCK_LIMITS.deployGapMinutes) * MINUTE;
  // Scheduled runs often end without building, so only requested ones count.
  if (runs.some((r) => (r.dispatched || r.status === "failure") && now.getTime() - r.createdAt.getTime() < gap)) return null;

  const dataAt = state.dataAt?.getTime() ?? -Infinity;
  const morning = ukTimeOn(now, CLOCK_LIMITS.priceChangeUntilHour);
  const change = priceChangeOn(now);
  if (now >= change && now < morning && dataAt < change.getTime()) {
    return { job: "deploy", reason: "the nightly price change", olderThan: change.toISOString() };
  }
  const lastBuild = matchWindowAt(game, now)?.lastBuild;
  if (lastBuild && now >= lastBuild) {
    if (dataAt >= lastBuild.getTime()) return null;
    return { job: "deploy", reason: "the day's last match is over", olderThan: lastBuild.toISOString() };
  }

  const rule = rebuildRule(game, now);
  if (!rule || now.getTime() - dataAt < rule.minutes * MINUTE) return null;
  const age = state.dataAt ? `the data is ${Math.round((now.getTime() - dataAt) / MINUTE)} minutes old` : "the data's age isn't known";
  return { job: "deploy", reason: `${age}, ${rule.why}`, olderThan: "limit" };
}

export interface ClockOptions {
  /** For the tests; see CLOCK_STARTS_DEADLINE_ARCHIVE. */
  startsArchive?: boolean;
}

/** What should be started now. Empty outside the season. */
export function dueNow(game: ClockGame, state: ClockState, now: Date, options: ClockOptions = {}): DueJob[] {
  const due: DueJob[] = [];
  const deploy = deployDue(game, state, now);
  if (deploy) due.push(deploy);
  for (const slot of openSlots(game, now, options.startsArchive ?? CLOCK_STARTS_DEADLINE_ARCHIVE)) {
    if (due.some((d) => d.job === slot.job)) continue;
    if (slotIsDue(slot, state.runs[slot.job] ?? [], now)) due.push({ job: slot.job, reason: slot.reason });
  }
  return due;
}

const STEP = 5 * MINUTE;

/**
 * When something is next due in the window `now` is in or just before, if
 * nothing else happens; null away from a window, or when the rest of it holds
 * nothing. The clock stays up only for this. It asks dueNow about each five minutes to
 * come, so the two can't disagree.
 */
export function nextInWindow(game: ClockGame, state: ClockState, now: Date, options: ClockOptions = {}): Date | null {
  const window = windowToServe(game, now);
  if (!window) return null;
  // Anything under way will have ended by then: only its start and result are guessed.
  const runs: ClockState["runs"] = {};
  let dataAt = state.dataAt;
  for (const [job, list] of Object.entries(state.runs) as [ClockJob, readonly ClockRun[]][]) {
    runs[job] = list.map((r) => (isRunning(r, now) ? { ...r, status: "success" as const, updatedAt: now } : r));
    if (job === "deploy" && list.some((r) => isRunning(r, now) && r.dispatched)) dataAt = now;
  }
  for (let t = Math.ceil((now.getTime() + 1) / STEP) * STEP; t < window.to.getTime(); t += STEP) {
    if (dueNow(game, { dataAt, runs }, new Date(t), options).length) return new Date(t);
  }
  return null;
}

/** Whether a clock should be up now: in a window or just before one, with something due now or later in it. */
export function clockNeeded(game: ClockGame, state: ClockState, now: Date, options: ClockOptions = {}): boolean {
  if (!windowToServe(game, now)) return false;
  return dueNow(game, state, now, options).length > 0 || nextInWindow(game, state, now, options) !== null;
}
