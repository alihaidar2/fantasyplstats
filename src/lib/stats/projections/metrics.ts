// The measures the projections are judged by, and intervals for them.

/** Ranks from 1, with tied values sharing the average of their places. */
export function ranks(values: readonly number[]): number[] {
  const order = values.map((value, index) => ({ value, index })).sort((a, b) => a.value - b.value);
  const out = new Array<number>(values.length);
  for (let i = 0; i < order.length; ) {
    let j = i;
    while (j + 1 < order.length && order[j + 1].value === order[i].value) j++;
    const rank = (i + j) / 2 + 1;
    for (let k = i; k <= j; k++) out[order[k].index] = rank;
    i = j + 1;
  }
  return out;
}

/** Pearson's correlation; 0 when either list doesn't vary or they are shorter than 2. */
export function correlation(a: readonly number[], b: readonly number[]): number {
  const n = Math.min(a.length, b.length);
  if (n < 2) return 0;
  let meanA = 0;
  let meanB = 0;
  for (let i = 0; i < n; i++) {
    meanA += a[i] / n;
    meanB += b[i] / n;
  }
  let ab = 0;
  let aa = 0;
  let bb = 0;
  for (let i = 0; i < n; i++) {
    ab += (a[i] - meanA) * (b[i] - meanB);
    aa += (a[i] - meanA) ** 2;
    bb += (b[i] - meanB) ** 2;
  }
  return aa > 0 && bb > 0 ? ab / Math.sqrt(aa * bb) : 0;
}

/**
 * Spearman's rank correlation: how well one list orders the other, from -1 to
 * 1. It ignores scale, so it measures ranking players, which is what picking
 * a team needs.
 */
export function spearman(a: readonly number[], b: readonly number[]): number {
  return correlation(ranks(a), ranks(b));
}

export const mean = (values: readonly number[]): number =>
  values.length ? values.reduce((sum, v) => sum + v, 0) / values.length : 0;

/** The Brier score: the mean squared gap between a stated chance and what happened (0 or 1, or a share). Lower is better. */
export function brier(chances: readonly number[], outcomes: readonly number[]): number {
  return mean(chances.map((p, i) => (p - outcomes[i]) ** 2));
}

/**
 * How many of the 15 players a forecast rates highest were among the
 * gameweek's top 30 scorers (ties at 30th count). Forecast ties keep the
 * given order.
 */
export function topFifteenHits(forecast: readonly number[], actual: readonly number[]): number {
  if (!actual.length) return 0;
  const sorted = [...actual].sort((a, b) => b - a);
  const threshold = sorted[Math.min(29, sorted.length - 1)];
  const top = forecast
    .map((value, index) => ({ value, index }))
    .sort((a, b) => b.value - a.value || a.index - b.index)
    .slice(0, 15);
  return top.filter((t) => actual[t.index] >= threshold).length;
}

/** A small seeded random-number generator (mulberry32), so intervals are the same on every run. */
export function seededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface Interval {
  value: number;
  /** The 95% interval from resampling. */
  low: number;
  high: number;
}

/**
 * A statistic of `items` with a 95% interval from resampling the items with
 * replacement (a bootstrap). The items here are gameweeks: one gameweek's
 * players rise and fall together, so resampling players would make the
 * interval too narrow.
 */
export function bootstrap<T>(items: readonly T[], statistic: (sample: readonly T[]) => number, draws = 2000, seed = 11): Interval {
  const value = statistic(items);
  if (items.length < 2) return { value, low: value, high: value };
  const random = seededRandom(seed);
  const results: number[] = [];
  for (let d = 0; d < draws; d++) {
    const sample = items.map(() => items[Math.floor(random() * items.length)]);
    const result = statistic(sample);
    if (Number.isFinite(result)) results.push(result);
  }
  results.sort((a, b) => a - b);
  const at = (q: number) => {
    if (!results.length) return value;
    const position = q * (results.length - 1);
    const lower = Math.floor(position);
    const upper = Math.ceil(position);
    return results[lower] + (results[upper] - results[lower]) * (position - lower);
  };
  return { value, low: at(0.025), high: at(0.975) };
}
