"use client";

// The player page's key figures, next fixtures and season stat cards. Client
// components only to keep the pages small: there's a page per player (~700),
// and Next.js writes server-rendered elements into each page's payloads
// several times over, so the figures come in as short lists and are drawn
// here. They're still in the HTML. The elements carry almost no classes: the
// styles are on the containers (the shared .strip, and .nx and .sg in src/app/player-page.css).

import { Fx, FxKey } from "@/components/common/fx";
import { IntentLink } from "@/components/common/intent-link";
import { PATHS } from "@/lib/site";
import { ExpectedNote, usePriceKpi, type PlayerNow } from "./player-news";
import { STAT_GROUPS, type PlayerFixture, type PlayerKpi, type PlayerXp, type StatRow, type StatValue } from "./player-stat-groups";

/** The six key figures: the figure strip, which overlaps the band (`<Band overlap>`). */
export function PlayerKpis({ kpis, now }: Readonly<{ kpis: PlayerKpi[]; now: PlayerNow }>) {
  return (
    <dl className="strip">
      {usePriceKpi(kpis, now).map(([label, value, note, lead, tone]) => (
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

/**
 * The band's "one main thing": the club's next fixtures in the difficulty colours, each saying home or
 * away, and under them the model's estimate for the next gameweek (styles: .xp in player-page.css).
 * Either can be missing: the card is drawn when there is one of them.
 */
export function PlayerFixtures({ fixtures, now, xp, opinions }: Readonly<{ fixtures: PlayerFixture[]; now: PlayerNow; xp?: PlayerXp; /** His place and the creators' calls ("2nd of 80 forwards; creators: 3 buying"), linking to Second opinions. */ opinions?: string }>) {
  const listed = fixtures.length > 0;
  const Title = listed ? "h3" : "h2";
  return (
    <section aria-labelledby="next-fixtures" className="nx panel">
      {listed && (
        <>
          <h2 id="next-fixtures" className="kicker">
            {fixtures.length === 6 && fixtures.every((f) => f.length > 1) ? "Next six fixtures" : "Next fixtures"}
          </h2>
          <ol className="fx-weeks">
            {fixtures.map(([gameweek, opponent, home, difficulty, date], i) => (
              <li key={i}>
                <small>
                  <b>GW{gameweek}</b>
                  {opponent === undefined ? "No match" : date}
                </small>
                <Fx week={opponent === undefined ? [] : [{ opponent, home: home === 1, difficulty: difficulty! }]} />
              </li>
            ))}
          </ol>
          <FxKey />
        </>
      )}
      {xp && (
        <div className={listed ? "xp" : "xp only"}>
          <Title id={listed ? undefined : "next-fixtures"} className={listed ? undefined : "kicker"}>
            Expected points
          </Title>
          <dl>
            <div>
              <dt>GW{xp[0]}</dt>
              <dd>{xp[1].toFixed(1)}</dd>
            </div>
            {/* With one gameweek left the figure would only repeat the first. */}
            {xp[4] !== 1 && (
              <div>
                <dt>Next {xp[4] ?? 3}</dt>
                <dd>{xp[2].toFixed(1)}</dd>
              </div>
            )}
            <div>
              <dt>Start chance</dt>
              <dd>{xp[3] === null ? "No match" : `${xp[3]}%`}</dd>
            </div>
          </dl>
          <p>
            <ExpectedNote now={now}>{xp[4] === 1 ? "Estimates." : "Estimates, later gameweeks counting less."}</ExpectedNote>{" "}
            <IntentLink href={PATHS.projections}>How these are made and how they have done</IntentLink>
          </p>
          {opinions && (
            <p>
              <IntentLink href={PATHS.opinions}>Second opinions</IntentLink>: {opinions}
            </p>
          )}
        </div>
      )}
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
      <IntentLink href={`${PATHS.points}#terms`} className="more">
        What the words mean
      </IntentLink>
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
