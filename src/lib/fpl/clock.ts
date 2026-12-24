// The clock's timetable: which of the repository's jobs are due at a given
// moment, and whether anything is close enough to be worth waiting for.
//
// GitHub starts scheduled workflows hours late (docs/clock.md has the
// measurements), so .github/workflows/clock.yml stays running through the
// hours when timing matters and starts the other workflows itself. This file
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
   * The clock keeps running when something timed is due within this many hours,
   * and ends otherwise. Four carries it from a late match's last rebuild
   * (22:30 UK) to the night's price change at 01:40.
   */
  waitHours: 4,
  /** Match window: from this long before the day's first kickoff ... */
  beforeKickoffHours: 2,
  /** ... or this long before a deadline on that day, if earlier ... */
  beforeDeadlineHours: 3,
  /** ... to this long after the day's last kickoff (the match, the bonus points and a margin). */
  afterKickoffHours: 3,
  /** The day before a deadline, when clubs give team news: UK hours. */
  eveFromHour: 12,
  eveToHour: 22,
  /** Other rebuilds are only worth making between these UK hours. */
  dayFromHour: 7,
  dayToHour: 23,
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
 * The data's age at which the clock asks for a rebuild: a little over the
 * limits the deploy workflow applies itself (scripts/plan-run.ts), so a run
 * the clock starts always finds the data old enough. On match days the fetch
 * comes about two minutes after the request, which makes the cadence 30
 * minutes.
 */
export const CLOCK_DATA_AGE_MINUTES = {
  matchWindow: MAX_DATA_AGE_MINUTES.matchDay + 8,
  otherwise: MAX_DATA_AGE_MINUTES.otherDay + 5,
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
  /** Timed: the clock waits for it. Otherwise it is only started when the clock is running anyway. */
  timed: boolean;
}

/** A moment from which a job is due, until a run of it has done the work. */
interface Slot {
  job: ClockJob;
  at: Date;
  until: Date;
  reason: string;
  timed: boolean;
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

/** The hours around `now`'s matches when the site is rebuilt every 30 minutes, or null. */
export function matchWindowAt({ events, fixtures }: ClockGame, now: Date): { from: Date; to: Date } | null {
  // Only kickoffs near enough to matter, grouped by UK day.
  const days = new Map<string, number[]>();
  for (const f of fixtures) {
    const at = f.kickoff_time ? Date.parse(f.kickoff_time) : NaN;
    if (!(Math.abs(at - now.getTime()) <= 2 * DAY)) continue;
    const key = ukDateKey(new Date(at));
    days.set(key, [...(days.get(key) ?? []), at]);
  }
  const deadlines = deadlinesOf(events).filter((d) => Math.abs(d.at.getTime() - now.getTime()) <= 2 * DAY);
  for (const [day, kickoffs] of days) {
    const deadline = deadlines.find((d) => ukDateKey(d.at) === day);
    const from = Math.min(
      Math.min(...kickoffs) - CLOCK_LIMITS.beforeKickoffHours * HOUR,
      deadline ? deadline.at.getTime() - CLOCK_LIMITS.beforeDeadlineHours * HOUR : Infinity,
    );
    const to = Math.max(...kickoffs) + CLOCK_LIMITS.afterKickoffHours * HOUR;
    if (now.getTime() >= from && now.getTime() < to) return { from: new Date(from), to: new Date(to) };
  }
  return null;
}

/** How old the data may get at `now`, or null when no rebuild is wanted for its age alone. */
function rebuildRule(game: ClockGame, now: Date): { minutes: number; timed: boolean; why: string } | null {
  if (matchWindowAt(game, now)) return { minutes: CLOCK_DATA_AGE_MINUTES.matchWindow, timed: true, why: "around today's matches" };
  const tomorrow = ukDateKey(shift(ukTimeOn(now, 12), DAY));
  const eve = deadlinesOf(game.events).some((d) => ukDateKey(d.at) === tomorrow);
  const within = (from: number, to: number) => now >= ukTimeOn(now, from) && now < ukTimeOn(now, to);
  if (eve && within(CLOCK_LIMITS.eveFromHour, CLOCK_LIMITS.eveToHour)) {
    return { minutes: CLOCK_DATA_AGE_MINUTES.otherwise, timed: true, why: "the day before a deadline" };
  }
  if (within(CLOCK_LIMITS.dayFromHour, CLOCK_LIMITS.dayToHour)) return { minutes: CLOCK_DATA_AGE_MINUTES.otherwise, timed: false, why: "in the daytime" };
  return null;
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
        timed: true,
        retries: 3,
      });
    }

    if (passed) {
      const after = (minutes: number) => shift(passed.at, minutes * MINUTE);
      // FPL opens the teams 40 minutes or more after a deadline. The job sees
      // for itself whether that has happened and whether it has them already.
      for (const [from, until] of [[45, 90], [90, 180], [180, 360]]) {
        add({ job: "topManagers", at: after(from), until: after(until), reason: `Gameweek ${passed.gameweek}'s teams should be open`, timed: true, retries: 0 });
      }
      add({ job: "dataJobs", at: after(15), until: after(60), reason: `check Gameweek ${passed.gameweek}'s record`, timed: true, retries: 0 });
    }

    if (next) {
      const before = (hours: number) => shift(next.at, -hours * HOUR);
      const about = (hours: number) => `${hours} hours before Gameweek ${next.gameweek}'s deadline`;
      // Who the top managers are is noted before the deadline, once the last gameweek has settled.
      add({ job: "topManagers", at: before(20), until: before(4), reason: about(20), timed: false, retries: 0 });
      add({ job: "topManagers", at: before(4), countsFrom: before(8), until: before(0), reason: about(4), timed: false, retries: 0 });
      add({ job: "dataJobs", at: before(3.4), until: before(2), reason: about(3.4), timed: true, retries: 0 });

      // The workflow's own times, less the one in the night. A run reads only
      // episodes it hasn't read, but it calls a paid model: no second try
      // before the next slot, and none within three hours of the last run.
      if (now >= before(96) && now < before(1)) {
        for (const [hour, end] of [[8, 14], [14, 20], [20, 23]]) {
          const at = ukTimeOn(now, hour, 23);
          add({ job: "creators", at, countsFrom: shift(at, -3 * HOUR), until: ukTimeOn(now, end, 23), reason: about(Math.round((next.at.getTime() - now.getTime()) / HOUR)), timed: false, retries: 0 });
        }
      }

      if (withArchive) {
        const marks = [...CAPTURE_SLOTS, HOLD_WINDOW_HOURS].sort((a, b) => b - a);
        marks.forEach((mark, i) =>
          add({ job: "archive", at: before(mark), until: before(marks[i + 1] ?? 0.2), reason: about(mark), timed: true, retries: 3 }),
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
        add({ job: "recap", at, countsFrom: shift(at, -3 * HOUR), until: ukTimeOn(now, end, 37), reason: `Gameweek ${settled.id} has settled`, timed: false, retries: 0 });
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
  const morning = ukTimeOn(now, CLOCK_LIMITS.dayFromHour);
  const change = priceChangeOn(now);
  if (now >= change && now < morning && dataAt < change.getTime()) {
    return { job: "deploy", reason: "the nightly price change", olderThan: change.toISOString(), timed: true };
  }
  // The night's record feeds /players/prices/: one more build once it is kept.
  const recorded = (state.runs.prices ?? [])
    .filter((r) => r.status === "success" && r.createdAt >= ukTimeOn(now, PRICE_READ_FROM_UK_HOUR))
    .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())[0];
  if (recorded && now < morning && recorded.updatedAt <= now && dataAt < recorded.updatedAt.getTime()) {
    return { job: "deploy", reason: "the night's prices are recorded", olderThan: recorded.updatedAt.toISOString(), timed: true };
  }

  const rule = rebuildRule(game, now);
  if (!rule || now.getTime() - dataAt < rule.minutes * MINUTE) return null;
  const age = state.dataAt ? `the data is ${Math.round((now.getTime() - dataAt) / MINUTE)} minutes old` : "the data's age isn't known";
  return { job: "deploy", reason: `${age}, ${rule.why}`, olderThan: "limit", timed: rule.timed };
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
    if (slotIsDue(slot, state.runs[slot.job] ?? [], now)) due.push({ job: slot.job, reason: slot.reason, timed: slot.timed });
  }
  return due;
}

const STEP = 5 * MINUTE;

/**
 * When something timed is next due if nothing else happens, looking
 * `waitHours` ahead; null when the clock has nothing to wait for. It asks
 * dueNow about each five minutes to come, so the two can't disagree.
 */
export function nextTimed(game: ClockGame, state: ClockState, now: Date, options: ClockOptions = {}): Date | null {
  // Anything under way will have ended by then: only its start and result are guessed.
  const runs: ClockState["runs"] = {};
  let dataAt = state.dataAt;
  for (const [job, list] of Object.entries(state.runs) as [ClockJob, readonly ClockRun[]][]) {
    runs[job] = list.map((r) => (isRunning(r, now) ? { ...r, status: "success" as const, updatedAt: now } : r));
    if (job === "deploy" && list.some((r) => isRunning(r, now) && r.dispatched)) dataAt = now;
  }
  const until = now.getTime() + CLOCK_LIMITS.waitHours * HOUR;
  const first = Math.ceil((now.getTime() + 1) / STEP) * STEP;
  for (let t = first; t <= until; t += STEP) {
    const at = new Date(t);
    if (dueNow(game, { dataAt, runs }, at, options).some((d) => d.timed)) return at;
  }
  return null;
}
