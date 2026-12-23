"use client";

import { useMemo, useState } from "react";
import {
  Area,
  Bar,
  CartesianGrid,
  ComposedChart,
  Line,
  Tooltip,
  XAxis,
  YAxis,
  type AxisDomain,
  type TooltipContentProps,
} from "recharts";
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
// card uses the slots in the same order. Grid, axes and text use the theme's
// tokens, so the charts follow light and dark with no JavaScript.
const S1 = "var(--viz-s1)";
const S2 = "var(--viz-s2)";
const S3 = "var(--viz-s3)";
const SURFACE = "var(--panel)";
const GRID = "var(--row-line)";
const AXIS = "var(--line)";
const INK = "var(--subtle)";

const CARD_CLASS = "panel px-3 pt-4 pb-3 md:px-4 md:pt-5";

// Fits "£10.0m" and "15.0m" with the tick gap.
const Y_AXIS_WIDTH = 54;
const X_AXIS_HEIGHT = 36;
const TICK = { fill: INK, fontSize: 11 };

type Mark = "bar" | "line" | "step" | "area";

interface Series {
  key: Exclude<keyof PlayerGameweek, "gameweek">;
  label: string;
  color: string;
  mark: Mark;
}

interface Panel {
  series: Series[];
  /** Plot height in px (the bottom panel adds the x-axis band). */
  height: number;
  yTickFormatter?: (value: number) => string;
  yDomain?: AxisDomain;
  tickCount?: number;
  allowDecimals?: boolean;
}

interface TooltipLine {
  label: string;
  value: string;
  /** Series colour; omitted for fields that are not plotted. */
  color?: string;
}

interface ChartSpec {
  id: string;
  title: string;
  panels: Panel[];
  tooltip: (row: PlayerGameweek) => TooltipLine[];
  wide?: boolean;
}

/** Price axis: whole £0.5m steps with a little headroom either side. */
const priceDomain: AxisDomain = ([min, max]) => [
  Math.max(0, Math.floor((min - 0.1) * 2) / 2),
  Math.ceil((max + 0.1) * 2) / 2,
];

const CHARTS: ChartSpec[] = [
  {
    id: "points",
    title: "Points per gameweek",
    wide: true,
    panels: [
      {
        series: [{ key: "points", label: "Points", color: S1, mark: "bar" }],
        height: 180,
        allowDecimals: false,
      },
      {
        series: [
          { key: "xg", label: "Expected goals (xG)", color: S2, mark: "line" },
          { key: "xa", label: "Expected assists (xA)", color: S3, mark: "line" },
        ],
        height: 120,
        yTickFormatter: (v) => formatNumber(v, 1),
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
        series: [{ key: "price", label: "Price", color: S1, mark: "step" }],
        height: 130,
        yTickFormatter: (v) => formatPrice(v),
        yDomain: priceDomain,
        allowDecimals: true,
      },
      {
        series: [{ key: "selected", label: "Owned by (managers)", color: S2, mark: "area" }],
        height: 130,
        yTickFormatter: formatCompact,
        yDomain: [0, "auto"],
        allowDecimals: false,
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
        series: [{ key: "bps", label: "Bonus points system (BPS)", color: S1, mark: "bar" }],
        height: 110,
        allowDecimals: false,
      },
      {
        series: [{ key: "bonus", label: "Bonus points", color: S2, mark: "bar" }],
        height: 70,
        // 0–3 a match; a double gameweek can reach 6.
        yDomain: ([, max]) => [0, Math.max(3, max)],
        tickCount: 4,
        allowDecimals: false,
      },
      {
        series: [
          { key: "defensiveContribution", label: "Defensive contribution", color: S3, mark: "bar" },
        ],
        height: 90,
        allowDecimals: false,
      },
    ],
    tooltip: (r) => [
      { label: "BPS", value: formatNumber(r.bps), color: S1 },
      { label: "Bonus", value: formatNumber(r.bonus), color: S2 },
      { label: "Defensive contribution", value: formatNumber(r.defensiveContribution), color: S3 },
    ],
  },
];

function Swatch({ color, mark }: Readonly<{ color: string; mark: Mark }>) {
  return mark === "bar" ? (
    <span aria-hidden className="inline-block size-2.5 rounded-sm" style={{ backgroundColor: color }} />
  ) : (
    <span aria-hidden className="inline-block h-0.5 w-3 rounded-full" style={{ backgroundColor: color }} />
  );
}

function TooltipBox({ gameweek, lines }: Readonly<{ gameweek: number; lines: TooltipLine[] }>) {
  return (
    <div role="status" className="min-w-44 rounded-md border border-line bg-panel px-3 py-2 text-sm text-fg shadow">
      <div className="mb-1 font-semibold">Gameweek {gameweek}</div>
      {lines.map((line) => (
        <div key={line.label} className="flex items-center gap-2">
          {line.color ? (
            <span
              aria-hidden
              className="inline-block size-2 rounded-full"
              style={{ backgroundColor: line.color }}
            />
          ) : (
            <span aria-hidden className="inline-block size-2" />
          )}
          <span className="text-subtle">{line.label}</span>
          <span className="ml-auto pl-3 font-mono font-semibold tabular-nums">{line.value}</span>
        </div>
      ))}
    </div>
  );
}

/** Recharts clones this element with the hovered gameweek's payload. */
function PanelTooltip({
  show,
  lines,
  active,
  payload,
}: Readonly<
  Partial<Pick<TooltipContentProps, "active" | "payload">> & {
    show: boolean;
    lines: ChartSpec["tooltip"];
  }
>) {
  if (!show || !active) return null;
  const row = payload?.[0]?.payload as PlayerGameweek | undefined;
  if (!row) return null;
  return <TooltipBox gameweek={row.gameweek} lines={lines(row)} />;
}

function renderSeries(s: Series) {
  switch (s.mark) {
    case "bar":
      return (
        <Bar
          key={s.key}
          dataKey={s.key}
          name={s.label}
          fill={s.color}
          maxBarSize={24}
          radius={[4, 4, 0, 0]}
          isAnimationActive={false}
        />
      );
    case "area":
      return (
        <Area
          key={s.key}
          dataKey={s.key}
          name={s.label}
          type="monotone"
          stroke={s.color}
          strokeWidth={2}
          fill={s.color}
          fillOpacity={0.1}
          dot={false}
          activeDot={{ r: 4, fill: s.color, stroke: SURFACE, strokeWidth: 2 }}
          isAnimationActive={false}
        />
      );
    default:
      return (
        <Line
          key={s.key}
          dataKey={s.key}
          name={s.label}
          type={s.mark === "step" ? "stepAfter" : "monotone"}
          stroke={s.color}
          strokeWidth={2}
          strokeLinecap="round"
          strokeLinejoin="round"
          dot={false}
          activeDot={{ r: 4, fill: s.color, stroke: SURFACE, strokeWidth: 2 }}
          isAnimationActive={false}
        />
      );
  }
}

/**
 * One card: panels stacked over a shared gameweek axis, each with its own
 * y-axis (no dual-axis plots). Hovering any panel moves the cursor in all of
 * them; the tooltip shows in the panel under the pointer.
 */
function ChartCard({ spec, history }: Readonly<{ spec: ChartSpec; history: PlayerGameweek[] }>) {
  const [activePanel, setActivePanel] = useState<number | null>(null);
  const last = spec.panels.length - 1;

  return (
    <section
      aria-labelledby={`chart-${spec.id}`}
      className={`${CARD_CLASS} ${spec.wide ? "lg:col-span-2" : ""}`}
    >
      <h2 id={`chart-${spec.id}`} className="kicker mb-3 px-1">
        {spec.title}
      </h2>
      <div className="space-y-2">
        {spec.panels.map((panel, i) => {
          const isLast = i === last;
          return (
            <div
              key={panel.series[0].key}
              onMouseEnter={() => setActivePanel(i)}
              onTouchStart={() => setActivePanel(i)}
              onFocus={() => setActivePanel(i)}
            >
              <ul className="mb-1 flex flex-wrap gap-x-4 gap-y-1 pl-11 text-xs text-subtle">
                {panel.series.map((s) => (
                  <li key={s.key} className="flex items-center gap-1.5">
                    <Swatch color={s.color} mark={s.mark} />
                    {s.label}
                  </li>
                ))}
              </ul>
              <ComposedChart
                responsive
                aria-label={`${panel.series.map((s) => s.label).join(", ")} by gameweek. The left and right arrow keys read each gameweek; "Show table" below has every figure.`}
                width="100%"
                height={panel.height + (isLast ? X_AXIS_HEIGHT : 0)}
                data={history}
                syncId={spec.id}
                margin={{ top: 4, right: 8, bottom: 0, left: 0 }}
                barCategoryGap="20%"
              >
                <CartesianGrid vertical={false} stroke={GRID} />
                <XAxis
                  dataKey="gameweek"
                  scale="band"
                  hide={!isLast}
                  height={X_AXIS_HEIGHT}
                  tick={TICK}
                  tickLine={false}
                  axisLine={{ stroke: AXIS }}
                  interval="preserveStartEnd"
                  minTickGap={6}
                  label={{
                    value: "Gameweek",
                    position: "insideBottom",
                    offset: 0,
                    fill: INK,
                    fontSize: 12,
                  }}
                />
                <YAxis
                  width={Y_AXIS_WIDTH}
                  tick={TICK}
                  tickLine={false}
                  axisLine={false}
                  tickFormatter={panel.yTickFormatter}
                  domain={panel.yDomain}
                  tickCount={panel.tickCount ?? Math.max(3, Math.round(panel.height / 40))}
                  allowDecimals={panel.allowDecimals}
                />
                <Tooltip
                  content={<PanelTooltip show={i === activePanel} lines={spec.tooltip} />}
                  cursor={{ stroke: INK, strokeWidth: 1 }}
                  isAnimationActive={false}
                  allowEscapeViewBox={{ x: false, y: true }}
                  wrapperStyle={{ zIndex: 10 }}
                />
                {panel.series.map(renderSeries)}
              </ComposedChart>
            </div>
          );
        })}
      </div>
    </section>
  );
}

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
    <div className="viz grid grid-cols-1 gap-3 md:gap-4 lg:grid-cols-2">
      {CHARTS.map((spec) => (
        <ChartCard key={spec.id} spec={spec} history={history} />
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
