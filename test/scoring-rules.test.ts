import { readFileSync } from "node:fs";
import path from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { trimLive, type Fixture, type Snapshot } from "../src/lib/fpl";
import { EVENT_POINTS } from "../src/lib/stats/league-live";
import { bonusCheck } from "../src/lib/stats/live";
import { Evidence, liveEvidence, POINT_ACTIONS, POSITION_IDS, seasonRows } from "../src/lib/stats/live-points";
import {
  ASSIST_POINTS,
  CLEAN_SHEET_POINTS,
  DEFENSIVE_CONTRIBUTION_POINTS,
  DEFENSIVE_CONTRIBUTION_THRESHOLD,
  GOAL_POINTS,
  GOALS_CONCEDED_PER_POINT,
  RED_CARD_POINTS,
  SAVES_PER_POINT,
} from "../src/lib/stats/projections/constants";
import { checkScoringRules, SCORING_RULES, SCORING_RULES_SEASON, scoringPoints, scoringTable } from "../src/lib/stats/scoring-rules";
import { buildFixtureSnapshot, loadRecordedGameweek } from "./fixture-client";

// The rules as FPL's page for 2026/27 has them (SCORING_RULES_SOURCE), against
// the points FPL awarded in the recorded Gameweeks 1 to 16. Where they
// disagree, find out which is wrong; never change one to fit the other.

const GAMEWEEKS = path.join(__dirname, "fixtures", "gameweeks");
const readJson = (name: string) => JSON.parse(readFileSync(path.join(GAMEWEEKS, name), "utf8"));
const bootstrap = readJson("bootstrap-static.json") as Snapshot["bootstrap"];
const status = { status: [], leagues: "" };
const weeks = Array.from({ length: 16 }, (_, i) => i + 1);
const recorded = weeks.map((gw) => {
  const { fixtures, live } = loadRecordedGameweek(gw);
  return { fixtures, live: trimLive(gw, live, status) };
});

describe("the rules table against the points FPL awarded", () => {
  const evidence = new Evidence();
  const bounds = recorded.map((week) => liveEvidence({ bootstrap, ...week }, evidence));

  it("gives every breakdown line of GW1–16 exactly FPL's points", () => {
    for (const { live } of recorded) {
      const check = checkScoringRules({ bootstrap, live });
      expect(check.misfits, `Gameweek ${live.gameweek}`).toEqual([]);
      expect(check.lines).toBeGreaterThan(300);
      expect(check.agree).toBe(check.lines);
    }
  });

  it("agrees with every value seen, those that earned nothing too, and says what nobody has done", () => {
    const disagree: string[] = [];
    const unseen: string[] = [];
    for (const { id } of POINT_ACTIONS) {
      for (const p of POSITION_IDS) {
        const seen = evidence.get("live", p, id);
        if (seen.size === 0) unseen.push(`${id}:${p}`);
        for (const [value, counts] of seen) {
          for (const points of counts.keys()) {
            const rule = scoringPoints(id, p, value);
            if (rule !== points) disagree.push(`${id}, position ${p}, ${value}: FPL gave ${points}, the table ${rule}`);
          }
        }
      }
    }
    expect(disagree).toEqual([]);
    // Nothing in sixteen gameweeks can show these: they rest on FPL's page alone.
    expect(unseen).toEqual([
      "goals_scored:1",
      "saves:2",
      "saves:3",
      "saves:4",
      "penalties_saved:2",
      "penalties_saved:3",
      "penalties_saved:4",
      "penalties_missed:1",
      "penalties_missed:2",
      "defensive_contribution:1",
    ]);
  });

  it("needs the minutes for a clean sheet that the data shows", () => {
    expect(Math.min(...bounds.map((b) => b.minWith ?? Infinity))).toBe(60);
    expect(Math.max(...bounds.map((b) => b.maxWithout ?? -Infinity))).toBe(59);
    expect(scoringTable(SCORING_RULES_SEASON)!.find((r) => r.id === "clean_sheets")!.note).toContain("60 minutes or more");
  });

  it("adds up to FPL's totals in the season's history", () => {
    const history = readJson("element-history.json") as Record<string, unknown[]>;
    const summaries = Object.fromEntries(Object.entries(history).map(([id, rows]) => [id, { history: rows }])) as Snapshot["summaries"];
    const fixtures: Fixture[] = recorded.flatMap((w) => w.fixtures);
    let checked = 0;
    let wrong = 0;
    for (const row of seasonRows({ bootstrap, fixtures, summaries }, 60)) {
      let sum = 0;
      let known = true;
      for (const [action, value] of row.values) {
        const [low, high] = typeof value === "number" ? [value, value] : value;
        const points = scoringPoints(action, row.position, low);
        for (let v = low; v <= high; v++) if (scoringPoints(action, row.position, v) !== points) known = false;
        sum += points ?? NaN;
      }
      if (!known) continue;
      checked++;
      if (sum !== row.total) wrong++;
    }
    expect(checked).toBeGreaterThan(1500);
    // The two players taken off in stoppage time before a late goal, as in live-points.test.ts.
    expect(wrong).toBeLessThanOrEqual(2);
  });

  it("gives the bonus FPL gave to the best three in every match", () => {
    for (const { fixtures } of recorded) expect(bonusCheck(fixtures)).toEqual({ matches: 10, agree: 10 });
  });

  it("charges a player sent off with every goal the team conceded, and nothing more for a yellow", () => {
    const history = readJson("element-history.json") as Record<string, { fixture: number; was_home: boolean }[]>;
    let sentOff = 0;
    const missed: string[] = [];
    let substituted = 0;
    let spared = 0;
    for (const { gameweek } of recorded.map((w) => w.live)) {
      const { fixtures, live } = loadRecordedGameweek(gameweek);
      for (const { id, stats, explain } of live.elements) {
        if (explain.length !== 1) continue;
        const { fixture, stats: lines } = explain[0];
        const row = history[id]?.find((r) => r.fixture === fixture);
        const match = fixtures.find((f) => f.id === fixture);
        if (!row || !match) continue;
        const conceded = (row.was_home ? match.team_a_score : match.team_h_score) ?? 0;
        if (stats.red_cards > 0) {
          expect(lines.map((l) => l.identifier)).not.toContain("yellow_cards");
          // A substitute may have come on after a goal.
          if (stats.starts === 0) continue;
          sentOff++;
          if (stats.goals_conceded !== conceded) missed.push(`${id}, Gameweek ${gameweek}`);
        } else if (stats.starts === 1 && stats.minutes < 90) {
          substituted++;
          if (stats.goals_conceded < conceded) spared++;
        }
      }
    }
    expect(missed).toEqual([]);
    expect(sentOff).toBeGreaterThan(20);
    // Not simply how FPL counts everyone: many who were substituted have fewer than the team.
    expect(spared / substituted).toBeGreaterThan(0.2);
    const row = scoringTable(SCORING_RULES_SEASON)!.find((r) => r.id === "goals_conceded")!;
    expect(row.note).toContain("after being sent off");
  });

  it("covers every action the evidence table does", () => {
    expect(Object.keys(SCORING_RULES).sort()).toEqual(POINT_ACTIONS.map((a) => a.id).sort());
  });
});

describe("the rules table against the site's other scoring constants", () => {
  const one = (action: string) => Object.fromEntries(POSITION_IDS.map((p) => [p, scoringPoints(action, p, 1)]));

  it("has the live table's points for a goal, an assist and a clean sheet", () => {
    // Known to be wrong for a goalkeeper: FPL gives 10 for his goal, and GOAL_POINTS says 6. Correcting it is a new
    // version of the expected-points model (PROJECTION_MODEL). When that is done, compare with one("goals_scored") alone.
    expect(GOAL_POINTS).toEqual({ ...one("goals_scored"), 1: 6 });
    expect(EVENT_POINTS.goal).toEqual(GOAL_POINTS);
    expect(EVENT_POINTS.assist).toEqual(one("assists"));
    expect(EVENT_POINTS.cleanSheet).toEqual(one("clean_sheets"));
  });

  it("has the expected-points model's rules", () => {
    expect(one("assists")).toEqual({ 1: ASSIST_POINTS, 2: ASSIST_POINTS, 3: ASSIST_POINTS, 4: ASSIST_POINTS });
    expect(CLEAN_SHEET_POINTS).toEqual(one("clean_sheets"));
    expect(-scoringPoints("red_cards", 3, 1)!).toBe(RED_CARD_POINTS);
    for (const p of [1, 2]) {
      expect(scoringPoints("goals_conceded", p, GOALS_CONCEDED_PER_POINT)).toBe(-1);
      expect(scoringPoints("goals_conceded", p, GOALS_CONCEDED_PER_POINT - 1)).toBe(-0);
    }
    expect([SAVES_PER_POINT - 1, SAVES_PER_POINT].map((n) => scoringPoints("saves", 1, n))).toEqual([0, 1]);
    for (const p of POSITION_IDS) {
      const from = DEFENSIVE_CONTRIBUTION_THRESHOLD[p];
      if (from === Infinity) expect(scoringPoints("defensive_contribution", p, 99)).toBe(0);
      else expect([from - 1, from, from * 3].map((n) => scoringPoints("defensive_contribution", p, n))).toEqual([0, DEFENSIVE_CONTRIBUTION_POINTS, DEFENSIVE_CONTRIBUTION_POINTS]);
    }
  });
});

describe("the table and the check on the page", () => {
  let snapshot: Snapshot;
  beforeAll(async () => {
    snapshot = (await buildFixtureSnapshot(new Date("2026-11-21T12:00:00Z"))).snapshot;
  });
  const words = (id: string) => {
    const { cells } = scoringTable(SCORING_RULES_SEASON)!.find((r) => r.id === id)!;
    return POSITION_IDS.map((p) => [cells[p].text, cells[p].needs].filter(Boolean).join(", ") || null);
  };

  it("says each rule by position", () => {
    expect(words("minutes-0")).toEqual(["+1", "+1", "+1", "+1"]);
    expect(words("minutes-1")).toEqual(["+2", "+2", "+2", "+2"]);
    expect(words("goals_scored")).toEqual(["+10", "+6", "+5", "+4"]);
    expect(words("clean_sheets")).toEqual(["+4", "+4", "+1", null]);
    expect(words("saves")).toEqual(["+1", null, null, null]);
    expect(words("goals_conceded")).toEqual(["-1", "-1", null, null]);
    expect(words("defensive_contribution")).toEqual([null, "+2, 10 or more", "+2, 12 or more", "+2, 12 or more"]);
    expect(words("bonus")).toEqual(Array(4).fill("+1 to +3"));
  });

  it("is only for the season it was checked for", () => {
    expect(scoringTable("2027-28")).toBeNull();
    expect(scoringTable("2025-26")).toBeNull();
  });

  it("reports a line that doesn't fit, and an action the rules don't have", () => {
    const good = checkScoringRules(snapshot);
    expect(good.misfits).toEqual([]);
    const live = structuredClone(snapshot.live!);
    const player = live.elements.find((p) => p.explain[0]?.stats.some((s) => s.identifier === "minutes"))!;
    const line = player.explain[0].stats.find((s) => s.identifier === "minutes")!;
    line.points += 1;
    player.explain[0].stats.push({ identifier: "something_new", value: 1, points: 3 });
    const bad = checkScoringRules({ ...snapshot, live });
    expect(bad.lines - bad.agree).toBe(2);
    expect(bad.misfits.map((m) => [m.action, m.awarded, m.expected])).toEqual([
      ["minutes", line.points, line.points - 1],
      ["something_new", 3, undefined],
    ]);
  });
});
