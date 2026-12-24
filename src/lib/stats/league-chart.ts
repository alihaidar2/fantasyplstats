// The geometry of the Mini-league hub's line charts: the title race and the
// lead over one rival. The components draw what this returns.

import { linePath, linearScale, niceTicks, spreadLabels, type Point } from "./chart-geometry";

/** The plot's own units: it stretches to the width it has, and is `height` px tall. */
export const PLOT_WIDTH = 600;
const PAD = 12;
/** The least room between two names at the lines' ends, in px. */
const LABEL_GAP = 17;

export interface ChartSeries {
  id: number;
  /** One value per gameweek; null where the line has none. */
  values: (number | null)[];
}

export interface ChartLine {
  id: number;
  path: string;
  end: Point;
  /** Where its name goes, moved clear of the others'. */
  labelY: number;
}

export interface LineChart {
  height: number;
  xs: number[];
  xTicks: { x: number; label: string }[];
  yTicks: { y: number; value: number }[];
  lines: ChartLine[];
  y: (value: number) => number;
}

export interface LineChartOptions {
  height: number;
  /** "gap" and "place" have their best (0 or 1) at the top; "lead" has more at the top, and always shows 0. */
  kind: "gap" | "place" | "lead";
  maxXTicks?: number;
}

/** 1, then every few places, then the last. */
function placeTicks(last: number): number[] {
  if (last <= 6) return Array.from({ length: Math.max(1, last) }, (_, i) => i + 1);
  const step = last > 12 ? 5 : last > 8 ? 3 : 2;
  const middle = Array.from({ length: Math.floor(last / step) }, (_, i) => (i + 1) * step).filter((n) => n > 1 && last - n >= step / 2);
  return [1, ...middle, last];
}

export function lineChart(series: readonly ChartSeries[], gameweeks: readonly number[], { height, kind, maxXTicks = 7 }: LineChartOptions): LineChart {
  const values = series.flatMap((s) => s.values.filter((v) => v !== null));
  const ticks = kind === "place" ? placeTicks(Math.max(1, ...values)) : niceTicks(Math.min(0, ...values), Math.max(kind === "gap" ? 5 : 0, ...values), { count: 6, minStep: 1 });
  const ends: [number, number] = [ticks[0], ticks[ticks.length - 1]];
  const y = linearScale(ends[0] === ends[1] ? [ends[0], ends[0] + 1] : ends, kind === "lead" ? [height - PAD, PAD] : [PAD, height - PAD]);
  // A few units clear of each side, so the first and last dots aren't cut in half.
  const x = linearScale([0, Math.max(1, gameweeks.length - 1)], [4, PLOT_WIDTH - 4]);
  const xs = gameweeks.map((_, i) => x(i));

  const drawn = series.flatMap((s) => {
    const points = s.values.map((v, i): Point | null => (v === null ? null : [xs[i], y(v)]));
    const last = points.filter((p) => p !== null).at(-1);
    return last ? [{ id: s.id, path: linePath(points), end: last }] : [];
  });
  const labels = spreadLabels(drawn.map((l) => l.end[1]), LABEL_GAP, [PAD, height - PAD]);

  // The last gameweek always has its label, then every few back from it.
  const every = Math.max(1, Math.ceil(gameweeks.length / maxXTicks));
  return {
    height,
    xs,
    xTicks: gameweeks.flatMap((gw, i) => ((gameweeks.length - 1 - i) % every === 0 ? [{ x: xs[i], label: `GW${gw}` }] : [])),
    yTicks: ticks.map((value) => ({ y: y(value), value })),
    lines: drawn.map((l, i) => ({ ...l, labelY: labels[i] })),
    y,
  };
}

/**
 * Lines too far down a "gap" chart to share its scale: teams that joined late
 * and are more than twice as far back as any team there from the start.
 * `may` says which lines can be left out.
 */
export function farBack<T extends ChartSeries>(series: readonly T[], may: (line: T) => boolean): number[] {
  const worst = (s: T) => Math.max(0, ...s.values.filter((v) => v !== null));
  const late = (s: T) => s.values[0] === null;
  const most = Math.max(0, ...series.filter((s) => !late(s) || !may(s)).map(worst));
  return series.filter((s) => may(s) && late(s) && worst(s) > Math.max(50, most * 2)).map((s) => s.id);
}
