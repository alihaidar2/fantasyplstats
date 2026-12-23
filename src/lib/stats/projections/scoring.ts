// FPL's scoring rules applied to expectations: how many points a player is
// expected to score in one match, given his minutes forecast, his rates and
// what his team is expected to score and concede.

import {
  ASSIST_POINTS,
  CLEAN_SHEET_POINTS,
  DEFENSIVE_CONTRIBUTION_POINTS,
  GOAL_POINTS,
  GOALS_CONCEDED_PER_POINT,
  RED_CARD_POINTS,
  RED_CARDS_PER_90,
  SAVES_BASELINE_GOALS,
  SAVES_PER_POINT,
  type Position,
} from "./constants";
import type { MinutesForecast } from "./minutes";
import type { PlayerRates } from "./rates";

/** Expected points in one match, by where they come from. They add up to `total`. */
export interface PointsParts {
  /** 1 point for playing, 1 more for 60 minutes. */
  appearance: number;
  goals: number;
  assists: number;
  cleanSheet: number;
  /** Negative: goalkeepers and defenders lose a point for every 2 goals conceded. */
  goalsConceded: number;
  saves: number;
  bonus: number;
  /** Negative: yellow and red cards. */
  cards: number;
  defensive: number;
}

export interface ExpectedPoints extends PointsParts {
  total: number;
}

export const POINTS_PARTS = [
  "appearance",
  "goals",
  "assists",
  "cleanSheet",
  "goalsConceded",
  "saves",
  "bonus",
  "cards",
  "defensive",
] as const satisfies readonly (keyof PointsParts)[];

/** What his team is expected to do in the match. */
export interface MatchExpectation {
  goalsFor: number;
  goalsAgainst: number;
  cleanSheet: number;
}

/**
 * The expected value of floor(N / k) when N is Poisson with mean `mean`: how
 * many whole points "one for every k" is worth. (Half the expected count would
 * overstate it: 1 goal conceded costs nothing.)
 */
export function expectedWholeUnits(mean: number, k: number): number {
  const mu = Math.min(12, Math.max(1e-9, mean));
  let probability = Math.exp(-mu);
  let total = 0;
  for (let n = 1; n < 25; n++) {
    probability *= mu / n;
    total += probability * Math.floor(n / k);
  }
  return total;
}

const clamp01 = (value: number) => Math.min(1, Math.max(0, value));

/** Expected points in one match. */
export function expectedPoints(
  position: Position,
  forecast: MinutesForecast,
  rates: PlayerRates,
  match: MatchExpectation,
): ExpectedPoints {
  const minutes = Math.min(90, Math.max(0, forecast.minutes));
  const play = clamp01(forecast.play);
  const sixty = clamp01(Math.min(forecast.sixty, play));
  /** The share of the match he is expected to play, and the same given that he plays at all. */
  const share = minutes / 90;
  const shareWhenPlaying = play > 1e-6 ? clamp01(minutes / play / 90) : 0;
  const defends = position === 1 || position === 2;

  const parts: PointsParts = {
    appearance: play + sixty,
    goals: GOAL_POINTS[position] * rates.goalShare * match.goalsFor * share,
    assists: ASSIST_POINTS * rates.assistShare * match.goalsFor * share,
    cleanSheet: CLEAN_SHEET_POINTS[position] * sixty * match.cleanSheet,
    goalsConceded: defends ? -play * expectedWholeUnits(match.goalsAgainst * shareWhenPlaying, GOALS_CONCEDED_PER_POINT) : 0,
    saves:
      position === 1
        ? play * expectedWholeUnits((rates.saves90 * shareWhenPlaying * match.goalsAgainst) / SAVES_BASELINE_GOALS, SAVES_PER_POINT)
        : 0,
    bonus: rates.bonus90 * share,
    cards: -(rates.yellow90 + RED_CARD_POINTS * RED_CARDS_PER_90) * share,
    defensive: DEFENSIVE_CONTRIBUTION_POINTS * rates.defensive90 * share,
  };
  const total = POINTS_PARTS.reduce((sum, part) => sum + parts[part], 0);
  return { ...parts, total };
}
