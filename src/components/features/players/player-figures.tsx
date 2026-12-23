"use client";

// The player page's key figures, next fixtures and season stat cards. Client
// components only to keep the pages small: there's a page per player (~700),
// and Next.js writes server-rendered elements into each page's payloads
// several times over, so the figures come in as short lists and are drawn
// here. They're still in the HTML. The elements carry almost no classes: the
// styles are on the containers (.kps, .nx and .sg in src/app/player-page.css).

import { STAT_GROUPS, type PlayerFixture, type PlayerKpi, type StatRow, type StatValue } from "./player-stat-groups";

/** The six key figures: one divided strip that overlaps the band. */
export function PlayerKpis({ kpis }: Readonly<{ kpis: PlayerKpi[] }>) {
  return (
    <dl className="kps panel">
      {kpis.map(([label, value, note, lead, tone]) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd>{value}</dd>
          <dd>
            {lead && <b className={tone}>{lead}</b>}
            {note}
          </dd>
        </div>
      ))}
    </dl>
  );
}

/** The band's "one main thing": the club's next fixtures in the difficulty colours, each saying home or away. */
export function PlayerFixtures({ fixtures }: Readonly<{ fixtures: PlayerFixture[] }>) {
  return (
    <section aria-labelledby="next-fixtures" className="nx panel">
      <h2 id="next-fixtures" className="kicker">
        {fixtures.length === 6 ? "Next six fixtures" : "Next fixtures"}
      </h2>
      <ol>
        {fixtures.map(([gameweek, opponent, home, difficulty, date], i) => (
          <li key={i} className={`fx fdr-${difficulty <= 2 ? 2 : difficulty === 3 ? 3 : 4}`}>
            <small>{date ? `GW${gameweek}, ${date}` : `GW${gameweek}`}</small>
            <b>{opponent}</b>
            <small>{home ? "home" : "away"}</small>
          </li>
        ))}
      </ol>
      <p>
        <span className="fdr-2">1 to 2, easy</span>
        <span className="fdr-3">3, medium</span>
        <span className="fdr-4">4 to 5, hard</span>
      </p>
    </section>
  );
}

function Label({ prefix, label, abbr }: Readonly<StatRow>) {
  if (!abbr) return label;
  return (
    <>
      {prefix}
      <abbr title={abbr}>{label}</abbr>
    </>
  );
}

export function PlayerStatGroups({ values }: Readonly<{ values: StatValue[][] }>) {
  return (
    <section aria-labelledby="season-numbers">
      <h2 id="season-numbers" className="sec-title">
        The season in numbers
      </h2>
      <div className="sg">
        {STAT_GROUPS.map((g, i) => (
          <div key={g.title} className="panel">
            <h3 className="kicker">{g.title}</h3>
            <dl className="stats">
              {g.rows.map((row, j) => (
                <div key={j}>
                  <dt>
                    <Label {...row} />
                  </dt>
                  <dd>{values[i][j]}</dd>
                </div>
              ))}
            </dl>
          </div>
        ))}
      </div>
    </section>
  );
}
