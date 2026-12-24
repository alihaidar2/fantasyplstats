"use client";

// The hub's line chart, drawn by hand: a stretched SVG with its text in HTML
// around it. Pointing at it, or the arrow keys, picks a gameweek, whose
// figures are written out above. Every use has a table with the same figures.

import * as React from "react";
import { lineChart, PLOT_WIDTH, type LineChartOptions } from "@/lib/stats/league-chart";
import { cn } from "@/lib/utils";
import styles from "./rivals.module.css";

export type LineRole = "you" | "rival" | "leader" | "other";

export interface LeagueLine {
  id: number;
  name: string;
  role: LineRole;
  values: (number | null)[];
}

/** Drawn last is drawn on top. */
const ORDER: LineRole[] = ["other", "leader", "rival", "you"];
const percent = (x: number) => `${Math.round((x / PLOT_WIDTH) * 1000) / 10}%`;

/** A short piece of a line, for the key and the readout. */
export function LineKey({ role }: Readonly<{ role: LineRole }>) {
  return (
    <svg aria-hidden width="26" height="6" className={cn(styles.lines, "flex-none")}>
      <path d="M2 3H24" className={styles[role]} />
    </svg>
  );
}

export function LeagueChart({
  label,
  lines,
  gameweeks,
  kind,
  height = 340,
  names = true,
  tick,
  value,
}: Readonly<{
  /** What the lines are, for the slider's name: "Gap to the leader". */
  label: string;
  lines: readonly LeagueLine[];
  gameweeks: readonly number[];
  kind: LineChartOptions["kind"];
  height?: number;
  /** Names at the lines' ends. */
  names?: boolean;
  /** A figure on the axis, and in the readout. */
  tick: (value: number) => string;
  value: (value: number) => string;
}>) {
  const last = gameweeks.length - 1;
  const [picked, setPicked] = React.useState<number | null>(null);
  const index = Math.min(picked ?? last, last);
  const chart = React.useMemo(() => lineChart(lines, gameweeks, { height, kind }), [lines, gameweeks, height, kind]);
  const byId = new Map(chart.lines.map((l) => [l.id, l]));
  const named = lines.filter((l) => l.role !== "other").sort((a, b) => ORDER.indexOf(b.role) - ORDER.indexOf(a.role));
  const drawn = ORDER.flatMap((role) => lines.filter((l) => l.role === role && byId.has(l.id)));
  const at = (l: LeagueLine) => {
    const v = l.values[index];
    return v === null || v === undefined ? "not playing yet" : value(v);
  };

  const onKeyDown = (event: React.KeyboardEvent) => {
    const to = { ArrowLeft: index - 1, ArrowDown: index - 1, ArrowRight: index + 1, ArrowUp: index + 1, Home: 0, End: last }[event.key];
    if (to === undefined) return;
    event.preventDefault();
    setPicked(Math.min(last, Math.max(0, to)));
  };
  const point = (event: React.PointerEvent<HTMLDivElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    const x = ((event.clientX - box.left) / box.width) * PLOT_WIDTH;
    setPicked(chart.xs.reduce((best, at, i) => (Math.abs(at - x) < Math.abs(chart.xs[best] - x) ? i : best), 0));
  };

  return (
    <div>
      <div aria-hidden className="flex flex-wrap items-center gap-x-5 gap-y-1 text-[15px]">
        <span className="font-[750]">{`GW${gameweeks[index]}`}</span>
        {named.map((l) => (
          <span key={l.id} className="flex min-w-0 items-center gap-2">
            <LineKey role={l.role} />
            <span className="max-w-[10rem] truncate text-fg2">{l.name}</span>
            <span className="font-[750] whitespace-nowrap">{at(l)}</span>
          </span>
        ))}
      </div>
      <div className="mt-4 mb-8 flex" style={{ height }}>
        <div aria-hidden className={cn(styles.axis, "relative w-9 flex-none")}>
          {chart.yTicks.map((t) => (
            <span key={t.value} className="absolute right-2 -translate-y-1/2" style={{ top: t.y }}>
              {tick(t.value)}
            </span>
          ))}
        </div>
        <div className="relative min-w-0 flex-1">
          <svg aria-hidden viewBox={`0 0 ${PLOT_WIDTH} ${height}`} preserveAspectRatio="none" className={cn(styles.lines, "absolute inset-0 size-full")}>
            <path d={chart.yTicks.map((t) => `M0 ${t.y}H${PLOT_WIDTH}`).join("")} className={styles.grid} />
            {kind === "lead" && <path d={`M0 ${chart.y(0)}H${PLOT_WIDTH}`} className={styles.zero} />}
            <path d={`M${chart.xs[index]} 0V${height}`} className={styles.cursor} />
            {drawn.map((l) => (
              <path key={l.id} d={byId.get(l.id)!.path} className={styles[l.role]} />
            ))}
          </svg>
          {named.map((l) => {
            const v = l.values[index];
            return v === null || v === undefined ? null : (
              <i key={l.id} aria-hidden data-role={l.role} className={styles.dot} style={{ left: percent(chart.xs[index]), top: chart.y(v) }} />
            );
          })}
          <div aria-hidden className={styles.axis}>
            {chart.xTicks.map((t) => (
              <span key={t.label} className="absolute top-full mt-2 -translate-x-1/2" style={{ left: percent(t.x) }}>
                {t.label}
              </span>
            ))}
          </div>
          <div
            role="slider"
            tabIndex={0}
            aria-label={`${label}: gameweek`}
            aria-valuemin={gameweeks[0]}
            aria-valuemax={gameweeks[last]}
            aria-valuenow={gameweeks[index]}
            aria-valuetext={`Gameweek ${gameweeks[index]}: ${named.map((l) => `${l.name} ${at(l)}`).join(", ")}`}
            className={styles.plot}
            onKeyDown={onKeyDown}
            onBlur={() => setPicked(null)}
            onPointerDown={point}
            onPointerMove={point}
            onPointerLeave={(e) => e.pointerType !== "touch" && setPicked(null)}
          />
        </div>
        {names && (
          <>
            {/* Wide screens only: on a phone the key above names the picked-out lines. From each line's end to its name, which may have moved to make room. */}
            <svg aria-hidden viewBox={`0 0 14 ${height}`} fill="none" className="h-full w-3.5 flex-none stroke-field-line max-md:hidden">
              {drawn.map((l) => (
                <path key={l.id} d={`M1 ${byId.get(l.id)!.end[1]}L12 ${byId.get(l.id)!.labelY}`} />
              ))}
            </svg>
            <div aria-hidden className={cn(styles.names, "relative w-44 flex-none text-[13px] leading-none max-md:hidden")}>
              {drawn.map((l) => (
                <span key={l.id} className={l.role === "other" ? undefined : styles.picked} style={{ top: byId.get(l.id)!.labelY }}>
                  {l.name}
                </span>
              ))}
            </div>
          </>
        )}
      </div>
    </div>
  );
}

/** Every team's figure in every gameweek, for reading rather than looking. */
export function WeeksTable({ label, rows, gameweeks }: Readonly<{ label: string; rows: { id: number; name: string; cells: string[] }[]; gameweeks: readonly number[] }>) {
  return (
    <details>
      <summary className="btn cursor-pointer list-none [&::-webkit-details-marker]:hidden">Show as a table</summary>
      <div className="scroll-x mt-3" role="group" tabIndex={0} aria-label={`${label}, table`}>
        <table aria-label={label} className={`tbl ${styles.weeks}`}>
          <thead>
            <tr>
              <th scope="col">Team</th>
              {gameweeks.map((gw) => (
                <th key={gw} scope="col" className="num">
                  GW{gw}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id}>
                <th scope="row" className="text-fg!">
                  {r.name}
                </th>
                {r.cells.map((c, i) => (
                  <td key={gameweeks[i]} className="num">
                    {c}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  );
}
