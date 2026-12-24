import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  MAX_DATA_AGE_MINUTES,
  SCHEDULES,
  isMatchDay,
  planScheduledRun,
  startOfUkDay,
  teamsThatPlayed,
  ukDateKey,
  ukOffsetMinutes,
  type Fixture,
  type PreviousSnapshot,
} from "../src/lib/fpl";

const fixture = (id: number, kickoff: string | null, team_h = 1, team_a = 2): Fixture => ({
  id,
  event: 1,
  kickoff_time: kickoff,
  started: false,
  finished_provisional: false,
  finished: false,
  minutes: 0,
  team_h,
  team_a,
  team_h_score: null,
  team_a_score: null,
  team_h_difficulty: 3,
  team_a_difficulty: 3,
  stats: [],
});

describe("UK time", () => {
  it("uses the UK calendar date, not UTC", () => {
    // 23:30 UTC on 20 Aug is 00:30 BST on 21 Aug.
    expect(ukDateKey(new Date("2026-08-20T23:30:00Z"))).toBe("2026-08-21");
    // In winter the UK is on UTC.
    expect(ukDateKey(new Date("2026-11-20T23:30:00Z"))).toBe("2026-11-20");
  });

  it("knows the offset in GMT and BST", () => {
    expect(ukOffsetMinutes(new Date("2026-01-15T12:00:00Z"))).toBe(0);
    expect(ukOffsetMinutes(new Date("2026-07-15T12:00:00Z"))).toBe(60);
  });

  it("finds the start of the UK day, including on clock-change days", () => {
    expect(startOfUkDay(new Date("2026-11-21T17:00:00Z")).toISOString()).toBe("2026-11-21T00:00:00.000Z");
    expect(startOfUkDay(new Date("2026-08-21T17:00:00Z")).toISOString()).toBe("2026-08-20T23:00:00.000Z");
    // Clocks go back at 01:00 UTC on 25 Oct 2026; that day began at 00:00 BST.
    expect(startOfUkDay(new Date("2026-10-25T20:00:00Z")).toISOString()).toBe("2026-10-24T23:00:00.000Z");
    // Clocks go forward at 01:00 UTC on 29 Mar 2026; that day began at 00:00 GMT.
    expect(startOfUkDay(new Date("2026-03-29T20:00:00Z")).toISOString()).toBe("2026-03-29T00:00:00.000Z");
  });
});

describe("match days", () => {
  const fixtures = [
    fixture(1, "2026-11-21T12:30:00Z", 1, 2),
    fixture(2, "2026-11-21T17:30:00Z", 3, 4),
    fixture(3, "2026-11-22T14:00:00Z", 5, 6),
    fixture(4, null, 7, 8),
  ];

  it("detects a UK day with any kickoff", () => {
    expect(isMatchDay(fixtures, new Date("2026-11-21T08:00:00Z"))).toBe(true);
    expect(isMatchDay(fixtures, new Date("2026-11-23T08:00:00Z"))).toBe(false);
  });

  it("counts a late UTC kickoff on the UK date it falls on", () => {
    const late = [fixture(1, "2026-08-21T23:15:00Z")]; // 00:15 BST on 22 Aug
    expect(isMatchDay(late, new Date("2026-08-22T10:00:00Z"))).toBe(true);
    expect(isMatchDay(late, new Date("2026-08-21T10:00:00Z"))).toBe(false);
  });

  it("lists teams whose fixtures kicked off in the window", () => {
    const since = new Date("2026-11-21T00:00:00Z");
    expect([...teamsThatPlayed(fixtures, since, new Date("2026-11-21T15:00:00Z"))]).toEqual([1, 2]);
    expect([...teamsThatPlayed(fixtures, since, new Date("2026-11-21T18:00:00Z"))].sort()).toEqual([1, 2, 3, 4]);
  });
});

describe("planScheduledRun", () => {
  const MATCH = "5,35 * * * *";
  const TWO_HOURLY = "20 */2 * * *";
  const fixtures = [fixture(1, "2026-11-21T15:00:00Z")];
  const saturday = new Date("2026-11-21T10:05:00Z"); // a match day
  const monday = new Date("2026-11-23T10:05:00Z"); // no matches
  const minutesBefore = (now: Date, minutes: number): PreviousSnapshot => ({
    generatedAt: new Date(now.getTime() - minutes * 60_000).toISOString(),
    fixtures,
  });

  describe("on a match day", () => {
    it("builds when the data is older than the limit, whichever cron fired", () => {
      for (const cron of [MATCH, TWO_HOURLY]) {
        expect(planScheduledRun(cron, saturday, minutesBefore(saturday, 25)).run).toBe(true);
      }
    });

    it("builds on time: a 30-minute-old snapshot minus its own setup time still counts as stale", () => {
      expect(planScheduledRun(MATCH, saturday, minutesBefore(saturday, 26)).run).toBe(true);
    });

    it("skips when the data is fresh, such as a delayed run right behind another", () => {
      const d = planScheduledRun(MATCH, saturday, minutesBefore(saturday, 12));
      expect(d.run).toBe(false);
      expect(d.reason).toContain("12 min old");
    });

    it("uses the match-day limit at its edge", () => {
      const limit = MAX_DATA_AGE_MINUTES.matchDay;
      expect(planScheduledRun(MATCH, saturday, minutesBefore(saturday, limit)).run).toBe(false);
      expect(planScheduledRun(MATCH, saturday, minutesBefore(saturday, limit + 1)).run).toBe(true);
    });
  });

  describe("on a day without matches", () => {
    it("catches up when two-hourly runs were dropped: a match-day cron arriving with 3 h old data builds", () => {
      const d = planScheduledRun(MATCH, monday, minutesBefore(monday, 180));
      expect(d.run).toBe(true);
      expect(d.reason).toBe("data is 3.0 h old, limit 110 min on non-match days");
    });

    it("skips match-day crons while the data is within the limit", () => {
      expect(planScheduledRun(MATCH, monday, minutesBefore(monday, 30)).run).toBe(false);
      expect(planScheduledRun(MATCH, monday, minutesBefore(monday, 109)).run).toBe(false);
    });

    it("builds on the two-hourly cron once the data is older than the limit", () => {
      expect(planScheduledRun(TWO_HOURLY, monday, minutesBefore(monday, 115)).run).toBe(true);
      expect(planScheduledRun(TWO_HOURLY, monday, minutesBefore(monday, 111)).run).toBe(true);
      expect(planScheduledRun(TWO_HOURLY, monday, minutesBefore(monday, 110)).run).toBe(false);
    });

    it("skips two-hourly runs with fresh data", () => {
      const d = planScheduledRun(TWO_HOURLY, monday, minutesBefore(monday, 12));
      expect(d.run).toBe(false);
      expect(d.reason).toContain("12 min old");
    });
  });

  it("builds without a previous snapshot, whichever cron fired", () => {
    expect(planScheduledRun(MATCH, monday, null).run).toBe(true);
    expect(planScheduledRun(TWO_HOURLY, monday, null).run).toBe(true);
  });

  it("builds when the previous snapshot's timestamp is unreadable", () => {
    expect(planScheduledRun(MATCH, monday, { generatedAt: "nonsense", fixtures }).run).toBe(true);
  });

  it("has a price-change run on both nights the clocks change", () => {
    const runs = (...times: string[]) => times.map((t) => planScheduledRun(t.includes("T00") ? "40 0 * * *" : "40 1 * * *", new Date(t), null).run);
    expect(runs("2027-03-28T00:40:00Z", "2027-03-28T01:40:00Z")).toEqual([false, true]);
    expect(runs("2027-03-29T00:40:00Z", "2027-03-29T01:40:00Z")).toEqual([true, false]);
    expect(runs("2026-10-25T00:40:00Z", "2026-10-25T01:40:00Z")).toContain(true);
  });

  it("treats a timestamp in the future as fresh", () => {
    expect(planScheduledRun(MATCH, monday, minutesBefore(monday, -5)).run).toBe(false);
  });

  it("runs once after the price change, at 01:40 UK time in GMT and BST, however fresh the data", () => {
    const winter = new Date("2026-11-24T01:40:00Z");
    const summer = new Date("2026-08-25T00:40:00Z");
    expect(planScheduledRun("40 1 * * *", winter, minutesBefore(winter, 5)).run).toBe(true);
    expect(planScheduledRun("40 0 * * *", winter, minutesBefore(winter, 600)).run).toBe(false);
    expect(planScheduledRun("40 0 * * *", summer, minutesBefore(summer, 5)).run).toBe(true);
    expect(planScheduledRun("40 1 * * *", summer, minutesBefore(summer, 600)).run).toBe(false);
    expect(planScheduledRun("40 1 * * *", winter, null).run).toBe(true);
  });

  it("runs on an unknown schedule rather than silently stopping", () => {
    expect(planScheduledRun("0 * * * *", monday, minutesBefore(monday, 1)).run).toBe(true);
  });
});

it("matches the cron schedules in the deploy workflow", () => {
  const dir = path.join(__dirname, "..", ".github", "workflows");
  const workflow = readdirSync(dir)
    .filter((f) => f.startsWith("azure-static-web-apps"))
    .map((f) => readFileSync(path.join(dir, f), "utf8"))
    .join("\n");
  const crons = [...workflow.matchAll(/-\s*cron:\s*["']([^"']+)["']/g)].map((m) => m[1]);
  expect(crons.sort()).toEqual(Object.keys(SCHEDULES).sort());
});
