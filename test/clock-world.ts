// A pretend GitHub, FPL and site for the clock's tests: virtual time, runs that
// take as long as the real ones, late cron arrivals, and the rules that matter
// (one clock at a time and one waiting, the deploy's own age check).

import {
  dueNow,
  nextTimed,
  planDispatchedRun,
  planScheduledRun,
  ukMinutesOfDay,
  type ClockGame,
  type ClockJob,
  type ClockRun,
  type ClockState,
} from "../src/lib/fpl";
import { checkClock } from "../scripts/data-jobs";
import { runClock, type ClockResult, type ClockRunOptions } from "../scripts/clock-runner";

const MINUTE = 60_000;

/** Minutes each workflow takes, from its real runs. */
const TAKES: Record<ClockJob, number> = { deploy: 4, prices: 1, topManagers: 9, creators: 10, recap: 1, dataJobs: 1, archive: 1 };

export interface World {
  game: ClockGame | ((now: Date) => ClockGame);
  from: Date;
  to: Date;
  /** When GitHub lets the clock's cron, or any watched workflow's, start. */
  arrivals?: readonly Date[];
  /** Cron deploys that arrive, with the age rule they apply. */
  cronDeploys?: readonly Date[];
  dataAt?: Date;
  /** Runs of this job started at this time fail. */
  fails?: (job: ClockJob, at: Date) => boolean;
  /** FPL can't be read at this time. */
  fplDown?: (at: Date) => boolean;
  /** GitHub's API answers with errors at this time. */
  githubDown?: (at: Date) => boolean;
  /** The clock's workflow is disabled from this time. */
  offFrom?: Date;
  /** The runner dies at this time. */
  crashAt?: Date;
  options?: ClockRunOptions;
  /** Whether the data jobs check starts a stopped clock (it runs after every other workflow). */
  restarts?: boolean;
}

export interface Outcome {
  started: { at: Date; job: ClockJob; reason: string }[];
  /** When the site's data was fetched, each time. */
  builds: Date[];
  /** Requested deploys that found the data new enough. */
  skipped: number;
  /** Each run of the clock. */
  clocks: { from: Date; to: Date; end: ClockResult["end"] | "failed" | "crashed" }[];
  handovers: number;
  /** Requests to FPL. */
  fplReads: number;
  log: string[];
}

export async function simulate(world: World): Promise<Outcome> {
  let time = world.from.getTime();
  const now = () => new Date(time);
  const gameAt = (at: Date) => (typeof world.game === "function" ? world.game(at) : world.game);
  const runs: Partial<Record<ClockJob, (ClockRun & { endsAt: number })[]>> = {};
  const dispatched: number[] = [];
  const out: Outcome = { started: [], builds: [], skipped: 0, clocks: [], handovers: 0, fplReads: 0, log: [] };
  let dataAt = world.dataAt ?? world.from;

  const start = (job: ClockJob, at: number, viaDispatch: boolean, build = true) => {
    const failed = world.fails?.(job, new Date(at)) ?? false;
    const takes = (job === "deploy" && !build ? 1 : TAKES[job]) * MINUTE;
    (runs[job] ??= []).push({ createdAt: new Date(at), updatedAt: new Date(at + takes), endsAt: at + takes, status: failed ? "failure" : "success", dispatched: viaDispatch });
    if (job === "deploy" && build && !failed) {
      // Fetched two minutes in, live when the run ends.
      builds.push({ fetched: at + 2 * MINUTE, live: at + takes });
      out.builds.push(new Date(at + 2 * MINUTE));
    }
  };
  const builds: { fetched: number; live: number }[] = [];
  const dataNow = () => {
    for (const b of builds) if (b.live <= time && b.fetched > dataAt.getTime()) dataAt = new Date(b.fetched);
    return dataAt;
  };
  const listRuns = (): ClockState["runs"] =>
    Object.fromEntries(
      Object.entries(runs).map(([job, list]) => [
        job,
        list.filter((r) => r.createdAt.getTime() <= time).slice(-30).map((r) => (r.endsAt > time ? { ...r, updatedAt: r.createdAt, status: "running" as const } : r)),
      ]),
    );
  const countDispatches = () => dispatched.filter((t) => t > time - 24 * 60 * MINUTE).length;
  const fixturesFor = () => ({ generatedAt: dataNow().toISOString(), fixtures: gameAt(now()).fixtures });

  // Events in order: cron deploys and arrivals, and the clocks they start.
  const cronDeploys = [...(world.cronDeploys ?? [])].map((d) => d.getTime()).sort((a, b) => a - b);
  const runCronDeploysUntil = (until: number) => {
    while (cronDeploys.length && cronDeploys[0] <= until) {
      time = Math.max(time, cronDeploys.shift()!);
      start("deploy", time, false, planScheduledRun("5,35 * * * *", now(), fixturesFor()).run);
    }
    time = Math.max(time, until);
  };
  const arrivals = [...(world.arrivals ?? [world.from])].map((d) => d.getTime()).sort((a, b) => a - b);
  let queued: number | null = null;
  const clockRuns: { status: string; conclusion: string | null; created_at: string; updated_at: string }[] = [];

  while (time < world.to.getTime()) {
    let begin: number;
    if (queued !== null) begin = queued;
    else {
      const next = arrivals.shift();
      if (next === undefined || next >= world.to.getTime()) break;
      begin = next;
    }
    queued = null;
    runCronDeploysUntil(Math.max(begin, time));
    const from = now();
    const stop = Symbol("the end of the test");
    let end: Outcome["clocks"][number]["end"] | null = null;
    try {
      const result = await runClock(
        {
          now,
          sleep: async (ms) => {
            const until = time + ms;
            if (world.crashAt && world.crashAt.getTime() > time && world.crashAt.getTime() <= until) {
              runCronDeploysUntil(world.crashAt.getTime());
              throw new CrashError();
            }
            runCronDeploysUntil(until);
            if (time >= world.to.getTime()) throw stop;
          },
          readGame: async () => {
            out.fplReads += 2;
            if (world.fplDown?.(now())) throw new Error("FPL is updating");
            return gameAt(now());
          },
          readDataAt: async () => dataNow(),
          readRuns: async () => {
            if (world.githubDown?.(now())) throw new Error("GitHub: HTTP 502");
            return listRuns();
          },
          countDispatches: async () => countDispatches(),
          switchedOff: async () => world.offFrom !== undefined && now() >= world.offFrom,
          successorQueued: async () => arrivals.some((t) => t <= time),
          dispatch: async (due) => {
            dispatched.push(time);
            out.started.push({ at: now(), job: due.job, reason: due.reason });
            let build = true;
            if (due.job === "deploy") {
              build = planDispatchedRun(due.olderThan!, new Date(time + MINUTE), fixturesFor()).run;
              if (!build) out.skipped++;
            }
            if (due.job === "prices" && ukMinutesOfDay(now()) < 180) throw new Error("the price record would do nothing before 03:00 UK");
            start(due.job, time, true, build);
          },
          handOver: async () => {
            dispatched.push(time);
            out.handovers++;
            queued = time;
          },
          log: (line) => out.log.push(line),
        },
        world.options,
      );
      end = result.end;
    } catch (error) {
      if (error !== stop) end = error instanceof CrashError ? "crashed" : "failed";
    }
    if (end === null) {
      // The world ended mid-run: what it had started is in `runs`.
      out.clocks.push({ from, to: now(), end: "nothing due" });
      break;
    }
    out.clocks.push({ from, to: now(), end });
    clockRuns.unshift({ status: "completed", conclusion: end === "failed" || end === "crashed" ? "failure" : "success", created_at: from.toISOString(), updated_at: now().toISOString() });

    // Crons that came while it ran waited behind it, each replacing the last: one is left.
    let waiting = false;
    while (arrivals.length && arrivals[0] <= time) {
      arrivals.shift();
      waiting = true;
    }
    if (waiting && queued === null) queued = time;

    // The data jobs check runs when the clock ends.
    if (queued === null && world.restarts) {
      const state = { dataAt: dataNow(), runs: listRuns() };
      const game = gameAt(now());
      const check = checkClock({
        now: now(),
        needed: dueNow(game, state, now(), world.options).some((d) => d.timed) || nextTimed(game, state, now(), world.options) !== null,
        off: null,
        runs: clockRuns,
        dispatches: countDispatches(),
      });
      if (check.restart) {
        dispatched.push(time);
        queued = time + MINUTE;
      }
    }
    if (time === from.getTime()) time += MINUTE;
  }
  return out;
}

class CrashError extends Error {}
