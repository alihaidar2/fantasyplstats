// Start chance and expected minutes: the 13 inputs, read from a player's
// earlier club matches and the crowd's moves, and the four small linear models
// on them (constants.ts). docs/projections.md explains each input.

import {
  HALF_LIFE_LONG,
  HALF_LIFE_RECENT,
  MINUTES_INPUTS,
  MINUTES_MODEL,
  SINCE_CAP,
  type LinearModel,
  type MinutesInput,
} from "./constants";

/**
 * One earlier club match of a player, whether he played or not, oldest first.
 * FPL's element-summary has a row for every match of his club while he was in
 * the game.
 */
export interface MatchRow {
  minutes: number;
  /** Whether he started. The snapshot doesn't say, so it is inferred (START_MINUTES). */
  started: boolean;
  goals: number;
  assists: number;
  bonus: number;
  yellowCards: number;
  saves: number;
  /** Defensive contributions; null for a match from before FPL scored them. */
  defensiveContribution: number | null;
  /** Null for a match with no expected-goals data. */
  xg: number | null;
  xa: number | null;
  /** His club's expected goals in the match (the sum of its players'). */
  teamXg: number | null;
  /** His price that gameweek, in tenths of £1m. */
  price: number;
  /** Transfers in minus out before that gameweek's deadline, as a percent of managers; 0 when unknown. */
  netTransfers?: number;
}

/** What the crowd is doing before the deadline. */
export interface CrowdInputs {
  /** Ownership, percent of managers. */
  ownership: number;
  /** Transfers in minus transfers out since the last deadline, as a percent of managers. */
  netTransfers: number;
  /** Price now minus price at his club's last match, in tenths of £1m. */
  priceChange: number;
}

export type MinutesInputs = Record<MinutesInput, number>;

export interface MinutesForecast {
  /** Chance he starts. */
  start: number;
  /** Chance he plays at all. */
  play: number;
  /** Chance he plays 60 minutes or more (never above `play`). */
  sixty: number;
  /** Expected minutes, 0 to 90, counting the matches he doesn't play as 0. */
  minutes: number;
}

const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));

/** The average of the last `count` values (fewer when there are fewer); 0 with none. */
function lastMean(values: readonly number[], count: number): number {
  const from = Math.max(0, values.length - count);
  if (values.length === from) return 0;
  let sum = 0;
  for (let i = from; i < values.length; i++) sum += values[i];
  return sum / (values.length - from);
}

/** An average in which a value `halfLife` matches older counts half as much; 0 with none. */
export function decayedMean(values: readonly number[], halfLife: number): number {
  const decay = 0.5 ** (1 / halfLife);
  let sum = 0;
  let weights = 0;
  let weight = 1;
  for (let i = values.length - 1; i >= 0; i--) {
    sum += weight * values[i];
    weights += weight;
    weight *= decay;
  }
  return weights > 0 ? sum / weights : 0;
}

/** Matches since the last one where `flag` held: 0 when it was the latest. Capped, and the cap when it never held. */
function matchesSince(flags: readonly boolean[]): number {
  const last = flags.lastIndexOf(true);
  return last < 0 ? SINCE_CAP : Math.min(SINCE_CAP, flags.length - 1 - last);
}

/** The model's 13 inputs for a player's next match, from his earlier club matches (oldest first). */
export function minutesInputs(rows: readonly MatchRow[], crowd: CrowdInputs): MinutesInputs {
  const started = rows.map((r) => (r.started ? 1 : 0));
  const played = rows.map((r) => (r.minutes > 0 ? 1 : 0));
  const sixty = rows.map((r) => (r.minutes >= 60 ? 1 : 0));
  const minutes = rows.map((r) => r.minutes / 90);
  return {
    startedLast: lastMean(started, 1),
    startShare3: lastMean(started, 3),
    startRateRecent: decayedMean(started, HALF_LIFE_RECENT),
    startRateLong: decayedMean(started, HALF_LIFE_LONG),
    minutesLast: lastMean(minutes, 1),
    minutesRecent: decayedMean(minutes, HALF_LIFE_RECENT),
    playedShare3: lastMean(played, 3),
    sixtyShare3: lastMean(sixty, 3),
    sinceStart: matchesSince(rows.map((r) => r.started)) / SINCE_CAP,
    sincePlayed: matchesSince(rows.map((r) => r.minutes > 0)) / SINCE_CAP,
    logOwnership: Math.log1p(Math.max(0, crowd.ownership)),
    netTransfers: clamp(crowd.netTransfers, -2, 2),
    priceChange: clamp(crowd.priceChange, -2, 2),
  };
}

const score = (model: LinearModel, inputs: MinutesInputs) =>
  MINUTES_INPUTS.reduce((sum, name) => sum + model.weights[name] * inputs[name], model.intercept);

const sigmoid = (x: number) => 1 / (1 + Math.exp(-x));

export type MinutesModel = Readonly<Record<"start" | "play" | "sixty" | "minutes", LinearModel>>;

/**
 * Start chance, chance of playing, chance of 60 minutes and expected minutes,
 * from the 13 inputs. `model` is the published coefficients unless a caller
 * is trying out others (docs/projections.md, "Fitting the minutes model again").
 */
export function forecastMinutes(inputs: MinutesInputs, model: MinutesModel = MINUTES_MODEL): MinutesForecast {
  const play = sigmoid(score(model.play, inputs));
  return {
    start: sigmoid(score(model.start, inputs)),
    play,
    sixty: Math.min(play, sigmoid(score(model.sixty, inputs))),
    minutes: clamp(score(model.minutes, inputs), 0, 90),
  };
}

/**
 * The forecast with every part multiplied by `factor` (0 to 1): FPL's own
 * "chance of playing" for a flagged player.
 */
export function scaleMinutes(forecast: MinutesForecast, factor: number): MinutesForecast {
  const f = clamp(factor, 0, 1);
  return { start: forecast.start * f, play: forecast.play * f, sixty: forecast.sixty * f, minutes: forecast.minutes * f };
}
