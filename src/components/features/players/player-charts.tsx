"use client";

import { useMemo, useState } from "react";
import { GameweekCharts, type ChartPanel, type TooltipLine } from "@/components/common/gameweek-charts";
import {
  unpackPlayerGameweeks,
  type PackedPlayerGameweek,
  type PlayerGameweek,
} from "@/lib/fpl/transforms";
import {
  formatCompact,
  formatNumber,
  formatPrice,
  formatSigned,
} from "./player-format";

// Series colours: the --viz-s* tokens in globals.css (the accent, amber and
// blue, validated as a set for colour-blind separation in both themes). Each
// card uses the slots in the same order.
const S1 = "var(--viz-s1)";
const S2 = "var(--viz-s2)";
const S3 = "var(--viz-s3)";

const CARD_CLASS = "panel px-3 pt-4 pb-3 md:px-4 md:pt-5";

interface ChartSpec {
  id: string;
  title: string;
  panels: ChartPanel<PlayerGameweek>[];
  tooltip: (row: PlayerGameweek) => TooltipLine[];
  wide?: boolean;
}

const CHARTS: ChartSpec[] = [
  {
    id: "points",
    title: "Points per gameweek",
    wide: true,
    panels: [
      {
        series: [{ label: "Points", color: S1, mark: "bar", value: (r) => r.points }],
        height: 180,
        ticks: { count: 5, minStep: 1 },
      },
      {
        series: [
          { label: "Expected goals (xG)", color: S2, mark: "line", value: (r) => r.xg },
          { label: "Expected assists (xA)", color: S3, mark: "line", value: (r) => r.xa },
        ],
        height: 120,
        ticks: { count: 3 },
        tickFormat: (v) => formatNumber(v, 1),
        // At least 0.4, so a goalkeeper's 0.01 doesn't fill the chart.
        domain: (_, max) => [0, Math.max(0.4, max)],
      },
    ],
    tooltip: (r) => [
      { label: "Points", value: formatNumber(r.points), color: S1 },
      { label: "Minutes", value: formatNumber(r.minutes) },
      { label: "Goals", value: formatNumber(r.goals) },
      { label: "Assists", value: formatNumber(r.assists) },
      { label: "xG", value: formatNumber(r.xg, 2), color: S2 },
      { label: "xA", value: formatNumber(r.xa, 2), color: S3 },
    ],
  },
  {
    id: "price",
    title: "Price and ownership",
    panels: [
      {
        series: [{ label: "Price", color: S1, mark: "step", value: (r) => r.price, format: formatPrice }],
        height: 130,
        // Whole £0.5m steps, with a little headroom either side.
        ticks: { count: 3, minStep: 0.5, steps: [1, 2, 5] },
        tickFormat: formatPrice,
        domain: (min, max) => [Math.max(0, min - 0.1), max + 0.1],
      },
      {
        series: [
          { label: "Owned by (managers)", color: S2, mark: "area", value: (r) => r.selected, format: formatCompact },
        ],
        height: 130,
        ticks: { count: 3, minStep: 1 },
        tickFormat: formatCompact,
      },
    ],
    tooltip: (r) => [
      { label: "Price", value: formatPrice(r.price), color: S1 },
      { label: "Owned by", value: formatNumber(r.selected), color: S2 },
      { label: "Net transfers", value: formatSigned(r.transfersBalance) },
    ],
  },
  {
    id: "bonus",
    title: "Bonus, BPS and defensive contribution",
    panels: [
      {
        series: [{ label: "Bonus points system (BPS)", color: S1, mark: "bar", value: (r) => r.bps }],
        height: 110,
        ticks: { count: 3, minStep: 1 },
      },
      {
        series: [{ label: "Bonus points", color: S2, mark: "bar", value: (r) => r.bonus }],
        height: 70,
        ticks: { count: 4, minStep: 1 },
        // 0–3 a match; a double gameweek can reach 6.
        domain: (_, max) => [0, Math.max(3, max)],
      },
      {
        series: [
          { label: "Defensive contribution", color: S3, mark: "bar", value: (r) => r.defensiveContribution },
        ],
        height: 90,
        ticks: { count: 3, minStep: 1 },
      },
    ],
    tooltip: (r) => [
      { label: "BPS", value: formatNumber(r.bps), color: S1 },
      { label: "Bonus", value: formatNumber(r.bonus), color: S2 },
      { label: "Defensive contribution", value: formatNumber(r.defensiveContribution), color: S3 },
    ],
  },
];

// The cells take their styles from the table. Plain elements, not
// components/ui/table, which would bring tailwind-merge to every player page.
const TABLE_CLASS =
  "w-full caption-bottom font-mono text-xs tabular-nums " +
  "[&_tr]:border-b [&_tr]:transition-colors [&_tr:hover]:bg-muted/50 [&_tbody_tr:last-child]:border-0 " +
  "[&_:is(th,td)]:text-right [&_:is(th,td)]:align-middle [&_:is(th,td)]:whitespace-nowrap [&_:is(th,td):first-child]:text-left " +
  "[&_th]:h-10 [&_th]:px-2 [&_th]:font-medium [&_th]:text-subtle [&_td]:p-2";

/** Every gameweek field as a table. Rendered only on request, in the browser. */
function GameweekTable({ history }: Readonly<{ history: PlayerGameweek[] }>) {
  const columns: { label: string; value: (r: PlayerGameweek) => string }[] = [
    { label: "GW", value: (r) => String(r.gameweek) },
    { label: "Pts", value: (r) => formatNumber(r.points) },
    { label: "Mins", value: (r) => formatNumber(r.minutes) },
    { label: "G", value: (r) => formatNumber(r.goals) },
    { label: "A", value: (r) => formatNumber(r.assists) },
    { label: "xG", value: (r) => formatNumber(r.xg, 2) },
    { label: "xA", value: (r) => formatNumber(r.xa, 2) },
    { label: "Bonus", value: (r) => formatNumber(r.bonus) },
    { label: "BPS", value: (r) => formatNumber(r.bps) },
    { label: "DefCon", value: (r) => formatNumber(r.defensiveContribution) },
    { label: "Price", value: (r) => formatPrice(r.price) },
    { label: "Owned by", value: (r) => formatNumber(r.selected) },
    { label: "Net transfers", value: (r) => formatSigned(r.transfersBalance) },
  ];
  return (
    <div className="relative w-full overflow-x-auto" tabIndex={0} role="group" aria-label="Every gameweek's figures">
      <table className={TABLE_CLASS}>
        <thead>
          <tr>
            {columns.map((c) => (
              <th key={c.label} scope="col">{c.label}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {history.map((r) => (
            <tr key={r.gameweek}>
              {columns.map((c) => (
                <td key={c.label}>{c.value(r)}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/**
 * All of the player page's per-gameweek charts. The history is passed to this
 * one client component so it is serialized into the page once.
 */
export default function PlayerCharts({ packed }: Readonly<{ packed: PackedPlayerGameweek[] }>) {
  const history = useMemo(() => unpackPlayerGameweeks(packed), [packed]);
  const [showTable, setShowTable] = useState(false);

  return (
    <div className="grid grid-cols-1 gap-3 md:gap-4 lg:grid-cols-2">
      {CHARTS.map((spec) => (
        <section
          key={spec.id}
          aria-labelledby={`chart-${spec.id}`}
          className={spec.wide ? `${CARD_CLASS} lg:col-span-2` : CARD_CLASS}
        >
          <h2 id={`chart-${spec.id}`} className="kicker mb-3 px-1">
            {spec.title}
          </h2>
          <GameweekCharts label={spec.title} panels={spec.panels} rows={history} tooltip={spec.tooltip} />
        </section>
      ))}
      <section aria-label="Gameweek table" className={`${CARD_CLASS} lg:col-span-2`}>
        <div className="flex items-center justify-between gap-4 px-1">
          <h2 className="kicker">Gameweek by gameweek</h2>
          <button type="button" aria-expanded={showTable} onClick={() => setShowTable((v) => !v)} className="btn">
            {showTable ? "Hide table" : "Show table"}
          </button>
        </div>
        {showTable && (
          <div className="mt-4">
            <GameweekTable history={history} />
          </div>
        )}
      </section>
    </div>
  );
}
