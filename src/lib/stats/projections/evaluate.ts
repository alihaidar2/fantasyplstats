// The walk-forward test: for each past gameweek, project it from only what
// was known before its deadline, then score the projection against what
// happened, beside two things a manager could do without a model: pick on
// form, and copy the most-owned players.
//
// The same scoring serves the published record (grade.ts), where the
// projections come from the deadline archive instead.

import { bestXi, type XiCandidate } from "./best-xi";
import { HORIZON } from "./constants";
import { project, type ProjectionOptions } from "./engine";
import { asOfInput, type Outcome, type ProjectionSnapshot } from "./from-snapshot";
import { bootstrap, brier, mean, spearman, topFifteenHits, type Interval } from "./metrics";

/** One player in one gameweek: what happened, and what each forecast said beforehand. */
export interface ScoredPlayer {
  id: number;
  position: Outcome["position"];
  team: number;
  price: number;
  ownership: number;
  points: number;
  /**
   * Whether he counts as "relevant": owned by at least 1% of managers, or
   * started one of his club's last three matches. The headline figures are
   * over these players, as in the backtest; the hundreds of squad players who
   * never play would flatter any forecast.
   */
  relevant: boolean;
  /** Each forecast's expected points, by name; null when that forecast has none for him. */
  forecasts: Record<string, number | null>;
}

/** One forecast's result in one gameweek. */
export interface ForecastScore {
  /** Relevant players scored. */
  players: number;
  /** Sum of absolute errors and of squared errors over them (kept as sums so gameweeks pool correctly). */
  absoluteError: number;
  squaredError: number;
  /** Rank correlation with points over them. */
  spearman: number;
  /** Of its 15 highest-rated players (all players), how many were among the gameweek's top 30 scorers. */
  topFifteen: number;
  /** Points scored by the best XI it would have picked; null when no valid XI exists. */
  xiPoints: number | null;
}

export interface GameweekScore {
  gameweek: number;
  /** Players with a match, and those who count as relevant. */
  players: number;
  relevant: number;
  forecasts: Record<string, ForecastScore>;
  /** Points of the most-owned valid XI. */
  templateXi: number | null;
}

const xiPoints = (players: readonly ScoredPlayer[], score: (p: ScoredPlayer) => number): number | null => {
  const candidates: XiCandidate[] = players.map((p) => ({ id: p.id, position: p.position, team: p.team, price: p.price, score: score(p) }));
  const xi = bestXi(candidates);
  if (!xi) return null;
  const points = new Map(players.map((p) => [p.id, p.points]));
  return xi.reduce((sum, pick) => sum + (points.get(pick.id) ?? 0), 0);
};

/** Scores each named forecast over one gameweek's players. A missing forecast counts as 0 points expected. */
export function scoreGameweek(gameweek: number, players: readonly ScoredPlayer[], names: readonly string[]): GameweekScore {
  const relevant = players.filter((p) => p.relevant);
  const forecasts: Record<string, ForecastScore> = {};
  for (const name of names) {
    const value = (p: ScoredPlayer) => p.forecasts[name] ?? 0;
    forecasts[name] = {
      players: relevant.length,
      absoluteError: relevant.reduce((sum, p) => sum + Math.abs(value(p) - p.points), 0),
      squaredError: relevant.reduce((sum, p) => sum + (value(p) - p.points) ** 2, 0),
      spearman: spearman(relevant.map(value), relevant.map((p) => p.points)),
      topFifteen: topFifteenHits(players.map(value), players.map((p) => p.points)),
      xiPoints: xiPoints(players, value),
    };
  }
  return { gameweek, players: players.length, relevant: relevant.length, forecasts, templateXi: xiPoints(players, (p) => p.ownership) };
}

/** A forecast's figures over several gameweeks, each with a 95% interval from resampling gameweeks. */
export interface ForecastSummary {
  /** Mean absolute error, in points, over relevant players. */
  mae: Interval;
  /** Root mean squared error: the typical miss, weighting big misses more. */
  rmse: Interval;
  /** Rank correlation, averaged over gameweeks. */
  spearman: Interval;
  topFifteen: Interval;
  xiPoints: Interval;
}

export interface Comparison {
  spearman: Interval;
  mae: Interval;
  xiPoints: Interval;
}

const pooledMae = (name: string) => (weeks: readonly GameweekScore[]) =>
  weeks.reduce((sum, w) => sum + w.forecasts[name].absoluteError, 0) / Math.max(1, weeks.reduce((sum, w) => sum + w.forecasts[name].players, 0));
const pooledRmse = (name: string) => (weeks: readonly GameweekScore[]) =>
  Math.sqrt(weeks.reduce((sum, w) => sum + w.forecasts[name].squaredError, 0) / Math.max(1, weeks.reduce((sum, w) => sum + w.forecasts[name].players, 0)));
const meanOf = (pick: (w: GameweekScore) => number | null) => (weeks: readonly GameweekScore[]) =>
  mean(weeks.map(pick).filter((v): v is number => v !== null));

export function summariseForecast(weeks: readonly GameweekScore[], name: string): ForecastSummary {
  return {
    mae: bootstrap(weeks, pooledMae(name)),
    rmse: bootstrap(weeks, pooledRmse(name)),
    spearman: bootstrap(weeks, meanOf((w) => w.forecasts[name].spearman)),
    topFifteen: bootstrap(weeks, meanOf((w) => w.forecasts[name].topFifteen)),
    xiPoints: bootstrap(weeks, meanOf((w) => w.forecasts[name].xiPoints)),
  };
}

/** `name` minus `other`, gameweek by gameweek, so the interval reflects that both faced the same weeks. */
export function compareForecasts(weeks: readonly GameweekScore[], name: string, other: string): Comparison {
  return {
    spearman: bootstrap(weeks, (s) => meanOf((w) => w.forecasts[name].spearman)(s) - meanOf((w) => w.forecasts[other].spearman)(s)),
    mae: bootstrap(weeks, (s) => pooledMae(name)(s) - pooledMae(other)(s)),
    xiPoints: bootstrap(weeks, (s) => meanOf((w) => w.forecasts[name].xiPoints)(s) - meanOf((w) => w.forecasts[other].xiPoints)(s)),
  };
}

/** A forecast's best XI against the most-owned XI. */
export function compareWithTemplate(weeks: readonly GameweekScore[], name: string): Interval {
  return bootstrap(weeks, (s) => meanOf((w) => w.forecasts[name].xiPoints)(s) - meanOf((w) => w.templateXi)(s));
}

// ─── The walk-forward run ───────────────────────────────────────────────────

export const MODEL = "model";
export const FORM = "form";

export interface StartCalibration {
  /** Player-matches scored. */
  rows: number;
  /** The model's start chance against whether he started. */
  model: number;
  /** "Share of his last three started" as a start chance: what a manager can read off a results page. */
  lastThree: number;
  /** Saying the overall start rate for everyone. */
  baseRate: number;
}

export interface WalkForward {
  gameweeks: GameweekScore[];
  model: ForecastSummary;
  form: ForecastSummary;
  templateXi: Interval;
  modelVsForm: Comparison;
  modelVsTemplateXi: Interval;
  formVsTemplateXi: Interval;
  /** Rank correlation of the model's projections 1, 2 and 3 gameweeks ahead, over relevant players. */
  horizons: Interval[];
  starts: StartCalibration;
}

const isRelevant = (o: Outcome) => o.ownership >= 1 || o.startedRecently;

/**
 * Runs the model over `gameweeks` of the snapshot's season, each projected
 * from only what was known before its deadline (asOfInput), and scores it
 * beside form and the template. Gameweeks with no data are skipped.
 */
export function walkForward(snapshot: ProjectionSnapshot, gameweeks: readonly number[], options: ProjectionOptions = {}): WalkForward {
  const scores: GameweekScore[] = [];
  const horizonRho: number[][] = Array.from({ length: HORIZON }, () => []);
  const startChances: number[] = [];
  const startShares: number[] = [];
  const started: number[] = [];
  const outcomesOf = new Map<number, Map<number, Outcome>>();
  const outcomes = (gw: number) => {
    if (!outcomesOf.has(gw)) outcomesOf.set(gw, new Map((asOfInput(snapshot, gw)?.outcomes ?? []).map((o) => [o.id, o])));
    return outcomesOf.get(gw)!;
  };

  for (const gameweek of gameweeks) {
    const asOf = asOfInput(snapshot, gameweek);
    if (!asOf) continue;
    const projections = project(asOf.input, options);
    const byId = new Map(projections.players.map((p) => [p.id, p]));
    const rows = new Map(asOf.input.players.map((p) => [p.id, p.rows]));
    const players: ScoredPlayer[] = asOf.outcomes.map((o) => ({
      id: o.id,
      position: o.position,
      team: o.team,
      price: o.price,
      ownership: o.ownership,
      points: o.points,
      relevant: isRelevant(o),
      forecasts: { [MODEL]: byId.get(o.id)?.next.points ?? null, [FORM]: o.form * o.fixtures },
    }));
    scores.push(scoreGameweek(gameweek, players, [MODEL, FORM]));

    for (const o of asOf.outcomes) {
      const projection = byId.get(o.id);
      if (!projection || projection.next.startChance === null) continue;
      const lastThree = (rows.get(o.id) ?? []).slice(-3);
      startChances.push(projection.next.startChance);
      startShares.push(lastThree.length ? lastThree.filter((r) => r.started).length / lastThree.length : 0);
      started.push(o.starts / o.fixtures);
    }

    // The same projection, read 1, 2 and 3 gameweeks ahead, against those gameweeks' points.
    const relevantNow = new Set(asOf.outcomes.filter(isRelevant).map((o) => o.id));
    projections.gameweeks.forEach((gw, ahead) => {
      const later = outcomes(gw);
      const expected: number[] = [];
      const actual: number[] = [];
      for (const projection of projections.players) {
        const outcome = later.get(projection.id);
        if (!outcome || !relevantNow.has(projection.id) || !projection.gameweeks[ahead].fixtures) continue;
        expected.push(projection.gameweeks[ahead].points);
        actual.push(outcome.points);
      }
      if (expected.length > 1) horizonRho[ahead].push(spearman(expected, actual));
    });
  }

  const baseRate = mean(started);
  return {
    gameweeks: scores,
    model: summariseForecast(scores, MODEL),
    form: summariseForecast(scores, FORM),
    templateXi: bootstrap(scores, meanOf((w) => w.templateXi)),
    modelVsForm: compareForecasts(scores, MODEL, FORM),
    modelVsTemplateXi: compareWithTemplate(scores, MODEL),
    formVsTemplateXi: compareWithTemplate(scores, FORM),
    horizons: horizonRho.map((values) => bootstrap(values, mean)),
    starts: {
      rows: started.length,
      model: brier(startChances, started),
      lastThree: brier(startShares, started),
      baseRate: brier(
        started.map(() => baseRate),
        started,
      ),
    },
  };
}
