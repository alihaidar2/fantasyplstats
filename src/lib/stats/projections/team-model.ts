// Team strength: an attack and a defence rating for every club and one home
// advantage, fitted to the matches played so far, giving the expected goals
// for and against in any fixture and the chance of a clean sheet.
//
// It is a Poisson model: the home side's expected goals are
// exp(base + home + attack[home] - defence[away]) and the away side's
// exp(base + attack[away] - defence[home]). The ratings minimise the Poisson
// loss on each side's output in every match (a blend of expected goals and
// goals), with older matches counting less and a ridge penalty pulling every
// rating towards average. The loss is convex, so Newton's method finds its
// one minimum in a few steps whatever the starting point.

import {
  CLEAN_SHEET_FACTOR,
  CLEAN_SHEET_MAX,
  CLEAN_SHEET_MIN,
  DEFAULT_AWAY_GOALS,
  DEFAULT_HOME_GOALS,
  TEAM_HALF_LIFE_DAYS,
  TEAM_MIN_MATCHES,
  TEAM_RIDGE,
  TEAM_XG_WEIGHT,
} from "./constants";

/** A finished match. */
export interface PlayedMatch {
  home: number;
  away: number;
  homeGoals: number;
  awayGoals: number;
  /** Each side's expected goals; null when the match has none. */
  homeXg: number | null;
  awayXg: number | null;
  /** Kickoff, milliseconds since 1970. */
  kickoff: number;
}

export interface TeamModel {
  /** False when there were too few matches to fit: every fixture then gets the default goals. */
  fitted: boolean;
  matches: number;
  base: number;
  home: number;
  attack: ReadonlyMap<number, number>;
  defence: ReadonlyMap<number, number>;
}

export interface FixtureExpectation {
  homeGoals: number;
  awayGoals: number;
  /** Chance the home side concedes none, and the away side. */
  homeCleanSheet: number;
  awayCleanSheet: number;
}

export interface TeamModelOptions {
  /** The moment the forecast is for; a match's weight halves every TEAM_HALF_LIFE_DAYS before it. */
  now: number;
  /** Ratings to pull a club towards instead of 0 (the backtest used -0.2 for promoted clubs; the site has none). */
  priors?: ReadonlyMap<number, { attack: number; defence: number }>;
  /** Which output to fit: the blend (the model's own), or goals alone. */
  target?: "blend" | "goals";
  minMatches?: number;
}

const DAY_MS = 86_400_000;

/** A side's output in a match: mostly expected goals, partly goals; goals alone without expected goals. */
export function blendedOutput(goals: number, xg: number | null): number {
  return xg === null ? goals : TEAM_XG_WEIGHT * xg + (1 - TEAM_XG_WEIGHT) * goals;
}

/** Solves A x = b for a symmetric positive-definite A (Cholesky). Returns null if A isn't. */
function solve(a: number[][], b: number[]): number[] | null {
  const n = b.length;
  const l = a.map((row) => row.slice());
  for (let j = 0; j < n; j++) {
    let diagonal = l[j][j];
    for (let k = 0; k < j; k++) diagonal -= l[j][k] * l[j][k];
    if (!(diagonal > 1e-12)) return null;
    l[j][j] = Math.sqrt(diagonal);
    for (let i = j + 1; i < n; i++) {
      let value = l[i][j];
      for (let k = 0; k < j; k++) value -= l[i][k] * l[j][k];
      l[i][j] = value / l[j][j];
    }
  }
  const y = new Array<number>(n);
  for (let i = 0; i < n; i++) {
    let value = b[i];
    for (let k = 0; k < i; k++) value -= l[i][k] * y[k];
    y[i] = value / l[i][i];
  }
  const x = new Array<number>(n);
  for (let i = n - 1; i >= 0; i--) {
    let value = y[i];
    for (let k = i + 1; k < n; k++) value -= l[k][i] * x[k];
    x[i] = value / l[i][i];
  }
  return x;
}

const unfitted = (matches: number): TeamModel => ({ fitted: false, matches, base: 0, home: 0, attack: new Map(), defence: new Map() });

/** Fits the ratings to `matches` (any order). */
export function fitTeamModel(matches: readonly PlayedMatch[], options: TeamModelOptions): TeamModel {
  const { now, priors, target = "blend", minMatches = TEAM_MIN_MATCHES } = options;
  const past = matches.filter((m) => m.kickoff < now);
  if (past.length < minMatches) return unfitted(past.length);

  const teams = [...new Set(past.flatMap((m) => [m.home, m.away]))].sort((a, b) => a - b);
  const index = new Map(teams.map((team, i) => [team, i]));
  const T = teams.length;
  const n = 2 + 2 * T;
  const rows = past.map((m) => ({
    i: index.get(m.home)!,
    j: index.get(m.away)!,
    w: 0.5 ** ((now - m.kickoff) / DAY_MS / TEAM_HALF_LIFE_DAYS),
    yh: target === "goals" ? m.homeGoals : blendedOutput(m.homeGoals, m.homeXg),
    ya: target === "goals" ? m.awayGoals : blendedOutput(m.awayGoals, m.awayXg),
  }));
  const priorOf = new Array<number>(n).fill(0);
  for (const [team, p] of priors ?? []) {
    const k = index.get(team);
    if (k === undefined) continue;
    priorOf[2 + k] = p.attack;
    priorOf[2 + T + k] = p.defence;
  }

  // x = [base, home, attack..., defence...]
  const loss = (x: readonly number[]) => {
    let f = 0;
    for (const r of rows) {
      const lh = x[0] + x[1] + x[2 + r.i] - x[2 + T + r.j];
      const la = x[0] + x[2 + r.j] - x[2 + T + r.i];
      f += r.w * (Math.exp(lh) - r.yh * lh + Math.exp(la) - r.ya * la);
    }
    for (let k = 2; k < n; k++) f += TEAM_RIDGE * (x[k] - priorOf[k]) ** 2;
    return f;
  };

  const totalWeight = rows.reduce((sum, r) => sum + 2 * r.w, 0);
  const totalOutput = rows.reduce((sum, r) => sum + r.w * (r.yh + r.ya), 0);
  let x = new Array<number>(n).fill(0);
  x[0] = Math.log(Math.max(totalOutput / totalWeight, 1e-6));
  let current = loss(x);
  for (let step = 0; step < 100; step++) {
    const gradient = new Array<number>(n).fill(0);
    const hessian = Array.from({ length: n }, () => new Array<number>(n).fill(0));
    for (const r of rows) {
      const hi = [0, 1, 2 + r.i, 2 + T + r.j];
      const ai = [0, 2 + r.j, 2 + T + r.i];
      const sign = (k: number, last: number) => (k === last ? -1 : 1);
      const mh = r.w * Math.exp(x[0] + x[1] + x[2 + r.i] - x[2 + T + r.j]);
      const ma = r.w * Math.exp(x[0] + x[2 + r.j] - x[2 + T + r.i]);
      const rh = mh - r.w * r.yh;
      const ra = ma - r.w * r.ya;
      for (let p = 0; p < 4; p++) {
        gradient[hi[p]] += sign(p, 3) * rh;
        for (let q = 0; q < 4; q++) hessian[hi[p]][hi[q]] += sign(p, 3) * sign(q, 3) * mh;
      }
      for (let p = 0; p < 3; p++) {
        gradient[ai[p]] += sign(p, 2) * ra;
        for (let q = 0; q < 3; q++) hessian[ai[p]][ai[q]] += sign(p, 2) * sign(q, 2) * ma;
      }
    }
    for (let k = 2; k < n; k++) {
      gradient[k] += 2 * TEAM_RIDGE * (x[k] - priorOf[k]);
      hessian[k][k] += 2 * TEAM_RIDGE;
    }
    if (Math.max(...gradient.map(Math.abs)) < 1e-10) break;
    const direction = solve(hessian, gradient);
    if (!direction) break;
    // Newton's step, halved until the loss falls (it nearly always does at once).
    let scale = 1;
    let next = x;
    let value = current;
    for (let tries = 0; tries < 30; tries++) {
      next = x.map((v, k) => v - scale * direction[k]);
      value = loss(next);
      if (value <= current) break;
      scale /= 2;
    }
    if (!(value <= current)) break;
    const moved = Math.max(...next.map((v, k) => Math.abs(v - x[k])));
    x = next;
    current = value;
    if (moved < 1e-12) break;
  }

  return {
    fitted: true,
    matches: past.length,
    base: x[0],
    home: x[1],
    attack: new Map(teams.map((team, k) => [team, x[2 + k]])),
    defence: new Map(teams.map((team, k) => [team, x[2 + T + k]])),
  };
}

/** The chance of conceding none when `goalsAgainst` are expected. */
export function cleanSheetChance(goalsAgainst: number, factor: number = CLEAN_SHEET_FACTOR): number {
  return Math.min(CLEAN_SHEET_MAX, Math.max(CLEAN_SHEET_MIN, factor * Math.exp(-goalsAgainst)));
}

/** Expected goals and clean-sheet chances for `home` against `away`. A club the model hasn't seen is rated average. */
export function fixtureExpectation(model: TeamModel, home: number, away: number): FixtureExpectation {
  let homeGoals = DEFAULT_HOME_GOALS;
  let awayGoals = DEFAULT_AWAY_GOALS;
  if (model.fitted) {
    const attack = (team: number) => model.attack.get(team) ?? 0;
    const defence = (team: number) => model.defence.get(team) ?? 0;
    homeGoals = Math.exp(model.base + model.home + attack(home) - defence(away));
    awayGoals = Math.exp(model.base + attack(away) - defence(home));
  }
  return { homeGoals, awayGoals, homeCleanSheet: cleanSheetChance(awayGoals), awayCleanSheet: cleanSheetChance(homeGoals) };
}
