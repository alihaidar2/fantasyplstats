import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { buildDifferentials, MIN_POINTS, MIN_POINTS3 } from "../src/lib/differential-pages";
import { nextProjections, playerExpected } from "../src/lib/projection-pages";
import {
  decodeView,
  DEFAULT_VIEW,
  differentials,
  encodeView,
  figureOf,
  OWNERSHIP_LIMITS,
  type DifferentialRow,
  type DifferentialsView,
} from "../src/lib/stats/differentials";
import { DIFFERENTIALS_TEST } from "../src/lib/stats/differentials-evidence";
import { groupOwnership, loadTopManagersFiles } from "../src/lib/top-managers";
import { buildScenario, CLUB, SCENARIO_NAMES } from "./scenarios";
import { buildFixtureSnapshot } from "./fixture-client";

const view = (part: Partial<DifferentialsView>): DifferentialsView => ({ ...DEFAULT_VIEW, ...part });

describe("the view in the address", () => {
  it("is empty for the page as it opens, and survives a round trip", () => {
    expect(encodeView(DEFAULT_VIEW)).toBe("");
    expect(decodeView("")).toEqual(DEFAULT_VIEW);
    const every: DifferentialsView = { limit: 5, position: 2, price: 45, sort: "group1", desc: false };
    expect(encodeView(every)).toBe("own=5&pos=def&price=4.5&sort=top1000-low");
    expect(decodeView(`?${encodeView(every)}`)).toEqual(every);
    expect(decodeView(encodeView(view({ sort: "points", desc: false })))).toEqual(view({ sort: "points", desc: false }));
  });

  it("falls back to the default for anything it doesn't know", () => {
    expect(decodeView("?own=50&pos=coach&price=4.7&sort=luck-low&ids=1.2")).toEqual(DEFAULT_VIEW);
  });
});

describe("the list", () => {
  const row = (code: number, position: number, price: number, owned: number, points: number, start: number | null = 90): DifferentialRow => [code, `P${code}`, 0, position, price, owned, points, points * 2, start, []];
  const rows = [row(1, 3, 60, 101, 500), row(2, 3, 60, 100, 400), row(3, 2, 45, 50, 300, null), row(4, 2, 46, 51, 200, 20)];
  const codes = (v: Partial<DifferentialsView>) => differentials(rows, view(v)).map((r) => r[0]);

  it("keeps players at the limit and drops those over it", () => {
    expect(codes({})).toEqual([2, 3, 4]);
    expect(codes({ limit: 5 })).toEqual([3]);
    expect(codes({ limit: 15 })).toEqual([1, 2, 3, 4]);
  });

  it("filters by position and price, and sorts either way", () => {
    expect(codes({ position: 2 })).toEqual([3, 4]);
    expect(codes({ position: 2, price: 45 })).toEqual([3]);
    expect(codes({ sort: "points", desc: false })).toEqual([4, 3, 2]);
    expect(codes({ position: 1 })).toEqual([]);
  });

  it("puts a player with no match last by start chance, both ways", () => {
    expect(codes({ sort: "start" })).toEqual([2, 4, 3]);
    expect(codes({ sort: "start", desc: false })).toEqual([4, 2, 3]);
  });
});

describe("the page's data", () => {
  it("shows the site's published figures, highest first, and nobody over the highest limit", async () => {
    const { snapshot: s } = await buildFixtureSnapshot();
    const data = buildDifferentials(s)!;
    const expected = playerExpected(s);
    const byCode = new Map(s.bootstrap.elements.map((e) => [e.code, e]));
    expect(data.gameweeks[0]).toBe(nextProjections(s)!.gameweek);
    expect(data.rows.length).toBeGreaterThan(30);
    expect(data.rows.length).toBeLessThan(250);
    let last = Infinity;
    for (const r of data.rows) {
      const e = byCode.get(r[0])!;
      const [, points, points3, start] = expected.get(e.id)!;
      expect([r[6] / 100, r[7] / 100, r[8]]).toEqual([points, points3, start]);
      expect(Number(e.selected_by_percent)).toBeLessThanOrEqual(Math.max(...OWNERSHIP_LIMITS));
      expect(points >= MIN_POINTS || points3 >= MIN_POINTS3).toBe(true);
      expect(points).toBeLessThanOrEqual(last);
      expect(data.clubs[r[2]].weeks).toHaveLength(data.gameweeks.length);
      last = points;
    }
    expect(data.groups).toEqual([]);
  });

  it("adds the groups the build has counts for, the proven managers first", async () => {
    const { snapshot: s } = await buildFixtureSnapshot();
    const files = loadTopManagersFiles(path.join(__dirname, "fixtures", "deadline-archive"), "2026-27");
    const groups = groupOwnership(s, files);
    expect(groups.map((g) => g.short)).toEqual(["Proven managers", "Top 1,000"]);
    const data = buildDifferentials(s, groups)!;
    for (const r of data.rows) {
      expect(r[9]).toHaveLength(2);
      for (const share of r[9]) expect(share >= 0 && share <= 1000).toBe(true);
      expect(figureOf(r, "group1")).toBe(r[9][1]);
    }
    // Another season's counts are nobody's.
    expect(groupOwnership(s, files.map((f) => ({ ...f, season: "2025-26" })))).toEqual([]);
  });

  it.each(SCENARIO_NAMES)("has no broken figure: %s", async (name) => {
    const s = await buildScenario(name);
    const data = buildDifferentials(s);
    expect(data === null).toBe(nextProjections(s) === null);
    for (const r of data?.rows ?? []) {
      for (const n of [...r.slice(2, 8), ...r[9]] as number[]) expect(Number.isFinite(n)).toBe(true);
      expect(r[8] === null).toBe(data!.clubs[r[2]].weeks[0].length === 0);
    }
  });

  it("keeps a blank's players for the gameweeks after it, and shows both matches of a double", async () => {
    const blank = buildDifferentials(await buildScenario("blank-gameweek"))!;
    const blanked = blank.rows.filter((r) => r[8] === null);
    expect(blanked.length).toBeGreaterThan(0);
    for (const r of blanked) expect(r[6]).toBe(0);
    const s = await buildScenario("double-gameweek");
    const chelsea = buildDifferentials(s)!.clubs[s.bootstrap.teams.findIndex((t) => t.id === CLUB.CHE)];
    expect(chelsea.weeks[0]).toHaveLength(2);
  });
});

describe("the test it reports", () => {
  const results = JSON.parse(readFileSync(path.join(__dirname, "..", "evals", "differentials", "results.json"), "utf8"));

  it("is the one in evals/differentials/results.json", () => {
    const ten = results.limits["10"];
    const side = (x: { picks: number[]; popular: number[]; difference: number[] }) => [x.picks, x.popular, x.difference];
    const { rows, ...rest } = DIFFERENTIALS_TEST;
    expect(rest.gameweeks).toBe(results.gameweeks);
    expect([rest.picks, rest.popularOver, rest.priceGap]).toEqual([results.picks_a_gameweek, results.popular_over_percent, results.price_gap]);
    expect(rows).toEqual({ points: side(ten.points), returns: side(ten.ret), hauls: side(ten.haul), blanks: side(ten.blank), spread: side(ten.sd) });
    expect(rest.at5).toEqual(results.limits["5"].points.difference);
    expect(rest.at15).toEqual(results.limits["15"].points.difference);
    expect(rest.didNotPlay).toEqual(side(ten.zero_minutes));
    expect(rest.againstBestPopular).toEqual(results.checks_at_10.the_models_first_choice_among_the_popular.points.difference);
    expect(rest.againstRegulars).toEqual(results.checks_at_10.popular_who_started_all_of_last_3.points.difference);
    expect(rest.expectedDifference).toEqual(ten.expected.difference);
    const beyond = results.added_later_at_10.points_minus_expected;
    expect(rest.beyondExpected).toEqual([beyond.picks, beyond.popular, beyond.difference]);
    const form = results.model_against_form["10"];
    expect([rest.byExpectedPoints, rest.byForm, rest.expectedPointsMinusForm]).toEqual([form.model, form.form, form.difference]);
  });

  it("still supports the page's words: at 10% only the share on 2 points or fewer differs, and expected points beat form", () => {
    const { blanks, ...others } = DIFFERENTIALS_TEST.rows;
    for (const [, , [, low, high]] of Object.values(others)) expect(low <= 0 && high >= 0).toBe(true);
    // "The exception: low-owned players scored 2 or fewer less often", partly because more of the popular players didn't play.
    expect(blanks[2][2]).toBeLessThan(0);
    expect(DIFFERENTIALS_TEST.didNotPlay[2][2]).toBeLessThan(0);
    // The seasons kept back when the model was chosen say the same of the points.
    const [, low, high] = results.held_out.limits["10"].points.difference;
    expect(low <= 0 && high >= 0).toBe(true);
    expect(results.held_out.model_against_form["10"].difference[0]).toBeGreaterThan(0);
    for (const [, low, high] of [DIFFERENTIALS_TEST.at5, DIFFERENTIALS_TEST.at15, DIFFERENTIALS_TEST.againstRegulars]) expect(low <= 0 && high >= 0).toBe(true);
    expect(DIFFERENTIALS_TEST.expectedPointsMinusForm[1]).toBeGreaterThan(0);
    // "The model may rate them too high beside popular players": expected more of them, and the shortfall isn't clear of zero.
    expect(DIFFERENTIALS_TEST.expectedDifference[1]).toBeGreaterThan(0);
    expect(DIFFERENTIALS_TEST.beyondExpected[2][0]).toBeLessThan(0);
    expect(DIFFERENTIALS_TEST.beyondExpected[2][2]).toBeGreaterThanOrEqual(0);
  });
});
