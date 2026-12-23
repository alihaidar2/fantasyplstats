// What a player does with his minutes: his share of his team's expected goals
// and assists, and his rates of bonus points, yellow cards, saves and
// defensive-contribution points. Each is an average of his earlier matches in
// which a match HALF_LIFE_LONG matches older counts half as much, pulled
// towards the usual rate for his position and price (constants.ts) by an
// amount that matters less the more he has played.

import {
  ASSIST_FACTOR,
  ASSIST_XA_WEIGHT,
  BONUS_PRIOR_MINUTES,
  DEFENSIVE_CONTRIBUTION_THRESHOLD,
  DEFENSIVE_PRIOR_MINUTES,
  GOAL_XG_WEIGHT,
  HALF_LIFE_LONG,
  SAVES_PRIOR_MINUTES,
  SHARE_PRIOR_WEIGHT,
  YELLOW_PRIOR_MINUTES,
  type Position,
  type RatePriors,
} from "./constants";
import type { MatchRow } from "./minutes";

export interface PlayerRates {
  /** The share of his team's expected goals, while he is on the pitch, that he is expected to score. */
  goalShare: number;
  /** The same for assists, already scaled by how many more assists FPL awards than expected assists imply. */
  assistShare: number;
  /** Bonus points per 90 minutes. */
  bonus90: number;
  yellow90: number;
  saves90: number;
  /** Chance per 90 minutes of reaching the defensive-contribution threshold (0 to 1). */
  defensive90: number;
}

/** The decayed sums the rates are made of: the newest match counts 1, one `HALF_LIFE_LONG` matches older counts a half (see the note in `rateSums`). */
export interface RateSums {
  minutes: number;
  /** Minutes in matches that have expected-goals data. */
  xgMinutes: number;
  /** Minutes in matches where defensive contributions were scored. */
  defensiveMinutes: number;
  /** His team's expected goals while he was on the pitch (team xG times minutes over 90). */
  teamXgOn: number;
  goalOutput: number;
  assistOutput: number;
  bonus: number;
  yellow: number;
  saves: number;
  defensiveHits: number;
}

/** `position` decides the defensive-contribution threshold. */
export function rateSums(rows: readonly MatchRow[], position: Position): RateSums {
  const decay = 0.5 ** (1 / HALF_LIFE_LONG);
  const sums: RateSums = {
    minutes: 0,
    xgMinutes: 0,
    defensiveMinutes: 0,
    teamXgOn: 0,
    goalOutput: 0,
    assistOutput: 0,
    bonus: 0,
    yellow: 0,
    saves: 0,
    defensiveHits: 0,
  };
  let weight = 1;
  for (let i = rows.length - 1; i >= 0; i--) {
    const r = rows[i];
    sums.minutes += weight * r.minutes;
    sums.bonus += weight * r.bonus;
    sums.yellow += weight * r.yellowCards;
    sums.saves += weight * r.saves;
    if (r.xg !== null && r.xa !== null) {
      sums.xgMinutes += weight * r.minutes;
      sums.goalOutput += weight * (GOAL_XG_WEIGHT * r.xg + (1 - GOAL_XG_WEIGHT) * r.goals);
      sums.assistOutput += weight * (ASSIST_XA_WEIGHT * r.xa + (1 - ASSIST_XA_WEIGHT) * r.assists);
      sums.teamXgOn += weight * (((r.teamXg ?? 0) * r.minutes) / 90);
    }
    if (r.defensiveContribution !== null) {
      sums.defensiveMinutes += weight * r.minutes;
      if (r.defensiveContribution >= DEFENSIVE_CONTRIBUTION_THRESHOLD[position]) sums.defensiveHits += weight;
    }
    weight *= decay;
  }
  // The backtest's code scaled every sum by this factor (its running average
  // counted one empty match before a player's first), and the tested model is
  // the one that is published, so it is kept. It is under 1 only for players
  // with few matches (0.51 after one, 0.91 after ten, 0.96 after sixteen),
  // where it leans the rates a little further towards the prior.
  const n = rows.length;
  const factor = (1 - decay ** n) / (1 - decay ** (n + 1));
  for (const key of Object.keys(sums) as (keyof RateSums)[]) sums[key] *= factor;
  return sums;
}

/** A per-90 rate from a decayed sum over decayed minutes, with `priorMinutes` of the prior rate mixed in. */
const per90 = (sum: number, minutes: number, priorPerMinute: number, priorMinutes: number) =>
  ((sum + priorMinutes * priorPerMinute) / (minutes + priorMinutes)) * 90;

/** The rates from the sums and the priors. `assistFactor` is ASSIST_FACTOR unless a caller passes its own. */
export function ratesFromSums(sums: RateSums, priors: RatePriors, assistFactor: number = ASSIST_FACTOR): PlayerRates {
  return {
    goalShare: (sums.goalOutput + SHARE_PRIOR_WEIGHT * priors.goalShare) / (sums.teamXgOn + SHARE_PRIOR_WEIGHT),
    assistShare: (assistFactor * (sums.assistOutput + SHARE_PRIOR_WEIGHT * priors.assistShare)) / (sums.teamXgOn + SHARE_PRIOR_WEIGHT),
    bonus90: per90(sums.bonus, sums.minutes, priors.bonus, BONUS_PRIOR_MINUTES),
    yellow90: per90(sums.yellow, sums.minutes, priors.yellow, YELLOW_PRIOR_MINUTES),
    saves90: per90(sums.saves, sums.minutes, priors.saves, SAVES_PRIOR_MINUTES),
    defensive90: Math.min(1, Math.max(0, per90(sums.defensiveHits, sums.defensiveMinutes, priors.defensive, DEFENSIVE_PRIOR_MINUTES))),
  };
}

/** A player's rates from his earlier club matches (oldest first). */
export function playerRates(rows: readonly MatchRow[], position: Position, priors: RatePriors, assistFactor?: number): PlayerRates {
  return ratesFromSums(rateSums(rows, position), priors, assistFactor);
}
