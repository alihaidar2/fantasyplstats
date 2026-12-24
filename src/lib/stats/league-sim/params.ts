// The league simulator's numbers. Each is estimated from recorded teams by
// fit.ts (`npm run league-sim:eval` prints them); docs/league-simulator.md
// says what each one means and how the model tested.

export const SIM_CHIPS = ["wildcard", "freehit", "bboost", "3xc"] as const;
export type SimChipName = (typeof SIM_CHIPS)[number];

export interface LeagueSimParams {
  /** Points: how far one manager's gameweek lands from the gameweek's average, for managers of average similarity (standard deviation). */
  weeklySpread: number;
  /** Points per gameweek: the spread of true skill between managers (standard deviation). */
  skillSpread: number;
  /** The share of 15 players two squads have in common on average, 0 to 1. */
  similarity: number;
  /** How much of today's similarity is left a gameweek later, beyond the floor. */
  drift: number;
  /** The share of today's similarity that never fades. */
  driftFloor: number;
  /** Points: the spread of the gameweek average from one gameweek to the next. Only the points range uses it. */
  gameweekSpread: number;
  /** Average points a chip adds in the gameweek it is played. */
  chipBonus: Readonly<Record<SimChipName, number>>;
}

/** The version of the numbers below; bump it when any of them changes. */
export const LEAGUE_SIM_MODEL = "league-1";

/** Fitted on the tune half of evals/league-sim/recorded.json, Gameweeks 1 to 10 of 2026/27. */
export const LEAGUE_SIM_PARAMS: LeagueSimParams = {
  weeklySpread: 9.8,
  skillSpread: 2.2,
  similarity: 0.47,
  drift: 0.74,
  driftFloor: 0.1,
  gameweekSpread: 18,
  chipBonus: { wildcard: 0, freehit: 5.3, bboost: 17.2, "3xc": 7.9 },
};

/** How much of today's similarity is expected `ahead` gameweeks on. */
export function similarityKept(params: Pick<LeagueSimParams, "drift" | "driftFloor">, ahead: number): number {
  return params.driftFloor + (1 - params.driftFloor) * params.drift ** ahead;
}

/** The share of the gap between a manager's average and the league's that is kept as skill after `played` gameweeks. */
export function skillKept(params: Pick<LeagueSimParams, "weeklySpread" | "skillSpread">, played: number): number {
  const skill = played * params.skillSpread ** 2;
  return skill > 0 ? skill / (skill + params.weeklySpread ** 2) : 0;
}
