"use client";

// The player page's KPI tiles and season stat panels. Client components only
// to keep the pages small: there's a page per player (~700), and Next.js
// writes server-rendered elements into each page's payloads several times
// over, so the figures come in as short lists and are drawn here. They're
// still in the HTML.

import { STAT_GROUPS, type PlayerKpi, type StatRow, type StatValue } from "./player-stat-groups";

export function PlayerKpis({ kpis }: Readonly<{ kpis: PlayerKpi[] }>) {
  return (
    <dl className="grid grid-cols-2 gap-2 md:grid-cols-[repeat(auto-fit,minmax(140px,1fr))] md:gap-2.5">
      {kpis.map(([label, value, note, className]) => (
        <div key={label} className="kpi">
          <dt>{label}</dt>
          <dd className={className}>{value}</dd>
          <dd>{note}</dd>
        </div>
      ))}
    </dl>
  );
}

function Label({ prefix, label, abbr }: Readonly<StatRow>) {
  if (!abbr) return label;
  return (
    <>
      {prefix}
      <abbr title={abbr} className="no-underline">
        {label}
      </abbr>
    </>
  );
}

export function PlayerStatGroups({ values }: Readonly<{ values: StatValue[][] }>) {
  return (
    <div className="grid gap-3 md:grid-cols-[repeat(auto-fit,minmax(230px,1fr))] md:gap-4">
      {STAT_GROUPS.map((g, i) => (
        <section key={g.title} className="panel px-4 py-3.5 md:px-5 md:py-[18px]">
          <h2 className="kicker">{g.title}</h2>
          <dl className="stats mt-1.5 grid grid-cols-2 gap-x-4 md:mt-2.5 md:grid-cols-1">
            {g.rows.map((row, j) => (
              <div key={j}>
                <dt>
                  <Label {...row} />
                </dt>
                <dd>{values[i][j]}</dd>
              </div>
            ))}
          </dl>
        </section>
      ))}
    </div>
  );
}
