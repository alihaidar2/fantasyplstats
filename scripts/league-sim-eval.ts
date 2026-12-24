// The league simulator's test, as docs/league-simulator.md set it before any
// result: fit on the tune half (Gameweeks 1 to 10), then forecast test teams'
// leagues from several gameweeks and score the forecasts against what
// happened and against two baselines. The sums behind `npm run league-sim:eval`.

import {
  chipIn,
  fitParams,
  shuffle,
  SIM_CHIPS,
  simulateLeague,
  uniform,
  type FitReport,
  type LeagueSimParams,
  type RecordedTeam,
  type SimTeam,
} from "../src/lib/stats/league-sim";

export interface Recorded {
  season: string;
  gameweeks: number;
  teams: RecordedTeam[];
}

export const TUNE_GAMEWEEKS = 10;
export const STARTS = [6, 8, 10, 12] as const;
export const STRICT_STARTS: readonly number[] = [10, 12];
export const LONG_START = 4;
/** The first set of chips must be played by this gameweek (CHIP_SETS in src/lib/creators/chips.ts). */
const FIRST_SET_ENDS = 19;
const CLIP = 0.001;
const BINS = 10;

export type LeagueSet = "squads" | "histories";
export type Target = "win" | "above";
export type Forecaster = "model" | "walk" | "leader";
const KINDS = ["random 5", "random 10", "random 20", "similar 10"] as const;
type Kind = (typeof KINDS)[number];

export interface EvalOptions {
  runs: number;
  repeats: number;
  resamples: number;
  seed: number;
  /** Parts of the model to switch off, to see what each adds. Not part of the test. */
  without?: readonly ("skill" | "chips" | "squads")[];
}

export const DEFAULT_OPTIONS: EvalOptions = { runs: 1500, repeats: 30, resamples: 1000, seed: 20261224 };

/** What the site would know about a team after `start`. */
export function teamAt(team: RecordedTeam, id: number, start: number, withSquad: boolean): SimTeam {
  const played = SIM_CHIPS.filter((chip) => team.chips.some(([name, event]) => name === chip && event <= start));
  return {
    id,
    total: team.net.slice(0, start).reduce((sum, p) => sum + p, 0),
    played: start,
    squad: withSquad && team.squads && chipIn(team, start) !== "freehit" ? team.squads[start - 1] : null,
    chipsPlayed: played,
    chipsLeft: SIM_CHIPS.filter((chip) => !played.includes(chip)).map((name) => ({ name, by: FIRST_SET_ENDS })),
  };
}

/** Forecasts and outcomes of one kind, one row each. */
class Rows {
  model: number[] = [];
  walk: number[] = [];
  leader: number[] = [];
  outcome: number[] = [];
  /** The team, and the other team of a pair (-1 for a win forecast). */
  a: number[] = [];
  b: number[] = [];
  start: number[] = [];
  kind: number[] = [];
  get length() {
    return this.outcome.length;
  }
}

interface RangeRows {
  covered: number[];
  width: number[];
  start: number[];
}

const clip = (p: number) => Math.min(1 - CLIP, Math.max(CLIP, p));
const logLoss = (p: number, y: number) => -Math.log(y ? clip(p) : 1 - clip(p));
const brier = (p: number, y: number) => (p - y) ** 2;

export interface Calibration {
  /** Per bin of stated chance: how many forecasts, their average stated chance and how often it happened. */
  bins: { count: number; stated: number; observed: number }[];
  /** The average gap between stated and observed, weighted by bin size. */
  gap: number;
  /** Observed on stated in log-odds: 1 is perfect, under 1 overconfident. */
  slope: number;
}

export function calibration(stated: readonly number[], outcome: readonly number[]): Calibration {
  const bins = Array.from({ length: BINS }, () => ({ count: 0, stated: 0, observed: 0 }));
  stated.forEach((p, i) => {
    const bin = bins[Math.min(BINS - 1, Math.floor(p * BINS))];
    bin.count += 1;
    bin.stated += p;
    bin.observed += outcome[i];
  });
  let gap = 0;
  for (const bin of bins) {
    if (!bin.count) continue;
    bin.stated /= bin.count;
    bin.observed /= bin.count;
    gap += (bin.count / stated.length) * Math.abs(bin.stated - bin.observed);
  }
  // Logistic regression of the outcome on the stated log-odds, by Newton's method.
  const x = stated.map((p) => Math.log(clip(p) / (1 - clip(p))));
  let intercept = 0;
  let slope = 1;
  for (let step = 0; step < 25; step++) {
    let g0 = 0;
    let g1 = 0;
    let h00 = 0;
    let h01 = 0;
    let h11 = 0;
    for (let i = 0; i < x.length; i++) {
      const p = 1 / (1 + Math.exp(-(intercept + slope * x[i])));
      const w = p * (1 - p);
      g0 += outcome[i] - p;
      g1 += (outcome[i] - p) * x[i];
      h00 += w;
      h01 += w * x[i];
      h11 += w * x[i] * x[i];
    }
    const det = h00 * h11 - h01 * h01;
    if (!(det > 0)) break;
    intercept += (h11 * g0 - h01 * g1) / det;
    slope += (h00 * g1 - h01 * g0) / det;
  }
  return { bins, gap, slope };
}

export interface Score {
  brier: number;
  log: number;
}
export type Interval = [low: number, high: number];

export interface TargetResult {
  forecasts: number;
  model: Score;
  walk: Score;
  leader: Score;
  /** The model's score minus the random walk's (negative is better), with 95% intervals from resampling teams. */
  gain: { brier: number; log: number; brierInterval: Interval; logInterval: Interval };
  calibration: Calibration;
  walkCalibration: Calibration;
}

export interface RangeResult {
  forecasts: number;
  coverage: number;
  /** Average width of the range, in points. */
  width: number;
  byStart: Record<number, number>;
}

export interface EvalReport {
  options: EvalOptions;
  fit: FitReport;
  teams: Record<LeagueSet, number>;
  results: Record<LeagueSet, Record<Target, TargetResult>>;
  /** Both sets together, above only: the ship rule's "reliably better". */
  pooledAbove: TargetResult["gain"];
  strict: Record<LeagueSet, Record<Target, { model: Score; walk: Score; forecasts: number }>>;
  byStart: Record<LeagueSet, Record<Target, Record<number, { model: Score; walk: Score; leader: Score; forecasts: number }>>>;
  byKind: Record<LeagueSet, Record<Target, Record<string, { model: Score; walk: Score; leader: Score; forecasts: number }>>>;
  range: Record<LeagueSet, RangeResult>;
  long: Record<LeagueSet, Record<Target, { model: Score; walk: Score; leader: Score; forecasts: number; gap: number; slope: number }>> & {
    range: Record<LeagueSet, number>;
  };
  seasonSpread: { implied: number; lastSeason: number; lastSeasonTeams: number };
  rule: { name: string; pass: boolean; detail: string }[];
  ship: { chances: boolean; range: boolean };
}

const score = (rows: Rows, who: Forecaster, keep?: (i: number) => boolean): Score => {
  let b = 0;
  let l = 0;
  let count = 0;
  const p = rows[who];
  for (let i = 0; i < rows.length; i++) {
    if (keep && !keep(i)) continue;
    b += brier(p[i], rows.outcome[i]);
    l += logLoss(p[i], rows.outcome[i]);
    count += 1;
  }
  return { brier: b / count, log: l / count };
};

const count = (rows: Rows, keep: (i: number) => boolean) => {
  let total = 0;
  for (let i = 0; i < rows.length; i++) if (keep(i)) total += 1;
  return total;
};

/**
 * 95% intervals of the model's score minus the random walk's, resampling
 * teams: a row counts as often as its teams were drawn. Rows about the same
 * team or pair are added up first, so a resample is one pass over the pairs.
 */
function gainOf(sets: readonly Rows[], teamCount: number, resamples: number, random: () => number): TargetResult["gain"] {
  const groups = new Map<number, [b: number, l: number, n: number]>();
  for (const rows of sets) {
    for (let i = 0; i < rows.length; i++) {
      const key = rows.a[i] * (teamCount + 1) + rows.b[i] + 1;
      let group = groups.get(key);
      if (!group) groups.set(key, (group = [0, 0, 0]));
      group[0] += brier(rows.model[i], rows.outcome[i]) - brier(rows.walk[i], rows.outcome[i]);
      group[1] += logLoss(rows.model[i], rows.outcome[i]) - logLoss(rows.walk[i], rows.outcome[i]);
      group[2] += 1;
    }
  }
  const size = groups.size;
  const a = new Int32Array(size);
  const b = new Int32Array(size);
  const db = new Float64Array(size);
  const dl = new Float64Array(size);
  const dn = new Float64Array(size);
  let at = 0;
  for (const [key, [sumB, sumL, n]] of groups) {
    a[at] = Math.floor(key / (teamCount + 1));
    b[at] = (key % (teamCount + 1)) - 1;
    db[at] = sumB;
    dl[at] = sumL;
    dn[at] = n;
    at += 1;
  }
  const total = (weights: Float64Array | null) => {
    let sumB = 0;
    let sumL = 0;
    let w = 0;
    for (let i = 0; i < size; i++) {
      const weight = weights ? weights[a[i]] * (b[i] < 0 ? 1 : weights[b[i]]) : 1;
      if (!weight) continue;
      sumB += weight * db[i];
      sumL += weight * dl[i];
      w += weight * dn[i];
    }
    return [sumB / w, sumL / w];
  };
  const [pointB, pointL] = total(null);
  const bs: number[] = [];
  const ls: number[] = [];
  const weights = new Float64Array(teamCount);
  for (let r = 0; r < resamples; r++) {
    weights.fill(0);
    for (let k = 0; k < teamCount; k++) weights[Math.floor(random() * teamCount)] += 1;
    const [rb, rl] = total(weights);
    bs.push(rb);
    ls.push(rl);
  }
  const interval = (values: number[]): Interval => {
    values.sort((x, y) => x - y);
    return [values[Math.floor(0.025 * (values.length - 1))], values[Math.ceil(0.975 * (values.length - 1))]];
  };
  return { brier: pointB, log: pointL, brierInterval: interval(bs), logInterval: interval(ls) };
}

export function evaluate(recorded: Recorded, options: EvalOptions = DEFAULT_OPTIONS): EvalReport {
  const end = recorded.gameweeks;
  const tune = recorded.teams
    .filter((t) => t.set === "tune")
    .map((t) => ({ ...t, net: t.net.slice(0, TUNE_GAMEWEEKS), chips: t.chips.filter(([, event]) => event <= TUNE_GAMEWEEKS), squads: t.squads?.slice(0, TUNE_GAMEWEEKS) }));
  const fit = fitParams(tune, TUNE_GAMEWEEKS);
  const without = options.without ?? [];
  const params = without.includes("skill") ? { ...fit.params, skillSpread: 0 } : fit.params;
  const walkParams: LeagueSimParams = { ...params, weeklySpread: fit.randomWalkSpread, skillSpread: 0 };

  const random = uniform(options.seed);
  // Team numbers are positions in the recorded file.
  const test = recorded.teams.map((t, i) => ({ t, i })).filter(({ t }) => t.set === "test");
  const members: Record<LeagueSet, number[]> = {
    squads: test.filter(({ t }) => t.squads).map(({ i }) => i),
    histories: test.filter(({ t }) => !t.tracked).map(({ i }) => i),
  };
  const final = recorded.teams.map((t) => t.net.reduce((sum, p) => sum + p, 0));

  const newRows = (): Record<LeagueSet, Record<Target, Rows>> => ({
    squads: { win: new Rows(), above: new Rows() },
    histories: { win: new Rows(), above: new Rows() },
  });
  const main = newRows();
  const long = newRows();
  const newRange = (): Record<LeagueSet, RangeRows> => ({
    squads: { covered: [], width: [], start: [] },
    histories: { covered: [], width: [], start: [] },
  });
  const ranges = newRange();
  const longRanges = newRange();
  let seed = options.seed;

  const forecast = (set: LeagueSet, league: number[], start: number, kind: Kind, into: Record<LeagueSet, Record<Target, Rows>>, rangeInto: Record<LeagueSet, RangeRows>) => {
    const teams = league
      .map((i) => teamAt(recorded.teams[i], i, start, set === "squads" && !without.includes("squads")))
      .map((t) => (without.includes("chips") ? { ...t, chipsPlayed: null, chipsLeft: null } : t));
    const base = { gameweek: start, lastGameweek: end, runs: options.runs };
    const model = simulateLeague({ ...base, teams, seed: ++seed }, params);
    const walk = simulateLeague({ ...base, teams: teams.map((t) => ({ ...t, squad: null, chipsPlayed: null, chipsLeft: null })), seed: ++seed }, walkParams);
    // Level finishes, and level leaders now, are broken at random.
    const jitter = league.map(() => random() * 0.5);
    const after = league.map((i, k) => final[i] + jitter[k]);
    const now = teams.map((t, k) => t.total + jitter[k]);
    const winner = after.indexOf(Math.max(...after));
    const leader = now.indexOf(Math.max(...now));
    const kindIndex = KINDS.indexOf(kind);
    league.forEach((i, k) => {
      const win = into[set].win;
      win.model.push(model.teams[k].win);
      win.walk.push(walk.teams[k].win);
      win.leader.push(k === leader ? 1 : 0);
      win.outcome.push(k === winner ? 1 : 0);
      win.a.push(i);
      win.b.push(-1);
      win.start.push(start);
      win.kind.push(kindIndex);
      rangeInto[set].covered.push(final[i] >= model.teams[k].low && final[i] <= model.teams[k].high ? 1 : 0);
      rangeInto[set].width.push(model.teams[k].high - model.teams[k].low);
      rangeInto[set].start.push(start);
      const above = into[set].above;
      for (let m = k + 1; m < league.length; m++) {
        above.model.push(model.teams[k].above[m]);
        above.walk.push(walk.teams[k].above[m]);
        above.leader.push(now[k] > now[m] ? 1 : 0);
        above.outcome.push(after[k] > after[m] ? 1 : 0);
        above.a.push(i);
        above.b.push(league[m]);
        above.start.push(start);
        above.kind.push(kindIndex);
      }
    });
  };

  const chunks = (ids: number[], size: number) => {
    const out: number[][] = [];
    for (let at = 0; at + size <= ids.length; at += size) out.push(ids.slice(at, at + size));
    return out;
  };
  const totalAt = (i: number, start: number) => recorded.teams[i].net.slice(0, start).reduce((sum, p) => sum + p, 0);

  for (const set of ["squads", "histories"] as const) {
    for (const start of [LONG_START, ...STARTS]) {
      const into = start === LONG_START ? long : main;
      const rangeInto = start === LONG_START ? longRanges : ranges;
      for (let repeat = 0; repeat < options.repeats; repeat++) {
        for (const size of [5, 10, 20] as const) {
          for (const league of chunks(shuffle([...members[set]], random), size)) forecast(set, league, start, `random ${size}`, into, rangeInto);
        }
      }
      // Similar strength: neighbours in the table at the start, in a random order within the league.
      const ranked = [...members[set]].sort((x, y) => totalAt(y, start) - totalAt(x, start) || x - y);
      for (const league of chunks(ranked, 10)) forecast(set, shuffle(league, random), start, "similar 10", into, rangeInto);
    }
  }

  const teamCount = recorded.teams.length;
  const sets = ["squads", "histories"] as const;
  const targets = ["win", "above"] as const;
  const each = <T>(make: (set: LeagueSet, target: Target) => T) =>
    Object.fromEntries(sets.map((set) => [set, Object.fromEntries(targets.map((target) => [target, make(set, target)]))])) as Record<LeagueSet, Record<Target, T>>;

  const results = each((set, target): TargetResult => {
    const rows = main[set][target];
    return {
      forecasts: rows.length,
      model: score(rows, "model"),
      walk: score(rows, "walk"),
      leader: score(rows, "leader"),
      gain: gainOf([rows], teamCount, options.resamples, random),
      calibration: calibration(rows.model, rows.outcome),
      walkCalibration: calibration(rows.walk, rows.outcome),
    };
  });
  const pooledAbove = gainOf([main.squads.above, main.histories.above], teamCount, options.resamples, random);
  const strict = each((set, target) => {
    const rows = main[set][target];
    const keep = (i: number) => STRICT_STARTS.includes(rows.start[i]);
    return { model: score(rows, "model", keep), walk: score(rows, "walk", keep), forecasts: count(rows, keep) };
  });
  const three = (rows: Rows, keep: (i: number) => boolean) => ({
    model: score(rows, "model", keep),
    walk: score(rows, "walk", keep),
    leader: score(rows, "leader", keep),
    forecasts: count(rows, keep),
  });
  const byStart = each((set, target) => Object.fromEntries(STARTS.map((start) => [start, three(main[set][target], (i) => main[set][target].start[i] === start)])));
  const byKind = each((set, target) => Object.fromEntries(KINDS.map((kind, k) => [kind, three(main[set][target], (i) => main[set][target].kind[i] === k)])));
  const avg = (values: readonly number[]) => values.reduce((sum, v) => sum + v, 0) / values.length;
  const rangeOf = (rows: RangeRows): RangeResult => ({
    forecasts: rows.covered.length,
    coverage: avg(rows.covered),
    width: avg(rows.width),
    byStart: Object.fromEntries(STARTS.map((start) => [start, avg(rows.covered.filter((_, i) => rows.start[i] === start))])),
  });
  const range = { squads: rangeOf(ranges.squads), histories: rangeOf(ranges.histories) };
  const longScores = each((set, target) => {
    const rows = long[set][target];
    const cal = calibration(rows.model, rows.outcome);
    return { ...three(rows, () => true), gap: cal.gap, slope: cal.slope };
  });

  const lasts = test.flatMap(({ t }) => (t.last && t.last > 1500 ? [t.last] : []));
  const lastMean = avg(lasts);
  const seasonSpread = {
    implied: Math.sqrt(38 ** 2 * params.skillSpread ** 2 + 38 * params.weeklySpread ** 2),
    lastSeason: Math.sqrt(lasts.reduce((sum, v) => sum + (v - lastMean) ** 2, 0) / (lasts.length - 1)),
    lastSeasonTeams: lasts.length,
  };

  // The ship rule, as written in docs/league-simulator.md before any result.
  const rule: EvalReport["rule"] = [];
  const f = (v: number) => v.toFixed(4);
  for (const set of sets) {
    for (const target of targets) {
      const r = results[set][target];
      rule.push({
        name: `1. Better: ${target}, ${set}`,
        pass: r.model.brier < r.walk.brier && r.model.log < r.walk.log && r.model.brier < r.leader.brier,
        detail: `Brier ${f(r.model.brier)} against ${f(r.walk.brier)} (walk) and ${f(r.leader.brier)} (leader); log ${f(r.model.log)} against ${f(r.walk.log)}`,
      });
    }
  }
  rule.push({
    name: "2. Reliably better: above, both sets",
    pass: pooledAbove.logInterval[1] < 0,
    detail: `log-score gain ${f(pooledAbove.log)} (${f(pooledAbove.logInterval[0])} to ${f(pooledAbove.logInterval[1])})`,
  });
  for (const set of sets) {
    for (const target of targets) {
      const c = results[set][target].calibration;
      const limit = set === "squads" && target === "win" ? 0.08 : 0.05;
      rule.push({
        name: `3. Calibrated: ${target}, ${set}`,
        pass: c.slope >= 0.8 && c.slope <= 1.25 && c.gap <= limit,
        detail: `slope ${c.slope.toFixed(2)}, average gap ${(100 * c.gap).toFixed(1)} points (limit ${100 * limit})`,
      });
    }
  }
  for (const set of sets) {
    for (const target of targets) {
      const s = strict[set][target];
      rule.push({ name: `4. Strict test: ${target}, ${set}`, pass: s.model.log <= s.walk.log, detail: `log ${f(s.model.log)} against ${f(s.walk.log)}` });
    }
  }
  const chances = rule.every((r) => r.pass);
  const rangePass = sets.every((set) => range[set].coverage >= 0.7 && range[set].coverage <= 0.9);
  rule.push({
    name: "Range: 80% range covers 70% to 90%",
    pass: rangePass,
    detail: sets.map((set) => `${set} ${(100 * range[set].coverage).toFixed(1)}%`).join(", "),
  });

  return {
    options,
    fit,
    teams: { squads: members.squads.length, histories: members.histories.length },
    results,
    pooledAbove,
    strict,
    byStart,
    byKind,
    range,
    long: { ...longScores, range: { squads: avg(longRanges.squads.covered), histories: avg(longRanges.histories.covered) } },
    seasonSpread,
    rule,
    ship: { chances, range: rangePass },
  };
}
