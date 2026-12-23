// The season records on the Elite teams and manager pages: captaincy, and
// creators' podcast calls beside what they did. Server components with no
// hooks: they ship no client JavaScript.

import Link from "next/link";
import type { CaptaincyLine, CaptaincyPage, DifferedStat, ManagerCaptaincy, SaidDidHistory, SaidDidRecordLine, SaidDidSeason } from "@/lib/elite-records";
import { cn } from "@/lib/utils";
import { Player } from "./creator-calls";

const TONE = { [-1]: "text-danger", 0: "text-subtle", 1: "text-brand" } as const;
const DASH = <span className="text-subtle">—</span>;

// The grid has a cell per manager per gameweek (over 600 by May), so its styles
// live on the table and a plain cell carries no class. data-d marks a captain
// who wasn't the group's choice: 1 gained, -1 cost, 0 level or no result yet.
const gridClass =
  "w-max border-separate border-spacing-x-0.5 border-spacing-y-0 font-mono text-[11px] whitespace-nowrap tabular-nums " +
  "[&_td]:rounded [&_td]:px-1.5 [&_td]:py-1 [&_th]:px-1.5 [&_th]:py-1 [&_th]:text-left [&_th]:font-normal [&_thead]:text-subtle " +
  "[&_tr>:first-child]:sticky [&_tr>:first-child]:left-0 [&_tr>:first-child]:z-10 [&_tr>:first-child]:bg-panel [&_tr>:first-child]:pl-0 " +
  "[&_tbody_th]:max-w-28 [&_tbody_th]:truncate [&_tbody_th]:font-sans [&_tbody_th]:text-[13px] sm:[&_tbody_th]:max-w-none " +
  "[&_[data-d='1']]:bg-brand/20 [&_[data-d='-1']]:bg-danger/20 [&_[data-d='0']]:bg-line " +
  "[&_sup]:ml-0.5 [&_sup]:text-[9px] [&_sup]:font-bold [&_sup]:text-gold";

function CaptaincyGrid({ captaincy }: { captaincy: CaptaincyPage }) {
  const { gameweeks, lines, key } = captaincy;
  return (
    <>
      <div className="mt-3 overflow-x-auto" tabIndex={0} role="group" aria-label="Captains by gameweek">
        <table className={gridClass}>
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
              <tr key={line.id}>
                <th scope="row">
                  <Link href={line.path} prefetch={false} className="hover:underline">
                    {line.name}
                  </Link>
                </th>
                {line.cells.map((cell, i) =>
                  cell ? (
                    <td key={i} data-d={cell.differed ?? undefined}>
                      {cell.text}
                      {cell.triple && <sup>TC</sup>}
                    </td>
                  ) : (
                    <td key={i}>—</td>
                  ),
                )}
              </tr>
            ))}
          </tbody>
          <tfoot className="text-subtle">
            <tr>
              <th scope="row">Group&apos;s choice</th>
              {gameweeks.map((gw) => (
                <td key={gw.gameweek}>{gw.cohort}</td>
              ))}
            </tr>
            <tr>
              <th scope="row">Whole game</th>
              {gameweeks.map((gw) => (
                <td key={gw.gameweek}>{gw.game ?? "—"}</td>
              ))}
            </tr>
          </tfoot>
        </table>
      </div>
      <ul className="mt-3 flex flex-wrap gap-x-3 gap-y-1 text-xs text-subtle" aria-label="Player codes">
        {key.map((p) => (
          <li key={p.code}>
            <span className="font-mono text-fg2">{p.code}</span> <Player player={p} />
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
      <span className={TONE[stat.sign]}>{stat.gain}</span> <span className="text-subtle">({stat.weeks})</span>
    </>
  );
}

function CaptaincyTable({ lines }: { lines: CaptaincyLine[] }) {
  return (
    <div className="mt-2 overflow-x-auto">
      <table className="tbl">
        <thead>
          <tr>
            <th scope="col">Manager</th>
            <th scope="col" className="num">Points</th>
            <th scope="col" className="num">Per GW</th>
            <th scope="col" className="num">vs group</th>
            <th scope="col" className="num">vs whole game</th>
            <th scope="col">Best against the group</th>
            <th scope="col">Worst</th>
            <th scope="col">Most captained</th>
          </tr>
        </thead>
        <tbody>
          {lines.map((line) => (
            <tr key={line.id}>
              <td>
                <Link href={line.path} prefetch={false} className="hover:underline">
                  {line.name}
                </Link>
              </td>
              <td className="num">{line.points}</td>
              <td className="num">{line.average ?? DASH}</td>
              <td className="num">
                <Differed stat={line.vsCohort} />
              </td>
              <td className="num">
                <Differed stat={line.vsGame} />
              </td>
              <td>{line.best ?? DASH}</td>
              <td>{line.worst ?? DASH}</td>
              <td>{line.favourites}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Who every manager captained each gameweek, each one's record, and how the group split. */
export function CaptaincyPanel({ captaincy }: { captaincy: CaptaincyPage }) {
  return (
    <section aria-labelledby="captaincy" className="panel min-w-0 p-4 md:p-5">
      <h2 id="captaincy" className="kicker">
        Captaincy
      </h2>
      <p className="mt-1.5 max-w-prose text-xs leading-normal text-subtle">
        Who had the armband each gameweek and his own points, not doubled. A shaded cell went against the
        group&apos;s most-captained player: <span className="rounded bg-brand/20 px-1 text-fg">green</span> scored more,{" "}
        <span className="rounded bg-danger/20 px-1 text-fg">red</span> less,{" "}
        <span className="rounded bg-line px-1 text-fg">grey</span> the same or no result yet.{" "}
        <span className="font-mono font-bold text-gold">TC</span> is a Triple Captain.
      </p>
      <CaptaincyGrid captaincy={captaincy} />

      <h3 className="mt-5 text-[13px] font-medium">Each manager&apos;s record</h3>
      <CaptaincyTable lines={captaincy.lines} />
      <p className="mt-3 max-w-prose text-xs leading-normal text-subtle">
        Settled gameweeks only. &quot;vs group&quot; and &quot;vs whole game&quot; are the points gained or lost by
        captaining someone other than the most-captained player, here and in the whole game, with the number of gameweeks
        they did in brackets. When a captain didn&apos;t play, the vice-captain counts. A few weeks decide these numbers:
        read them as a story, not a skill rating.
      </p>

      <details className="mt-4 text-[13px]">
        <summary className="cursor-pointer font-medium">How the group split each gameweek</summary>
        <div className="mt-2 overflow-x-auto">
          <table className="tbl">
            <thead>
              <tr>
                <th scope="col">GW</th>
                <th scope="col">Captains, with how many had him and his points</th>
              </tr>
            </thead>
            <tbody>
              {captaincy.gameweeks.map((gw) => (
                <tr key={gw.gameweek}>
                  <td className="font-mono">{gw.gameweek}</td>
                  <td>
                    {gw.split.map((p, i) => (
                      <span key={i}>
                        {i > 0 && " · "}
                        {p.name} <span className="font-mono">{p.count}</span>
                        {p.points !== null && <span className="text-subtle">{` (${p.points} pts)`}</span>}
                      </span>
                    ))}
                    {!gw.settled && <span className="text-subtle"> · no result yet</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </section>
  );
}

const gameweeksSoFar = (n: number) => `${n} ${n === 1 ? "gameweek" : "gameweeks"} so far`;

function RecordCells({ line }: { line: SaidDidSeason["total"] }) {
  return (
    <>
      <td className="num">{line.asSaid}</td>
      <td className="num">{line.final ?? DASH}</td>
      <td className="num">{line.provisional ?? DASH}</td>
      <td className="num">{line.captainKept ?? DASH}</td>
      <td className="num">{line.made}</td>
      <td className="num">{line.notMade}</td>
      <td className="num">{line.unannounced}</td>
    </>
  );
}

/** How often each creator did what their podcast said, over every gameweek that can be compared. */
export function SaidDidSeasonPanel({ season }: { season: SaidDidSeason }) {
  return (
    <section aria-labelledby="said-did-season" className="panel min-w-0 p-4 md:p-5">
      <h2 id="said-did-season" className="kicker scroll-mt-20">
        Said and did this season · {gameweeksSoFar(season.gameweeks)}
      </h2>
      <div className="mt-3 overflow-x-auto">
        <table className="tbl">
          <thead>
            <tr>
              <th scope="col">Creator</th>
              <th scope="col" className="num">As said</th>
              <th scope="col" className="num">Final teams</th>
              <th scope="col" className="num">Early thoughts</th>
              <th scope="col" className="num">Captain kept</th>
              <th scope="col" className="num">Moves as said</th>
              <th scope="col" className="num">Said, not made</th>
              <th scope="col" className="num">Made, not said</th>
            </tr>
          </thead>
          <tbody>
            {season.lines.map((line: SaidDidRecordLine) => (
              <tr key={line.id}>
                <td>
                  <Link href={line.path} prefetch={false} className="hover:underline">
                    {line.name}
                  </Link>
                </td>
                <RecordCells line={line} />
              </tr>
            ))}
            {season.lines.length > 1 && (
              <tr className="font-medium">
                <td>Everyone</td>
                <RecordCells line={season.total} />
              </tr>
            )}
          </tbody>
        </table>
      </div>
      <p className="mt-3 max-w-prose text-xs leading-normal text-subtle">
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
    <section aria-labelledby="captaincy" className="panel min-w-0 flex-[2_1_420px] p-4 md:p-5">
      <h2 id="captaincy" className="kicker">
        Captaincy
      </h2>
      {captaincy.scored > 0 && (
        <p className="mt-1.5 max-w-prose text-[13px] leading-normal text-fg2">
          {captaincy.points} captain points in {captaincy.scored} settled {captaincy.scored === 1 ? "gameweek" : "gameweeks"} (
          {captaincy.average} each, not doubled). Went against the group&apos;s choice in {vsCohort.weeks}
          {vsCohort.weeks > 0 && (
            <>
              , for <span className={cn("font-mono", TONE[vsCohort.sign])}>{vsCohort.gain}</span>
            </>
          )}
          , and against the whole game&apos;s in {vsGame.weeks}
          {vsGame.weeks > 0 && (
            <>
              , for <span className={cn("font-mono", TONE[vsGame.sign])}>{vsGame.gain}</span>
            </>
          )}
          .
        </p>
      )}
      <div className="mt-3 overflow-x-auto">
        <table className="tbl">
          <thead>
            <tr>
              <th scope="col">GW</th>
              <th scope="col">Captain</th>
              <th scope="col" className="num">Points</th>
              <th scope="col">vs group</th>
            </tr>
          </thead>
          <tbody>
            {captaincy.weeks.map((w) => (
              <tr key={w.gameweek}>
                <td className="font-mono">{w.gameweek}</td>
                <td>
                  <Player player={w.captain} />
                  {w.triple && <span className="ml-1.5 font-mono text-[11px] font-bold text-gold">TC</span>}
                  {w.replaced && <span className="block text-xs text-subtle">{`vice: ${w.replaced} didn't play`}</span>}
                </td>
                <td className="num">{w.points ?? DASH}</td>
                <td>
                  {w.against ? (
                    <>
                      {w.against.gain !== null && <span className={cn("font-mono", TONE[w.against.sign])}>{w.against.gain} </span>}
                      <span className="text-subtle">v {w.against.player}</span>
                    </>
                  ) : (
                    <span className="text-subtle">same</span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

/** One creator's podcast calls beside the team they fielded, newest first. */
export function SaidDidHistoryPanel({ history }: { history: SaidDidHistory }) {
  return (
    <section aria-labelledby="said-did" className="panel min-w-0 p-4 md:p-5">
      <h2 id="said-did" className="kicker">
        Said and did · {gameweeksSoFar(history.weeks.length)}
      </h2>
      <p className="mt-1.5 max-w-prose text-xs leading-normal text-subtle">
        What they said on their podcast beside the team they fielded: {history.record.asSaid} followed exactly. Early
        thoughts often change before the deadline, and Wildcard and Free Hit weeks aren&apos;t compared.
      </p>
      <div className="mt-3 overflow-x-auto">
        <table className="tbl">
          <thead>
            <tr>
              <th scope="col">GW</th>
              <th scope="col">Result</th>
              <th scope="col">From</th>
              <th scope="col">Made as said</th>
              <th scope="col">Said, not made</th>
              <th scope="col">Made, not said</th>
              <th scope="col">Captain</th>
            </tr>
          </thead>
          <tbody>
            {history.weeks.map((w) => (
              <tr key={w.gameweek}>
                <td className="font-mono">{w.gameweek}</td>
                <td className={w.asSaid ? "text-brand" : undefined}>{w.verdict}</td>
                <td className="text-subtle">{w.status === "final" ? "final team" : "early thoughts"}</td>
                <td>{w.made ?? DASH}</td>
                <td>{w.notMade ?? DASH}</td>
                <td>{w.unannounced ?? DASH}</td>
                <td>{w.captain ?? DASH}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
