// The Elite teams page's charts: small ownership charts, every manager's rank
// through the season, and the chips each has played and still holds. Server
// components with no hooks: inline SVG and HTML, no client JavaScript.
//
// The page is written several times in the export, so repeated parts are kept
// bare and styled from their container (elite-trends.module.css), and text
// with a number in it is one string rather than several.

import Link from "next/link";
import type { ChipState } from "@/lib/creators/chips";
import { RANK_PLOT, SPARK, type ChipPanel, type ChipSection, type OwnershipTrends, type RankChart, type TrendChart } from "@/lib/elite-trends";
import { cn } from "@/lib/utils";
import { Player } from "./creator-calls";
import css from "./elite-trends.module.css";

/** Links to the page's sections, as chips under the heading. */
export function JumpList({ links }: { links: { id: string; label: string }[] }) {
  return (
    <nav aria-label="On this page" className="mt-3">
      <ul className="flex flex-wrap gap-1.5">
        {links.map((l) => (
          <li key={l.id}>
            <a href={`#${l.id}`} className="chip chip-plain px-2.5! py-1.5! hover:text-brand">
              {l.label}
            </a>
          </li>
        ))}
      </ul>
    </nav>
  );
}

// ─── Ownership trends ───────────────────────────────────────────────────────

function Spark({ chart, trends }: { chart: TrendChart; trends: OwnershipTrends }) {
  return (
    <li>
      <h4>
        <Player player={chart} /> <small>{chart.club}</small>
      </h4>
      <div>
        <i aria-hidden="true">{trends.managers}</i>
        <i aria-hidden="true">0</i>
        <svg viewBox={`0 0 ${SPARK.width} ${SPARK.height}`} role="img" aria-label={chart.label}>
          <path d={`M0 ${SPARK.pad}H${SPARK.width}M0 ${SPARK.height - SPARK.pad}H${SPARK.width}`} />
          <path d={chart.area} />
          <path d={chart.line} />
          <circle cx={chart.dot[0]} cy={chart.dot[1]} r="3.5" />
        </svg>
      </div>
      <p aria-hidden="true">
        <span>{`GW${trends.from}: ${chart.start}`}</span>
        <span>
          {`GW${trends.to}: `}
          <b>{chart.end}</b>
        </span>
      </p>
    </li>
  );
}

/** Small charts on one scale: how many of the managers owned a player each gameweek. */
export function TrendsPanel({ trends }: { trends: OwnershipTrends }) {
  return (
    <section aria-labelledby="trends" className="panel p-4 md:p-5">
      <h2 id="trends" className="kicker">
        Trends · GW{trends.from} to GW{trends.to}
      </h2>
      <p className="mt-1.5 max-w-prose text-xs leading-normal text-subtle">
        How many of the {trends.managers} managers owned each player, gameweek by gameweek. Every chart runs from 0 to{" "}
        {trends.managers}, so they compare. A Free Hit team counts as the squad held before it.
      </p>
      <div className={css.sparks}>
        {trends.groups.map((group) => (
          <div key={group.title} className="m-0! mt-4! p-0!">
            <h3 className="text-[13px] text-fg2">{group.title}</h3>
            <ul className="mt-2 grid grid-cols-2 gap-4 md:gap-x-6 lg:grid-cols-4">
              {group.charts.map((chart) => (
                <Spark key={chart.name + chart.club} chart={chart} trends={trends} />
              ))}
            </ul>
          </div>
        ))}
      </div>
    </section>
  );
}

// ─── Rank through the season ────────────────────────────────────────────────

const percent = (value: number, of: number) => `${Math.round((value / of) * 1000) / 10}%`;

/**
 * Every manager's overall rank on a log scale. The plot stretches to the width
 * it has, so the text around it is HTML: on a phone only the picked-out lines
 * are named, and the table under the chart has everyone.
 */
export function RankChartPanel({ chart }: { chart: RankChart }) {
  const { width, height } = RANK_PLOT;
  const of = (group: "top" | "bottom" | null) => chart.lines.filter((l) => l.group === group);
  const picked = chart.lines.filter((l) => l.group);
  const leaders = (lines: typeof picked) => lines.map((l) => `M0 ${l.end[1]}L13 ${l.labelY}`).join("");
  const key = chart.highlighted > 1 ? ` ${chart.highlighted}` : "";
  return (
    <section aria-labelledby="ranks" className="panel p-4 md:p-5">
      <h2 id="ranks" className="kicker">
        Rank through the season
      </h2>
      <p className="mt-1.5 max-w-prose text-xs leading-normal text-subtle">
        Overall rank after each gameweek, best at the top. Each line down is ten times the rank above it, so a move
        from 20k to 10k shows as clearly as one from 2m to 1m.
      </p>
      <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-subtle">
        {(
          [
            [`Top${key} now`, css.top],
            [`Bottom${key} now`, css.bottom],
            ["Everyone else", css.muted],
          ] as const
        ).map(([label, group]) => (
          <li key={label} className="flex items-center gap-1.5">
            <svg aria-hidden="true" width="20" height="4" className={css.lines}>
              <g className={group}>
                <path d="M0 2H20" />
              </g>
            </svg>
            {label}
          </li>
        ))}
      </ul>

      <div className="mt-4 mb-7 flex" style={{ height }}>
        <div aria-hidden="true" className={cn(css.axis, "relative w-8 flex-none")}>
          {chart.yTicks.map((t) => (
            <span key={t.label} className="absolute right-1.5 -translate-y-1/2" style={{ top: t.y }}>
              {t.label}
            </span>
          ))}
        </div>
        <div className="relative min-w-0 flex-1">
          <svg viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none" role="img" aria-label={chart.label} className={cn(css.lines, "absolute inset-0 size-full")}>
            <path d={chart.yTicks.map((t) => `M0 ${t.y}H${width}`).join("")} className={css.grid} />
            {/* The picked-out lines last, over the rest. */}
            {([null, "bottom", "top"] as const).map((group) => (
              <g key={group} className={css[group ?? "muted"]}>
                {of(group).map((l) => (
                  <path key={l.id} d={l.line}>
                    <title>{l.name}</title>
                  </path>
                ))}
              </g>
            ))}
          </svg>
          <div aria-hidden="true" className={css.dots}>
            {picked.map((l) => (
              <i key={l.id} className={l.group === "bottom" ? css.bottom : undefined} style={{ left: percent(l.end[0], width), top: l.end[1] }} />
            ))}
          </div>
          <div aria-hidden="true" className={css.axis}>
            {chart.xTicks.map((t) => (
              <span key={t.label} className="absolute top-full mt-2 -translate-x-1/2" style={{ left: percent(t.x, width) }}>
                {t.label}
              </span>
            ))}
          </div>
        </div>
        <svg aria-hidden="true" viewBox={`0 0 16 ${height}`} fill="none" className="h-full w-4 flex-none stroke-subtle opacity-60">
          <path d={leaders(of(null))} className="max-md:hidden" />
          <path d={leaders(picked)} />
        </svg>
        <div aria-hidden="true" className={cn(css.names, "relative w-[8.5rem] flex-none text-[11px] leading-none md:w-44 md:text-xs md:leading-none")}>
          {chart.lines.map((l) => (
            <span key={l.id} className={l.group ? css.picked : undefined} style={{ top: l.labelY }}>
              <b>{l.name}</b>
              <small>{l.now}</small>
            </span>
          ))}
        </div>
      </div>

      <details>
        <summary className="cursor-pointer text-[13px] text-brand hover:underline">Show the ranks as a table</summary>
        <div className="mt-2 overflow-x-auto">
          <table className="tbl [&_td+td]:font-mono [&_td+td]:tabular-nums">
            <thead>
              <tr>
                <th scope="col">Manager</th>
                <th scope="col">Now</th>
                <th scope="col">Start</th>
                <th scope="col">Best</th>
                <th scope="col">Worst</th>
              </tr>
            </thead>
            <tbody>
              {chart.lines.map((l) => (
                <tr key={l.id}>
                  <td>{l.name}</td>
                  <td>{l.rank}</td>
                  <td>{l.first}</td>
                  <td>{l.best}</td>
                  <td>{l.worst}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </section>
  );
}

// ─── Chips ──────────────────────────────────────────────────────────────────

/** The tallest histogram bar, in px. */
const BAR_HEIGHT = 44;
/** Name who still has a chip only while they're few enough to read. */
const NAMED = 6;

function ChipTile({ panel, section }: { panel: ChipPanel; section: ChipSection }) {
  return (
    <li className="min-w-0 rounded-lg border border-line p-3">
      <h3 className="text-[13px] font-medium">{panel.label}</h3>
      <p className="mt-0.5 text-[13px] text-fg2">{panel.summary}</p>
      <div role="img" aria-label={panel.barsLabel} className={cn(css.bars, "mt-3")} style={{ gridTemplateColumns: `repeat(${panel.bars.length}, minmax(0, 1fr))` }}>
        {panel.bars.map(
          (n, i) =>
            n > 0 && (
              <span key={i} style={{ gridColumn: i + 1 }}>
                {n}
                <i style={{ height: Math.round((n / section.tallest) * BAR_HEIGHT) }} />
              </span>
            ),
        )}
      </div>
      <p aria-hidden="true" className={cn(css.axis, "mt-1 flex justify-between")}>
        <span>{`GW${section.from}`}</span>
        <span>{`GW${section.to}`}</span>
      </p>
      {panel.left.length > 0 && panel.left.length <= NAMED && (
        <p className="mt-2 text-xs leading-normal text-subtle">
          Still to play it: <span className="text-fg2">{panel.left.join(", ")}</span>
        </p>
      )}
    </li>
  );
}

function ChipCell({ chip }: { chip: ChipState }) {
  if (chip.state === "played")
    return (
      <>
        {`GW${chip.gameweek} `}
        <small>{`${chip.points} pts`}</small>
      </>
    );
  return chip.state === "left" ? <span className="chip chip-brand">To play</span> : <small>Not used</small>;
}

function ChipSet({ section }: { section: ChipSection }) {
  return (
    <>
      <ul className="mt-3 grid grid-cols-1 gap-2.5 sm:grid-cols-2 xl:grid-cols-4">
        {section.panels.map((p) => (
          <ChipTile key={p.name} panel={p} section={section} />
        ))}
      </ul>
      <div className="mt-4 overflow-x-auto">
        <table className={cn("tbl max-md:[&_td]:pr-2! max-md:[&_th]:pr-2!", css.cells)}>
          <thead>
            <tr>
              <th scope="col">Manager</th>
              {section.panels.map((p) => (
                <th key={p.name} scope="col">
                  <span className="max-md:hidden">{p.label}</span>
                  <abbr title={p.label} className="no-underline md:hidden">
                    {p.code}
                  </abbr>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {section.rows.map((row) => (
              <tr key={row.path}>
                <td>
                  <Link href={row.path} prefetch={false} className="hover:underline">
                    {row.name}
                  </Link>
                </td>
                {row.chips.map((chip, i) => (
                  <td key={i}>
                    <ChipCell chip={chip} />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

/** The set of chips in play, with the one before it folded away once it has gone. */
export function ChipsPanel({ sections: [current, ...earlier] }: { sections: ChipSection[] }) {
  return (
    <section aria-labelledby="chips" className="panel p-4 md:p-5">
      <h2 id="chips" className="kicker">
        Chips · {current.title}, GW{current.from} to GW{current.to}
      </h2>
      <p className="mt-1.5 max-w-prose text-xs leading-normal text-subtle">
        {current.note} The bars count these managers by the gameweek they played each chip. Points are that
        gameweek&apos;s total after any hit, not what the chip added.
      </p>
      <ChipSet section={current} />
      {earlier.map((section) => (
        <details key={section.title} className="mt-3">
          <summary className="cursor-pointer text-[13px] text-brand hover:underline">
            {section.title}, GW{section.from} to GW{section.to}
          </summary>
          <p className="mt-1.5 max-w-prose text-xs leading-normal text-subtle">{section.note}</p>
          <ChipSet section={section} />
        </details>
      ))}
    </section>
  );
}
