import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { calibration, evaluate, TUNE_GAMEWEEKS, type Recorded } from "../scripts/league-sim-eval";
import {
  buildOutlook,
  chancePercent,
  chanceText,
  chipsOf,
  fitParams,
  isPartial,
  keptWeeks,
  LEAGUE_SIM_PARAMS,
  outlookFromRivals,
  outlookState,
  RANGE_SHARE,
  similarityKept,
  simInput,
  simulateLeague,
  skillKept,
  squadSimilarity,
  type OutlookInput,
  type SimTeam,
} from "../src/lib/stats/league-sim";
import type { RivalsAnswer, RivalTeam } from "../src/lib/stats/rivals";

// Made-up teams throughout: no real manager is in the repository.

const squad = (first: number) => Array.from({ length: 15 }, (_, i) => first + i);
const team = (id: number, total: number, extra: Partial<SimTeam> = {}): SimTeam => ({ id, total, played: 10, squad: squad(id * 100), chipsPlayed: [], chipsLeft: [], ...extra });
const run = (teams: SimTeam[], extra: Partial<Parameters<typeof simulateLeague>[0]> = {}) => simulateLeague({ teams, gameweek: 10, lastGameweek: 38, seed: 7, ...extra });

describe("simulateLeague", () => {
  it("gives the same answer for the same seed", () => {
    const teams = [team(1, 600), team(2, 590), team(3, 560)];
    expect(run(teams)).toEqual(run(teams));
    expect(run(teams, { seed: 8 }).teams[0].win).not.toBe(run(teams).teams[0].win);
  });

  it("gives chances that add up", () => {
    const result = run([team(1, 600), team(2, 590), team(3, 560), team(4, 610)]);
    expect(result.remaining).toBe(28);
    expect(result.teams.reduce((sum, t) => sum + t.win, 0)).toBeCloseTo(1, 10);
    for (const [i, t] of result.teams.entries()) {
      expect(t.places.reduce((sum, p) => sum + p, 0)).toBeCloseTo(1, 10);
      expect(t.places[0]).toBe(t.win);
      expect(t.above[i]).toBe(0);
      result.teams.forEach((other, j) => i !== j && expect(t.above[j] + other.above[i]).toBeCloseTo(1, 10));
      expect(t.low).toBeLessThan(t.median);
      expect(t.median).toBeLessThan(t.high);
    }
  });

  it("makes a lead safer against a similar squad than against a different one", () => {
    const leader = team(1, 620);
    // Over a few gameweeks: further out, transfers have pulled even twins apart.
    const twin = run([leader, team(2, 600, { squad: [...squad(100).slice(0, 13), 901, 902] })], { lastGameweek: 13 });
    const stranger = run([leader, team(2, 600)], { lastGameweek: 13 });
    expect(twin.teams[0].above[1]).toBeGreaterThan(stranger.teams[0].above[1] + 0.03);
  });

  it("treats level teams with the same squads and chips alike", () => {
    const result = run([team(1, 600), team(2, 600)], { runs: 40_000 });
    expect(result.teams[0].win).toBeGreaterThan(0.48);
    expect(result.teams[0].win).toBeLessThan(0.52);
  });

  it("puts most made-up seasons inside the range", () => {
    expect(RANGE_SHARE).toBe(0.8);
    const { teams } = run([team(1, 600), team(2, 590)]);
    // 28 gameweeks at about 60 a week on top of 600.
    expect(teams[0].median).toBeGreaterThan(2100);
    expect(teams[0].median).toBeLessThan(2400);
    expect(teams[0].high - teams[0].low).toBeGreaterThan(150);
  });

  it("adds a chip still to play, and takes a played one out of the skill", () => {
    const plain = run([team(1, 600), team(2, 600)], { lastGameweek: 19 });
    const held = run([team(1, 600, { chipsLeft: [{ name: "bboost", by: 19 }] }), team(2, 600, { chipsPlayed: ["bboost"] })], { lastGameweek: 19 });
    expect(held.teams[0].median - held.teams[1].median).toBeGreaterThan(plain.teams[0].median - plain.teams[1].median + LEAGUE_SIM_PARAMS.chipBonus.bboost);
    expect(held.teams[0].win).toBeGreaterThan(0.6);
  });

  it("plays only some chips when the forecast stops before their last deadline", () => {
    const chip = { chipsLeft: [{ name: "bboost" as const, by: 19 }] };
    const all = run([team(1, 600, chip), team(2, 600)], { lastGameweek: 19 });
    const some = run([team(1, 600, chip), team(2, 600)], { lastGameweek: 13 });
    const gain = (r: typeof all) => r.teams[0].median - r.teams[1].median;
    expect(gain(all)).toBeGreaterThan(15);
    expect(gain(some)).toBeLessThan(10);
    expect(gain(some)).toBeGreaterThan(2);
  });

  it("works without squads, and with only some", () => {
    const blind = run([team(1, 620, { squad: null }), team(2, 600, { squad: null })]);
    const mixed = run([team(1, 620, { squad: null }), team(2, 600), team(3, 600)]);
    expect(blind.teams[0].win).toBeGreaterThan(0.5);
    expect(mixed.teams[0].win).toBeGreaterThan(mixed.teams[1].win);
    // A team with no squad spreads as widely as the others.
    const width = (t: (typeof mixed.teams)[number]) => t.high - t.low;
    expect(width(mixed.teams[0]) / width(mixed.teams[1])).toBeGreaterThan(0.93);
    expect(width(mixed.teams[0]) / width(mixed.teams[1])).toBeLessThan(1.07);
  });

  it("leaves the table as it is when no gameweeks are left", () => {
    const result = run([team(1, 2000), team(2, 2010)], { gameweek: 38 });
    expect(result.remaining).toBe(0);
    expect(result.teams.map((t) => t.win)).toEqual([0, 1]);
    expect(result.teams[1].low).toBe(2010);
  });

  it("is quick enough for twenty teams", () => {
    const teams = Array.from({ length: 20 }, (_, i) => team(i + 1, 900 + 7 * i, { squad: Array.from({ length: 15 }, (_, k) => (i * 3 + k * 2) % 60) }));
    const started = performance.now();
    run(teams, { gameweek: 17 });
    expect(performance.now() - started).toBeLessThan(3000);
  });
});

describe("the model's pieces", () => {
  it("measures similarity as the share of 15 players in common", () => {
    expect(squadSimilarity(squad(1), squad(1))).toBe(1);
    expect(squadSimilarity(squad(1), squad(6))).toBeCloseTo(10 / 15);
    expect(squadSimilarity(squad(1), squad(100))).toBe(0);
  });

  it("lets similarity fade to its floor", () => {
    expect(similarityKept({ drift: 0.5, driftFloor: 0.2 }, 1)).toBeCloseTo(0.6);
    expect(similarityKept({ drift: 0.5, driftFloor: 0.2 }, 30)).toBeCloseTo(0.2);
    expect(keptWeeks({ drift: 0.5, driftFloor: 0.2 }, 2)).toBeCloseTo(0.6 + 0.4);
    expect(keptWeeks(LEAGUE_SIM_PARAMS, 0)).toBe(0);
  });

  it("keeps more of a manager's average as skill the longer they have played", () => {
    expect(skillKept(LEAGUE_SIM_PARAMS, 0)).toBe(0);
    expect(skillKept(LEAGUE_SIM_PARAMS, 10)).toBeGreaterThan(0.25);
    expect(skillKept(LEAGUE_SIM_PARAMS, 10)).toBeLessThan(0.45);
    expect(skillKept(LEAGUE_SIM_PARAMS, 30)).toBeGreaterThan(skillKept(LEAGUE_SIM_PARAMS, 10));
  });
});

describe("the recorded data", () => {
  const recorded = JSON.parse(readFileSync("evals/league-sim/recorded.json", "utf8")) as Recorded;

  it("holds no ids or names", () => {
    for (const t of recorded.teams) expect(Object.keys(t).every((key) => ["set", "tracked", "net", "chips", "last", "squads"].includes(key))).toBe(true);
    expect(recorded.teams.every((t) => t.net.length === recorded.gameweeks)).toBe(true);
  });

  it("gives the numbers the simulator ships with", () => {
    const tune = recorded.teams
      .filter((t) => t.set === "tune")
      .map((t) => ({ ...t, net: t.net.slice(0, TUNE_GAMEWEEKS), chips: t.chips.filter(([, event]) => event <= TUNE_GAMEWEEKS), squads: t.squads?.slice(0, TUNE_GAMEWEEKS) }));
    expect(fitParams(tune, TUNE_GAMEWEEKS).params).toEqual(LEAGUE_SIM_PARAMS);
  });

  it("runs the whole test on a small sample", () => {
    const report = evaluate(recorded, { runs: 200, repeats: 1, resamples: 20, seed: 1 });
    expect(report.results.squads.above.forecasts).toBeGreaterThan(1000);
    expect(report.rule.length).toBe(14);
    for (const set of ["squads", "histories"] as const) {
      expect(report.range[set].coverage).toBeGreaterThan(0.4);
      expect(report.results[set].above.model.brier).toBeLessThan(0.3);
    }
  }, 120_000);

  it("measures calibration", () => {
    const stated = [0.1, 0.1, 0.1, 0.1, 0.1, 0.1, 0.1, 0.1, 0.1, 0.1, 0.9, 0.9, 0.9, 0.9, 0.9, 0.9, 0.9, 0.9, 0.9, 0.9];
    const outcome = [1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0];
    const c = calibration(stated, outcome);
    expect(c.gap).toBeCloseTo(0);
    expect(c.slope).toBeCloseTo(1);
    expect(c.bins[1]).toEqual({ count: 10, stated: expect.closeTo(0.1), observed: 0.1 });
  });
});

describe("the outlook", () => {
  const rival = (entry: number, total: number, extra: Partial<RivalTeam> = {}): RivalTeam => ({
    entry,
    team: `Team ${entry}`,
    rank: 1,
    total,
    chip: null,
    picks: squad(entry * 100).map((id) => [id, 1]),
    ...extra,
  });
  const answer = (extra: Partial<RivalsAnswer> = {}): RivalsAnswer => ({
    gameweek: 17,
    league: { id: 1, name: "League", size: 3 },
    you: rival(7, 1000),
    rivals: [rival(8, 1030), rival(9, 950, { chip: "freehit" })],
    missing: 0,
    ...extra,
  });
  const options = { settled: 17, lastGameweek: 38, season: "2026-27" };

  it("words chances with about, rounded, and never 0% or 100%", () => {
    expect(chanceText(0)).toBe("under 1%");
    expect(chanceText(0.004)).toBe("under 1%");
    expect(chanceText(0.03)).toBe("about 3%");
    expect(chanceText(0.324)).toBe("about 30%");
    expect(chanceText(0.33)).toBe("about 35%");
    expect(chanceText(0.96)).toBe("about 96%");
    expect(chanceText(0.999)).toBe("over 99%");
    expect(chanceText(1)).toBe("over 99%");
    expect(chancePercent(0)).toBe(1);
    expect(chancePercent(1)).toBe(99);
  });

  it("builds the simulator's input from the rival analysis answer", () => {
    const input = outlookFromRivals(answer(), options);
    expect(input.you).toBe(7);
    expect(input.teams.map((t) => t.id)).toEqual([7, 8, 9]);
    expect(input.gameweek).toBe(17);
    expect(input.teams[0].played).toBe(17);
    expect(input.teams[0].squad).toHaveLength(15);
    // A Free Hit's squad is for one week only.
    expect(input.teams[2].squad).toBeNull();
    expect(input.teams[0].chipsLeft).toBeNull();
    expect(outlookState(input)).toBe("ready");
    expect(isPartial(input)).toBe(false);
  });

  it("simulates a gameweek that is still being played as one to come", () => {
    expect(outlookFromRivals(answer(), { ...options, settled: 16 }).gameweek).toBe(16);
    expect(outlookFromRivals(answer(), { ...options, settled: 12 }).gameweek).toBe(16);
    // A build newer than FPL's answer doesn't skip ahead.
    expect(outlookFromRivals(answer(), { ...options, settled: 18 }).gameweek).toBe(17);
  });

  it("knows when the league has teams that weren't compared", () => {
    expect(isPartial(outlookFromRivals(answer({ league: { id: 1, name: "Big", size: 400 } }), options))).toBe(true);
    expect(isPartial(outlookFromRivals(answer({ missing: 1 }), options))).toBe(true);
    expect(isPartial(outlookFromRivals(answer({ league: { id: 1, name: "Unknown", size: null } }), options))).toBe(false);
    const twenty = answer({ league: { id: 1, name: "Unknown", size: null }, rivals: Array.from({ length: 19 }, (_, i) => rival(20 + i, 900)) });
    expect(isPartial(outlookFromRivals(twenty, options))).toBe(true);
  });

  it("reads chips under the two-sets rule", () => {
    const history = { entry: 7, chips: [["bboost", 1], ["wildcard", 6], ["3xc", 20]] as [string, number][] };
    const before = chipsOf(history, 17, 1, "2026-27");
    expect(before.chipsPlayed).toEqual(["bboost", "wildcard"]);
    expect(before.chipsLeft).toEqual([
      { name: "freehit", by: 19 },
      { name: "3xc", by: 19 },
      { name: "wildcard", by: 38 },
      { name: "freehit", by: 38 },
      { name: "bboost", by: 38 },
      { name: "3xc", by: 38 },
    ]);
    const after = chipsOf(history, 21, 1, "2026-27");
    expect(after.chipsLeft).toEqual([
      { name: "wildcard", by: 38 },
      { name: "freehit", by: 38 },
      { name: "bboost", by: 38 },
    ]);
    // A league that started late doesn't have the earlier chip in its points.
    expect(chipsOf(history, 17, 5, "2026-27").chipsPlayed).toEqual(["wildcard"]);
    expect(chipsOf(history, 17, 1, "2027-28")).toEqual({ chipsPlayed: null, chipsLeft: null });
    const withChips = outlookFromRivals(answer(), { ...options, histories: [history] });
    expect(withChips.teams[0].chipsLeft).toHaveLength(6);
    // Chips count only when every team's are known.
    expect(simInput(withChips).teams[0].chipsLeft).toBeNull();
  });

  it("says what the visitor needs", () => {
    const input = outlookFromRivals(answer(), options);
    const outlook = buildOutlook(input, simulateLeague(simInput(input, 2000)))!;
    expect(outlook.remaining).toBe(21);
    expect(outlook.place).toBe(2);
    expect(outlook.rivals.map((r) => [r.id, r.lead])).toEqual([[8, -30], [9, 50]]);
    expect(outlook.rivals[0].above).toBeLessThan(0.5);
    expect(outlook.rivals[1].above).toBeGreaterThan(0.5);
    expect(outlook.win! + outlook.rivals[0].win! + outlook.rivals[1].win!).toBeCloseTo(1);
    expect(outlook.low % 10).toBe(0);
    expect(outlook.high).toBeGreaterThan(outlook.low);
    expect(outlook.chipsCounted).toBe(false);
    // The same league gives the same figures.
    expect(buildOutlook(input, simulateLeague(simInput(input, 2000)))).toEqual(outlook);
  });

  it("gives nobody a chance of winning a league it can't see all of", () => {
    const input = outlookFromRivals(answer({ league: { id: 1, name: "Big", size: 400 } }), options);
    const outlook = buildOutlook(input, simulateLeague(simInput(input, 500)))!;
    expect(outlook.partial).toBe(true);
    expect(outlook.win).toBeNull();
    expect(outlook.rivals.every((r) => r.win === null)).toBe(true);
  });

  it("has states for a finished season and a league of one", () => {
    const base: OutlookInput = outlookFromRivals(answer(), options);
    expect(outlookState({ ...base, gameweek: 38 })).toBe("finished");
    expect(outlookState({ ...base, teams: base.teams.slice(0, 1) })).toBe("alone");
    expect(outlookState({ ...base, you: 99 })).toBe("alone");
  });
});
