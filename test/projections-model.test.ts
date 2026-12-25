import { describe, expect, it } from "vitest";
import {
  ASSIST_FACTOR,
  availabilityFactor,
  banEnds,
  BAND_PRIORS,
  blendedOutput,
  cleanSheetChance,
  decayedMean,
  expectedPoints,
  expectedWholeUnits,
  fitTeamModel,
  fixtureExpectation,
  forecastFromTrees,
  forecastMinutes,
  HORIZON,
  HORIZON_WEIGHTS,
  LONG_HORIZON,
  LONG_HORIZON_WEIGHTS,
  MINUTES_INPUTS,
  MINUTES_MODEL,
  MINUTES_TABLE,
  minutesInputs,
  playerRates,
  POINTS_PARTS,
  POSITION_PRIORS,
  project,
  ratePriors,
  ratesFromSums,
  rateSums,
  scaleMinutes,
  TREE_INPUTS,
  treeInputs,
  treeSum,
  type MatchRow,
  type MinutesInputs,
  type PlayedMatch,
  type PlayerRates,
  type ProjectionInput,
  type RatePriors,
} from "../src/lib/stats/projections";

const row = (over: Partial<MatchRow> = {}): MatchRow => ({
  minutes: 90,
  started: true,
  goals: 0,
  assists: 0,
  bonus: 0,
  yellowCards: 0,
  saves: 0,
  defensiveContribution: 0,
  xg: 0,
  xa: 0,
  teamXg: 1.5,
  price: 60,
  ...over,
});
const bench = (over: Partial<MatchRow> = {}) => row({ minutes: 0, started: false, ...over });
const crowd = { ownership: 0, netTransfers: 0, priceChange: 0 };
const zeroInputs = Object.fromEntries(MINUTES_INPUTS.map((name) => [name, 0])) as MinutesInputs;
const sigmoid = (x: number) => 1 / (1 + Math.exp(-x));
const noPriors: RatePriors = { goalShare: 0, assistShare: 0, bonus: 0, yellow: 0, saves: 0, defensive: 0 };
const noRates: PlayerRates = { goalShare: 0, assistShare: 0, bonus90: 0, yellow90: 0, saves90: 0, defensive90: 0 };

describe("the 13 minutes inputs", () => {
  it("are all zero for a player with no matches, except the two 'since' counts at their cap", () => {
    expect(minutesInputs([], crowd)).toEqual({ ...zeroInputs, sinceStart: 1, sincePlayed: 1 });
  });

  it("read an ever-present starter as 1 across the board", () => {
    const inputs = minutesInputs([row(), row(), row(), row()], crowd);
    for (const name of ["startedLast", "startShare3", "startRateRecent", "startRateLong", "minutesLast", "minutesRecent", "playedShare3", "sixtyShare3"] as const) {
      expect(inputs[name], name).toBeCloseTo(1, 12);
    }
    expect(inputs.sinceStart).toBe(0);
    expect(inputs.sincePlayed).toBe(0);
  });

  it("count the last three matches, and matches since the last start and appearance", () => {
    // Oldest first: started, started, came on for 30, unused, unused.
    const rows = [row(), row(), row({ minutes: 30, started: false }), bench(), bench()];
    const inputs = minutesInputs(rows, crowd);
    expect(inputs.startedLast).toBe(0);
    expect(inputs.startShare3).toBe(0);
    expect(inputs.playedShare3).toBeCloseTo(1 / 3, 12);
    expect(inputs.sixtyShare3).toBe(0);
    expect(inputs.minutesLast).toBe(0);
    expect(inputs.sinceStart).toBeCloseTo(3 / 20, 12);
    expect(inputs.sincePlayed).toBeCloseTo(2 / 20, 12);
  });

  it("weight recent matches more: a match one half-life older counts half", () => {
    // Half-life 4: the weights of five matches, newest first, are 1, 2^-1/4, 2^-2/4, 2^-3/4, 1/2.
    const w = [0, 1, 2, 3, 4].map((age) => 0.5 ** (age / 4));
    const values = [1, 0, 0, 0, 1]; // oldest first
    expect(decayedMean(values, 4)).toBeCloseTo((w[4] * 1 + w[0] * 1) / w.reduce((a, b) => a + b, 0), 12);
    expect(decayedMean([], 4)).toBe(0);
    expect(decayedMean([0.3], 20)).toBeCloseTo(0.3, 12);
  });

  it("take the crowd's inputs as log ownership and clipped moves", () => {
    const inputs = minutesInputs([], { ownership: 30, netTransfers: 7.5, priceChange: -3 });
    expect(inputs.logOwnership).toBeCloseTo(Math.log(31), 12);
    expect(inputs.netTransfers).toBe(2);
    expect(inputs.priceChange).toBe(-2);
  });

  it("stop counting 'matches since' at 20", () => {
    const rows = [row(), ...Array.from({ length: 30 }, () => bench())];
    expect(minutesInputs(rows, crowd).sinceStart).toBe(1);
  });
});

describe("the tree minutes model", () => {
  const context = { position: 3 as const, gameweek: 10, fixtures: 1, price: 65 };

  it("reads 35 inputs, all zero for a player with no matches except what the gameweek and the crowd say", () => {
    const inputs = treeInputs([], { ownership: 12, netTransfers: -0.4, priceChange: 0 }, context);
    expect(Object.keys(inputs)).toEqual([...TREE_INPUTS]);
    const expected = { sinceStart: 20, sincePlayed: 20, position: 2, gameweek: 10, fixtures: 1, ownership: 12, netTransfers: -0.4, price: 6.5 };
    for (const name of TREE_INPUTS) expect(inputs[name], name).toBe(expected[name as keyof typeof expected] ?? 0);
  });

  it("builds each input from his earlier matches", () => {
    const rows = [
      row({ minutes: 90, price: 60, netTransfers: 1 }),
      row({ minutes: 0, started: false, price: 61, netTransfers: 2 }),
      row({ minutes: 30, started: false, price: 62, netTransfers: 3 }),
      row({ minutes: 60, price: 63, netTransfers: 6 }),
    ];
    const inputs = treeInputs(rows, { ownership: 5, netTransfers: 0.25, priceChange: 0 }, context);
    expect(inputs).toMatchObject({
      minutesLast: 60,
      minutesLast3: 30,
      minutesLast5: 45,
      startedLast: 1,
      startShare5: 0.5,
      playedShare3: 2 / 3,
      sixtyShare5: 0.5,
      sinceStart: 0,
      sincePlayed: 0,
      clubMatches: 4,
      seasonMinutes: 180,
      seasonStarts: 2,
      seasonAppearances: 3,
      matchesInGame: 4,
      netTransfers: 0.25,
      priceChange: 2,
      priceChange3: 4,
      priceChangeSeason: 5,
    });
    expect(inputs.startShare3).toBeCloseTo(1 / 3, 12);
    expect(inputs.netTransfers3).toBeCloseTo(11 / 3, 12);
    expect(inputs.minutesRecent).toBeCloseTo(decayedMean([90, 0, 30, 60], 4), 12);
    expect(inputs.startRateLong).toBeCloseTo(decayedMean([1, 0, 0, 1], 20), 12);
  });

  it("walks a tree stored depth first: left at or below the threshold, right above it", () => {
    // input 0 <= 5 ? (input 1 <= 1 ? 10 : 20) : (input 0 <= 8 ? 30 : 40), then a one-leaf tree worth 5
    const model = {
      scale: 10,
      trees: [
        [
          [0, 1, -1, -1, 0, -1, -1],
          [5, 1, 10, 20, 8, 30, 40],
        ],
        [[-1], [5]],
      ] as const,
    };
    expect(treeSum(model, [5, 1])).toBe(1.5);
    expect(treeSum(model, [5, 2])).toBe(2.5);
    expect(treeSum(model, [6, 0])).toBe(3.5);
    expect(treeSum(model, [9, 0])).toBe(4.5);
  });

  it("has a well-formed table: 60 trees a model, every split on a known input, every tree complete", () => {
    expect(MINUTES_TABLE.inputs).toEqual([...TREE_INPUTS]);
    for (const model of [MINUTES_TABLE.start, MINUTES_TABLE.play, MINUTES_TABLE.sixty, MINUTES_TABLE.minutes]) {
      expect(model.trees).toHaveLength(60);
      for (const [s, v] of model.trees) {
        expect(v).toHaveLength(s.length);
        expect(s.every((i) => i >= -1 && i < TREE_INPUTS.length)).toBe(true);
        // A complete binary tree has one more leaf than splits.
        expect(s.filter((i) => i < 0).length).toBe(s.filter((i) => i >= 0).length + 1);
      }
    }
  });

  it("rates a nailed, well-owned starter far above a player who never plays", () => {
    const nailed = forecastFromTrees(treeInputs(Array.from({ length: 10 }, () => row()), { ownership: 30, netTransfers: 0, priceChange: 0 }, context));
    const unused = forecastFromTrees(treeInputs(Array.from({ length: 10 }, () => bench()), crowd, context));
    expect(nailed.start).toBeGreaterThan(0.9);
    expect(nailed.minutes).toBeGreaterThan(80);
    expect(nailed.minutes).toBeLessThanOrEqual(90);
    expect(unused.start).toBeLessThan(0.02);
    expect(unused.minutes).toBeLessThan(3);
    expect(unused.minutes).toBeGreaterThanOrEqual(0);
  });

  it("never gives a higher chance of 60 minutes than of playing", () => {
    for (const rows of [[], [row()], [bench(), row({ minutes: 20, started: false })], Array.from({ length: 6 }, () => row())]) {
      const forecast = forecastFromTrees(treeInputs(rows, crowd, context));
      expect(forecast.sixty).toBeLessThanOrEqual(forecast.play);
    }
  });
});

describe("the earlier linear minutes model", () => {
  it("is each model's intercept when every input is zero", () => {
    const forecast = forecastMinutes(zeroInputs);
    expect(forecast.start).toBeCloseTo(sigmoid(MINUTES_MODEL.start.intercept), 12);
    expect(forecast.play).toBeCloseTo(sigmoid(MINUTES_MODEL.play.intercept), 12);
    expect(forecast.sixty).toBeCloseTo(sigmoid(MINUTES_MODEL.sixty.intercept), 12);
    expect(forecast.minutes).toBeCloseTo(MINUTES_MODEL.minutes.intercept, 12);
  });

  it("adds each weight times its input", () => {
    const inputs = { ...zeroInputs, minutesLast: 1, logOwnership: 2 };
    const start = MINUTES_MODEL.start;
    expect(forecastMinutes(inputs).start).toBeCloseTo(sigmoid(start.intercept + start.weights.minutesLast + 2 * start.weights.logOwnership), 12);
  });

  it("rates a nailed, well-owned starter far above a player who never plays", () => {
    const nailed = forecastMinutes(minutesInputs(Array.from({ length: 10 }, () => row()), { ownership: 30, netTransfers: 0, priceChange: 0 }));
    const unused = forecastMinutes(minutesInputs(Array.from({ length: 10 }, () => bench()), crowd));
    expect(nailed.start).toBeGreaterThan(0.9);
    expect(nailed.minutes).toBeGreaterThan(80);
    expect(nailed.minutes).toBeLessThanOrEqual(90);
    expect(unused.start).toBeLessThan(0.02);
    expect(unused.minutes).toBeLessThan(3);
    expect(unused.minutes).toBeGreaterThanOrEqual(0);
  });

  it("never gives a higher chance of 60 minutes than of playing", () => {
    for (const rows of [[], [row()], [bench(), row({ minutes: 20, started: false })], Array.from({ length: 6 }, () => row())]) {
      const forecast = forecastMinutes(minutesInputs(rows, crowd));
      expect(forecast.sixty).toBeLessThanOrEqual(forecast.play);
    }
  });

  it("scales every part by FPL's chance of playing", () => {
    const forecast = { start: 0.8, play: 0.9, sixty: 0.7, minutes: 72 };
    expect(scaleMinutes(forecast, 0.25)).toEqual({ start: 0.2, play: 0.225, sixty: 0.175, minutes: 18 });
    expect(scaleMinutes(forecast, 0)).toEqual({ start: 0, play: 0, sixty: 0, minutes: 0 });
    expect(scaleMinutes(forecast, 3)).toEqual(forecast);
  });
});

describe("player rates", () => {
  const d = 0.5 ** (1 / 20);

  it("sum a player's matches with older ones counting less, scaled as the backtest did", () => {
    // Two full matches: 0.5 xG then 1.0 xG and a goal, team xG 2.0 both times.
    const rows = [row({ xg: 0.5, teamXg: 2 }), row({ xg: 1, goals: 1, teamXg: 2, bonus: 3 })];
    const factor = (1 - d ** 2) / (1 - d ** 3);
    const sums = rateSums(rows, 4);
    expect(sums.minutes).toBeCloseTo(factor * (90 + d * 90), 10);
    expect(sums.teamXgOn).toBeCloseTo(factor * (2 + d * 2), 10);
    expect(sums.goalOutput).toBeCloseTo(factor * (0.85 * 1 + 0.15 * 1 + d * 0.85 * 0.5), 10);
    expect(sums.bonus).toBeCloseTo(factor * 3, 10);
  });

  it("are the prior for a player who has never played", () => {
    const priors = ratePriors(3, 75);
    const rates = playerRates([], 3, priors);
    expect(rates.goalShare).toBeCloseTo(priors.goalShare, 12);
    expect(rates.assistShare).toBeCloseTo(ASSIST_FACTOR * priors.assistShare, 12);
    expect(rates.bonus90).toBeCloseTo(priors.bonus * 90, 12);
    expect(rates.yellow90).toBeCloseTo(priors.yellow * 90, 12);
    expect(rates.defensive90).toBeCloseTo(priors.defensive * 90, 12);
  });

  it("mix the prior in by a fixed weight", () => {
    const sums = { minutes: 900, xgMinutes: 900, defensiveMinutes: 360, teamXgOn: 15, goalOutput: 5, assistOutput: 2, bonus: 9, yellow: 2, saves: 30, defensiveHits: 2 };
    const priors: RatePriors = { goalShare: 0.1, assistShare: 0.05, bonus: 0.005, yellow: 0.002, saves: 0.03, defensive: 0.003 };
    const rates = ratesFromSums(sums, priors, 1.2);
    expect(rates.goalShare).toBeCloseTo((5 + 5 * 0.1) / (15 + 5), 12);
    expect(rates.assistShare).toBeCloseTo((1.2 * (2 + 5 * 0.05)) / (15 + 5), 12);
    expect(rates.bonus90).toBeCloseTo(((9 + 900 * 0.005) / 1800) * 90, 12);
    expect(rates.yellow90).toBeCloseTo(((2 + 900 * 0.002) / 1800) * 90, 12);
    expect(rates.saves90).toBeCloseTo(((30 + 450 * 0.03) / 1350) * 90, 12);
    expect(rates.defensive90).toBeCloseTo(((2 + 360 * 0.003) / 720) * 90, 12);
  });

  it("count a defensive-contribution match by the position's threshold", () => {
    const rows = [row({ defensiveContribution: 10 }), row({ defensiveContribution: 11 }), row({ defensiveContribution: 12 })];
    const hits = (position: 1 | 2 | 3 | 4) => rateSums(rows, position).defensiveHits / rateSums(rows.slice(0, 1), position).minutes;
    expect(rateSums(rows, 1).defensiveHits).toBe(0);
    expect(rateSums(rows, 2).defensiveHits).toBeGreaterThan(rateSums(rows, 3).defensiveHits);
    expect(rateSums(rows, 3).defensiveHits).toBeCloseTo(rateSums(rows, 4).defensiveHits, 12);
    expect(hits(2)).toBeGreaterThan(0);
  });

  it("leave matches without expected goals, or from before defensive points, out of those rates", () => {
    const sums = rateSums([row({ xg: null, xa: null, teamXg: null, goals: 2, defensiveContribution: null })], 2);
    expect(sums.minutes).toBeGreaterThan(0);
    expect(sums.xgMinutes).toBe(0);
    expect(sums.goalOutput).toBe(0);
    expect(sums.teamXgOn).toBe(0);
    expect(sums.defensiveMinutes).toBe(0);
  });

  it("keep the chance of defensive points between 0 and 1", () => {
    const rates = ratesFromSums({ ...rateSums([], 2), defensiveMinutes: 90, defensiveHits: 5 }, noPriors);
    expect(rates.defensive90).toBe(1);
  });

  it("pick priors by position and price band", () => {
    expect(ratePriors(4, 44)).toBe(BAND_PRIORS[4][0]);
    expect(ratePriors(4, 45)).toBe(BAND_PRIORS[4][1]);
    expect(ratePriors(3, 64)).toBe(BAND_PRIORS[3][3]);
    expect(ratePriors(3, 65)).toBe(BAND_PRIORS[3][4]);
    expect(ratePriors(3, 145)).toBe(BAND_PRIORS[3][6]);
    // No goalkeeper has cost £6.5m or more: the position's average stands in.
    expect(ratePriors(1, 70)).toBe(POSITION_PRIORS[1]);
    // Dearer attackers are expected to take a bigger share of their team's goals.
    expect(ratePriors(3, 130).goalShare).toBeGreaterThan(ratePriors(3, 50).goalShare);
  });
});

describe("the team model", () => {
  const match = (home: number, away: number, homeGoals: number, awayGoals: number, day = 1): PlayedMatch => ({
    home,
    away,
    homeGoals,
    awayGoals,
    homeXg: homeGoals,
    awayXg: awayGoals,
    kickoff: day * 86_400_000,
  });
  const NOW = 100 * 86_400_000;

  /** A round robin among four equal clubs where the home side always wins 2-1. */
  const equalLeague = () => {
    const matches: PlayedMatch[] = [];
    for (let home = 1; home <= 4; home++) for (let away = 1; away <= 4; away++) if (home !== away) matches.push(match(home, away, 2, 1, 99));
    return matches;
  };

  it("uses the league's usual goals until enough matches are played", () => {
    const model = fitTeamModel(equalLeague(), { now: NOW });
    expect(model.fitted).toBe(false);
    expect(fixtureExpectation(model, 1, 2)).toMatchObject({ homeGoals: 1.5, awayGoals: 1.2 });
  });

  it("recovers home advantage and equal ratings from a league of equal clubs", () => {
    const model = fitTeamModel(equalLeague(), { now: NOW, minMatches: 1 });
    expect(model.fitted).toBe(true);
    for (const team of [1, 2, 3, 4]) {
      expect(model.attack.get(team)).toBeCloseTo(0, 8);
      expect(model.defence.get(team)).toBeCloseTo(0, 8);
    }
    const e = fixtureExpectation(model, 1, 2);
    expect(e.homeGoals).toBeCloseTo(2, 6);
    expect(e.awayGoals).toBeCloseTo(1, 6);
    expect(Math.exp(model.home)).toBeCloseTo(2, 6);
  });

  it("rates a club that scores more as a better attack, and one that concedes less as a better defence", () => {
    const matches = equalLeague().map((m) => (m.home === 1 ? { ...m, homeGoals: 4, homeXg: 4 } : m.away === 2 ? { ...m, homeGoals: 0, homeXg: 0 } : m));
    const model = fitTeamModel(matches, { now: NOW, minMatches: 1 });
    expect(model.attack.get(1)!).toBeGreaterThan(model.attack.get(3)!);
    expect(model.defence.get(2)!).toBeGreaterThan(model.defence.get(3)!);
    // Facing the better defence means fewer expected goals; the ridge keeps the ratings modest.
    expect(fixtureExpectation(model, 3, 2).homeGoals).toBeLessThan(fixtureExpectation(model, 3, 4).homeGoals);
    expect(Math.abs(model.attack.get(1)!)).toBeLessThan(0.7);
  });

  it("predicts as many goals in total as were scored (the fit's own condition on the base rate)", () => {
    const matches = [match(1, 2, 3, 0), match(2, 3, 1, 1), match(3, 1, 0, 2), match(1, 3, 2, 2), match(2, 1, 1, 4), match(3, 2, 0, 0)];
    const model = fitTeamModel(matches, { now: 2 * 86_400_000, minMatches: 1 });
    let predicted = 0;
    let scored = 0;
    for (const m of matches) {
      const e = fixtureExpectation(model, m.home, m.away);
      predicted += e.homeGoals + e.awayGoals;
      scored += m.homeGoals + m.awayGoals;
    }
    expect(predicted).toBeCloseTo(scored, 6);
  });

  it("counts an old match less, and ignores matches after the moment it is fitted for", () => {
    const base = equalLeague();
    const oldThrashing = { ...match(1, 2, 9, 0), kickoff: NOW - 2000 * 86_400_000 };
    const recentThrashing = { ...match(1, 2, 9, 0), kickoff: NOW - 86_400_000 };
    const attack = (extra: PlayedMatch) => fitTeamModel([...base, extra], { now: NOW, minMatches: 1 }).attack.get(1)!;
    expect(attack(recentThrashing)).toBeGreaterThan(attack(oldThrashing) + 0.05);
    const future = { ...match(1, 2, 9, 0), kickoff: NOW + 1 };
    expect(fitTeamModel([...base, future], { now: NOW, minMatches: 1 }).matches).toBe(base.length);
  });

  it("blends expected goals with goals, and falls back to goals without them", () => {
    expect(blendedOutput(2, 1)).toBeCloseTo(0.7 * 1 + 0.3 * 2, 12);
    expect(blendedOutput(2, null)).toBe(2);
  });

  it("turns expected goals against into a clean-sheet chance, within 1% and 90%", () => {
    expect(cleanSheetChance(1.2)).toBeCloseTo(0.964 * Math.exp(-1.2), 12);
    expect(cleanSheetChance(0)).toBe(0.9);
    expect(cleanSheetChance(9)).toBe(0.01);
    const e = fixtureExpectation(fitTeamModel([], { now: NOW }), 1, 2);
    expect(e.homeCleanSheet).toBeCloseTo(0.964 * Math.exp(-1.2), 12);
    expect(e.awayCleanSheet).toBeCloseTo(0.964 * Math.exp(-1.5), 12);
  });

  it("rates a club it hasn't seen as average", () => {
    const model = fitTeamModel(equalLeague(), { now: NOW, minMatches: 1 });
    expect(fixtureExpectation(model, 99, 1).homeGoals).toBeCloseTo(2, 6);
  });
});

describe("FPL's scoring rules on expectations", () => {
  const certain = { start: 1, play: 1, sixty: 1, minutes: 90 };
  const match = { goalsFor: 2, goalsAgainst: 1, cleanSheet: 0.3 };

  it("values 'one for every k' as whole units, not a share", () => {
    // For a Poisson count N with mean m, E[floor(N/2)] = m/2 - (1 - exp(-2m))/4.
    for (const m of [0.3, 1, 1.7, 3]) expect(expectedWholeUnits(m, 2)).toBeCloseTo(m / 2 - (1 - Math.exp(-2 * m)) / 4, 9);
    expect(expectedWholeUnits(0, 2)).toBeCloseTo(0, 9);
    expect(expectedWholeUnits(1, 1)).toBeCloseTo(1, 9);
  });

  it("gives a certain 90-minute player his 2 appearance points and nothing else without rates", () => {
    const points = expectedPoints(4, certain, noRates, match);
    expect(points.appearance).toBe(2);
    // Only the flat red-card rate is left: 3 points times 0.004 a match.
    expect(points.total).toBeCloseTo(2 - 0.012, 12);
  });

  it("scores goals and assists by position from the player's share of his team's goals", () => {
    const rates = { ...noRates, goalShare: 0.25, assistShare: 0.1 };
    expect(expectedPoints(4, certain, rates, match).goals).toBeCloseTo(4 * 0.25 * 2, 12);
    expect(expectedPoints(3, certain, rates, match).goals).toBeCloseTo(5 * 0.25 * 2, 12);
    expect(expectedPoints(2, certain, rates, match).goals).toBeCloseTo(6 * 0.25 * 2, 12);
    expect(expectedPoints(3, certain, rates, match).assists).toBeCloseTo(3 * 0.1 * 2, 12);
    // Half the minutes, half the goals.
    expect(expectedPoints(4, { ...certain, minutes: 45 }, rates, match).goals).toBeCloseTo(4 * 0.25 * 2 * 0.5, 12);
  });

  it("scores clean sheets by position, for the chance of 60 minutes", () => {
    const forecast = { start: 0.8, play: 0.9, sixty: 0.7, minutes: 70 };
    expect(expectedPoints(1, forecast, noRates, match).cleanSheet).toBeCloseTo(4 * 0.7 * 0.3, 12);
    expect(expectedPoints(2, forecast, noRates, match).cleanSheet).toBeCloseTo(4 * 0.7 * 0.3, 12);
    expect(expectedPoints(3, forecast, noRates, match).cleanSheet).toBeCloseTo(1 * 0.7 * 0.3, 12);
    expect(expectedPoints(4, forecast, noRates, match).cleanSheet).toBe(0);
  });

  it("takes goals conceded off goalkeepers and defenders only", () => {
    const expected = -(1 / 2 - (1 - Math.exp(-2)) / 4);
    expect(expectedPoints(2, certain, noRates, match).goalsConceded).toBeCloseTo(expected, 9);
    expect(expectedPoints(1, certain, noRates, match).goalsConceded).toBeCloseTo(expected, 9);
    expect(expectedPoints(3, certain, noRates, match).goalsConceded).toBe(0);
    expect(expectedPoints(4, certain, noRates, match).goalsConceded).toBe(0);
  });

  it("gives goalkeepers save points, more against a stronger attack", () => {
    const rates = { ...noRates, saves90: 3 };
    const usual = expectedPoints(1, certain, rates, { ...match, goalsAgainst: 1.35 });
    expect(usual.saves).toBeCloseTo(expectedWholeUnits(3, 3), 12);
    expect(expectedPoints(1, certain, rates, { ...match, goalsAgainst: 2.7 }).saves).toBeCloseTo(expectedWholeUnits(6, 3), 12);
    expect(expectedPoints(2, certain, rates, match).saves).toBe(0);
  });

  it("adds bonus and defensive points and takes off cards, all in proportion to minutes", () => {
    const rates = { ...noRates, bonus90: 0.6, yellow90: 0.2, defensive90: 0.4 };
    const points = expectedPoints(3, { ...certain, minutes: 45 }, rates, match);
    expect(points.bonus).toBeCloseTo(0.3, 12);
    expect(points.cards).toBeCloseTo(-(0.2 + 0.012) / 2, 12);
    expect(points.defensive).toBeCloseTo(2 * 0.4 * 0.5, 12);
  });

  it("is zero for a player with no chance of playing, and its parts always add up", () => {
    const none = expectedPoints(2, { start: 0, play: 0, sixty: 0, minutes: 0 }, { ...noRates, bonus90: 1, goalShare: 0.3 }, match);
    expect(none.total).toBe(0);
    const some = expectedPoints(1, { start: 0.6, play: 0.7, sixty: 0.6, minutes: 55 }, { goalShare: 0.01, assistShare: 0.02, bonus90: 0.4, yellow90: 0.1, saves90: 3, defensive90: 0 }, match);
    expect(POINTS_PARTS.reduce((sum, part) => sum + some[part], 0)).toBeCloseTo(some.total, 12);
  });

  it("never counts a chance of 60 minutes above the chance of playing", () => {
    const points = expectedPoints(3, { start: 0.5, play: 0.4, sixty: 0.9, minutes: 30 }, noRates, match);
    expect(points.appearance).toBeCloseTo(0.8, 12);
  });
});

describe("the whole model", () => {
  const rows = Array.from({ length: 8 }, () => row({ xg: 0.4, xa: 0.2, teamXg: 1.6, goals: 0, bonus: 1 }));
  const player = (over: Partial<ProjectionInput["players"][number]> = {}): ProjectionInput["players"][number] => ({
    id: 1,
    position: 4,
    team: 1,
    price: 80,
    crowd: { ownership: 20, netTransfers: 0, priceChange: 0 },
    rows,
    ...over,
  });
  const input = (over: Partial<ProjectionInput> = {}): ProjectionInput => ({
    gameweek: 10,
    now: 1e12,
    players: [player()],
    matches: [],
    fixtures: [
      { id: 1, gameweek: 10, home: 1, away: 2 },
      { id: 2, gameweek: 11, home: 3, away: 1 },
      { id: 3, gameweek: 12, home: 1, away: 4 },
    ],
    ...over,
  });

  it("projects the next gameweek and the two after, and weights them into one figure", () => {
    const result = project(input());
    const p = result.players[0];
    expect(result.gameweeks).toEqual([10, 11, 12]);
    expect(p.gameweeks.map((g) => g.fixtures)).toEqual([1, 1, 1]);
    expect(p.next).toBe(p.gameweeks[0]);
    expect(p.next.points).toBeGreaterThan(2);
    // Home (1.5 expected goals) is worth more to a forward than away (1.2).
    expect(p.gameweeks[0].points).toBeGreaterThan(p.gameweeks[1].points);
    expect(p.weighted).toBeCloseTo(
      HORIZON_WEIGHTS[0] * p.gameweeks[0].points + HORIZON_WEIGHTS[1] * p.gameweeks[1].points + HORIZON_WEIGHTS[2] * p.gameweeks[2].points,
      12,
    );
    expect(p.next.startChance).toBeCloseTo(p.forecast.start, 12);
  });

  it("matches the pieces put together by hand", () => {
    const p = project(input()).players[0];
    const forecast = forecastFromTrees(treeInputs(rows, { ownership: 20, netTransfers: 0, priceChange: 0 }, { position: 4, gameweek: 10, fixtures: 1, price: 80 }));
    expect(p.forecast).toEqual(forecast);
    const byHand = expectedPoints(4, forecast, playerRates(rows, 4, ratePriors(4, 80)), {
      goalsFor: 1.5,
      goalsAgainst: 1.2,
      cleanSheet: cleanSheetChance(1.2),
    });
    expect(p.next.points).toBeCloseTo(byHand.total, 12);
    expect(p.next.parts.goals).toBeCloseTo(byHand.goals, 12);
  });

  it("adds the two matches of a double gameweek, and gives a blank nothing", () => {
    const single = project(input()).players[0];
    const double = project(input({ fixtures: [{ id: 1, gameweek: 10, home: 1, away: 2 }, { id: 9, gameweek: 10, home: 1, away: 3 }] })).players[0];
    expect(double.next.fixtures).toBe(2);
    // The trees are told it is a double, so its two matches share a forecast that needn't be a single gameweek's.
    const forecast = forecastFromTrees(treeInputs(rows, player().crowd, { position: 4, gameweek: 10, fixtures: 2, price: 80 }));
    expect(double.next.minutes).toBeCloseTo(2 * forecast.minutes, 10);
    expect(double.next.startChance).toBeCloseTo(forecast.start, 12);
    expect(double.next.points).toBeGreaterThan(1.5 * single.next.points);
    // With the linear model there is one forecast for every match.
    const linear = { minutesModel: MINUTES_MODEL };
    const twice = project(input({ fixtures: [{ id: 1, gameweek: 10, home: 1, away: 2 }, { id: 9, gameweek: 10, home: 1, away: 3 }] }), linear).players[0];
    expect(twice.next.points).toBeCloseTo(2 * project(input(), linear).players[0].next.points, 10);

    const blank = project(input({ fixtures: [{ id: 2, gameweek: 11, home: 3, away: 1 }] })).players[0];
    expect(blank.next).toMatchObject({ fixtures: 0, startChance: null, minutes: 0, points: 0 });
    expect(blank.gameweeks[1].points).toBeGreaterThan(0);
    expect(blank.weighted).toBeCloseTo(HORIZON_WEIGHTS[1] * blank.gameweeks[1].points, 12);
  });

  it("looks as far as six gameweeks without changing the three that are published", () => {
    const six = Array.from({ length: 8 }, (_, i) => ({ id: 20 + i, gameweek: 10 + i, home: i % 2 ? 2 : 1, away: i % 2 ? 1 : 2 }));
    const long = project(input({ fixtures: six }));
    const short = project(input({ fixtures: six.slice(0, 3) }));
    expect(long.gameweeks).toEqual([10, 11, 12]);
    expect(long.further).toEqual([13, 14, 15]);
    expect(short.further).toEqual([]);
    const [a, b] = [long.players[0], short.players[0]];
    expect(a.gameweeks).toEqual(b.gameweeks);
    expect(a.weighted).toBe(b.weighted);
    expect(a.further.map((week) => week.gameweek)).toEqual([13, 14, 15]);
    expect(b.further).toEqual([]);
    // The same fixture is worth the same whenever it comes to an unflagged player, but for the minutes forecast knowing the gameweek.
    expect(a.further[0].points).toBeGreaterThan(0.8 * a.gameweeks[1].points);
    // A doubt has all but gone by then: the flag is halved with each gameweek.
    const doubt = project(input({ fixtures: six, players: [player({ chance: 50, status: "d" })] })).players[0];
    expect(doubt.further[2].points).toBeCloseTo(a.further[2].points * (1 - 0.5 * 0.5 ** 5), 10);
    expect(LONG_HORIZON_WEIGHTS.slice(0, HORIZON)).toEqual([...HORIZON_WEIGHTS]);
    expect(LONG_HORIZON_WEIGHTS).toHaveLength(LONG_HORIZON);
  });

  it("stops at the season's last gameweek", () => {
    const result = project(input({ gameweek: 38, fixtures: [{ id: 1, gameweek: 38, home: 1, away: 2 }] }));
    expect(result.gameweeks).toEqual([38]);
    expect(result.players[0].weighted).toBeCloseTo(result.players[0].next.points, 12);
  });

  it("scales a flagged player by FPL's chance of playing, with the doubt halving each gameweek further on", () => {
    const fit = project(input()).players[0];
    const doubt = project(input({ players: [player({ chance: 50, status: "d" })] })).players[0];
    expect(doubt.next.startChance).toBeCloseTo(0.5 * fit.next.startChance!, 12);
    expect(doubt.next.minutes).toBeCloseTo(0.5 * fit.next.minutes, 12);
    expect(doubt.gameweeks[1].minutes).toBeCloseTo(0.75 * fit.gameweeks[1].minutes, 12);
    expect(doubt.gameweeks[2].minutes).toBeCloseTo(0.875 * fit.gameweeks[2].minutes, 12);
    const out = project(input({ players: [player({ chance: 0, status: "i" })] })).players[0];
    expect(out.next.points).toBe(0);
    expect(out.gameweeks[1].points).toBeGreaterThan(0);
    const gone = project(input({ players: [player({ chance: 0, status: "u" })] })).players[0];
    expect(gone.weighted).toBe(0);
  });

  it("treats no flag as fully available", () => {
    expect(availabilityFactor({ chance: null, status: "a" }, 0)).toBe(1);
    expect(availabilityFactor({}, 2)).toBe(1);
    expect(availabilityFactor({ chance: 75, status: "d" }, 0)).toBe(0.75);
    expect(availabilityFactor({ chance: 0, status: "u" }, 2)).toBe(0);
  });

  it("treats a ban with a date as over when it is over, not as a fading doubt", () => {
    const factors = (backFrom?: number) => [0, 1, 2].map((ahead) => availabilityFactor({ chance: 0, status: "s", backFrom }, ahead));
    expect(factors(1)).toEqual([0, 1, 1]);
    expect(factors(2)).toEqual([0, 0, 1]);
    expect(factors(Infinity)).toEqual([0, 0, 0]);
    expect(factors()).toEqual([0, 0.5, 0.75]);
    const now = Date.parse("2026-12-26T11:00:00Z");
    expect(banEnds("Suspended until 30 Dec", now)).toBe("2026-12-30");
    expect(banEnds("Suspended until 2 Jan", now)).toBe("2027-01-02");
    expect(banEnds("Suspended", now)).toBeNull();
    expect(banEnds("Knee injury - Expected back 2 Jan", now)).toBeNull();
  });

  it("uses the fitted team model once there are enough matches", () => {
    const matches: PlayedMatch[] = [];
    for (let round = 0; round < 3; round++) {
      for (let home = 1; home <= 4; home++) for (let away = 1; away <= 4; away++) {
        if (home !== away) matches.push({ home, away, homeGoals: home === 1 ? 4 : 1, awayGoals: 1, homeXg: null, awayXg: null, kickoff: 1e12 - (round + 1) * 86_400_000 });
      }
    }
    const result = project(input({ matches }));
    expect(result.team.fitted).toBe(true);
    expect(result.players[0].next.points).toBeGreaterThan(project(input()).players[0].next.points);
  });
});
