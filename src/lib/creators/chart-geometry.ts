// The arithmetic behind the Elite teams page's inline SVG charts: scales, short
// path strings, and end labels moved apart. Pure, so it can be tested without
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

/** The same runs closed down to `base`, for the wash under a line. */
export function areaPath(points: readonly (Point | null)[], base: number): string {
  return runs(points)
    .filter((run) => run.length > 1)
    .map((run) => `M${round1(run[0][0])} ${base}L${run.map(([x, y]) => `${round1(x)} ${round1(y)}`).join(" ")}V${base}Z`)
    .join("");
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
