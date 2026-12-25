// The Elite teams page's cards: what the tracked managers own beside overall
// ownership, each manager's week, and creators' calls beside what they did.
// Server components with no hooks: they ship no client JavaScript. Styles are
// in creators.css; rows and cells carry no classes of their own.

import Link from "next/link";
import type { ManagerLine, ManagerWeekLine, OwnedPlayer, OwnershipShift, OwnershipShifts, SaidDidLine, SeasonLine } from "@/lib/manager-pages";
import { Arrow, Player, PlayerChips, posClass, signClass, Tile } from "./creators-ui";

const DASH = <span className="cr-mut">—</span>;

/** "+70" as "70": the arrow beside it carries the direction. */
const unsigned = (text: string) => text.replace(/^[+−-]/, "");

/** A short list of players with their share here over overall ownership, as two bars. */
export function GapList({ id, title, players, managers }: { id: string; title: string; players: OwnedPlayer[]; managers: number }) {
  return (
    <section aria-labelledby={id} className="panel cr-card">
      <h3 id={id} className="kicker">
        {title}
      </h3>
      {players.length ? (
        <>
          <ul className="cr-rows">
            {players.map((p) => (
              <li key={p.name + p.club} className={posClass(p)}>
                <Tile player={p} />
                <span>
                  <Player player={p} /> <small>{p.club}</small>
                  <span className="cr-b2">
                    <span className="bar">
                      <span style={{ width: `${p.elite}%` }} />
                    </span>
                    <em>{`${p.elite}%`}</em>
                    <span className="bar">
                      <span style={{ width: `${Math.min(100, p.overall)}%` }} />
                    </span>
                    <em>{`${p.overall}%`}</em>
                  </span>
                </span>
                <span className={signClass[p.gapSign]}>
                  <Arrow sign={p.gapSign} signs />
                  {unsigned(p.gap)}
                </span>
              </li>
            ))}
          </ul>
          <p className="cr-key">
            <span>
              <i />
              these {managers.toLocaleString("en-GB")}, in the position&apos;s colour
            </span>
            <span>
              <i data-all="" />
              all FPL managers
            </span>
          </p>
        </>
      ) : (
        <p className="cr-note mt-2">None this week.</p>
      )}
    </section>
  );
}

function ShiftList({ id, title, sign, empty, players, of }: { id: string; title: string; sign: -1 | 1; empty: string; players: OwnershipShift[]; of: number }) {
  return (
    <section aria-labelledby={id} className="panel cr-card">
      <h3 id={id} className="kicker">
        <span className={signClass[sign]}>
          <Arrow sign={sign} />
        </span>
        {title}
      </h3>
      {players.length ? (
        <ul className="cr-rows">
          {players.map((p) => (
            <li key={p.name + p.club} className={posClass(p)}>
              <Tile player={p} />
              <span>
                <Player player={p} /> <small>{p.club}</small>
                {p.first && (
                  <p>
                    First: {p.first.managers.map((m, i) => (
                      <span key={m.path}>
                        {i > 0 && ", "}
                        <Link href={m.path} prefetch={false}>
                          {m.name}
                        </Link>
                      </span>
                    ))}
                    {p.first.more > 0 && ` and ${p.first.more} more`} (GW{p.first.gameweek})
                  </p>
                )}
              </span>
              <span>
                <span className="cr-mut">
                  {p.before} <span aria-hidden="true">→</span>
                  <span className="sr-only">to</span>{" "}
                </span>
                <span className={signClass[sign]}>{p.after}</span>
                <small>of {of}</small>
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="cr-note mt-2">{empty}</p>
      )}
    </section>
  );
}

/** The players these managers have moved to and from over the last few gameweeks, and who moved first. */
export function OwnershipShiftsPanel({ shifts }: { shifts: OwnershipShifts }) {
  return (
    <div className="cr-two">
      <ShiftList id="moving-in" title="Moving in" sign={1} empty="Nobody is on the way in." players={shifts.rising} of={shifts.managers} />
      <ShiftList id="moving-out" title="Moving out" sign={-1} empty="Nobody is on the way out." players={shifts.falling} of={shifts.managers} />
    </div>
  );
}

/** Every player at least two of the managers own, with overall ownership beside it. */
export function OwnershipTable({ players, managers }: { players: OwnedPlayer[]; managers: number }) {
  return (
    <div className="panel cr-card">
      <table aria-label="Players these managers own" className="cr-tblx cr-own">
        <thead>
          <tr>
            <th scope="col">Player</th>
            <th scope="col">These {managers} managers</th>
            <th scope="col">Everyone</th>
            <th scope="col">Difference</th>
            <th scope="col">Started</th>
            <th scope="col">Captain</th>
          </tr>
        </thead>
        <tbody>
          {players.map((p) => {
            const body = (
              <>
                <Tile player={p} />
                <span>
                  <b>{p.name}</b>
                  <small>
                    <span className="pos">{p.position}</span>
                    {p.club}
                  </small>
                </span>
              </>
            );
            return (
              <tr key={p.name + p.club} className={posClass(p)}>
                <th scope="row">
                  {p.path ? (
                    <Link href={p.path} prefetch={false}>
                      {body}
                    </Link>
                  ) : (
                    <a>{body}</a>
                  )}
                </th>
                <td>
                  <div>
                    <b>{`${p.elite}%`}</b>
                    <span className="bar">
                      <span style={{ width: `${p.elite}%` }} />
                    </span>
                    <small>{`${p.count} of ${managers}`}</small>
                  </div>
                </td>
                <td>
                  <div>
                    <b>{`${p.overall}%`}</b>
                    <span className="bar cr-all">
                      <span style={{ width: `${Math.min(100, p.overall)}%` }} />
                    </span>
                  </div>
                </td>
                <td className={signClass[p.gapSign]}>
                  <Arrow sign={p.gapSign} signs />
                  {unsigned(p.gap)}
                </td>
                <td>{p.started}</td>
                <td>{p.captained || DASH}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

const initials = (name: string) =>
  name
    .replace(/\(.*?\)/g, "")
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((word, _, words) => (words.length === 1 ? word.slice(0, 2) : word[0]))
    .join("")
    .toUpperCase();

/** One card per manager, best overall rank first: their week, chip, captain and moves. */
export function ManagerCards({ lines }: { lines: ManagerLine[] }) {
  return (
    <ul className="cr-three">
      {lines.map((line) => (
        <li key={line.url} className="panel cr-mc">
          <header>
            <span aria-hidden="true">{initials(line.name)}</span>
            <div>
              <h3>
                <Link href={line.path} prefetch={false}>
                  {line.name}
                </Link>
              </h3>
              {line.rank ? `Rank ${line.rank}` : "No rank yet"}
            </div>
            <p>
              <b>{line.points}</b>
              {line.hit > 0 ? <span className="cr-dn">{`after a −${line.hit} hit`}</span> : "points"}
            </p>
          </header>
          <dl>
            <div>
              <dt>Captain</dt>
              <dd>{line.captain ? <PlayerChips players={[line.captain]} /> : DASH}</dd>
            </div>
            {line.chip && (
              <div>
                <dt>Chip</dt>
                <dd>
                  <span className="pill">{line.chip}</span>
                </dd>
              </div>
            )}
            {line.out.length + line.in.length > 0 ? (
              <>
                <div>
                  <dt>
                    <span className="cr-dn" aria-hidden="true">
                      ▼{" "}
                    </span>
                    Out
                  </dt>
                  <dd>
                    <PlayerChips players={line.out} first={3} />
                  </dd>
                </div>
                <div>
                  <dt>
                    <span className="cr-up" aria-hidden="true">
                      ▲{" "}
                    </span>
                    In
                  </dt>
                  <dd>
                    <PlayerChips players={line.in} first={3} />
                  </dd>
                </div>
              </>
            ) : (
              <div>
                <dt>Moves</dt>
                <dd className="cr-mut">Kept the same squad</dd>
              </div>
            )}
          </dl>
        </li>
      ))}
    </ul>
  );
}

/** What was said beside what was done, as rows of a card. */
export function SaidDidRows({ line }: { line: Pick<SaidDidLine, "made" | "notMade" | "unannounced" | "captain"> }) {
  return (
    <dl className="cr-dl">
      {line.made && (
        <div>
          <dt>Made as said</dt>
          <dd>{line.made}</dd>
        </div>
      )}
      {line.notMade && (
        <div>
          <dt>Said, not made</dt>
          <dd>{line.notMade}</dd>
        </div>
      )}
      {line.unannounced && (
        <div>
          <dt>Made, not said</dt>
          <dd>{line.unannounced}</dd>
        </div>
      )}
      {line.captain && (
        <div>
          <dt>Captain</dt>
          <dd>{line.captain}</dd>
        </div>
      )}
    </dl>
  );
}

/** Creators' podcast calls beside the team they fielded, a card each. */
export function SaidDidCards({ lines }: { lines: SaidDidLine[] }) {
  return (
    <ul className="cr-three">
      {lines.map((line) => (
        <li key={line.creator} className="panel cr-card cr-sd">
          <span className="cr-badge" data-yes={line.asSaid ? "" : undefined}>
            <span aria-hidden="true">{line.asSaid ? "✓" : "⇄"}</span>
            {line.verdict}
          </span>
          <h3 className="kicker">{line.creator}</h3>
          {line.status === "provisional" && <p className="cr-note">from early thoughts</p>}
          <SaidDidRows line={line} />
        </li>
      ))}
    </ul>
  );
}

/** Each manager's season so far against the game's average, with their record in earlier seasons. */
export function SeasonTable({ lines, trendWeeks }: { lines: SeasonLine[]; trendWeeks: number }) {
  const recent = `Last ${trendWeeks} weeks`;
  return (
    <div className="panel cr-card">
      <table aria-label="Each manager's season" className="cr-tblx cr-stack cr-sea" style={{ "--recent": `"${recent}"` } as React.CSSProperties}>
        <thead>
          <tr>
            <th scope="col">Manager</th>
            <th scope="col">Points</th>
            <th scope="col">Rank</th>
            <th scope="col">{recent}</th>
            <th scope="col">Per week</th>
            <th scope="col">Weeks above</th>
            <th scope="col">Best week</th>
            <th scope="col">Hits</th>
            <th scope="col">Chips played</th>
            <th scope="col">Before this season</th>
          </tr>
        </thead>
        <tbody>
          {lines.map((line) => (
            <tr key={line.url}>
              <th scope="row">
                <Link href={line.path} prefetch={false}>
                  {line.name}
                </Link>
              </th>
              <td>{line.total}</td>
              <td>{line.rank ?? DASH}</td>
              <td className={signClass[line.rankGainSign]}>
                {line.rankGain ? (
                  <>
                    <Arrow sign={line.rankGainSign} signs />
                    {unsigned(line.rankGain)}
                  </>
                ) : (
                  DASH
                )}
              </td>
              <td className={signClass[line.perWeekSign]}>{line.perWeek}</td>
              <td>{line.weeksAbove}</td>
              <td>{line.best ?? DASH}</td>
              <td>{line.hits ? <span className="cr-dn">−{line.hits}</span> : DASH}</td>
              <td>{line.chips ?? DASH}</td>
              <td>{line.record ?? "first season"}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="cr-note mt-3">
        &quot;{recent}&quot; is places gained or lost in the overall rank. &quot;Per week&quot; is their gameweek score
        after hits against the game&apos;s average score, and &quot;Weeks above&quot; how often they beat it. Chips: WC
        Wildcard, FH Free Hit, BB Bench Boost, TC Triple Captain, each with its gameweek.
      </p>
    </div>
  );
}

/** One manager's season, newest gameweek first. */
export function WeeksTable({ weeks }: { weeks: ManagerWeekLine[] }) {
  return (
    <section aria-labelledby="weeks" className="panel cr-card">
      <h3 id="weeks" className="kicker">
        Gameweek by gameweek
      </h3>
      <table aria-labelledby="weeks" className="cr-tblx cr-fit cr-nums mt-2">
        <thead>
          <tr>
            <th scope="col">GW</th>
            <th scope="col">Points</th>
            <th scope="col">vs average</th>
            <th scope="col">Overall rank</th>
            <th scope="col">Chip</th>
          </tr>
        </thead>
        <tbody>
          {weeks.map((w) => (
            <tr key={w.gameweek}>
              <th scope="row">{w.gameweek}</th>
              <td>
                {w.points}
                {w.hit > 0 && <span className="cr-dn"> (−{w.hit})</span>}
              </td>
              <td className={signClass[w.diffSign]}>{w.diff ?? DASH}</td>
              <td>{w.rank ?? DASH}</td>
              <td>{w.chip ?? DASH}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}
