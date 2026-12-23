"use client";

// Bar, line, step and area charts by gameweek, drawn as plain SVG. A client
// component for the tooltip, and because a server component's elements would
// be written into each page's payloads as well as its HTML. The charts
// themselves are in the HTML, so they show with no JavaScript, and nothing
// here measures the page: see gameweek-charts.module.css for how they fit
// their width.

import { memo, useEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent } from "react";
import { labelTiers, linearScale, niceTicks, round1, seriesInWords, smoothPath, stepPath, type Point, type TickOptions } from "@/lib/stats/chart-geometry";
import css from "./gameweek-charts.module.css";

interface Row {
  gameweek: number;
}

export interface ChartSeries<T> {
  label: string;
  /** A CSS colour: one of the --viz-s* tokens. */
  color: string;
  mark: "bar" | "line" | "step" | "area";
  value: (row: T) => number;
  /** The value in words, for screen readers. Plain digits if left out. */
  format?: (value: number) => string;
}

export interface ChartPanel<T> {
  series: ChartSeries<T>[];
  /** Plot height in px (the bottom panel adds the gameweek axis under it). */
  height: number;
  ticks: TickOptions;
  tickFormat?: (value: number) => string;
  /** What the axis has to cover, given the values' range. From zero up to the highest if left out. */
  domain?: (min: number, max: number) => [number, number];
  /** Mark every point on the lines when there are no more gameweeks than this. */
  dotsUpTo?: number;
}

export interface TooltipLine {
  label: string;
  value: string;
  /** Series colour; left out for figures that aren't drawn. */
  color?: string;
}

/** Room over the plot for the top line, and under it for the gameweek axis. */
const TOP = 4;
const X_AXIS = 36;
/** Horizontal viewBox units per gameweek: a multiple of 6 puts points and curve handles on whole numbers. */
const BAND = 6;
/** Room for a two-digit gameweek, and the plot widths the CSS shows more of them at (the first is a small phone's). */
const LABEL_ROOM = 20;
const LABEL_WIDTHS = [232, 400, 780];
const LABEL_CLASSES = [undefined, css.mid, css.wide];

const colour = (color: string | undefined) => ({ "--c": color }) as CSSProperties;

interface Layout {
  ticks: number[];
  y: (value: number) => number;
}

function layout<T>(panel: ChartPanel<T>, rows: readonly T[]): Layout {
  const values = panel.series.flatMap((s) => rows.map(s.value));
  const [min, max] = [Math.min(...values), Math.max(...values)];
  const ticks = niceTicks(...(panel.domain?.(min, max) ?? [Math.min(0, min), Math.max(0, max)]), panel.ticks);
  return { ticks, y: linearScale([ticks[0], ticks[ticks.length - 1]], [panel.height, 0]) };
}

/** The middle of a gameweek's band, as a percentage of the plot's width. */
const middle = (index: number, count: number) => `${round1(((index + 0.5) / count) * 100)}%`;

interface PanelProps<T> {
  panel: ChartPanel<T>;
  rows: readonly T[];
  layout: Layout;
  isLast: boolean;
}

function PlotSvg<T extends Row>({ panel, rows, layout: { ticks, y }, isLast }: PanelProps<T>) {
  const { height, series } = panel;
  const width = rows.length * BAND;
  const zero = round1(y(Math.max(0, ticks[0])));
  const points = (s: ChartSeries<T>) => rows.map((r, i): Point => [(i + 0.5) * BAND, y(s.value(r))]);
  const label = series
    .map((s) => `${s.label}, ${seriesInWords(rows.map((r) => ({ gameweek: r.gameweek, value: s.format ? s.format(s.value(r)) : s.value(r) })))}.`)
    .join(" ");
  const tiers = isLast ? labelTiers(rows.length, LABEL_ROOM, LABEL_WIDTHS) : [];
  const gridlines = isLast ? ticks.slice(1) : ticks;

  return (
    <svg role="img" aria-label={label} height={TOP + height + (isLast ? X_AXIS : 0)}>
      <svg y={TOP} height={height} viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none" overflow="visible" className={css.lines}>
        <path className={css.grid} d={gridlines.map((t) => `M0 ${round1(y(t))}H${width}`).join("")} />
        {isLast && <path className={css.axis} d={`M0 ${height}H${width}`} />}
        {series.map((s) => {
          if (s.mark === "bar") return null;
          const line = s.mark === "step" ? stepPath(points(s)) : smoothPath(points(s));
          return (
            <g key={s.label} style={colour(s.color)}>
              {s.mark === "area" && rows.length > 1 && <path className={css.area} d={`${line}V${zero}H${BAND / 2}Z`} />}
              <path d={line} />
            </g>
          );
        })}
      </svg>
      {series.map((s) => {
        if (s.mark === "bar") {
          const style = { ...colour(s.color), "--w": `${round1(60 / rows.length)}%` } as CSSProperties;
          const bars = (sign: 1 | -1, offset: number) =>
            rows.map((r, i) => s.value(r) * sign > 0 && <rect key={r.gameweek} x={middle(i, rows.length)} y={round1(y(s.value(r)) - offset)} />);
          return (
            <g key={s.label} className={css.bars} style={style}>
              <svg y={TOP} height={zero}>
                {bars(1, 0)}
              </svg>
              {ticks[0] < 0 && (
                <svg y={TOP + zero} height={height - zero} className={css.below}>
                  {bars(-1, zero)}
                </svg>
              )}
            </g>
          );
        }
        // A single gameweek has no line to draw, only its point.
        if (rows.length > Math.max(1, panel.dotsUpTo ?? 0)) return null;
        return (
          <g key={s.label} className={css.dots} style={colour(s.color)}>
            {rows.map((r, i) => (
              <circle key={r.gameweek} cx={middle(i, rows.length)} cy={round1(TOP + y(s.value(r)))} r="4" />
            ))}
          </g>
        );
      })}
      <g className={css.y} transform={`translate(-8 ${TOP + 4})`}>
        {ticks.map((t) => (
          <text key={t} y={round1(y(t))}>
            {panel.tickFormat ? panel.tickFormat(t) : t}
          </text>
        ))}
      </g>
      {isLast && (
        <g transform={`translate(0 ${height + 20})`}>
          {LABEL_CLASSES.map((className, tier) => (
            <g key={tier} className={className}>
              {rows.map(
                (r, i) =>
                  tiers[i] === tier && (
                    <text key={r.gameweek} x={middle(i, rows.length)}>
                      {r.gameweek}
                    </text>
                  ),
              )}
            </g>
          ))}
          <text x="50%" y="17">
            Gameweek
          </text>
        </g>
      )}
    </svg>
  );
}

/** Drawn once: moving the cursor doesn't draw it again. */
const Plot = memo(PlotSvg) as typeof PlotSvg;

function Tooltip({ row, lines, x }: Readonly<{ row: Row; lines: TooltipLine[]; x: number }>) {
  const onLeft = x > 0.5;
  // The tooltip's box is the plot plus the y axis on its left (54 px) and the margin on its right (8 px).
  const spacer = onLeft ? `calc((100% - 62px) * ${1 - x} + 20px)` : `calc((100% - 62px) * ${x} + 66px)`;
  return (
    <div className={onLeft ? `${css.tip} ${css.left}` : css.tip} aria-hidden="true">
      <span style={{ flex: `0 1 ${spacer}` }} />
      <div>
        <p>Gameweek {row.gameweek}</p>
        <dl>
          {lines.map((line) => (
            <div key={line.label}>
              <i style={colour(line.color)} />
              <dt>{line.label}</dt>
              <dd>{line.value}</dd>
            </div>
          ))}
        </dl>
      </div>
    </div>
  );
}

/**
 * Panels stacked over one gameweek axis, each with its own y axis (never two
 * scales on one plot). Pointing at a panel, dragging a finger across it or
 * using the arrow keys moves a cursor in all of them, with that gameweek's
 * figures beside it.
 */
export function GameweekCharts<T extends Row>({
  label,
  panels,
  rows,
  tooltip,
}: Readonly<{ label: string; panels: ChartPanel<T>[]; rows: readonly T[]; tooltip: (row: T) => TooltipLine[] }>) {
  const [active, setActive] = useState<{ panel: number; index: number } | null>(null);
  const stack = useRef<HTMLDivElement>(null);
  const layouts = useMemo(() => panels.map((p) => layout(p, rows)), [panels, rows]);
  const last = rows.length - 1;
  const isOpen = active !== null;

  // After a touch there's no pointer to leave the chart: a tap elsewhere closes the tooltip.
  useEffect(() => {
    if (!isOpen) return;
    const close = (e: Event) => {
      if (!stack.current?.contains(e.target as Node)) setActive(null);
    };
    document.addEventListener("pointerdown", close);
    return () => document.removeEventListener("pointerdown", close);
  }, [isOpen]);

  if (last < 0) return null;

  const point = (panel: number) => (e: PointerEvent<HTMLElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    const index = Math.min(last, Math.max(0, Math.floor(((e.clientX - box.left) / box.width) * rows.length)));
    if (active?.panel !== panel || active.index !== index) setActive({ panel, index });
  };
  const onKeyDown = (e: KeyboardEvent) => {
    const from = active?.index ?? last;
    const to = { ArrowLeft: from - 1, ArrowDown: from - 1, ArrowRight: from + 1, ArrowUp: from + 1, Home: 0, End: last }[e.key];
    if (e.key === "Escape") setActive(null);
    if (to === undefined) return;
    e.preventDefault();
    setActive({ panel: active?.panel ?? 0, index: Math.min(last, Math.max(0, to)) });
  };
  const current = rows[active?.index ?? last];
  const keyboard = {
    role: "slider",
    tabIndex: 0,
    "aria-label": `${label}: gameweek`,
    "aria-valuemin": rows[0].gameweek,
    "aria-valuemax": rows[last].gameweek,
    "aria-valuenow": current.gameweek,
    "aria-valuetext": `Gameweek ${current.gameweek}: ${tooltip(current)
      .map((l) => `${l.label} ${l.value}`)
      .join(", ")}`,
    onKeyDown,
    onFocus: () => setActive((a) => a ?? { panel: 0, index: last }),
    // Tapping another panel moves the focus off this one just after opening that panel's tooltip.
    onBlur: () => setActive((a) => (a?.panel === 0 ? null : a)),
  };

  return (
    <div ref={stack} className={css.stack} onPointerLeave={(e) => e.pointerType !== "touch" && setActive(null)}>
      {panels.map((panel, i) => (
        <div key={panel.series[0].label}>
          <ul className={css.legend}>
            {panel.series.map((s) => (
              <li key={s.label} style={colour(s.color)}>
                <i className={s.mark === "bar" ? css.dot : undefined} />
                {s.label}
              </li>
            ))}
          </ul>
          <div className={css.plot}>
            <Plot panel={panel} rows={rows} layout={layouts[i]} isLast={i === panels.length - 1} />
            {active && (
              <div className={css.cursor} style={{ left: middle(active.index, rows.length), height: panel.height }} />
            )}
            {active && panel.series.some((s) => s.mark !== "bar") && (
              <svg className="pointer-events-none absolute inset-0" height={TOP + panel.height} aria-hidden="true">
                {panel.series.map(
                  (s) =>
                    s.mark !== "bar" && (
                      <g key={s.label} className={css.dots} style={colour(s.color)}>
                        <circle cx={middle(active.index, rows.length)} cy={round1(TOP + layouts[i].y(s.value(current)))} r="4" />
                      </g>
                    ),
                )}
              </svg>
            )}
            {active?.panel === i && <Tooltip row={current} lines={tooltip(current)} x={(active.index + 0.5) / rows.length} />}
            <div className={css.hit} onPointerDown={point(i)} onPointerMove={point(i)} {...(i === 0 ? keyboard : { "aria-hidden": true })} />
          </div>
        </div>
      ))}
    </div>
  );
}
