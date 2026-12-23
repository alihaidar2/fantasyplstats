import { describe, expect, it } from "vitest";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import {
  FETCH_FAILURE_FILE,
  clearFetchFailure,
  describeFetchFailure,
  readFetchFailure,
  recordFetchFailure,
  type FetchFailure,
} from "../scripts/fetch-failure";
import { DEFAULT_MAX_AGE_HOURS, OFF_SEASON_LIMIT_DAYS, checkFreshness, parseMaxAgeHours } from "../scripts/freshness";
import { decideAlert } from "../scripts/freshness-alert";
import { FplRequestError, FplValidationError, buildHealth, isSeasonFinished, type Snapshot } from "../src/lib/fpl";
import { loadBootstrap } from "./helpers";

const now = new Date("2026-11-22T12:00:00Z");
const health = (generatedAt: unknown) => ({ generatedAt, currentGameweek: 11, nextGameweek: 12, players: 674 });

describe("checkFreshness", () => {
  it("passes recent data", () => {
    const result = checkFreshness(health("2026-11-22T10:30:00.000Z"), now, 6);
    expect(result.ok).toBe(true);
    expect(result.message).toContain("1.5 h ago");
  });

  it("passes data exactly at the limit", () => {
    expect(checkFreshness(health("2026-11-22T06:00:00Z"), now, 6).ok).toBe(true);
  });

  it("fails stale data", () => {
    const result = checkFreshness(health("2026-11-22T05:59:00Z"), now, 6);
    expect(result.ok).toBe(false);
    expect(result.message).toMatch(/stale/);
  });

  it("accepts timestamps with a UTC offset", () => {
    // 13:30+02:00 is 11:30Z.
    expect(checkFreshness(health("2026-11-22T13:30:00+02:00"), now, 6).ok).toBe(true);
  });

  it("allows a few minutes of clock skew but fails timestamps further in the future", () => {
    expect(checkFreshness(health("2026-11-22T12:03:00Z"), now, 6).ok).toBe(true);
    const result = checkFreshness(health("2026-11-22T13:00:00Z"), now, 6);
    expect(result.ok).toBe(false);
    expect(result.message).toMatch(/future/);
  });

  it.each([
    ["a missing generatedAt", { currentGameweek: 11 }],
    ["an unparseable generatedAt", health("yesterday")],
    ["a numeric generatedAt", health(1763812800000)],
    ["a date without a time", health("2026-11-22")],
    ["a non-object body", "<html>not json</html>"],
    ["null", null],
    ["a non-numeric gameweek", { generatedAt: "2026-11-22T11:00:00Z", currentGameweek: "11" }],
  ])("fails %s", (_, body) => {
    const result = checkFreshness(body, now, 6);
    expect(result.ok).toBe(false);
    expect(result.message).toMatch(/invalid/);
  });

  it("allows a null gameweek (off-season)", () => {
    expect(checkFreshness({ generatedAt: "2026-11-22T11:00:00Z", currentGameweek: null }, now, 6).ok).toBe(true);
  });
});

describe("checkFreshness through the year", () => {
  const HOUR = 60 * 60 * 1000;
  const at = (hoursAgo: number, from = now) => new Date(from.getTime() - hoursAgo * HOUR).toISOString();
  const failed = (kind: FetchFailure["kind"], hoursAgo = 0.5): FetchFailure => ({ at: at(hoursAgo), kind, message: `${kind} message` });
  const site = (ageHours: number, seasonFinished: boolean) => ({ ...health(at(ageHours)), seasonFinished });
  const action = (result: ReturnType<typeof checkFreshness>) => decideAlert(result, null, "run", now).kind;

  it("in season, fresh: passes, whatever the last failure was", () => {
    const result = checkFreshness(site(1, false), now, 6, failed("updating"));
    expect(result).toMatchObject({ ok: true });
    expect(result.message).not.toContain("season is over");
  });

  it("in season, stale: alerts, and says why the last fetch failed", () => {
    for (const failure of [null, failed("unavailable"), failed("error")]) {
      const result = checkFreshness(site(7, false), now, 6, failure);
      expect(result.ok).toBe(false);
      expect(result.paused).toBeUndefined();
      expect(action(result)).toBe("open");
      if (failure) expect(result.message).toContain(failure.message);
    }
  });

  it("season finished, FPL still answering: fresh, and the log says the season is over", () => {
    expect(checkFreshness(site(1, true), now, 6)).toEqual({ ok: true, message: expect.stringContaining("the season is over") });
  });

  it("season finished, FPL down or updating: no alert for weeks", () => {
    for (const kind of ["updating", "unavailable"] as const) {
      for (const days of [1, 30, OFF_SEASON_LIMIT_DAYS]) {
        const result = checkFreshness(site(days * 24, true), now, 6, failed(kind));
        expect(result).toMatchObject({ ok: true, offSeason: true });
        expect(result.message).toContain("The season is over");
        expect(action(result)).toBe("none");
      }
    }
  });

  it("closes an alert left open when the season ends, without calling it a recovery", () => {
    const result = checkFreshness(site(48, true), now, 6, failed("unavailable"));
    const closing = decideAlert(result, { number: 7, body: "", createdAt: at(24) }, "run", now);
    expect(closing).toMatchObject({ kind: "close", body: expect.stringMatching(/^Closing: The season is over/) });
  });

  it.each<[string, number, FetchFailure | null]>([
    ["no failed fetch is known (deploys aren't running)", 48, null],
    ["the last failure is old (deploys stopped, or fail after a good fetch)", 48, failed("unavailable", 7)],
    ["the failure is older than the site's data", 7, failed("unavailable", 8)],
    ["the new season's data can't be read", 48, failed("error")],
    ["FPL has been down for longer than any off-season", OFF_SEASON_LIMIT_DAYS * 24 + 1, failed("unavailable")],
  ])("season finished, but still alerts when %s", (_, age, failure) => {
    const result = checkFreshness(site(age, true), now, 6, failure);
    expect(result.ok).toBe(false);
    expect(action(result)).toBe("open");
  });

  it("new season started: back to normal, fresh and stale", () => {
    expect(checkFreshness(site(1, false), now, 6, failed("unavailable", 2)).message).toMatch(/^Site data is fresh/);
    expect(checkFreshness(site(7, false), now, 6, failed("unavailable")).ok).toBe(false);
  });

  it("FPL updating mid-season: pauses, then alerts once the data is 12 hours old", () => {
    expect(checkFreshness(site(7, false), now, 6, failed("updating"))).toMatchObject({ ok: false, paused: true });
    expect(checkFreshness(site(12, false), now, 6, failed("updating")).paused).toBe(true);
    const long = checkFreshness(site(12.1, false), now, 6, failed("updating"));
    expect(long).not.toHaveProperty("paused");
    expect(action(long)).toBe("open");
    // Only FPL's own recent answer pauses it.
    expect(checkFreshness(site(9, false), now, 6, failed("updating", 7)).paused).toBeUndefined();
  });

  it("treats a site built before seasonFinished existed as in season", () => {
    expect(checkFreshness(health(at(48)), now, 6, failed("unavailable")).ok).toBe(false);
  });
});

describe("isSeasonFinished", () => {
  const { events } = loadBootstrap();
  const finished = events.map((e) => ({ ...e, finished: true, is_next: false }));

  it("is true only once every gameweek has finished and none is next", () => {
    expect(isSeasonFinished(events)).toBe(false);
    expect(isSeasonFinished(finished)).toBe(true);
    expect(isSeasonFinished([...finished.slice(0, -1), { finished: false, is_next: false }])).toBe(false);
    expect(isSeasonFinished([{ finished: false, is_next: true }, { finished: false, is_next: false }])).toBe(false);
    expect(isSeasonFinished([])).toBe(false);
  });

  it("is published in health.json", () => {
    const snapshot = { generatedAt: "2027-06-01T10:00:00.000Z", bootstrap: { ...loadBootstrap(), events: finished } } as Snapshot;
    expect(buildHealth(snapshot)).toMatchObject({ seasonFinished: true, nextGameweek: null });
  });
});

describe("the recorded fetch failure", () => {
  const url = "https://fpl.test/api/bootstrap-static/";

  it("sorts failures into updating, unavailable and error", () => {
    const kind = (error: unknown) => describeFetchFailure(error, now).kind;
    expect(kind(new FplRequestError("not JSON", url, 200, true, undefined, true))).toBe("updating");
    expect(kind(new FplRequestError("HTTP 503", url, 503, true))).toBe("unavailable");
    expect(kind(new FplRequestError("timed out", url, undefined, true))).toBe("unavailable");
    expect(kind(new FplRequestError("HTTP 404", url, 404))).toBe("error");
    expect(kind(new FplValidationError(url, "  - events: missing"))).toBe("error");
    expect(kind("odd")).toBe("error");
    expect(describeFetchFailure(new FplValidationError(url, "  - a\n  - b"), now).message).not.toContain("\n");
  });

  it("is written, read back and cleared; a missing or broken file is no failure", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "fetch-failure-"));
    const file = path.join(dir, "data", "failure.json");
    try {
      expect(readFetchFailure(file)).toBeNull();
      recordFetchFailure(new FplRequestError("HTTP 503", url, 503, true), now, file);
      expect(readFetchFailure(file)).toEqual({ at: now.toISOString(), kind: "unavailable", message: "HTTP 503" });
      writeFileSync(file, "{");
      expect(readFetchFailure(file)).toBeNull();
      clearFetchFailure(file);
      clearFetchFailure(file);
      expect(readFetchFailure(file)).toBeNull();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("is saved by the deploy workflow under the key the freshness workflow restores", () => {
    const read = (name: string) => readFileSync(path.join(__dirname, "..", ".github", "workflows", name), "utf8");
    const deploy = read("azure-static-web-apps-green-plant-0bd68360f.yml");
    const freshness = read("freshness.yml");
    expect(deploy).toContain(`path: ${FETCH_FAILURE_FILE}\n          key: fpl-fetch-failure-`);
    expect(freshness).toContain(`path: ${FETCH_FAILURE_FILE}\n          key: fpl-fetch-failure-`);
    expect(freshness).toContain("restore-keys: fpl-fetch-failure-\n");
    expect(freshness.indexOf(FETCH_FAILURE_FILE)).toBeLessThan(freshness.indexOf("run: npx tsx scripts/check-freshness.ts"));
    expect(deploy.indexOf("path: .data/snapshot.json")).toBeLessThan(deploy.indexOf("run: npx tsx scripts/plan-run.ts"));
  });
});

describe("parseMaxAgeHours", () => {
  it("defaults when unset or empty", () => {
    expect(parseMaxAgeHours(undefined)).toBe(DEFAULT_MAX_AGE_HOURS);
    expect(parseMaxAgeHours("")).toBe(DEFAULT_MAX_AGE_HOURS);
  });

  it("parses positive numbers", () => {
    expect(parseMaxAgeHours("12")).toBe(12);
    expect(parseMaxAgeHours("0.5")).toBe(0.5);
  });

  it.each(["0", "-1", "abc", "Infinity"])("rejects %s", (value) => {
    expect(() => parseMaxAgeHours(value)).toThrow(/MAX_AGE_HOURS/);
  });
});
