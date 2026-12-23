"use client";

import { POS_CLASS } from "@/components/common/pos";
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

// Series colours: the --viz-s* tokens in globals.css. Performance (points,
// price) is the first; ownership is the player's position colour (--pos, set
// by the card's pos-* class), never the points: red bars would read as bad
// news on every forward.
const S1 = "var(--viz-s1)";
const S2 = "var(--viz-s2)";
const S3 = "var(--viz-s3)";
const POSITION = "var(--pos,var(--viz-s2))";

/** The pos-* class (globals.css) by FPL's element_type; none for a manager (type 5). */

type Panels = ChartPanel<PlayerGameweek>[];
type Readout = (row: PlayerGameweek) => TooltipLine[];

const POINTS: Panels = [
  {
    series: [{ label: "Points", color: S1, mark: "bar", value: (r) => r.points }],
    height: 200,
    ticks: { count: 5, minStep: 1 },
    legend: false,
  },
  {
    series: [
      { label: "Expected goals (xG)", color: S2, mark: "line", value: (r) => r.xg },
      { label: "Expected assists (xA)", color: S3, mark: "line", value: (r) => r.xa },
    ],
    height: 130,
    ticks: { count: 3 },
    // At least 0.4, so a goalkeeper's 0.01 doesn't fill the chart.
    domain: (_, max) => [0, Math.max(0.4, max)],
  },
];
const pointsReadout: Readout = (r) => [
  { label: "Points", value: formatNumber(r.points) },
  { label: "Mins", value: formatNumber(r.minutes) },
  { label: "Goals", value: formatNumber(r.goals) },
  { label: "Assists", value: formatNumber(r.assists) },
  { label: "xG", value: formatNumber(r.xg, 2) },
  { label: "xA", value: formatNumber(r.xa, 2) },
];

const PRICE: Panels = [
  {
    series: [{ label: "Price", color: S1, mark: "step", value: (r) => r.price, format: formatPrice }],
    height: 150,
    // Whole £0.5m steps, with a little headroom either side.
    ticks: { count: 3, minStep: 0.5, steps: [1, 2, 5] },
    tickFormat: formatPrice,
    domain: (min, max) => [Math.max(0, min - 0.1), max + 0.1],
    legend: false,
  },
];
const priceReadout: Readout = (r) => [
  { label: "Price", value: formatPrice(r.price) },
  { label: "Net transfers", value: formatSigned(r.transfersBalance) },
];

const OWNERS: Panels = [
  {
    series: [{ label: "Owned by (managers)", color: POSITION, mark: "area", value: (r) => r.selected, format: formatCompact }],
    height: 150,
    ticks: { count: 3, minStep: 1 },
    tickFormat: formatCompact,
    legend: false,
  },
];
const ownersReadout: Readout = (r) => [{ label: "Managers", value: formatNumber(r.selected) }];

const BONUS: Panels = [
  {
    series: [{ label: "Bonus points system (BPS)", color: S1, mark: "bar", value: (r) => r.bps }],
    height: 120,
    ticks: { count: 3, minStep: 1 },
  },
  {
    series: [{ label: "Bonus points", color: S2, mark: "bar", value: (r) => r.bonus }],
    height: 84,
    ticks: { count: 4, minStep: 1 },
    // 0–3 a match; a double gameweek can reach 6.
    domain: (_, max) => [0, Math.max(3, max)],
  },
  {
    series: [{ label: "Defensive contribution", color: S3, mark: "bar", value: (r) => r.defensiveContribution }],
    height: 100,
    ticks: { count: 3, minStep: 1 },
  },
];
const bonusReadout: Readout = (r) => [
  { label: "BPS", value: formatNumber(r.bps) },
  { label: "Bonus", value: formatNumber(r.bonus) },
  { label: "Defensive contribution", value: formatNumber(r.defensiveContribution) },
];

/** Each column's `unit` follows the figure on a phone. Columns after `CORE` are left out there until "All figures" is pressed. */
const COLUMNS: { label: string; unit: string; value: (r: PlayerGameweek) => number; format: (r: PlayerGameweek) => string }[] = [
  { label: "Points", unit: "", value: (r) => r.points, format: (r) => formatNumber(r.points) },
  { label: "Mins", unit: "min", value: (r) => r.minutes, format: (r) => formatNumber(r.minutes) },
  { label: "Goals", unit: "goal", value: (r) => r.goals, format: (r) => formatNumber(r.goals) },
  { label: "Assists", unit: "assist", value: (r) => r.assists, format: (r) => formatNumber(r.assists) },
  { label: "xG", unit: "xG", value: (r) => r.xg, format: (r) => formatNumber(r.xg, 2) },
  { label: "xA", unit: "xA", value: (r) => r.xa, format: (r) => formatNumber(r.xa, 2) },
  { label: "Bonus", unit: "bonus", value: (r) => r.bonus, format: (r) => formatNumber(r.bonus) },
  { label: "BPS", unit: "BPS", value: (r) => r.bps, format: (r) => formatNumber(r.bps) },
  { label: "Def. con.", unit: "def. con.", value: (r) => r.defensiveContribution, format: (r) => formatNumber(r.defensiveContribution) },
  { label: "Price", unit: "", value: (r) => r.price, format: (r) => formatPrice(r.price) },
  { label: "Owned by", unit: "owner", value: (r) => r.selected, format: (r) => formatNumber(r.selected) },
  { label: "Net transfers", unit: "net transfers", value: (r) => r.transfersBalance, format: (r) => formatSigned(r.transfersBalance) },
];
const CORE = 7;

/** A unit that is a word the figure counts ("goal") takes an "s" unless the figure is 1. */
const COUNTED = new Set(["min", "goal", "assist", "owner"]);
const unitOf = (unit: string, value: number) => (COUNTED.has(unit) && value !== 1 ? `${unit}s` : unit);

/**
 * Every gameweek field as a table, latest first. Rendered only on request, in
 * the browser. On a phone each gameweek is two lines: the gameweek and its
 * points, then the figures that aren't zero with their names (`.gwt` in
 * player-page.css).
 */
function GameweekTable({ history }: Readonly<{ history: PlayerGameweek[] }>) {
  const [full, setFull] = useState(false);
  return (
    <>
      <table className={full ? "gwt full" : "gwt"}>
        <caption className="sr-only">Every gameweek&apos;s figures, latest first</caption>
        <thead>
          <tr>
            <th scope="col">Gameweek</th>
            {COLUMNS.map((c) => (
              <th key={c.label} scope="col">
                {c.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {[...history].reverse().map((r) => (
            <tr key={r.gameweek}>
              <th scope="row">
                <b>{r.gameweek}</b>
              </th>
              {COLUMNS.map((c, i) => (
                <td key={c.label} data-u={unitOf(c.unit, c.value(r))} className={[c.value(r) === 0 && "z", i >= CORE && "x"].filter(Boolean).join(" ") || undefined}>
                  {c.format(r)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      <button type="button" aria-pressed={full} onClick={() => setFull((v) => !v)} className="btn all">
        All figures
      </button>
    </>
  );
}

/**
 * All of the player page's per-gameweek charts. The history is passed to this
 * one client component so it is serialized into the page once. `owned` is the
 * share of the tracked managers and of all managers who own the player, when
 * the build has the managers' teams. `proven` is the larger, unnamed group of
 * managers with several top-10k finishes (/creators/teams/top-managers/).
 */
export default function PlayerCharts({
  packed,
  position,
  owned,
  proven,
}: Readonly<{
  packed: PackedPlayerGameweek[];
  position: number;
  owned?: [elite: number, managers: number, everyone: number];
  proven?: readonly [teams: number, percent: number];
}>) {
  const history = useMemo(() => unpackPlayerGameweeks(packed), [packed]);
  const [showTable, setShowTable] = useState(false);
  const positionClass = POS_CLASS[position];
  // The page only draws this with at least one gameweek.
  const prices = history.map((r) => r.price);
  const latest = history[history.length - 1];

  return (
    <>
      <section aria-labelledby="c-points">
        <h2 id="c-points" className="sec-title">
          Points, week by week
        </h2>
        <div className="panel">
          <GameweekCharts label="Points, week by week" panels={POINTS} rows={history} tooltip={pointsReadout} />
        </div>
      </section>
      <section aria-labelledby="c-price">
        <h2 id="c-price" className="sec-title">
          Price and owners
        </h2>
        <div className="two">
          <div className="panel">
            <h3 className="kicker">Price</h3>
            <GameweekCharts label="Price" panels={PRICE} rows={history} tooltip={priceReadout} />
            <dl className="mv">
              <div>
                <dt>Lowest</dt>
                <dd>{formatPrice(Math.min(...prices))}</dd>
              </div>
              <div>
                <dt>Highest</dt>
                <dd>{formatPrice(Math.max(...prices))}</dd>
              </div>
              <div>
                <dt>{`GW${latest.gameweek} transfers`}</dt>
                <dd>{formatSigned(latest.transfersBalance)}</dd>
              </div>
            </dl>
          </div>
          <div className={positionClass ? `panel ${positionClass}` : "panel"}>
            <h3 className="kicker">Managers who own him</h3>
            <GameweekCharts label="Managers who own him" panels={OWNERS} rows={history} tooltip={ownersReadout} />
            {owned && (
              <dl className="own">
                <dt>{`${owned[0]} of ${owned[1]} elite teams`}</dt>
                <dd>
                  <span className="bar">
                    <span style={{ width: `${(owned[0] / owned[1]) * 100}%` }} />
                  </span>
                </dd>
                <dd>{`${formatNumber((owned[0] / owned[1]) * 100)}%`}</dd>
                {proven && (
                  <>
                    <dt>{`${proven[0]} proven managers`}</dt>
                    <dd>
                      <span className="bar">
                        <span style={{ width: `${proven[1]}%` }} />
                      </span>
                    </dd>
                    <dd>{`${proven[1]}%`}</dd>
                  </>
                )}
                <dt>All managers</dt>
                <dd>
                  <span className="bar">
                    <span style={{ width: `${owned[2]}%` }} />
                  </span>
                </dd>
                <dd>{`${formatNumber(owned[2], 1)}%`}</dd>
              </dl>
            )}
          </div>
        </div>
      </section>
      <section aria-labelledby="c-bonus">
        <h2 id="c-bonus" className="sec-title">
          Bonus and defensive work
        </h2>
        <div className="panel">
          <GameweekCharts label="Bonus, BPS and defensive contribution" panels={BONUS} rows={history} tooltip={bonusReadout} />
        </div>
      </section>
      <section aria-labelledby="c-table">
        <div className="sh">
          <h2 id="c-table" className="sec-title">
            Gameweek by gameweek
          </h2>
          <button type="button" aria-expanded={showTable} onClick={() => setShowTable((v) => !v)} className="btn">
            {showTable ? "Hide table" : "Show table"}
          </button>
        </div>
        {showTable && (
          <div className="panel">
            <GameweekTable history={history} />
          </div>
        )}
      </section>
    </>
  );
}
