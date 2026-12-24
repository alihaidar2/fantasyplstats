// The league simulator: many made-up rests-of-season for a mini-league, from
// plain data (points so far, squads, chips). Pure and framework-free.
//
// Every part of a manager's remaining points is a normal draw and the parts
// add up, so a whole rest-of-season is one draw per player owned in the
// league plus a few per manager, not one per gameweek. docs/league-simulator.md
// explains each part and how the model tested.

import { LEAGUE_SIM_PARAMS, similarityKept, skillKept, type LeagueSimParams, type SimChipName } from "./params";
import { normal, uniform } from "./random";

export interface SimChip {
  name: SimChipName;
  /** The last gameweek it can be played in. */
  by: number;
}

export interface SimTeam {
  id: number;
  /** Points so far, after transfer costs. */
  total: number;
  /** Gameweeks the team has played (fewer than the season's for a late starter). */
  played: number;
  /** The 15 players owned at the last deadline; null when unknown (or a Free Hit's one-week squad). */
  squad: readonly number[] | null;
  /** Chips played so far and chips still to play; null when unknown, and then chips are left out for this team. */
  chipsPlayed: readonly SimChipName[] | null;
  chipsLeft: readonly SimChip[] | null;
}

export interface SimInput {
  teams: readonly SimTeam[];
  /** The last gameweek counted in the teams' points. */
  gameweek: number;
  /** The gameweek the forecast is for: the season's last, or an earlier one in a test. */
  lastGameweek: number;
  /** Made-up seasons; more is steadier and slower. */
  runs?: number;
  seed?: number;
}

export interface SimTeamResult {
  id: number;
  /** Chance of finishing top of the teams given, 0 to 1. */
  win: number;
  /** Chance of each finishing place among the teams given, first place first. */
  places: number[];
  /** Chance of finishing above each team, in the input's order (0 against itself). */
  above: number[];
  /** Final points: the middle of the made-up seasons, and the range that holds `RANGE_SHARE` of them. */
  median: number;
  low: number;
  high: number;
}

export interface SimResult {
  /** Gameweeks simulated. */
  remaining: number;
  runs: number;
  teams: SimTeamResult[];
}

export const DEFAULT_RUNS = 10_000;
/** The share of made-up seasons inside `low` to `high`. */
export const RANGE_SHARE = 0.8;
const SQUAD_SIZE = 15;

/** The share of 15 players two squads have in common. */
export function squadSimilarity(a: readonly number[], b: readonly number[]): number {
  const mine = new Set(a);
  let shared = 0;
  for (const id of new Set(b)) if (mine.has(id)) shared += 1;
  return shared / SQUAD_SIZE;
}

/** Today's similarity kept over `remaining` gameweeks, added up: between 0 and `remaining`. */
export function keptWeeks(params: Pick<LeagueSimParams, "drift" | "driftFloor">, remaining: number): number {
  let sum = 0;
  for (let ahead = 1; ahead <= remaining; ahead++) sum += similarityKept(params, ahead);
  return sum;
}

const quantile = (sorted: Float64Array, q: number) => {
  const at = q * (sorted.length - 1);
  const lower = Math.floor(at);
  const upper = Math.min(sorted.length - 1, lower + 1);
  return sorted[lower] + (sorted[upper] - sorted[lower]) * (at - lower);
};

export function simulateLeague(input: SimInput, params: LeagueSimParams = LEAGUE_SIM_PARAMS): SimResult {
  const { teams } = input;
  const n = teams.length;
  const runs = Math.max(1, Math.floor(input.runs ?? DEFAULT_RUNS));
  const remaining = Math.max(0, input.lastGameweek - input.gameweek);
  const draw = uniform(input.seed ?? 1);
  const gauss = normal(draw);

  // Two managers of no similarity at all: their weekly variance each.
  const fullVariance = params.weeklySpread ** 2 / (1 - params.similarity);
  const kept = keptWeeks(params, remaining);

  // Players: one column each. A team's shared part is the sum of its players' draws.
  const column = new Map<number, number>();
  const squads = teams.map((team) => {
    if (!team.squad) return null;
    const columns = [...new Set(team.squad)].map((id) => {
      if (!column.has(id)) column.set(id, column.size);
      return column.get(id)!;
    });
    return Int32Array.from(columns);
  });
  const known = squads.filter((s) => s !== null).length;
  const playerSpread = Math.sqrt((fullVariance * kept) / SQUAD_SIZE);
  // What a team's own luck adds once the shared part is counted.
  const ownSpread = Math.sqrt(fullVariance * (1 - params.similarity) * (remaining - kept));
  // A team with no squad is treated as the average of the league's known squads, plus luck of its own
  // that brings its spread up to everyone else's.
  let averageVariance = 0;
  if (known > 0) {
    const counts = new Float64Array(column.size);
    for (const squad of squads) if (squad) for (const c of squad) counts[c] += 1;
    for (const count of counts) averageVariance += (count / known) ** 2 * playerSpread ** 2;
  }
  const squadVariance = playerSpread ** 2 * SQUAD_SIZE;
  const unknownSpread = Math.sqrt(Math.max(0, squadVariance - averageVariance) + ownSpread ** 2);
  const blindSpread = Math.sqrt(params.weeklySpread ** 2 * remaining);

  // Skill: the manager's average so far, chips taken out, against the league's.
  const bonusPlayed = (team: SimTeam) => (team.chipsPlayed ?? []).reduce((sum, chip) => sum + params.chipBonus[chip], 0);
  const averages = teams.map((team) => (team.played > 0 ? (team.total - bonusPlayed(team)) / team.played : NaN));
  const counted = averages.filter((a) => !Number.isNaN(a));
  const level = counted.length ? counted.reduce((sum, a) => sum + a, 0) / counted.length : 0;
  const skillMean = new Float64Array(n);
  const skillSpread = new Float64Array(n);
  teams.forEach((team, i) => {
    const share = Number.isNaN(averages[i]) ? 0 : skillKept(params, team.played);
    skillMean[i] = share * ((Number.isNaN(averages[i]) ? level : averages[i]) - level);
    skillSpread[i] = params.skillSpread * Math.sqrt(1 - share);
  });

  // Chips: [team, bonus, chance it is played by the last gameweek simulated].
  const chips: [number, number, number][] = [];
  teams.forEach((team, i) => {
    for (const chip of team.chipsLeft ?? []) {
      const bonus = params.chipBonus[chip.name];
      const window = chip.by - input.gameweek;
      if (!bonus || window <= 0 || remaining <= 0) continue;
      chips.push([i, bonus, Math.min(1, remaining / window)]);
    }
  });

  // The gameweek everyone shares: its future level, and how well the past pins it down. Part of it is
  // already in the shared players, so only the rest is added.
  const weeksSeen = Math.max(1, ...teams.map((t) => t.played));
  const commonWeekly = Math.max(0, params.gameweekSpread ** 2 - fullVariance * params.similarity);
  const commonSpread = Math.sqrt(commonWeekly * (remaining + remaining ** 2 / weeksSeen));

  const totals = Array.from({ length: n }, () => new Float64Array(runs));
  const wins = new Float64Array(n);
  const places = Array.from({ length: n }, () => new Float64Array(n));
  const above = Array.from({ length: n }, () => new Float64Array(n));
  const players = new Float64Array(column.size);
  const relative = new Float64Array(n);
  const order = Array.from({ length: n }, (_, i) => i);

  for (let run = 0; run < runs; run++) {
    let average = 0;
    if (known > 0) {
      for (let p = 0; p < players.length; p++) players[p] = gauss() * playerSpread;
      for (const squad of squads) if (squad) for (const c of squad) average += players[c];
      average /= known;
    }
    for (let i = 0; i < n; i++) {
      const squad = squads[i];
      let points = teams[i].total + remaining * (level + skillMean[i] + gauss() * skillSpread[i]);
      if (squad) {
        for (const c of squad) points += players[c];
        points += gauss() * ownSpread;
      } else if (known > 0) points += average + gauss() * unknownSpread;
      else points += gauss() * blindSpread;
      relative[i] = points;
    }
    for (const [i, bonus, chance] of chips) if (chance >= 1 || draw() < chance) relative[i] += bonus;

    // Insertion sort: quicker than a callback sort for twenty teams, and `order` starts nearly sorted.
    for (let a = 1; a < n; a++) {
      const team = order[a];
      const points = relative[team];
      let b = a - 1;
      while (b >= 0 && relative[order[b]] < points) {
        order[b + 1] = order[b];
        b -= 1;
      }
      order[b + 1] = team;
    }
    wins[order[0]] += 1;
    for (let place = 0; place < n; place++) {
      const team = order[place];
      places[team][place] += 1;
      for (let below = place + 1; below < n; below++) above[team][order[below]] += 1;
    }
    const common = gauss() * commonSpread;
    for (let i = 0; i < n; i++) totals[i][run] = relative[i] + common;
  }

  const tail = (1 - RANGE_SHARE) / 2;
  return {
    remaining,
    runs,
    teams: teams.map((team, i) => {
      const sorted = totals[i].sort();
      return {
        id: team.id,
        win: wins[i] / runs,
        places: Array.from(places[i], (count) => count / runs),
        above: Array.from(above[i], (count) => count / runs),
        median: quantile(sorted, 0.5),
        low: quantile(sorted, tail),
        high: quantile(sorted, 1 - tail),
      };
    }),
  };
}
