// The season records on the Elite teams and manager pages: captaincy, and
// creators' podcast calls beside what they did. Server components with no
// hooks: they ship no client JavaScript.

import Link from "next/link";
import type { CaptaincyLine, CaptaincyPage, DifferedStat, ManagerCaptaincy, SaidDidHistory, SaidDidRecordLine, SaidDidSeason } from "@/lib/elite-records";
import { Shirt } from "@/components/common/shirt";
import { Arrow, Player, Sec, signClass } from "./creators-ui";
import { SaidDidRows } from "./elite-teams";
import { RowToggle } from "./row-toggle";

const DASH = <span className="cr-mut">—</span>;

/** "+12" as "12": the arrow beside it carries the direction. */
const unsigned = (text: string) => text.replace(/^[+−-]/, "");

const ESCAPES: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" };
const esc = (text: string) => text.replace(/[&<>"]/g, (c) => ESCAPES[c]);

// The grid has a cell per manager per gameweek (over 600 by May). In the page's
// RSC payload a React element costs about three times its HTML, so each row is
// written as one HTML string (every value escaped) and a plain cell carries no
// class: the styles live on the table (.cr-grid in creators.css). data-d marks
// a captain who wasn't the group's choice: 1 gained, -1 cost, 0 level or no
// result yet. On a phone each row becomes the manager's name over their
// gameweeks as chips, newest first, and opens from three to all.
function CaptaincyGrid({ captaincy }: { captaincy: CaptaincyPage }) {
  const { gameweeks, lines, key } = captaincy;
  // The phone layout numbers the cells by counting down from the newest gameweek, which needs them to be consecutive.
  const newest = gameweeks[0]?.gameweek ?? 0;
  const counted = gameweeks.every((gw, i) => gw.gameweek === newest - i);
  const all = (name: string) =>
    counted ? `<button type="button" aria-expanded="true" aria-label="${esc(`All gameweeks: ${name}`)}">All ${gameweeks.length}</button>` : "";
  const row = (head: string, name: string, cells: string[]) => ({ __html: `<th scope="row">${head}${all(name)}</th>${cells.join("")}` });
  const plain = (text: string | null) => `<td>${esc(text ?? "—")}</td>`;
  const table = (
    <table className="cr-grid" style={{ "--gw": newest + 1 } as React.CSSProperties}>
      <caption className="sr-only">Each manager&apos;s captain and his points by gameweek, newest first</caption>
      <thead>
        <tr>
          <th scope="col">Manager</th>
          {gameweeks.map((gw) => (
            <th key={gw.gameweek} scope="col">{`GW${gw.gameweek}`}</th>
          ))}
        </tr>
      </thead>
      <tbody>
        {lines.map((line) => (
          <tr
            key={line.id}
            dangerouslySetInnerHTML={row(
              `<a href="${esc(line.path)}">${esc(line.name)}</a>`,
              line.name,
              line.cells.map((cell) =>
                cell ? `<td${cell.differed === null ? "" : ` data-d="${cell.differed}"`}>${esc(cell.text)}${cell.triple ? "<sup>TC</sup>" : ""}</td>` : plain(null),
              ),
            )}
          />
        ))}
      </tbody>
      <tfoot>
        <tr dangerouslySetInnerHTML={row("Group’s choice", "the group’s choice", gameweeks.map((gw) => plain(gw.cohort)))} />
        <tr dangerouslySetInnerHTML={row("Whole game", "the whole game", gameweeks.map((gw) => plain(gw.game)))} />
      </tfoot>
    </table>
  );
  return (
    <>
      {counted ? (
        <RowToggle label="Captains by gameweek">{table}</RowToggle>
      ) : (
        <div className="cr-scroll" tabIndex={0} role="group" aria-label="Captains by gameweek">
          {table}
        </div>
      )}
      <ul className="cr-codes" aria-label="Player codes">
        {key.map((p) => (
          <li key={p.code}>
            <b>{p.code}</b> <Player player={p} />
          </li>
        ))}
      </ul>
    </>
  );
}

/** "+12 (3)": the points gained by differing, and in how many gameweeks. */
function Differed({ stat }: { stat: DifferedStat }) {
  if (stat.weeks === 0) return DASH;
  return (
    <>
      <span className={signClass[stat.sign]}>
        <Arrow sign={stat.sign} />
        {unsigned(stat.gain)}
      </span>{" "}
      <span className="cr-mut">({stat.weeks})</span>
    </>
  );
}

function CaptaincyTable({ lines }: { lines: CaptaincyLine[] }) {
  return (
    <table className="cr-tblx cr-stack cr-cap cr-wrap mt-2">
      <thead>
        <tr>
          <th scope="col">Manager</th>
          <th scope="col">Points</th>
          <th scope="col">Per GW</th>
          <th scope="col">vs group</th>
          <th scope="col">vs whole game</th>
          <th scope="col">Best against the group</th>
          <th scope="col">Worst</th>
          <th scope="col">Most captained</th>
        </tr>
      </thead>
      <tbody>
        {lines.map((line) => (
          <tr key={line.id}>
            <th scope="row">
              <Link href={line.path} prefetch={false}>
                {line.name}
              </Link>
            </th>
            <td>{line.points}</td>
            <td>{line.average ?? DASH}</td>
            <td>
              <Differed stat={line.vsCohort} />
            </td>
            <td>
              <Differed stat={line.vsGame} />
            </td>
            <td>{line.best ?? DASH}</td>
            <td>{line.worst ?? DASH}</td>
            <td>{line.favourites}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** Who every manager captained each gameweek, each one's record, and how the group split. */
export function CaptaincyPanel({ captaincy }: { captaincy: CaptaincyPage }) {
  return (
    <Sec
      id="captaincy"
      title="Who had the armband"
      note={
        <>
          Each gameweek&apos;s captain and his own points, not doubled. A filled cell went against the group&apos;s
          most-captained player: <span className="cr-swatch" data-d="1">▲ scored more</span>,{" "}
          <span className="cr-swatch" data-d="-1">▼ less</span>, <span className="cr-swatch">= the same, or no result yet</span>.{" "}
          <b>TC</b> is a Triple Captain.
        </>
      }
    >
      <div className="panel cr-card">
        <CaptaincyGrid captaincy={captaincy} />
      </div>

      <section aria-labelledby="captaincy-record" className="panel cr-card">
        <h3 id="captaincy-record" className="kicker">
          Each manager&apos;s record
        </h3>
        <CaptaincyTable lines={captaincy.lines} />
        <p className="cr-note mt-3">
          Settled gameweeks only. &quot;vs group&quot; and &quot;vs whole game&quot; are the points gained or lost by
          captaining someone other than the most-captained player, here and in the whole game, with the number of gameweeks
          they did in brackets. When a captain didn&apos;t play, the vice-captain counts. A few weeks decide these numbers:
          read them as a story, not a skill rating.
        </p>

        <details className="cr-more mt-4">
          <summary>How the group split each gameweek</summary>
          <table className="cr-tblx cr-wrap cr-fit">
            <thead>
              <tr>
                <th scope="col">GW</th>
                <th scope="col">Captains, with how many had him and his points</th>
              </tr>
            </thead>
            <tbody>
              {captaincy.gameweeks.map((gw) => (
                <tr key={gw.gameweek}>
                  <th scope="row">{gw.gameweek}</th>
                  <td>
                    {gw.split.map((p, i) => (
                      <span key={i}>
                        {i > 0 && " · "}
                        {p.name} <b>{p.count}</b>
                        {p.points !== null && <span className="cr-mut">{` (${p.points} pts)`}</span>}
                      </span>
                    ))}
                    {!gw.settled && <span className="cr-mut"> · no result yet</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </details>
      </section>
    </Sec>
  );
}

const gameweeksSoFar = (n: number) => `${n} ${n === 1 ? "gameweek" : "gameweeks"} so far`;

function RecordCells({ line }: { line: SaidDidSeason["total"] }) {
  return (
    <>
      <td>{line.asSaid}</td>
      <td>{line.final ?? DASH}</td>
      <td>{line.provisional ?? DASH}</td>
      <td>{line.captainKept ?? DASH}</td>
      <td>{line.made}</td>
      <td>{line.notMade}</td>
      <td>{line.unannounced}</td>
    </>
  );
}

/** How often each creator did what their podcast said, over every gameweek that can be compared. */
export function SaidDidSeasonPanel({ season }: { season: SaidDidSeason }) {
  return (
    <section aria-labelledby="said-did-season" className="panel cr-card">
      <h3 id="said-did-season" className="kicker">
        Said and did this season · {gameweeksSoFar(season.gameweeks)}
      </h3>
      <table className="cr-tblx cr-stack cr-sds cr-nums mt-2">
        <thead>
          <tr>
            <th scope="col">Creator</th>
            <th scope="col">As said</th>
            <th scope="col">Final teams</th>
            <th scope="col">Early thoughts</th>
            <th scope="col">Captain kept</th>
            <th scope="col">Moves as said</th>
            <th scope="col">Said, not made</th>
            <th scope="col">Made, not said</th>
          </tr>
        </thead>
        <tbody>
          {season.lines.map((line: SaidDidRecordLine) => (
            <tr key={line.id}>
              <th scope="row">
                <Link href={line.path} prefetch={false}>
                  {line.name}
                </Link>
              </th>
              <RecordCells line={line} />
            </tr>
          ))}
          {season.lines.length > 1 && (
            <tr data-total="">
              <th scope="row">Everyone</th>
              <RecordCells line={season.total} />
            </tr>
          )}
        </tbody>
      </table>
      <p className="cr-note mt-3">
        &quot;As said&quot; is the calls they followed exactly: every move, the captain, and nothing else. It is split by
        whether the podcast gave a final team or early thoughts. Moves count players, so one transfer is two: one out, one
        in. Wildcard and Free Hit weeks aren&apos;t compared.{" "}
        {season.gameweeks < 5 && "This is a very small sample: it grows with each gameweek of calls."}
      </p>
    </section>
  );
}

/** One manager's captains, newest first, beside the group's choice. */
export function ManagerCaptaincyPanel({ captaincy }: { captaincy: ManagerCaptaincy }) {
  const { vsCohort, vsGame } = captaincy;
  return (
    <section aria-labelledby="captaincy" className="panel cr-card">
      <h3 id="captaincy" className="kicker">
        Captaincy
      </h3>
      {captaincy.scored > 0 && (
        <p className="cr-note">
          {captaincy.points} captain points in {captaincy.scored} settled {captaincy.scored === 1 ? "gameweek" : "gameweeks"} (
          {captaincy.average} each, not doubled). Went against the group&apos;s choice in {vsCohort.weeks}
          {vsCohort.weeks > 0 && (
            <>
              , for <b className={signClass[vsCohort.sign]}>{vsCohort.gain}</b>
            </>
          )}
          , and against the whole game&apos;s in {vsGame.weeks}
          {vsGame.weeks > 0 && (
            <>
              , for <b className={signClass[vsGame.sign]}>{vsGame.gain}</b>
            </>
          )}
          .
        </p>
      )}
      <table className="cr-tblx cr-fit cr-mcap mt-2">
        <thead>
          <tr>
            <th scope="col">GW</th>
            <th scope="col">Captain</th>
            <th scope="col">Points</th>
            <th scope="col">vs group</th>
          </tr>
        </thead>
        <tbody>
          {captaincy.weeks.map((w) => (
            <tr key={w.gameweek}>
              <th scope="row">{w.gameweek}</th>
              <td>
                <span className="cr-chips">
                  <span>
                    <Shirt club={w.captain.club ?? ""} size={20} />
                    <Player player={w.captain} />
                  </span>
                </span>
                {w.triple && <b className="ml-1.5 text-xs text-gold">TC</b>}
                {w.replaced && <span className="cr-mut block text-sm">{`vice: ${w.replaced} didn't play`}</span>}
              </td>
              <td>{w.points ?? DASH}</td>
              <td>
                {w.against ? (
                  <>
                    {w.against.gain !== null && (
                      <b className={signClass[w.against.sign]}>
                        <Arrow sign={w.against.sign} />
                        {unsigned(w.against.gain)}{" "}
                      </b>
                    )}
                    <span className="cr-mut">v {w.against.player}</span>
                  </>
                ) : (
                  <span className="cr-mut">same</span>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

/** One creator's podcast calls beside the team they fielded, newest first: a card per gameweek. */
export function SaidDidHistoryPanel({ history }: { history: SaidDidHistory }) {
  return (
    <Sec
      id="said-did"
      title={`Said and did: ${gameweeksSoFar(history.weeks.length)}`}
      note={`What they said on their podcast beside the team they fielded: ${history.record.asSaid} followed exactly. Early thoughts often change before the deadline, and Wildcard and Free Hit weeks aren't compared.`}
    >
      <ul className="cr-three">
        {history.weeks.map((w) => (
          <li key={w.gameweek} className="panel cr-card cr-sd">
            <span className="cr-badge" data-yes={w.asSaid ? "" : undefined}>
              <span aria-hidden="true">{w.asSaid ? "✓" : "⇄"}</span>
              {w.verdict}
            </span>
            <h3 className="kicker">Gameweek {w.gameweek}</h3>
            <p className="cr-note">from {w.status === "final" ? "their final team" : "early thoughts"}</p>
            <SaidDidRows line={w} />
          </li>
        ))}
      </ul>
    </Sec>
  );
}
