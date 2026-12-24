// Estimates the simulator's numbers from recorded teams: simple averages,
// variances and one two-number curve fit. `npm run league-sim:eval` runs it on
// the tune half of evals/league-sim/recorded.json. Pure.

import { squadSimilarity } from "./engine";
import { SIM_CHIPS, similarityKept, type LeagueSimParams, type SimChipName } from "./params";

/** One team of the recorded data: no id, no name. */
export interface RecordedTeam {
  set: "tune" | "test";
  /** One of the tracked managers of /creators/teams/. */
  tracked?: boolean;
  /** Points after transfer costs, Gameweek 1 first. */
  net: number[];
  /** Chips played: [name, gameweek]. */
  chips: [string, number][];
  /** Last season's total, when the manager played it. */
  last?: number;
  /** The 15 players owned in each gameweek. */
  squads?: number[][];
}

export interface FitReport {
  params: LeagueSimParams;
  /** Weekly spread of the random-walk baseline: chips and skill left in. */
  randomWalkSpread: number;
  teams: number;
  squadTeams: number;
  gameweeks: number;
  /** Chip plays each bonus rests on. */
  chipPlays: Record<SimChipName, number>;
  /** How much of a pair's similarity was left 1, 2, 3… gameweeks on, as measured, with the fitted curve beside it. */
  keptMeasured: number[];
  keptFitted: number[];
}

const mean = (values: readonly number[]) => values.reduce((sum, v) => sum + v, 0) / values.length;
const isChip = (name: string): name is SimChipName => (SIM_CHIPS as readonly string[]).includes(name);

/** The chip a team played in a gameweek, or null. */
export function chipIn(team: Pick<RecordedTeam, "chips">, gameweek: number): SimChipName | null {
  const found = team.chips.find(([, event]) => event === gameweek)?.[0];
  return found && isChip(found) ? found : null;
}

/** A chip's bonus needs this many plays in one gameweek before that gameweek counts. */
const MIN_PLAYS = 10;
/** Squads are compared from this gameweek: the first two are before most managers settle. */
const FIRST_SQUAD_GAMEWEEK = 3;
const MAX_AHEAD = 7;

export function fitParams(teams: readonly RecordedTeam[], gameweeks: number): FitReport {
  const weeks = Array.from({ length: gameweeks }, (_, i) => i + 1);

  // Chips: users against non-users in the same gameweek, weighted by users. The Wildcard's gain comes later, so it gets none.
  const chipBonus = { wildcard: 0, freehit: 0, bboost: 0, "3xc": 0 };
  const chipPlays = { wildcard: 0, freehit: 0, bboost: 0, "3xc": 0 };
  for (const chip of SIM_CHIPS) {
    let sum = 0;
    let plays = 0;
    for (const gw of weeks) {
      const users = teams.filter((t) => chipIn(t, gw) === chip).map((t) => t.net[gw - 1]);
      const others = teams.filter((t) => chipIn(t, gw) === null).map((t) => t.net[gw - 1]);
      if (users.length < MIN_PLAYS || others.length < MIN_PLAYS) continue;
      sum += users.length * (mean(users) - mean(others));
      plays += users.length;
    }
    chipPlays[chip] = plays;
    if (chip !== "wildcard" && plays > 0) chipBonus[chip] = sum / plays;
  }

  // Skill and weekly spread: variance between managers' averages, less what luck alone would give.
  const spreadOf = (points: (team: RecordedTeam, gw: number) => number) => {
    const levels = weeks.map((gw) => mean(teams.map((t) => points(t, gw))));
    const rows = teams.map((t) => weeks.map((gw, i) => points(t, gw) - levels[i]));
    const averages = rows.map(mean);
    const grand = mean(averages);
    const between = averages.reduce((sum, a) => sum + (a - grand) ** 2, 0) / (teams.length - 1);
    const within = rows.reduce((sum, row, i) => sum + row.reduce((s, v) => s + (v - averages[i]) ** 2, 0), 0) / (teams.length * (gameweeks - 1));
    const levelMean = mean(levels);
    const levelSpread = Math.sqrt(levels.reduce((sum, l) => sum + (l - levelMean) ** 2, 0) / (gameweeks - 1));
    return { skill: Math.max(0, between - within / gameweeks), within, levelSpread };
  };
  const adjusted = spreadOf((t, gw) => t.net[gw - 1] - chipBonus[chipIn(t, gw) ?? "wildcard"]);
  const raw = spreadOf((t, gw) => t.net[gw - 1]);

  // Similarity: its average, and how much of a pair's is left some gameweeks later (a regression slope per gap).
  const withSquads = teams.filter((t) => t.squads);
  const squadAt = (t: RecordedTeam, gw: number) => (chipIn(t, gw) === "freehit" ? null : t.squads![gw - 1]);
  const similarities = weeks.map((gw) => {
    const matrix: (number | null)[][] = withSquads.map(() => []);
    withSquads.forEach((a, i) =>
      withSquads.forEach((b, j) => {
        if (j <= i) return;
        const one = squadAt(a, gw);
        const two = squadAt(b, gw);
        matrix[i][j] = one && two ? squadSimilarity(one, two) : null;
      }),
    );
    return matrix;
  });
  const all: number[] = [];
  for (const matrix of similarities) for (const row of matrix) for (const s of row) if (s != null) all.push(s);
  const similarity = all.length ? mean(all) : 0;

  const keptMeasured: number[] = [];
  const weights: number[] = [];
  for (let ahead = 1; ahead <= MAX_AHEAD; ahead++) {
    let xy = 0;
    let xx = 0;
    let pairs = 0;
    for (let gw = FIRST_SQUAD_GAMEWEEK; gw + ahead <= gameweeks; gw++) {
      const now = similarities[gw - 1];
      const later = similarities[gw + ahead - 1];
      const points: [number, number][] = [];
      now.forEach((row, i) =>
        row.forEach((s, j) => {
          const t = later[i][j];
          if (s != null && t != null) points.push([s, t]);
        }),
      );
      if (points.length < 2) continue;
      const mx = mean(points.map((p) => p[0]));
      const my = mean(points.map((p) => p[1]));
      for (const [x, y] of points) {
        xy += (x - mx) * (y - my);
        xx += (x - mx) ** 2;
      }
      pairs += points.length;
    }
    if (pairs === 0 || xx === 0) break;
    keptMeasured.push(xy / xx);
    weights.push(pairs);
  }
  // The curve floor + (1 - floor)·drift^ahead nearest the measured slopes (a grid is plenty for two numbers).
  let best = { drift: 0, driftFloor: 0, error: Infinity };
  for (let drift = 0; drift <= 0.99; drift += 0.01) {
    for (let driftFloor = 0; driftFloor <= 0.9; driftFloor += 0.01) {
      const error = keptMeasured.reduce((sum, k, i) => sum + weights[i] * (k - similarityKept({ drift, driftFloor }, i + 1)) ** 2, 0);
      if (error < best.error) best = { drift, driftFloor, error };
    }
  }
  const round = (value: number, places: number) => Math.round(value * 10 ** places) / 10 ** places;
  const params: LeagueSimParams = {
    weeklySpread: round(Math.sqrt(adjusted.within), 1),
    skillSpread: round(Math.sqrt(adjusted.skill), 1),
    similarity: round(similarity, 2),
    drift: round(best.drift, 2),
    driftFloor: round(best.driftFloor, 2),
    gameweekSpread: round(adjusted.levelSpread, 0),
    chipBonus: { wildcard: 0, freehit: round(chipBonus.freehit, 1), bboost: round(chipBonus.bboost, 1), "3xc": round(chipBonus["3xc"], 1) },
  };
  return {
    params,
    randomWalkSpread: round(Math.sqrt(raw.within + raw.skill), 1),
    teams: teams.length,
    squadTeams: withSquads.length,
    gameweeks,
    chipPlays,
    keptMeasured: keptMeasured.map((k) => round(k, 3)),
    keptFitted: keptMeasured.map((_, i) => round(similarityKept(params, i + 1), 3)),
  };
}
