import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { CLOCK_WORKFLOW, CLOCK_WORKFLOWS, RUNNER_LIMITS, runClock, toClockRuns } from "../scripts/clock-runner";
import { checkClock, type ClockCheckArgs } from "../scripts/data-jobs";
import { RANKS_HOLD_MINUTES } from "../scripts/top-managers-run";
import { CAPTURE_DELAY_MINUTES } from "../src/lib/creators/top-managers";
import {
  CLOCK_DATA_AGE_MINUTES,
  CLOCK_STARTS_DEADLINE_ARCHIVE,
  MAX_DATA_AGE_MINUTES,
  clockNeeded,
  dueNow,
  matchWindowAt,
  nextInWindow,
  planDispatchedRun,
  priceDayAt,
  ukTimeOn,
  type ClockGame,
  type ClockJob,
  type ClockRun,
  type ClockState,
} from "../src/lib/fpl";
import { simulate, type Outcome } from "./clock-world";

const HOUR = 3_600_000;
const MINUTE = 60_000;
const at = (iso: string) => new Date(iso);
const plus = (date: Date, ms: number) => new Date(date.getTime() + ms);

// Real dates of 2026/27, one fixture per kickoff time; Gameweeks 2 and 9 are
// around the clock changes, and 38 ends the season.
const SEASON: Record<number, { deadline: string; kickoffs: string[] }> = {
  1: { deadline: "2026-08-21T17:30:00Z", kickoffs: ["2026-08-21T19:00:00Z", "2026-08-22T14:00:00Z"] },
  9: { deadline: "2026-10-24T10:00:00Z", kickoffs: ["2026-10-24T11:30:00Z", "2026-10-24T14:00:00Z", "2026-10-25T14:00:00Z"] },
  16: { deadline: "2026-12-19T11:00:00Z", kickoffs: ["2026-12-19T12:30:00Z", "2026-12-19T15:00:00Z", "2026-12-20T16:30:00Z", "2026-12-21T20:00:00Z"] },
  17: { deadline: "2026-12-26T11:00:00Z", kickoffs: ["2026-12-26T12:30:00Z", "2026-12-26T15:00:00Z", "2026-12-26T20:00:00Z", "2026-12-27T14:00:00Z", "2026-12-27T19:00:00Z"] },
  18: { deadline: "2026-12-29T18:00:00Z", kickoffs: ["2026-12-29T19:30:00Z", "2026-12-29T20:15:00Z", "2026-12-30T20:15:00Z"] },
  20: { deadline: "2027-01-05T18:00:00Z", kickoffs: ["2027-01-05T19:30:00Z", "2027-01-06T20:15:00Z", "2027-01-07T20:00:00Z"] },
  21: { deadline: "2027-01-16T11:00:00Z", kickoffs: ["2027-01-16T12:30:00Z", "2027-01-16T17:30:00Z", "2027-01-17T16:30:00Z"] },
  38: { deadline: "2027-05-30T13:30:00Z", kickoffs: ["2027-05-30T15:00:00Z"] },
};
const fixtures = Object.entries(SEASON).flatMap(([gw, { kickoffs }]) => kickoffs.map((kickoff_time) => ({ event: Number(gw), kickoff_time, team_h: 1, team_a: 2 })));
/** FPL as it stands at `now`: a gameweek settles 14 hours after its last kickoff. */
const game = (now: Date): ClockGame => {
  const next = Object.entries(SEASON).find(([, e]) => at(e.deadline) > now)?.[0];
  return {
    fixtures,
    events: Object.entries(SEASON).map(([id, e]) => {
      const done = now.getTime() > Date.parse(e.kickoffs.at(-1)!) + 14 * HOUR;
      return { id: Number(id), deadline_time: e.deadline, is_next: id === next, is_current: false, finished: done, data_checked: done };
    }),
  };
};

const run = (createdAt: Date, status: ClockRun["status"] = "success", over: Partial<ClockRun> = {}): ClockRun => ({
  createdAt,
  updatedAt: status === "running" ? createdAt : plus(createdAt, 4 * MINUTE),
  status,
  dispatched: true,
  ...over,
});
const due = (now: Date, state: Partial<ClockState> = {}, options = {}) => dueNow(game(now), { dataAt: now, runs: {}, ...state }, now, options).map((d) => d.job);
const minutesOld = (now: Date, minutes: number) => ({ dataAt: plus(now, -minutes * MINUTE) });

describe("deploys", () => {
  it("have a window from 3 hours before a deadline, or 1 before the first kickoff, until the last match is over", () => {
    const window = (iso: string) => matchWindowAt(game(at(iso)), at(iso));
    // Saturday 26 December: deadline 11:00, last kickoff 20:00.
    expect(window("2026-12-26T09:00:00Z")).toEqual({ from: at("2026-12-26T08:00:00Z"), lastBuild: at("2026-12-26T22:20:00Z"), to: at("2026-12-26T22:50:00Z"), deadline: at("2026-12-26T11:00:00Z") });
    expect(window("2026-12-26T07:59:00Z")).toBeNull();
    expect(window("2026-12-27T13:00:00Z")).toMatchObject({ from: at("2026-12-27T13:00:00Z"), to: at("2026-12-27T21:50:00Z"), deadline: null });
    expect(window("2026-12-28T14:00:00Z")).toBeNull();
  });

  it("come every hour in it, every half hour in the last two before the deadline, and once when the last match is over", () => {
    const asks = (iso: string, minutes: number) => due(at(iso), minutesOld(at(iso), minutes)).includes("deploy");
    for (const [iso, limit] of [["2026-12-26T08:30:00Z", 58], ["2026-12-26T09:00:00Z", 28], ["2026-12-26T10:55:00Z", 28], ["2026-12-26T11:00:00Z", 58], ["2026-12-26T16:00:00Z", 58]] as const) {
      expect(asks(iso, limit - 1)).toBe(false);
      expect(asks(iso, limit)).toBe(true);
    }
    // Held back for the last one, which any older data is behind.
    expect(asks("2026-12-26T22:00:00Z", 70)).toBe(false);
    expect(asks("2026-12-26T22:20:00Z", 5)).toBe(true);
    expect(asks("2026-12-26T22:40:00Z", 10)).toBe(false);
  });

  it("are left to the crons on other days", () => {
    for (const iso of ["2027-01-12T14:00:00Z", "2027-01-15T14:00:00Z", "2026-12-26T23:30:00Z"]) expect(due(at(iso), minutesOld(at(iso), 600))).not.toContain("deploy");
  });

  it("are only asked for when the deploy's own age rule would build", () => {
    expect(CLOCK_DATA_AGE_MINUTES.beforeDeadline).toBeGreaterThan(MAX_DATA_AGE_MINUTES.matchDay);
    expect(CLOCK_DATA_AGE_MINUTES.matchWindow).toBeGreaterThan(CLOCK_DATA_AGE_MINUTES.beforeDeadline);
  });

  it("come once after the price change when a clock is up anyway, which it never waits for", () => {
    const change = at("2027-01-12T01:40:00Z");
    const old = { dataAt: at("2027-01-12T01:30:00Z"), runs: {} };
    expect(dueNow(game(change), old, change)).toMatchObject([{ job: "deploy", olderThan: "2027-01-12T01:40:00.000Z" }]);
    expect(due(change, { dataAt: change })).toEqual([]);
    for (const now of [plus(change, -10 * MINUTE), change]) {
      expect(nextInWindow(game(now), old, now)).toBeNull();
      expect(clockNeeded(game(now), old, now)).toBe(false);
    }
  });

  it("aren't asked for while one is queued or running, nor soon after one that was asked for", () => {
    const now = at("2026-12-26T16:00:00Z");
    const old = minutesOld(now, 60);
    expect(due(now, { ...old, runs: { deploy: [run(plus(now, -10 * MINUTE), "running", { dispatched: false })] } })).not.toContain("deploy");
    expect(due(now, { ...old, runs: { deploy: [run(plus(now, -10 * MINUTE))] } })).not.toContain("deploy");
    // A cron run that came by and built nothing doesn't count.
    expect(due(now, { ...old, runs: { deploy: [run(plus(now, -10 * MINUTE), "success", { dispatched: false })] } })).toContain("deploy");
    // A run stuck for hours is taken for lost.
    expect(due(now, { ...old, runs: { deploy: [run(plus(now, -7 * HOUR), "running")] } })).toContain("deploy");
  });

  it("are asked for less often while they keep failing", () => {
    const now = at("2026-12-26T16:00:00Z");
    const failed = (...minutes: number[]) => ({ ...minutesOld(now, 300), runs: { deploy: minutes.map((m) => run(plus(now, -m * MINUTE), "failure")) } });
    expect(due(now, failed(30))).toContain("deploy");
    expect(due(now, failed(30, 60, 90))).not.toContain("deploy");
    expect(due(now, failed(120, 150, 180))).toContain("deploy");
  });
});

describe("the other jobs", () => {
  it("records prices after 03:00 UK, once, with a few tries", () => {
    const now = at("2027-01-12T03:02:00Z");
    expect(due(at("2027-01-12T03:01:00Z"))).toEqual([]);
    expect(due(now)).toContain("prices");
    // A run from before 03:00 recorded nothing.
    expect(due(now, { runs: { prices: [run(at("2027-01-12T02:59:00Z"))] } })).toContain("prices");
    expect(due(now, { runs: { prices: [run(at("2027-01-12T03:00:30Z"))] } })).not.toContain("prices");
    const later = at("2027-01-12T12:00:00Z");
    const failures = (n: number) => ({ runs: { prices: Array.from({ length: n }, (_, i) => run(at(`2027-01-12T0${4 + i}:00:00Z`), "failure")) } });
    expect(due(later, failures(3))).toContain("prices");
    expect(due(later, failures(4))).not.toContain("prices");
    // It writes nothing in a deadline's last minutes, so it isn't sent then.
    expect(due(at("2026-12-26T10:50:00Z"))).not.toContain("prices");
  });

  it("counts the top managers' teams once FPL has opened them", () => {
    const deadline = at("2026-12-26T11:00:00Z");
    expect(due(plus(deadline, 44 * MINUTE))).not.toContain("topManagers");
    expect(due(plus(deadline, 45 * MINUTE))).toContain("topManagers");
    expect(45).toBeGreaterThanOrEqual(CAPTURE_DELAY_MINUTES);
    // Early enough that a list of managers noted now still counts as from before the matches.
    expect(45).toBeLessThan(RANKS_HOLD_MINUTES);
    const runs = { topManagers: [run(plus(deadline, 46 * MINUTE))] };
    expect(due(plus(deadline, 80 * MINUTE), { runs })).not.toContain("topManagers");
    // Another look, in case the teams weren't open; the job itself knows when there is nothing left to do.
    expect(due(plus(deadline, 90 * MINUTE), { runs })).toContain("topManagers");
  });

  it("reads creators in the four days before a deadline, never twice within three hours and never again after a failure", () => {
    expect(due(at("2027-01-11T14:23:00Z"))).not.toContain("creators"); // 117 hours before
    const now = at("2027-01-13T14:23:00Z");
    expect(due(now)).toContain("creators");
    expect(due(now, { runs: { creators: [run(at("2027-01-13T12:00:00Z"), "success", { dispatched: false })] } })).not.toContain("creators");
    expect(due(at("2027-01-13T19:00:00Z"), { runs: { creators: [run(now, "failure")] } })).not.toContain("creators");
    expect(due(at("2027-01-13T20:23:00Z"), { runs: { creators: [run(now, "failure")] } })).toContain("creators");
    expect(due(at("2027-01-13T02:23:00Z"))).not.toContain("creators");
  });

  it("looks for a recap only once the gameweek has settled, for three days", () => {
    expect(due(at("2026-12-22T07:37:00Z"))).not.toContain("recap");
    expect(due(at("2026-12-22T13:37:00Z"))).toContain("recap");
    expect(due(at("2026-12-22T13:37:00Z"), { runs: { recap: [run(at("2026-12-22T13:00:00Z"), "failure")] } })).not.toContain("recap");
    expect(due(at("2026-12-25T13:37:00Z"))).not.toContain("recap");
  });
});

describe("the deadline archive", () => {
  const deadline = at("2027-01-16T11:00:00Z");
  const on = { startsArchive: true };

  it("is started by the clock, unless the switch is off", () => {
    expect(CLOCK_STARTS_DEADLINE_ARCHIVE).toBe(true);
    for (const hours of [71, 23, 5, 3]) {
      expect(due(plus(deadline, -hours * HOUR))).toContain("archive");
      expect(due(plus(deadline, -hours * HOUR), {}, { startsArchive: false })).not.toContain("archive");
    }
  });

  it("would be started at each mark when no run has come since, and never beside another", () => {
    for (const mark of [72, 24, 6, 4]) {
      const now = plus(deadline, -mark * HOUR);
      expect(due(plus(now, -MINUTE), { runs: { archive: [run(plus(now, -10 * MINUTE))] } }, on)).not.toContain("archive");
      expect(due(now, { runs: { archive: [run(plus(now, -10 * MINUTE))] } }, on)).toContain("archive");
      expect(due(now, { runs: { archive: [run(plus(now, -10 * MINUTE), "running")] } }, on)).not.toContain("archive");
      expect(due(plus(now, MINUTE), { runs: { archive: [run(now)] } }, on)).not.toContain("archive");
    }
    // Hours into the final stretch, a run that died is replaced.
    const late = plus(deadline, -2 * HOUR);
    expect(due(late, { runs: { archive: [run(plus(late, -HOUR), "failure")] } }, on)).toContain("archive");
    expect(due(deadline, {}, on)).not.toContain("archive");
  });

  it("wouldn't keep the clock up for the marks before a window", () => {
    const now = plus(deadline, -73 * HOUR);
    expect(nextInWindow(game(now), { dataAt: now, runs: {} }, now, on)).toBeNull();
  });
});

describe("UK times", () => {
  it("are right on both clock-change days", () => {
    expect(ukTimeOn(at("2026-10-25T12:00:00Z"), 3)).toEqual(at("2026-10-25T03:00:00Z"));
    expect(ukTimeOn(at("2027-03-28T12:00:00Z"), 3)).toEqual(at("2027-03-28T02:00:00Z"));
    expect(ukTimeOn(at("2026-08-21T23:30:00Z"), 7)).toEqual(at("2026-08-22T06:00:00Z"));
  });
});

describe("planDispatchedRun", () => {
  const now = at("2027-01-12T14:00:00Z");
  const previous = (minutes: number) => ({ generatedAt: plus(now, -minutes * MINUTE).toISOString(), fixtures });
  it("always builds for a person", () => {
    expect(planDispatchedRun("", now, previous(1)).run).toBe(true);
    expect(planDispatchedRun("  ", now, null).run).toBe(true);
  });
  it("applies the day's limit, or a moment", () => {
    expect(planDispatchedRun("limit", now, previous(100)).run).toBe(false);
    expect(planDispatchedRun("limit", now, previous(111)).run).toBe(true);
    const moment = plus(now, -30 * MINUTE).toISOString();
    expect(planDispatchedRun(moment, now, previous(20)).run).toBe(false);
    expect(planDispatchedRun(moment, now, previous(40)).run).toBe(true);
    expect(planDispatchedRun(moment, now, null).run).toBe(true);
    // Nonsense gets the ordinary rule, not a build every time.
    expect(planDispatchedRun("nonsense", now, previous(100)).run).toBe(false);
  });
});

// ─── Whole days of it, with GitHub, FPL and the site pretended (clock-world.ts) ───

const perDay = (out: Outcome) => {
  const all = out.started.map((s) => s.at.getTime());
  return Math.max(0, ...all.map((t) => all.filter((u) => u > t - 24 * HOUR && u <= t).length));
};
const gaps = (dates: Date[]) => dates.slice(1).map((d, i) => (d.getTime() - dates[i].getTime()) / MINUTE);
const of = (out: Outcome, job: ClockJob) => out.started.filter((s) => s.job === job).map((s) => s.at);
const upHours = (out: Outcome) => out.clocks.reduce((sum, c) => sum + (c.to.getTime() - c.from.getTime()) / HOUR, 0);
/** Never two at once. */
const expectOneAtATime = (out: Outcome) => out.clocks.slice(1).forEach((c, i) => expect(c.from >= out.clocks[i].to).toBe(true));

describe("a simulated clock", () => {
  it("covers a deadline and match day, then goes off for the night", async () => {
    const from = at("2026-12-26T08:00:00Z");
    const out = await simulate({ game, from, to: at("2026-12-27T12:00:00Z"), dataAt: plus(from, -HOUR), restarts: true });
    const between = (a: string, b: string) => out.builds.filter((d) => d >= at(a) && d < at(b));
    expect(Math.max(...gaps(between("2026-12-26T09:00:00Z", "2026-12-26T11:00:00Z")))).toBeLessThanOrEqual(35);
    expect(Math.max(...gaps(between("2026-12-26T10:00:00Z", "2026-12-26T21:59:00Z")))).toBeLessThanOrEqual(65);
    expect(between("2026-12-26T22:20:00Z", "2026-12-27T12:00:00Z")).toHaveLength(1);
    expect(out.builds.length).toBeLessThanOrEqual(18);
    expect(out.skipped).toBe(0);
    expect(out.handovers).toBe(2);
    expect(out.clocks).toHaveLength(3);
    expect(out.clocks[2].end).toBe("nothing due");
    expect(out.clocks[2].to <= at("2026-12-26T22:50:00Z")).toBe(true);
    expect(of(out, "prices")).toHaveLength(1);
    expect(of(out, "topManagers")[1].toISOString()).toMatch(/^2026-12-26T11:4[5-9]/);
    expectOneAtATime(out);
    expect(perDay(out)).toBeLessThan(RUNNER_LIMITS.dispatchesPerDay);
    // The capture of 4 hours before the deadline, late, and the next gameweek's first, 72 hours before.
    expect(of(out, "archive")).toEqual([at("2026-12-26T08:00:00Z"), at("2026-12-26T18:00:00Z")]);
  });

  it("is never up in a week without matches, but starts what is due when its cron comes by", async () => {
    // One comes at 05:00 each day, after the night's changes. The site's data is new enough on the first.
    const from = at("2027-01-09T05:00:00Z");
    const every6h = Array.from({ length: 20 }, (_, i) => plus(from, i * 6 * HOUR));
    const out = await simulate({ game, from, to: at("2027-01-14T00:00:00Z"), arrivals: every6h, checks: every6h.map((d) => plus(d, HOUR)), restarts: true });
    expect(of(out, "prices")).toHaveLength(5);
    expect(of(out, "deploy")).toHaveLength(4);
    expect(upHours(out)).toBe(0);
    expect(out.handovers).toBe(0);
  });

  it("waits up to two hours for a window, and starts nothing for it before", async () => {
    const window = at("2026-12-27T13:00:00Z");
    const world = { game, from: at("2026-12-27T08:00:00Z"), to: at("2026-12-28T12:00:00Z"), dataAt: at("2026-12-27T08:00:00Z"), arrivals: [] };
    // The cron and the data jobs check can both bring the early run.
    const early = plus(window, -119 * MINUTE);
    for (const out of [await simulate({ ...world, arrivals: [early] }), await simulate({ ...world, checks: [early] })]) {
      expect(out.clocks[0].from.getTime() - early.getTime()).toBeLessThanOrEqual(MINUTE);
      expect(of(out, "deploy")[0]).toEqual(window);
      expect(out.clocks.at(-1)!.to <= at("2026-12-27T21:50:00Z")).toBe(true);
    }
    const tooEarly = plus(window, -121 * MINUTE);
    expect(upHours(await simulate({ ...world, arrivals: [tooEarly] }))).toBe(0);
    expect((await simulate({ ...world, checks: [tooEarly] })).clocks).toEqual([]);
    // Two chances are one clock.
    const both = await simulate({ ...world, arrivals: [early, plus(window, -30 * MINUTE)], checks: [plus(window, -60 * MINUTE)] });
    expectOneAtATime(both);
    expect(of(both, "deploy")[0]).toEqual(window);
  });

  it("is started by the data jobs check near a window only", async () => {
    const world = { game, from: at("2026-12-27T00:00:00Z"), to: at("2026-12-28T12:00:00Z"), arrivals: [], restarts: true };
    const night = await simulate({ ...world, checks: [at("2026-12-27T03:00:00Z"), at("2026-12-27T10:30:00Z"), at("2026-12-28T09:00:00Z")] });
    expect(night.clocks).toEqual([]);
    // Late is better than not at all.
    const late = await simulate({ ...world, checks: [at("2026-12-27T10:30:00Z"), at("2026-12-27T15:10:00Z")] });
    expect(late.clocks[0].from).toEqual(at("2026-12-27T15:11:00Z"));
    expect(late.builds.at(-1)! >= at("2026-12-27T21:20:00Z")).toBe(true);
  });

  it.each([
    ["clocks have gone back", "2026-10-25T03:00:00Z"],
    ["clocks have gone forward", "2027-03-28T02:00:00Z"],
    ["UK is on summer time", "2026-10-23T02:00:00Z"],
  ])("records the night's prices from 03:00 UK when the %s", async (_, three) => {
    const arrivals = [-30, 1, 5, 60].map((m) => plus(at(three), m * MINUTE));
    const out = await simulate({ game, from: plus(at(three), -HOUR), to: plus(at(three), 3 * HOUR), arrivals });
    expect(of(out, "prices")).toEqual([plus(at(three), 5 * MINUTE)]);
    expect(priceDayAt(of(out, "prices")[0])).toBe(three.slice(0, 10));
    expect(upHours(out)).toBe(0);
  });

  it("has its window by the UK's day when the clocks change", () => {
    const now = at("2026-10-25T13:30:00Z");
    expect(matchWindowAt(game(now), now)).toMatchObject({ from: at("2026-10-25T13:00:00Z"), to: at("2026-10-25T16:50:00Z") });
  });

  it("does nothing in the summer", async () => {
    const from = at("2027-06-10T00:00:00Z");
    const out = await simulate({ game, from, to: plus(from, 10 * 24 * HOUR), arrivals: Array.from({ length: 80 }, (_, i) => plus(from, i * 3 * HOUR)) });
    expect(out.started).toEqual([]);
    expect(upHours(out)).toBe(0);
  });

  it("soon asks only every two hours while FPL is down, and catches up after", async () => {
    const down = (t: Date) => t >= at("2026-12-26T11:00:00Z") && t < at("2026-12-26T17:00:00Z");
    const out = await simulate({ game, from: at("2026-12-26T09:00:00Z"), to: at("2026-12-26T20:00:00Z"), fails: (job, t) => job === "deploy" && down(t) });
    expect(of(out, "deploy").filter(down).length).toBeLessThanOrEqual(6);
    expect(out.clocks.every((c) => c.end !== "failed")).toBe(true);
    expect(out.builds.some((b) => b >= at("2026-12-26T17:00:00Z") && b < at("2026-12-26T19:30:00Z"))).toBe(true);
  });

  it("ends without a successor when it starts and nothing can be read", async () => {
    const out = await simulate({ game, from: at("2026-12-26T12:00:00Z"), to: at("2026-12-26T20:00:00Z"), fplDown: () => true });
    expect(out.clocks.map((c) => c.end)).toEqual(["no fixtures"]);
    expect(out.handovers).toBe(0);
  });

  it("rides out a short GitHub outage, and fails without handing over in a long one", async () => {
    const world = { game, from: at("2026-12-26T12:00:00Z"), to: at("2026-12-26T20:00:00Z") };
    const short = await simulate({ ...world, githubDown: (t) => t >= at("2026-12-26T14:00:00Z") && t < at("2026-12-26T14:04:00Z") });
    expect(short.clocks.every((c) => c.end !== "failed")).toBe(true);
    const long = await simulate({ ...world, githubDown: (t) => t >= at("2026-12-26T14:00:00Z") });
    expect(long.clocks.map((c) => c.end)).toEqual(["failed"]);
    expect(long.handovers).toBe(0);
  });

  it("is started again after its runner dies, but not for ever", async () => {
    const world = { game, from: at("2026-12-26T12:00:00Z"), to: at("2026-12-26T23:00:00Z"), restarts: true };
    const once = await simulate({ ...world, crashAt: at("2026-12-26T14:05:00Z") });
    expect(once.clocks[0].end).toBe("crashed");
    expect(once.clocks[1].from.getTime() - once.clocks[0].to.getTime()).toBeLessThanOrEqual(2 * MINUTE);
    expect(Math.max(...gaps(once.builds))).toBeLessThanOrEqual(90); // the hourly ones make way for the last
    const always = await simulate({ ...world, githubDown: () => true });
    expect(always.clocks.map((c) => c.end)).toEqual(["failed", "failed", "failed"]);
  });

  it("has one run waiting at most, however many arrive", async () => {
    const from = at("2026-12-26T08:00:00Z");
    const out = await simulate({ game, from, to: at("2026-12-26T23:30:00Z"), arrivals: Array.from({ length: 96 }, (_, i) => plus(from, i * 10 * MINUTE)) });
    expectOneAtATime(out);
    // Whoever waited takes over, so nobody has to be asked.
    expect(out.handovers).toBe(0);
    expect(out.clocks.length).toBeLessThanOrEqual(10);
    expect(Math.max(...gaps(out.builds))).toBeLessThanOrEqual(90);
  });

  it("leaves room for the cron deploys", async () => {
    const from = at("2026-12-27T12:00:00Z");
    const cronDeploys = Array.from({ length: 10 }, (_, i) => plus(from, i * 47 * MINUTE));
    const out = await simulate({ game, from, to: at("2026-12-27T20:00:00Z"), cronDeploys });
    expect(Math.min(...gaps([...out.builds].sort((a, b) => a.getTime() - b.getTime())))).toBeGreaterThan(MAX_DATA_AGE_MINUTES.matchDay);
  });

  it("stops within ten minutes of being switched off", async () => {
    const out = await simulate({ game, from: at("2026-12-26T12:00:00Z"), to: at("2026-12-26T20:00:00Z"), offFrom: at("2026-12-26T13:01:00Z") });
    expect(out.clocks).toHaveLength(1);
    expect(out.clocks[0].end).toBe("switched off");
    expect(out.clocks[0].to <= at("2026-12-26T13:11:00Z")).toBe(true);
  });
});

describe("the daily limit", () => {
  const now = at("2026-12-26T12:00:00Z");
  const deps = (count: number, asked: string[]) => ({
    now: () => now,
    sleep: async () => {},
    readGame: async () => game(now),
    readDataAt: async () => null,
    readRuns: async () => ({}),
    countDispatches: async () => count,
    switchedOff: async () => false,
    successorQueued: async () => false,
    dispatch: async (d: { job: string }) => void asked.push(d.job),
    handOver: async () => void asked.push("clock"),
    log: () => {},
  });

  it("stops the clock, without a successor", async () => {
    const asked: string[] = [];
    expect((await runClock(deps(RUNNER_LIMITS.dispatchesPerDay, asked))).end).toBe("daily limit");
    expect(asked).toEqual([]);
    expect((await runClock(deps(RUNNER_LIMITS.dispatchesPerDay - 2, asked))).end).toBe("daily limit");
    expect(asked).toHaveLength(2);
  });

  it("a dry run starts nothing and hands over to nobody", async () => {
    const asked: string[] = [];
    let time = now.getTime();
    const result = await runClock({ ...deps(0, asked), now: () => new Date(time), sleep: async (ms) => void (time += ms) }, { dryRun: true, budgetMinutes: 3 });
    expect(result.end).toBe("handed over");
    expect(result.started.map((s) => s.job)).toContain("deploy");
    expect(asked).toEqual([]);
  });
});

describe("the check on the clock", () => {
  const now = at("2026-12-26T14:00:00Z");
  const past = (minutes: number, conclusion: string | null, status = "completed") => ({ status, conclusion, created_at: plus(now, -minutes * MINUTE).toISOString(), updated_at: plus(now, -minutes * MINUTE).toISOString() });
  const check = (over: Partial<ClockCheckArgs> = {}) => checkClock({ now, needed: true, off: null, runs: [past(60, "success")], dispatches: 10, ...over });

  it("starts a clock that should be up, and says nothing", () => {
    expect(check()).toMatchObject({ ok: true, restart: true });
    expect(check({ runs: [] })).toMatchObject({ ok: true, restart: true });
    expect(check({ runs: [past(5, "failure"), past(300, "success")] })).toMatchObject({ ok: true, restart: true });
  });

  it("leaves it when it is running, queued, resting, not needed, cancelled or switched off", () => {
    for (const over of [
      { runs: [past(5, null, "in_progress")] },
      { runs: [past(5, null, "queued"), past(200, "success")] },
      { runs: [past(5, "success")] },
      { needed: false },
      { runs: [past(5, "cancelled"), past(300, "success")] },
      { off: "its workflow is disabled manually", runs: [past(5, "failure"), past(6, "failure"), past(7, "failure")] },
    ]) {
      expect(check(over)).toMatchObject({ ok: true, restart: false });
    }
  });

  it("reports one that keeps failing or has reached its limit, and doesn't start it", () => {
    const failing = [past(5, "failure"), past(20, "timed_out"), past(40, "failure")];
    expect(check({ runs: failing })).toMatchObject({ ok: false, reason: "clock failing", restart: false });
    // Still so when nothing is near: it will be needed again.
    expect(check({ runs: failing, needed: false })).toMatchObject({ ok: false, restart: false });
    expect(check({ runs: [past(1, "success"), ...failing] })).toMatchObject({ ok: true });
    expect(check({ dispatches: RUNNER_LIMITS.dispatchesPerDay })).toMatchObject({ ok: false, reason: "daily limit", restart: false });
  });
});

describe("the workflows", () => {
  const dir = path.join(__dirname, "..", ".github", "workflows");
  const read = (name: string) => readFileSync(path.join(dir, name), "utf8");
  const clock = read(CLOCK_WORKFLOW);

  it("the clock starts exist and can be started", () => {
    for (const file of Object.values(CLOCK_WORKFLOWS)) {
      expect(existsSync(path.join(dir, file))).toBe(true);
      expect(read(file)).toMatch(/^ {2}workflow_dispatch:/m);
    }
    expect(read(CLOCK_WORKFLOWS.deploy)).toContain("ONLY_IF_OLDER_THAN: ${{ inputs.only_if_older_than }}");
  });

  it("the clock can't be started by a push or a pull request, and only one is up", () => {
    const triggers = /^on:\n([\s\S]*?)^permissions:/m.exec(clock)![1];
    expect([...triggers.matchAll(/^ {2}(\w+):/gm)].map((m) => m[1])).toEqual(["workflow_dispatch", "schedule"]);
    expect(clock).toMatch(/group: clock\$/);
    expect(clock).toContain("cancel-in-progress: false");
    expect(clock).toContain("vars.CLOCK != 'off' && !github.event.repository.fork");
    const timeout = Number(/timeout-minutes: (\d+)/.exec(clock)![1]);
    expect(timeout).toBeGreaterThan(RUNNER_LIMITS.budgetMinutes + RUNNER_LIMITS.maxSleepMinutes);
    expect(timeout).toBeLessThan(360);
  });

  it("reads runs as GitHub lists them", () => {
    const listed = (status: string, conclusion: string | null, event = "schedule") => ({ id: 1, event, status, conclusion, created_at: "2026-12-26T12:00:00Z", updated_at: "2026-12-26T12:04:00Z", html_url: "" });
    expect(toClockRuns([listed("queued", null), listed("completed", "success", "workflow_dispatch"), listed("completed", "skipped"), listed("completed", "cancelled")]).map((r) => [r.status, r.dispatched])).toEqual([
      ["running", false],
      ["success", true],
      ["success", false],
      ["failure", false],
    ]);
  });
});
