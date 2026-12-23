// The arithmetic behind the site's inline SVG charts (the player pages, the
// gameweeks page and the Elite teams page): scales, axis ticks, short path
// strings, and end labels moved apart. Pure, so it can be tested without
// drawing anything.

/** One decimal is finer than a pixel at the sizes drawn, and keeps paths short. */
export const round1 = (value: number): number => Math.round(value * 10) / 10;

/** Maps `domain` onto `range` in a straight line. An empty domain maps to the start of the range. */
export function linearScale([d0, d1]: readonly [number, number], [r0, r1]: readonly [number, number]): (value: number) => number {
  const span = d1 - d0;
  return (value) => (span === 0 ? r0 : r0 + ((value - d0) / span) * (r1 - r0));
}

/** The same on a log scale, for ranks: 1,000 to 10,000 takes the same room as 10,000 to 100,000. */
export function logScale([d0, d1]: readonly [number, number], range: readonly [number, number]): (value: number) => number {
  const linear = linearScale([Math.log10(d0), Math.log10(d1)], range);
  return (value) => linear(Math.log10(value));
}

/** The powers of ten that hold every rank: 1,302 to 8,727,755 gives 1,000 to 10,000,000. */
export function rankTicks(ranks: readonly number[]): number[] {
  if (ranks.length === 0) return [];
  // log10(1000) is 2.9999999999999996 in floating point.
  const log = (rank: number) => round10(Math.log10(Math.max(1, rank)));
  const from = Math.floor(log(Math.min(...ranks)));
  const to = Math.max(from + 1, Math.ceil(log(Math.max(...ranks))));
  return Array.from({ length: to - from + 1 }, (_, i) => 10 ** (from + i));
}

const round10 = (value: number) => Math.round(value * 1e10) / 1e10;

/** Multiples that read well on an axis. Each has one digit, so a tick is never shown rounded. */
const TICK_STEPS = [1, 2, 3, 4, 5, 6, 8] as const;

export interface TickOptions {
  /** The most ticks to draw (3 is the fewest that always works). */
  count: number;
  /** The smallest step, such as 1 for a count of something. */
  minStep?: number;
  steps?: readonly number[];
}

/**
 * Evenly spaced round values that hold `min` to `max`, with the smallest step
 * that needs no more than `count` of them. The first and last are the axis's
 * ends. Zero is one of them whenever it's in the range.
 */
export function niceTicks(min: number, max: number, { count, minStep = 0, steps = TICK_STEPS }: TickOptions): number[] {
  const most = Math.max(3, count);
  const smallest = Math.max(minStep, (max - min) / most, 1e-6);
  for (let power = Math.floor(Math.log10(smallest)); ; power++) {
    for (const digit of steps) {
      const step = round10(digit * 10 ** power);
      if (step < minStep) continue;
      const from = Math.floor(round10(min / step));
      const to = Math.max(from + 1, Math.ceil(round10(max / step)));
      if (to - from < most) return Array.from({ length: to - from + 1 }, (_, i) => round10((from + i) * step));
    }
  }
}

/**
 * Which of `n` labels fit at each of a few chart widths, for a chart drawn
 * before its width is known: the page then hides some with container queries.
 * For each label, the index of the narrowest width that shows it, or null if
 * none does. Labels are dropped by halves counting back from the last, so the
 * newest gameweek is always named.
 */
export function labelTiers(n: number, room: number, widths: readonly number[]): (number | null)[] {
  const steps = widths.map((width) => {
    let step = 1;
    while ((n / step) * room > width) step *= 2;
    return step;
  });
  return Array.from({ length: n }, (_, i) => {
    const tier = steps.findIndex((step) => (n - 1 - i) % step === 0);
    return tier === -1 ? null : tier;
  });
}

export type Point = readonly [x: number, y: number];

/** The unbroken runs of a series with gaps (nulls). */
export function runs(points: readonly (Point | null)[]): Point[][] {
  const out: Point[][] = [[]];
  for (const point of points) {
    if (point) out[out.length - 1].push(point);
    else if (out[out.length - 1].length) out.push([]);
  }
  return out.filter((run) => run.length > 0);
}

/**
 * An SVG path through the points, rounded to one decimal. A null breaks the
 * line, so a missing gameweek is never drawn as a value. A point on its own
 * becomes a zero-length line, which round caps draw as a dot.
 */
export function linePath(points: readonly (Point | null)[]): string {
  return runs(points)
    .map((run) => {
      const [first, ...rest] = run.map(([x, y]) => `${round1(x)} ${round1(y)}`);
      return rest.length ? `M${first}L${rest.join(" ")}` : `M${first}h0`;
    })
    .join("");
}

/**
 * A dot at every point, as one path: each is a segment too short to see, which
 * a round line cap draws as a circle the width of the stroke. With a stroke
 * that doesn't scale (vector-effect), the dots stay round in a chart stretched
 * to its width, and a point costs about ten characters instead of a <circle>.
 */
export function dotsPath(points: readonly (Point | null)[]): string {
  return points.map((p) => (p ? `M${round1(p[0])} ${round1(p[1])}h.01` : "")).join("");
}

export interface BarLayout {
  /** Each bar's height in px (0 for a zero), before its sign. */
  heights: number[];
  /** Room under the zero line in px, for values below zero. */
  below: number;
}

/**
 * Bars in a plot `height` px high whose scale runs from `min` (zero or less)
 * to `max`: whole pixels, and a value that isn't zero always shows (2 px at least).
 */
export function barLayout(values: readonly number[], [min, max]: readonly [number, number], height: number): BarLayout {
  const low = Math.min(0, min);
  const span = Math.max(0, max) - low;
  const perUnit = span > 0 ? height / span : 0;
  return {
    heights: values.map((v) => (v === 0 ? 0 : Math.max(2, Math.round(Math.abs(v) * perUnit)))),
    below: Math.round(-low * perUnit) || 0,
  };
}

/** The same runs closed down to `base`, for the wash under a line. */
export function areaPath(points: readonly (Point | null)[], base: number): string {
  return runs(points)
    .filter((run) => run.length > 1)
    .map((run) => `M${round1(run[0][0])} ${base}L${run.map(([x, y]) => `${round1(x)} ${round1(y)}`).join(" ")}V${base}Z`)
    .join("");
}

/**
 * A smooth curve through the points that never overshoots them: between two
 * points it stays between their values (monotone cubic interpolation, as in
 * d3's curveMonotoneX). A point on its own becomes a dot, as in linePath.
 */
export function smoothPath(points: readonly Point[]): string {
  if (points.length < 3) return linePath(points);
  const last = points.length - 1;
  const width = (i: number) => points[i + 1][0] - points[i][0];
  const slope = (i: number) => (points[i + 1][1] - points[i][1]) / width(i);
  const tangents = points.map((_, i) => {
    if (i === 0 || i === last) return 0;
    const [before, after] = [slope(i - 1), slope(i)];
    if (before * after <= 0) return 0;
    const mean = (before * width(i) + after * width(i - 1)) / (width(i - 1) + width(i));
    return Math.sign(before) * Math.min(Math.abs(before), Math.abs(after), Math.abs(mean) / 2) * 2;
  });
  tangents[0] = (3 * slope(0) - tangents[1]) / 2;
  tangents[last] = (3 * slope(last - 1) - tangents[last - 1]) / 2;
  // Relative to the rounded start of each curve, so rounding never adds up along the line.
  const curves = points.slice(1).map(([x, y], i) => {
    const [x0, y0] = points[i];
    const [fromX, fromY] = [round1(x0), round1(y0)];
    const third = (x - x0) / 3;
    return [
      x0 + third - fromX,
      y0 + third * tangents[i] - fromY,
      x - third - fromX,
      y - third * tangents[i + 1] - fromY,
      round1(x) - fromX,
      round1(y) - fromY,
    ];
  });
  return `M${round1(points[0][0])} ${round1(points[0][1])}c${pathNumbers(curves.flat())}`;
}

/** Numbers for a path in the fewest characters: "2 -1.2 4 0.5" is "2-1.2 4 .5". */
const pathNumbers = (values: readonly number[]) =>
  values
    .map((v) => String(round1(v) || 0).replace(/^(-?)0\./, "$1."))
    .join(" ")
    .replaceAll(" -", "-");

/** A line that holds each value until the next point, then jumps: a price. */
export function stepPath(points: readonly Point[]): string {
  if (points.length < 2) return linePath(points);
  let y = round1(points[0][1]);
  let path = `M${round1(points[0][0])} ${y}`;
  for (const point of points.slice(1)) {
    const next = round1(point[1]);
    if (next === y) continue;
    path += `H${round1(point[0])}V${next}`;
    y = next;
  }
  return `${path}H${round1(points[points.length - 1][0])}`;
}

/**
 * A series in words, for screen readers: "GW1 to GW3: 2, 13, 9". Every page
 * has several of these, so gameweeks are named by the run, and a gap (a blank
 * gameweek) starts a new one.
 */
export function seriesInWords(points: readonly { gameweek: number; value: string | number }[]): string {
  const weeks: { from: number; to: number; values: (string | number)[] }[] = [];
  for (const { gameweek, value } of points) {
    const run = weeks[weeks.length - 1];
    if (run && gameweek === run.to + 1) {
      run.to = gameweek;
      run.values.push(value);
    } else weeks.push({ from: gameweek, to: gameweek, values: [value] });
  }
  return weeks.map((w) => `GW${w.from}${w.to > w.from ? ` to GW${w.to}` : ""}: ${w.values.join(", ")}`).join("; ");
}

/**
 * Moves labels apart so none is closer than `gap` to the next, keeping their
 * order and staying as near as possible to where each wants to be (in total,
 * squared), within [min, max]. Returns them in the order given. When they
 * can't all fit they are spread evenly instead.
 */
export function spreadLabels(wanted: readonly number[], gap: number, [min, max]: readonly [number, number]): number[] {
  const order = wanted.map((_, i) => i).sort((a, b) => wanted[a] - wanted[b] || a - b);
  const last = order.length - 1;
  const step = last > 0 ? Math.min(gap, (max - min) / last) : gap;
  // Without the gaps the labels only have to stay in order: merge any that are out of order at their mean.
  const blocks: { sum: number; size: number }[] = [];
  order.forEach((index, i) => {
    blocks.push({ sum: wanted[index] - i * step, size: 1 });
    while (blocks.length > 1 && mean(blocks[blocks.length - 2]) > mean(blocks[blocks.length - 1])) {
      const block = blocks.pop()!;
      blocks[blocks.length - 1].sum += block.sum;
      blocks[blocks.length - 1].size += block.size;
    }
  });
  const flat = blocks.flatMap((b) => Array.from({ length: b.size }, () => mean(b)));
  const out = new Array<number>(wanted.length);
  order.forEach((index, i) => {
    out[index] = Math.min(max - last * step, Math.max(min, flat[i])) + i * step;
  });
  return out;
}

const mean = (block: { sum: number; size: number }) => block.sum / block.size;
