// The clock's loop, with the time, GitHub, FPL and the site passed in so the
// tests can run days of it in a moment. What is due comes from
// src/lib/fpl/clock.ts; this waits, starts it, and knows when to stop.
// See docs/clock.md.

import {
  dueNow,
  nextTimed,
  priceSeasonOpen,
  type ClockGame,
  type ClockJob,
  type ClockOptions,
  type ClockRun,
  type ClockState,
  type DueJob,
} from "../src/lib/fpl";
import type { WorkflowRun } from "./github-api";

const MINUTE = 60_000;

export const CLOCK_WORKFLOW = "clock.yml";

/** The workflow each job is. */
export const CLOCK_WORKFLOWS: Record<ClockJob, string> = {
  deploy: "azure-static-web-apps-green-plant-0bd68360f.yml",
  prices: "price-record.yml",
  topManagers: "top-managers.yml",
  creators: "creator-calls.yml",
  recap: "recap.yml",
  dataJobs: "data-jobs.yml",
  archive: "deadline-archive.yml",
};

export const RUNNER_LIMITS = {
  /** A run ends after this long, and hands over to a new one if something timed is still near. GitHub stops a job at 6 hours. */
  budgetMinutes: 300,
  /** Requested runs of all the clock's workflows, and of the clock, in any 24 hours. Past it the clock stops. */
  dispatchesPerDay: 60,
  /** It looks again at least this often while it waits. */
  maxSleepMinutes: 10,
  minSleepMinutes: 1,
  /** FPL is asked for the fixtures again after this long (two requests). */
  gameMinutes: 60,
  /** This many looks in a row that fail end the run, as a failure. */
  errorsInARow: 5,
  /** GitHub's list can take a moment to show a run that was just requested. */
  rememberMinutes: 3,
} as const;

export function toClockRuns(runs: readonly WorkflowRun[]): ClockRun[] {
  return runs.map((r) => ({
    createdAt: new Date(r.created_at),
    updatedAt: new Date(r.updated_at),
    // A run whose jobs were all skipped had nothing to do.
    status: r.status !== "completed" ? "running" : r.conclusion === "success" || r.conclusion === "skipped" ? "success" : "failure",
    dispatched: r.event === "workflow_dispatch",
  }));
}

export interface ClockDeps {
  now: () => Date;
  sleep: (ms: number) => Promise<void>;
  /** Gameweeks and fixtures. May throw while FPL is updating. */
  readGame: () => Promise<ClockGame>;
  /** When the live site's data was fetched, or null when the site can't say. */
  readDataAt: () => Promise<Date | null>;
  readRuns: () => Promise<ClockState["runs"]>;
  /** Runs requested in the last 24 hours, the clock's own included. */
  countDispatches: () => Promise<number>;
  /** Somebody has disabled the clock's workflow. */
  switchedOff: () => Promise<boolean>;
  /** Another run of the clock is queued behind this one. */
  successorQueued: () => Promise<boolean>;
  dispatch: (due: DueJob) => Promise<void>;
  handOver: () => Promise<void>;
  log: (line: string) => void;
}

export interface ClockRunOptions extends ClockOptions {
  /** Say what would be started and start nothing. */
  dryRun?: boolean;
  budgetMinutes?: number;
}

export type ClockEnd = "nothing due" | "handed over" | "switched off" | "daily limit" | "time is up" | "no fixtures";

export interface ClockResult {
  end: ClockEnd;
  started: { at: Date; job: ClockJob; reason: string }[];
}

const hhmm = (date: Date) => `${date.toISOString().slice(11, 16)} UTC`;
const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));

/**
 * Runs until nothing timed is near, its time is up, it is switched off or the
 * daily limit is reached. Throws when it can't work (GitHub or the site's
 * fixtures unreadable again and again). A run that throws hands over to
 * nobody: only the "time is up" ending does, so failures can't chain.
 */
export async function runClock(deps: ClockDeps, options: ClockRunOptions = {}): Promise<ClockResult> {
  const { now, log } = deps;
  const dryRun = options.dryRun ?? false;
  const startedAt = now().getTime();
  const budget = (options.budgetMinutes ?? RUNNER_LIMITS.budgetMinutes) * MINUTE;
  const started: ClockResult["started"] = [];
  const finish = (end: ClockEnd, why: string): ClockResult => {
    log(`${hhmm(now())} Ending: ${why}`);
    return { end, started };
  };

  let game: ClockGame | null = null;
  let gameAt = 0;
  let count = await deps.countDispatches();
  log(`${hhmm(now())} ${count} runs were requested in the last 24 hours (limit ${RUNNER_LIMITS.dispatchesPerDay}).`);
  let errors = 0;

  /** Runs started here that GitHub may not list yet; in a dry run, for good. */
  const remembered: { job: ClockJob; at: Date }[] = [];
  const withRemembered = (runs: ClockState["runs"]): ClockState["runs"] => {
    const all = { ...runs };
    for (const { job, at } of remembered) {
      const age = now().getTime() - at.getTime();
      if (!dryRun && age >= RUNNER_LIMITS.rememberMinutes * MINUTE) continue;
      // Listed already: the list knows better how it went.
      if (runs[job]?.some((r) => r.dispatched && Math.abs(r.createdAt.getTime() - at.getTime()) < MINUTE)) continue;
      all[job] = [...(all[job] ?? []), { createdAt: at, updatedAt: at, status: dryRun ? "success" : "running", dispatched: true }];
    }
    return all;
  };

  for (;;) {
    let next: Date | null = null;
    try {
      if (await deps.switchedOff()) return finish("switched off", "the workflow is disabled.");

      if (!game || now().getTime() - gameAt >= RUNNER_LIMITS.gameMinutes * MINUTE) {
        try {
          game = await deps.readGame();
          gameAt = now().getTime();
        } catch (error) {
          // FPL goes away for an hour or so after a deadline. The fixtures read before still hold.
          if (!game) return finish("no fixtures", `the fixtures can't be read: ${messageOf(error)}`);
          log(`${hhmm(now())} Keeping the fixtures read at ${hhmm(new Date(gameAt))}: ${messageOf(error)}`);
          gameAt = now().getTime() - (RUNNER_LIMITS.gameMinutes - 15) * MINUTE;
        }
      }

      const state: ClockState = { dataAt: await deps.readDataAt(), runs: withRemembered(await deps.readRuns()) };
      for (const due of dueNow(game, state, now(), options)) {
        if (count >= RUNNER_LIMITS.dispatchesPerDay) return finish("daily limit", `${count} runs were requested in 24 hours. The cron schedules carry on.`);
        log(`${hhmm(now())} ${dryRun ? "Would start" : "Starting"} ${due.job}: ${due.reason}.`);
        if (!dryRun) await deps.dispatch(due);
        count++;
        const at = now();
        remembered.push({ job: due.job, at });
        started.push({ at, job: due.job, reason: due.reason });
      }
      next = nextTimed(game, { dataAt: state.dataAt, runs: withRemembered(state.runs) }, now(), options);
      errors = 0;
    } catch (error) {
      errors++;
      log(`${hhmm(now())} ${messageOf(error)} (${errors} in a row)`);
      if (errors >= RUNNER_LIMITS.errorsInARow) throw error;
      next = now();
    }

    if (next === null) {
      const off = game && !priceSeasonOpen(game.events, now());
      return finish("nothing due", off ? "the season is over or hasn't started." : "nothing timed is near. The next scheduled run looks again.");
    }
    const left = startedAt + budget - now().getTime();
    if (left <= 0) {
      if (errors > 0) return finish("time is up", "the last look failed, so nobody takes over: the next scheduled run does.");
      if (await deps.successorQueued()) return finish("time is up", "the next run is queued already.");
      if (count >= RUNNER_LIMITS.dispatchesPerDay) return finish("daily limit", "no handover past the daily limit.");
      log(`${hhmm(now())} ${dryRun ? "Would hand over" : "Handing over"} to a new run: something is due at ${hhmm(next)}.`);
      if (!dryRun) await deps.handOver();
      return finish("handed over", "its time is up.");
    }
    const wait = Math.max(
      RUNNER_LIMITS.minSleepMinutes * MINUTE,
      Math.min(next.getTime() - now().getTime(), RUNNER_LIMITS.maxSleepMinutes * MINUTE, left),
    );
    await deps.sleep(wait);
  }
}
