"use client";

// Bar, line, step and area charts by gameweek. A client component for the
// readout, and because a server component's elements would be written into
// each page's payloads as well as its HTML. The charts themselves are in the
// HTML, so they show with no JavaScript, and nothing here measures the page:
// see src/app/gameweek-charts.css for how they fit their width. There is a
// set of these on every player page (~700), so the markup is kept short: bars
// are one small element each with their figure as its text, a line's points
// are one path, and the gameweek labels thin out in CSS.

import {
  memo,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type PointerEvent,
} from "react";
import {
  barLayout,
  dotsPath,
  linePath,
  linearScale,
  niceTicks,
  round1,
  seriesInWords,
  stepPath,
  type Point,
  type TickOptions,
} from "@/lib/stats/chart-geometry";

interface Row {
  gameweek: number;
}

export interface ChartSeries<T> {
  label: string;
  /** A CSS colour: one of the --viz-s* tokens, or var(--pos) inside a pos-* element. The third token's lines are dashed, with hollow points. */
  color: string;
  /** A panel of bars has one series. Every point of a "line" is marked when there's room. */
  mark: "bar" | "line" | "step" | "area";
  value: (row: T) => number;
  /** The value in words, for screen readers. Plain digits if left out. */
  format?: (value: number) => string;
}

export interface ChartPanel<T> {
  series: ChartSeries<T>[];
  /** Plot height in px. Bars carry their figures, which take the top 22 px. */
  height: number;
  ticks: TickOptions;
  tickFormat?: (value: number) => string;
  /** What the scale has to cover, given the values' range. From zero up to the highest if left out. */
  domain?: (min: number, max: number) => [number, number];
  /** False leaves out the key over the plot, when the card's title already says what it shows. */
  legend?: boolean;
}

/** One figure in the readout. */
export interface TooltipLine {
  label: string;
  value: string;
  /** Not drawn (the key over each plot has the colours); kept so callers can describe a series once. */
  color?: string;
}

/** Room over a line plot for the top gridline's label, and over bars for their figures. */
const TOP = 6;
const FIGURE_ROOM = 22;
/** Horizontal viewBox units per gameweek. */
const BAND = 6;

/** The series tokens have a class each (shorter than a style on every element); any other colour is set inline. */
const TONES: Record<string, string> = {
  "var(--viz-s1)": "s1",
  "var(--viz-s2)": "s2",
  "var(--viz-s3)": "s3",
};

function tone(
  color: string,
  className?: string,
): { className?: string; style?: CSSProperties } {
  const known = TONES[color];
  if (known) return { className: className ? `${className} ${known}` : known };
  return { className, style: { "--c": color } as CSSProperties };
}

const isBars = <T,>(panel: ChartPanel<T>) => panel.series[0].mark === "bar";

function domainOf<T>(
  panel: ChartPanel<T>,
  rows: readonly T[],
): [number, number] {
  const values = panel.series.flatMap((s) => rows.map(s.value));
  const [min, max] = [Math.min(...values), Math.max(...values)];
  return panel.domain?.(min, max) ?? [Math.min(0, min), Math.max(0, max)];
}

const label = <T extends Row>(series: ChartSeries<T>[], rows: readonly T[]) =>
  series
    .map(
      (s) =>
        `${s.label}, ${seriesInWords(rows.map((r) => ({ gameweek: r.gameweek, value: s.format ? s.format(s.value(r)) : s.value(r) })))}.`,
    )
    .join(" ");

function Bars<T extends Row>({
  panel,
  rows,
}: Readonly<{ panel: ChartPanel<T>; rows: readonly T[] }>) {
  const [series] = panel.series;
  const [min, max] = domainOf(panel, rows);
  const values = rows.map(series.value);
  const { heights, below } = barLayout(
    values,
    [min, max],
    panel.height - FIGURE_ROOM,
  );
  const { className, style } = tone(series.color, "bars");
  return (
    <div
      role="img"
      aria-label={label(panel.series, rows)}
      className={className}
      style={
        {
          ...style,
          height: panel.height,
          "--z": below ? `${below}px` : undefined,
        } as CSSProperties
      }
      data-max={panel.tickFormat ? panel.tickFormat(max) : max}
    >
      {rows.map((r, i) =>
        heights[i] ? (
          <i
            key={r.gameweek}
            className={values[i] < 0 ? "n" : undefined}
            style={{ "--h": heights[i] } as CSSProperties}
          >
            {values[i]}
          </i>
        ) : (
          <i key={r.gameweek} />
        ),
      )}
    </div>
  );
}

function Lines<T extends Row>({
  panel,
  rows,
  id,
}: Readonly<{ panel: ChartPanel<T>; rows: readonly T[]; id: string }>) {
  const { height, series } = panel;
  const ticks = niceTicks(...domainOf(panel, rows), panel.ticks);
  const y = linearScale([ticks[0], ticks[ticks.length - 1]], [height, 0]);
  const width = rows.length * BAND;
  const zero = round1(y(Math.max(0, ticks[0])));
  return (
    <svg role="img" aria-label={label(series, rows)} height={TOP + height}>
      <svg
        y={TOP}
        height={height}
        viewBox={`0 0 ${width} ${height}`}
        preserveAspectRatio="none"
        overflow="visible"
        className="lines"
      >
        <path
          className="rule"
          d={ticks.map((t) => `M0 ${round1(y(t))}H${width}`).join("")}
        />
        {series.map((s, i) => {
          const points = rows.map((r, j): Point => [
            (j + 0.5) * BAND,
            y(s.value(r)),
          ]);
          const line = s.mark === "step" ? stepPath(points) : linePath(points);
          // A single gameweek has no line to draw, only its point.
          const dots = s.mark === "line" || rows.length === 1;
          return (
            <g key={s.label} {...tone(s.color)}>
              {s.mark === "area" && rows.length > 1 && (
                <path className="area" d={`${line}V${zero}H${BAND / 2}Z`} />
              )}
              {rows.length > 1 && <path d={line} />}
              {dots && (
                <g className="dots">
                  {/* As an attribute, so the copy <use> draws keeps it: the stylesheet does not reach that copy. */}
                  <path id={`${id}${i}`} vectorEffect="non-scaling-stroke" d={dotsPath(points)} />
                  <use href={`#${id}${i}`} />
                </g>
              )}
            </g>
          );
        })}
      </svg>
      <g className="y" transform={`translate(-8 ${TOP + 4})`}>
        {ticks.map((t) => (
          <text key={t} y={round1(y(t))}>
            {panel.tickFormat ? panel.tickFormat(t) : t}
          </text>
        ))}
      </g>
    </svg>
  );
}

function PanelsHtml<T extends Row>({
  panels,
  rows,
  id,
}: Readonly<{ panels: ChartPanel<T>[]; rows: readonly T[]; id: string }>) {
  return (
    <>
      {panels.map((panel, i) => (
        <div key={panel.series[0].label}>
          {panel.legend !== false && (
            <ul className="legend">
              {panel.series.map((s) => (
                <li
                  key={s.label}
                  {...tone(s.color, s.mark === "bar" ? "sq" : undefined)}
                >
                  {s.label}
                </li>
              ))}
            </ul>
          )}
          <div className="plot">
            {isBars(panel) ? (
              <Bars panel={panel} rows={rows} />
            ) : (
              <Lines panel={panel} rows={rows} id={`${id}${i}`} />
            )}
            {i === panels.length - 1 && (
              <div className="gws" aria-hidden="true">
                {rows.map((r) => (
                  <i key={r.gameweek}>{r.gameweek}</i>
                ))}
              </div>
            )}
          </div>
        </div>
      ))}
    </>
  );
}

/** Drawn once: moving the cursor doesn't draw them again. */
const Panels = memo(PanelsHtml) as typeof PanelsHtml;

/** Room on the left for the widest label of the line plots' scales; none when every panel is bars. */
function gutter<T>(panels: ChartPanel<T>[], rows: readonly T[]): number {
  const longest = Math.max(
    0,
    ...panels
      .filter((p) => !isBars(p))
      .flatMap((p) =>
        niceTicks(...domainOf(p, rows), p.ticks).map(
          (t) => String(p.tickFormat ? p.tickFormat(t) : t).length,
        ),
      ),
  );
  return longest ? Math.round(longest * 7.5) + 12 : 0;
}

/**
 * Panels stacked over one gameweek axis, each with its own scale (never two
 * scales on one plot). A readout over them gives one gameweek's figures: the
 * latest, or the one pointed at, touched or reached with the arrow keys, which
 * is also shaded in every panel.
 */
export function GameweekCharts<T extends Row>({
  label,
  panels,
  rows,
  tooltip,
}: Readonly<{
  label: string;
  panels: ChartPanel<T>[];
  rows: readonly T[];
  tooltip: (row: T) => TooltipLine[];
}>) {
  const [active, setActive] = useState<number | null>(null);
  const stack = useRef<HTMLDivElement>(null);
  const id = useId();
  const gut = useMemo(() => gutter(panels, rows), [panels, rows]);
  const last = rows.length - 1;
  const isOpen = active !== null;

  // After a touch there's no pointer to leave the chart: a tap elsewhere goes back to the latest gameweek.
  useEffect(() => {
    if (!isOpen) return;
    const close = (e: Event) => {
      if (!stack.current?.contains(e.target as Node)) setActive(null);
    };
    document.addEventListener("pointerdown", close);
    return () => document.removeEventListener("pointerdown", close);
  }, [isOpen]);

  if (last < 0) return null;

  const point = (e: PointerEvent<HTMLElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    const index = Math.min(
      last,
      Math.max(
        0,
        Math.floor(((e.clientX - box.left) / box.width) * rows.length),
      ),
    );
    if (active !== index) setActive(index);
  };
  const onKeyDown = (e: KeyboardEvent) => {
    const from = active ?? last;
    const to = {
      ArrowLeft: from - 1,
      ArrowDown: from - 1,
      ArrowRight: from + 1,
      ArrowUp: from + 1,
      Home: 0,
      End: last,
    }[e.key];
    if (e.key === "Escape") setActive(null);
    if (to === undefined) return;
    e.preventDefault();
    setActive(Math.min(last, Math.max(0, to)));
  };
  const index = Math.min(active ?? last, last);
  const current = rows[index];
  const lines = tooltip(current);

  return (
    <div
      className="gw-charts"
      style={
        {
          "--n": rows.length,
          "--i": index,
          "--gut": `${gut}px`,
        } as CSSProperties
      }
    >
      <p className="readout" aria-hidden="true">
        <b>GW{current.gameweek}</b>
        {lines.map((line) => (
          <span key={line.label}>
            {`${line.label} `}
            <b>{line.value}</b>
          </span>
        ))}
      </p>
      <div ref={stack} className="stack">
        <Panels panels={panels} rows={rows} id={id} />
        <div
          className="hit"
          role="slider"
          tabIndex={0}
          aria-label={`${label}: gameweek`}
          aria-valuemin={rows[0].gameweek}
          aria-valuemax={rows[last].gameweek}
          aria-valuenow={current.gameweek}
          aria-valuetext={`Gameweek ${current.gameweek}: ${lines.map((l) => `${l.label} ${l.value}`).join(", ")}`}
          onKeyDown={onKeyDown}
          onBlur={() => setActive(null)}
          onPointerDown={point}
          onPointerMove={point}
          onPointerLeave={(e) => e.pointerType !== "touch" && setActive(null)}
        />
      </div>
    </div>
  );
}
