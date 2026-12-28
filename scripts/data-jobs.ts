// Decides whether the scheduled data jobs have done their work, so that none
// of them can fail quietly: the deadline archive, the daily price record,
// creator calls, recaps, and the clock that starts them on time
// (docs/clock.md). check-data-jobs.ts reads FPL, the data branch and
// GitHub and passes them in; everything here is a pure function of them and
// the time. Each check that fails becomes one GitHub issue, by the freshness
// check's rules (freshness-alert.ts).
//
// Every threshold is in DATA_JOB_LIMITS. docs/data-branch.md explains them.

import {
  CAPTURE_SLOTS,
  FINAL_LEAD_MINUTES,
  HOLD_WINDOW_HOURS,
  dayBefore,
  isSettled,
  nextDeadline,
  priceSeasonOpen,
  seasonOfEvents,
  ukDateKey,
  ukMinutesOfDay,
  type DeadlineArchive,
  type FplEvent,
} from "../src/lib/fpl";
import { RUNNER_LIMITS } from "./clock-runner";
import type { AlertSpec } from "./freshness-alert";
import type { WorkflowRun } from "./github-api";

/**
 * When a job counts as late. GitHub starts an hourly schedule every three to
 * seven hours in practice (December 2026), so each limit leaves room for a
 * couple of runs that never came.
 */
export const DATA_JOB_LIMITS = {
  /** Deadline archive: by this many hours before the deadline there must be some capture (the first is due at 72). */
  firstCaptureHoursLeft: 48,
  /** ... and by this many, one from the last 24 hours. */
  dayCaptureHoursLeft: 18,
  /** From this many hours before, a run must be under way, waiting for the last captures (runs hold from 4 hours before). */
  finalStretchHoursLeft: 3.5,
  /** After the deadline: a last capture earlier than this many minutes before it is late. */
  lateCaptureMinutes: 90,
  /** A missed, late or incomplete record is reported for at least this long after its deadline, and until the next gameweek's first capture is due. */
  missedForHours: 48,
  /** Creator calls: some must be captured or proposed by this many hours before the deadline (capture starts at 96). */
  creatorCallsHoursLeft: 24,
  /** Recap: proposed within this many hours of the gameweek's last kickoff. It has taken 19 to 36. */
  recapHours: 48,
  /** ... and not worth a reminder this many days after the season's last match. */
  recapSeasonEndDays: 14,
  /** Price record: today's must be there by this hour, UK time (it is due from 03:00). */
  priceUkHour: 15,
  /** A workflow this new has nothing to answer for yet. */
  newWorkflowHours: 36,
  /** Clock: a stopped one is started again, unless this many runs of it have failed ... */
  clockFailures: 3,
  /** ... in this many hours. Then it is left alone and reported. */
  clockFailureHours: 6,
  /** ... and not this soon after its last run ended by itself. */
  clockRestMinutes: 10,
} as const;

/** The first gameweek the archive could have kept, by season; from gameweek 1 in any other. */
const FIRST_ARCHIVED: Record<string, number> = { "2026-27": 17 };

const HOUR = 3_600_000;
const MINUTE = 60_000;

export interface JobCheck {
  ok: boolean;
  /** One sentence: what is wrong, or why nothing is. */
  message: string;
  /** What kind of problem, so a change of kind is news and a change of numbers isn't. */
  reason: string;
  /** What the owner should do. Empty when `ok`. */
  advice: string;
  /** Nothing can be done about it any more: say it once, without daily reminders. */
  final?: boolean;
  /** `ok` because the moment has passed, not because it was put right. */
  lapsed?: boolean;
}

const fine = (message: string, lapsed = false): JobCheck => ({ ok: true, message, reason: "", advice: "", ...(lapsed ? { lapsed } : {}) });
const problem = (reason: string, message: string, advice: string, final = false): JobCheck => ({ ok: false, message, reason, advice, ...(final ? { final } : {}) });

/** "26 Dec, 11:00 UTC" */
export function utc(date: Date | string): string {
  return `${new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }).format(new Date(date))} UTC`;
}

const hours = (ms: number) => (ms < 2 * HOUR ? `${Math.max(0, Math.round(ms / MINUTE))} minutes` : `${(ms / HOUR).toFixed(1).replace(/\.0$/, "")} hours`);
const runByHand = (workflow: string, extra = "") => `Actions → ${workflow} → Run workflow, from master${extra}`;

type JobEvent = Pick<FplEvent, "id" | "deadline_time" | "is_next" | "is_current" | "finished" | "data_checked">;

// ─── Deadline archive ───────────────────────────────────────────────────────

/** What the data branch holds for one gameweek. */
export interface KeptRecord {
  record: Pick<DeadlineArchive, "generatedAt" | "projections"> | null;
  /** The record is there but can't be read. */
  unreadable?: string;
  /** The site's tools data beside it can be read. */
  tools: boolean;
}

export interface DeadlineCheckArgs {
  events: readonly JobEvent[];
  now: Date;
  kept: (gameweek: number) => KeptRecord;
  /** A run of the deadline archive is queued or under way. */
  running: boolean;
}

/** What a record is missing, in words; empty when it is complete. */
function missingParts(kept: KeptRecord): string[] {
  return [...(kept.record?.projections ? [] : ["the site's projections"]), ...(kept.tools ? [] : ["the site's tools data"])];
}

export function checkDeadlineArchive({ events, now, kept, running }: DeadlineCheckArgs): JobCheck {
  const season = seasonOfEvents(events);
  if (!season) return fine("FPL lists no season yet.");
  const from = FIRST_ARCHIVED[season] ?? 1;
  const limits = DATA_JOB_LIMITS;

  const next = nextDeadline(events);
  if (next && next.gameweek >= from && next.deadline > now) {
    const { gameweek, deadline } = next;
    const left = deadline.getTime() - now.getTime();
    const { record, unreadable, tools } = kept(gameweek);
    const at = record ? Date.parse(record.generatedAt) : -Infinity;
    const about = `Gameweek ${gameweek}'s deadline is in ${hours(left)} (${utc(deadline)})`;
    const have = record ? `the last capture is from ${utc(record.generatedAt)}` : unreadable ? "its record can't be read" : "nothing has been captured";

    const finalDone = at >= deadline.getTime() - 2 * FINAL_LEAD_MINUTES * MINUTE;
    if (left <= limits.finalStretchHoursLeft * HOUR && left > FINAL_LEAD_MINUTES * MINUTE && !running && !finalDone) {
      return problem(
        "final stretch not running",
        `${about}, no run of the deadline archive is under way, and ${have}.`,
        `Before the deadline: ${runByHand("Deadline archive", ", with both boxes unticked")}. One run is enough: it waits, captures every 20 minutes and takes its last capture ${FINAL_LEAD_MINUTES} minutes before the deadline. What isn't captured by then is lost.`,
      );
    }
    if (left <= limits.dayCaptureHoursLeft * HOUR && at < deadline.getTime() - 24 * HOUR && !running) {
      return problem(
        "capture overdue",
        `${about} and the 24-hour capture hasn't been taken: ${have}.`,
        `${runByHand("Deadline archive", ", with both boxes unticked")}: it takes the capture at once. If it fails, its log says why. From ${HOLD_WINDOW_HOURS} hours before the deadline, run it once more if no run is under way: that one stays until the deadline.`,
      );
    }
    if (left <= limits.firstCaptureHoursLeft * HOUR && !record && !running) {
      return problem(
        "capture overdue",
        `${about} and the ${CAPTURE_SLOTS[0]}-hour capture hasn't been taken: ${have}.`,
        `${runByHand("Deadline archive", ", with both boxes unticked")}: it takes the capture at once. If it fails, its log says why.`,
      );
    }
    const missing = record ? missingParts({ record, tools }) : [];
    if (left <= 24 * HOUR && missing.length) {
      return problem(
        "record incomplete, deadline ahead",
        `${about} and its record lacks ${missing.join(" and ")} (captured ${utc(record!.generatedAt)}).`,
        `The projections need the deploy's last snapshot, with every finished match in it: run the deploy workflow (${runByHand("Azure Static Web Apps CI/CD")}), then ${runByHand("Deadline archive", ", with force ticked")}. The capture's log says what was missing.`,
      );
    }
  }

  // The last deadline that has gone by.
  const passed = events
    .filter((e) => e.deadline_time && e.id >= from && Date.parse(e.deadline_time) <= now.getTime())
    .sort((a, b) => b.id - a.id)[0];
  if (!passed) return fine(next ? `Gameweek ${next.gameweek}'s captures are on time.` : "No deadline to capture.");
  const deadline = Date.parse(passed.deadline_time!);
  const reportUntil = Math.max(deadline + limits.missedForHours * HOUR, next ? next.deadline.getTime() - CAPTURE_SLOTS[0] * HOUR : 0);
  if (now.getTime() > reportUntil) return fine(`Gameweek ${passed.id} is over; its record can't be changed any more.`, true);

  const state = kept(passed.id);
  const lost = "Nothing can bring it back: FPL has overwritten the figures. This issue closes itself when the gameweek has passed.";
  const why = "Look at the Deadline archive runs of that day for the cause, so the next one isn't missed.";
  if (!state.record) {
    return problem(
      state.unreadable ? "record unreadable" : "deadline missed",
      state.unreadable
        ? `Gameweek ${passed.id}'s record can't be read: ${state.unreadable}`
        : `Gameweek ${passed.id}'s deadline (${utc(passed.deadline_time!)}) passed with no record kept.`,
      state.unreadable ? "Look at the file's history on the data branch: each capture is a commit, so an earlier one can be read from it." : `${lost} ${why}`,
      true,
    );
  }
  const early = deadline - Date.parse(state.record.generatedAt);
  if (early > limits.lateCaptureMinutes * MINUTE) {
    return problem(
      "last capture too early",
      `Gameweek ${passed.id}'s last capture was ${hours(early)} before its deadline (${utc(state.record.generatedAt)}); it should be about ${FINAL_LEAD_MINUTES} minutes before.`,
      `The record is kept and is still a view from before the deadline, but it misses the last team news and transfers. ${lost} ${why}`,
      true,
    );
  }
  const missing = missingParts(state);
  if (missing.length) {
    return problem(
      "record incomplete",
      `Gameweek ${passed.id}'s record lacks ${missing.join(" and ")}.`,
      `The rest of the record is kept. The capture before it may have had them: each one is a commit on the data branch. ${lost} ${why}`,
      true,
    );
  }
  return fine(`Gameweek ${passed.id}'s record is complete, captured ${hours(early)} before the deadline.`);
}

// ─── Daily price record ─────────────────────────────────────────────────────

export interface PriceCheckArgs {
  events: readonly JobEvent[];
  now: Date;
  /** The last recorded UK day, or null. */
  lastDay: string | null;
  /** When the workflow first existed; null when that isn't known. */
  workflowCreatedAt: string | null;
}

export function checkPriceRecord({ events, now, lastDay, workflowCreatedAt }: PriceCheckArgs): JobCheck {
  if (!priceSeasonOpen(events, now)) return fine("The season is over or hasn't started: no prices to record.", true);
  if (workflowCreatedAt && now.getTime() - Date.parse(workflowCreatedAt) < DATA_JOB_LIMITS.newWorkflowHours * HOUR) {
    return fine("The price record has only just been set up.");
  }
  const today = ukDateKey(now);
  const due = ukMinutesOfDay(now) >= DATA_JOB_LIMITS.priceUkHour * 60 ? today : dayBefore(today);
  // Before the first deadline's week there was nothing to record.
  const opened = Date.parse(events.find((e) => e.id === 1)!.deadline_time!) - 7 * 24 * HOUR;
  if (now.getTime() - opened < DATA_JOB_LIMITS.newWorkflowHours * HOUR) return fine("The season's price record has only just opened.");
  if (lastDay && lastDay >= due) return fine(`Prices are recorded up to ${lastDay}.`);
  return problem(
    "prices missing",
    `No prices are recorded for ${due}; ${lastDay ? `the last day kept is ${lastDay}` : "none have been kept this season"}.`,
    `Between 03:00 and midnight UK time: ${runByHand("Price record")}. It records today and lists every change since the last day kept, but which night each one happened on, and the transfers behind it, are lost for the days between. If it fails, its log says why.`,
  );
}

// ─── Creator calls ──────────────────────────────────────────────────────────

export interface CreatorCheckArgs {
  events: readonly JobEvent[];
  now: Date;
  /** The gameweek has a calls file on master. */
  published: (gameweek: number) => boolean;
  /** Titles of open pull requests. */
  openPulls: readonly string[];
}

export const creatorCallsTitle = (gameweek: number) => `Creator calls: Gameweek ${gameweek}`;
export const recapTitle = (gameweek: number) => `Recap: Gameweek ${gameweek}`;

export function checkCreatorCalls({ events, now, published, openPulls }: CreatorCheckArgs): JobCheck {
  const next = nextDeadline(events);
  const left = next ? next.deadline.getTime() - now.getTime() : 0;
  if (!next || left <= 0) return fine("No deadline ahead.", true);
  if (published(next.gameweek)) return fine(`Gameweek ${next.gameweek}'s creator calls are published.`);
  if (openPulls.includes(creatorCallsTitle(next.gameweek))) return fine(`Gameweek ${next.gameweek}'s creator calls are in an open pull request.`);
  if (left > DATA_JOB_LIMITS.creatorCallsHoursLeft * HOUR) return fine(`Gameweek ${next.gameweek}'s creator calls aren't due yet.`, true);
  return problem(
    "no creator calls",
    `Gameweek ${next.gameweek}'s deadline is in ${hours(left)} (${utc(next.deadline)}) and no creator calls are captured: there is no file on master or the data branch and no open pull request.`,
    `${runByHand("Creator calls")}: it publishes what it finds. If a run says it captured nothing, the creators may not have published yet; its summary names any calls held back as unclear. If a branch creator-calls/… exists with no pull request, open one from it.`,
  );
}

// ─── Recaps ─────────────────────────────────────────────────────────────────

/** The gameweek the recap workflow would write next: the latest one whose points are final. */
export function latestSettled(events: readonly JobEvent[]): number | null {
  return events.filter(isSettled).map((e) => e.id).sort((a, b) => b - a)[0] ?? null;
}

export interface RecapCheckArgs {
  events: readonly JobEvent[];
  now: Date;
  published: (gameweek: number) => boolean;
  openPulls: readonly string[];
  /** The gameweek's last kickoff; only asked for when there is no recap. */
  lastKickoff: (gameweek: number) => Promise<Date | null>;
}

export async function checkRecap({ events, now, published, openPulls, lastKickoff }: RecapCheckArgs): Promise<JobCheck> {
  const gameweek = latestSettled(events);
  if (gameweek === null) return fine("No gameweek is settled yet.", true);
  if (published(gameweek)) return fine(`Gameweek ${gameweek}'s recap is published.`);
  if (openPulls.includes(recapTitle(gameweek))) return fine(`Gameweek ${gameweek}'s recap is in an open pull request.`);
  const kickoff = await lastKickoff(gameweek);
  const since = kickoff ? now.getTime() - kickoff.getTime() : 0;
  if (since <= DATA_JOB_LIMITS.recapHours * HOUR) return fine(`Gameweek ${gameweek} was settled only recently: its recap isn't late yet.`, true);
  if (events.every((e) => e.finished) && since > DATA_JOB_LIMITS.recapSeasonEndDays * 24 * HOUR) return fine("The season is over.", true);
  return problem(
    "no recap",
    `Gameweek ${gameweek} is settled, its last match kicked off ${hours(since)} ago, and it has no recap: nothing on master and no open pull request.`,
    `${runByHand("Recap", `, with gameweek ${gameweek}`)}. If it fails because the checker rejected the recap, run it again. If a branch recap/… exists with no pull request, open one from it, or delete the branch and run it again.`,
  );
}

// ─── The clock ──────────────────────────────────────────────────────────────

export interface ClockCheckArgs {
  now: Date;
  /** The clock should be up now (clockNeeded). */
  needed: boolean;
  /** Why it is meant to be off, or null: the CLOCK variable, or its workflow is disabled or not on master yet. */
  off: string | null;
  /** Its newest runs, newest first. */
  runs: readonly Pick<WorkflowRun, "status" | "conclusion" | "created_at" | "updated_at">[];
  /** Runs requested in the last 24 hours. */
  dispatches: number;
}

/**
 * The clock is only up around deadlines and matches, so not running is no problem
 * in itself. When it is needed and isn't running, this check starts it again
 * (`restart`) and says nothing; the issue opens only when that can't help. The
 * site updates without it, just later, so nothing here is urgent.
 */
export function checkClock({ now, needed, off, runs, dispatches }: ClockCheckArgs): JobCheck & { restart: boolean } {
  const quiet = (message: string, lapsed = false) => ({ ...fine(message, lapsed), restart: false });
  if (off) return quiet(`The clock is off: ${off}.`, true);
  if (runs.some((r) => r.status !== "completed")) return quiet("The clock is running.");
  const ago = (iso: string) => now.getTime() - Date.parse(iso);
  const limits = DATA_JOB_LIMITS;
  // Runs replaced in the queue end as "cancelled": they say nothing about the clock.
  const failed = runs.filter((r) => ["failure", "timed_out", "startup_failure"].includes(r.conclusion ?? "") && ago(r.updated_at) < limits.clockFailureHours * HOUR);
  const latest = runs.find((r) => r.conclusion !== "cancelled");
  if (failed.length >= limits.clockFailures && latest?.conclusion !== "success") {
    return {
      ...problem(
        "clock failing",
        `The clock has failed ${failed.length} times in ${limits.clockFailureHours} hours, so it is no longer started again.`,
        `Open the newest failed run under Actions → Clock: its log says why. The cron schedules carry on without it, hours later than planned. To leave it off, set the repository variable CLOCK to off.`,
      ),
      restart: false,
    };
  }
  if (!needed) return quiet("It isn't a deadline's or matches' hours, or nothing more is due in them.", latest?.conclusion !== "success");
  if (dispatches >= RUNNER_LIMITS.dispatchesPerDay) {
    return {
      ...problem(
        "daily limit",
        `The clock has stopped at its daily limit: ${dispatches} runs were requested in 24 hours (limit ${RUNNER_LIMITS.dispatchesPerDay}).`,
        `A normal day needs fewer than that. Look under Actions for the workflow that ran most, and why. The clock may start again by itself as the 24 hours pass, and the cron schedules carry on meanwhile.`,
      ),
      restart: false,
    };
  }
  // Someone pressed "Cancel workflow": leave it to the next scheduled run.
  if (runs[0]?.conclusion === "cancelled") return quiet("The clock was cancelled; its next scheduled run starts it.", true);
  if (latest?.conclusion === "success" && ago(latest.updated_at) < limits.clockRestMinutes * MINUTE) return quiet("The clock has only just ended.");
  return { ...fine("The clock is needed and wasn't running."), restart: true };
}

// ─── What is due next, for the run's summary ───────────────────────────────

export interface NextDue {
  archive: string;
  prices: string;
  creators: string;
  recap: string;
}

/** When each job next has something to do, in a few words. */
export function nextDue(events: readonly JobEvent[], now: Date, lastDay: string | null, captureStartsHours = 96): NextDue {
  const next = nextDeadline(events);
  const ahead = next && next.deadline > now ? next : null;
  const before = (h: number) => new Date(ahead!.deadline.getTime() - h * HOUR);
  const mark = ahead && [...CAPTURE_SLOTS, HOLD_WINDOW_HOURS].sort((a, b) => b - a).find((h) => before(h) > now);
  const settled = latestSettled(events);
  const today = ukDateKey(now);
  return {
    archive: !ahead ? "nothing until FPL names the next deadline" : mark ? `the ${mark}-hour mark, ${utc(before(mark))} (GW${ahead.gameweek})` : `now, until ${utc(ahead.deadline)} (GW${ahead.gameweek})`,
    prices: !priceSeasonOpen(events, now) ? "nothing until next season" : lastDay && lastDay >= today ? `after 03:00 UK on ${dayBefore(today, -1)}` : `today, ${today}, from 03:00 UK`,
    creators: !ahead ? "nothing until FPL names the next deadline" : before(captureStartsHours) > now ? `from ${utc(before(captureStartsHours))} (GW${ahead.gameweek})` : `now, until ${utc(ahead.deadline)} (GW${ahead.gameweek})`,
    recap: events.every((e) => e.finished) ? "nothing until next season" : `when gameweek ${(settled ?? 0) + 1} is settled`,
  };
}

// ─── The issues ─────────────────────────────────────────────────────────────

export type DataJob = "archive" | "prices" | "creators" | "recap" | "clock";

/** Each job's issue title: one open issue per job at most, found by its title. */
export const DATA_JOB_TITLES: Record<DataJob, string> = {
  archive: "Deadline archive needs attention",
  prices: "Daily price record is missing",
  creators: "Creator calls are missing before a deadline",
  recap: "Gameweek recap is overdue",
  clock: "The clock has stopped",
};

/** How a job's issue opens, changes and closes: the freshness check's rules, with this check's words. */
export function alertSpecFor(job: DataJob, check: JobCheck): AlertSpec {
  return {
    title: DATA_JOB_TITLES[job],
    intro: "The data jobs check found a problem:",
    reasonOf: () => check.reason,
    adviceFor: () => check.advice,
    footer:
      "This issue is edited on each check, which sends no notification. " +
      `${check.final ? "It gets no reminders, because nothing can be done about it now" : "The check comments only if the problem changes or, at most once a day, as a reminder"}, ` +
      "and it closes this issue when the problem is over. The limits are in `scripts/data-jobs.ts` and explained in `docs/data-branch.md`.",
    remind: !check.final,
  };
}
