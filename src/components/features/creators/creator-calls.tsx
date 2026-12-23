// The Creator calls page's panels: the consensus across creators (most bought,
// most sold, captains) and one card per creator. Server components with no
// hooks: they ship no client JavaScript.

import Link from "next/link";
import { PROSE_LINK_CLASS } from "@/components/common/styles";
import type { GradedGameweek, PageCall, PageCount, PageGameweek, PagePlayer, PageRecord, PageStat } from "@/lib/creator-pages";
import { cn } from "@/lib/utils";

export function Player({ player, className }: { player: PagePlayer; className?: string }) {
  return player.path ? (
    <Link href={player.path} prefetch={false} className={cn("hover:underline", className)}>
      {player.name}
    </Link>
  ) : (
    <span className={className}>{player.name}</span>
  );
}

function Players({ players }: { players: PagePlayer[] }) {
  return players.map((p, i) => (
    <span key={i}>
      {i > 0 && ", "}
      <Player player={p} />
    </span>
  ));
}

export function CountList({ id, title, players, of, empty }: { id: string; title: string; players: PageCount[]; of: string; empty: string }) {
  return (
    <section aria-labelledby={id} className="panel min-w-0 flex-[1_1_240px] p-4 md:p-5">
      <h2 id={id} className="kicker">
        {title}
      </h2>
      {players.length ? (
        <ul className="mt-3.5 flex flex-col gap-3">
          {players.map((p, i) => (
            <li key={i}>
              <div className="flex items-baseline justify-between gap-3 text-sm">
                <Player player={p} className="truncate font-medium" />
                <span className="flex-none font-mono text-xs text-subtle tabular-nums">
                  {p.count} {of}
                </span>
              </div>
              <span className="bar mt-1.5">
                <span style={{ width: `${p.percent}%` }} />
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-3.5 text-sm text-subtle">{empty}</p>
      )}
    </section>
  );
}

/** Most bought, most sold and the captaincy split across the gameweek's creators. */
export function ConsensusPanels({ gameweek }: { gameweek: PageGameweek }) {
  const creators = `of ${gameweek.calls.length}`;
  const captainCalls = gameweek.calls.filter((c) => c.captain).length;
  return (
    <div className="flex flex-wrap gap-3 md:gap-4">
      <CountList id="most-bought" title="Most bought" players={gameweek.bought} of={creators} empty="No transfers in named yet." />
      <CountList id="most-sold" title="Most sold" players={gameweek.sold} of={creators} empty="No transfers out named yet." />
      <CountList id="captains" title="Captains" players={gameweek.captains} of={`of ${captainCalls}`} empty="No captain named yet." />
    </div>
  );
}

const published = (iso: string) =>
  new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: "Europe/London" }).format(new Date(iso));

function CallCard({ call }: { call: PageCall }) {
  const moves = call.out.length > 0 || call.in.length > 0;
  return (
    <li className="panel flex min-w-0 flex-col p-4 md:p-5">
      <div className="flex items-center justify-between gap-2">
        <h3 className="truncate text-base font-bold">{call.creator}</h3>
        <span className={cn("chip flex-none", call.status === "final" ? "chip-brand" : "chip-plain")}>
          {call.status === "final" ? "final team" : "early thoughts"}
        </span>
      </div>
      <dl className="stats mt-3">
        <div>
          <dt>Out</dt>
          <dd className="font-sans!">{call.out.length ? <Players players={call.out} /> : "—"}</dd>
        </div>
        <div>
          <dt>In</dt>
          <dd className="font-sans!">{call.in.length ? <Players players={call.in} /> : moves ? "—" : "no transfers"}</dd>
        </div>
        <div>
          <dt>Captain</dt>
          <dd className="font-sans!">
            {call.captain ? <Player player={call.captain} className="font-medium" /> : "not said"}
            {call.viceCaptain && (
              <span className="text-subtle">
                {" "}
                (vice <Player player={call.viceCaptain} />)
              </span>
            )}
          </dd>
        </div>
        {call.chip && call.chip !== "none" && (
          <div>
            <dt>Chip</dt>
            <dd className="font-sans! text-gold">{call.chip}</dd>
          </div>
        )}
      </dl>
      {call.notes && <p className="mt-3 text-[13px] leading-normal text-fg2">{call.notes}</p>}
      <p className="mt-auto pt-3 text-xs text-subtle">
        <a href={call.episode.url} rel="noopener nofollow" className={PROSE_LINK_CLASS}>
          Listen
        </a>{" "}
        · {call.episode.title} · <time dateTime={call.episode.published}>{published(call.episode.published)}</time>
      </p>
    </li>
  );
}

/** One card per creator: final teams first. */
export function CallCards({ calls }: { calls: PageCall[] }) {
  return (
    <ul className="grid gap-3 md:grid-cols-[repeat(auto-fill,minmax(320px,1fr))] md:gap-4">
      {calls.map((call) => (
        <CallCard key={call.creatorId} call={call} />
      ))}
    </ul>
  );
}

const TONE = { [-1]: "text-danger", 0: "text-subtle", 1: "text-brand" } as const;

/** A signed number, green above zero and red below; "—" when there is none. With `count`, its sample size beside it. */
export function Stat({ stat, count }: { stat: PageStat | null; count?: boolean }) {
  if (!stat) return <span className="text-subtle">—</span>;
  return (
    <>
      <span className={TONE[stat.sign]}>{stat.text}</span>
      {count && <span className="text-subtle"> ({stat.n})</span>}
    </>
  );
}

export const TH = "py-1.5 pr-4 font-normal last:pr-0";
export const TD = "py-1.5 pr-4 font-mono whitespace-nowrap tabular-nums last:pr-0";

/** How the newest settled gameweek's calls did: each captain against the consensus captain, and the transfers' points that week. */
export function GradedPanel({ graded }: { graded: GradedGameweek }) {
  return (
    <section aria-labelledby="graded" className="panel min-w-0 flex-[1_1_420px] p-4 md:p-5">
      <h2 id="graded" className="kicker">
        How GW{graded.gameweek} went
      </h2>
      {graded.consensusCaptain && (
        <p className="mt-2 text-[13px] text-subtle">
          Consensus captain: <Player player={graded.consensusCaptain} className="text-fg2 underline underline-offset-2" /> ({graded.consensusCaptain.points} pts).
        </p>
      )}
      <div className="mt-3 overflow-x-auto" tabIndex={0} role="group" aria-labelledby="graded">
        <table className="w-full text-left text-[13px]">
          <thead className="font-mono text-[11px] text-subtle uppercase">
            <tr>
              <th scope="col" className={TH}>Creator</th>
              <th scope="col" className={TH}>Captain</th>
              <th scope="col" className={TH}>vs consensus</th>
              <th scope="col" className={TH}>Transfers</th>
            </tr>
          </thead>
          <tbody>
            {graded.calls.map((call) => (
              <tr key={call.creator} className="border-t border-row-line">
                <td className="py-1.5 pr-4 whitespace-nowrap">
                  {call.creator}
                  {call.status === "provisional" && <span className="text-subtle"> (early)</span>}
                </td>
                <td className="py-1.5 pr-4 whitespace-nowrap">
                  {call.captain ? (
                    <>
                      <Player player={call.captain} /> <span className="font-mono text-subtle">{call.captain.points}</span>
                    </>
                  ) : (
                    <span className="text-subtle">—</span>
                  )}
                </td>
                <td className={TD}>
                  <Stat stat={call.captainDelta} />
                </td>
                <td className={TD}>
                  {call.transferNote ? <span className="font-sans text-subtle">{call.transferNote}</span> : <Stat stat={call.transferGain} />}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

/** Each creator's running record from their final teams, with the number of calls behind every figure. */
export function RecordsPanel({ records }: { records: PageRecord[] }) {
  return (
    <section aria-labelledby="records" className="panel min-w-0 flex-[1_1_520px] p-4 md:p-5">
      <h2 id="records" className="kicker">
        Records this season
      </h2>
      <div className="mt-3 overflow-x-auto" tabIndex={0} role="group" aria-labelledby="records">
        <table className="w-full text-left text-[13px]">
          <thead className="font-mono text-[11px] text-subtle uppercase">
            <tr>
              <th scope="col" className={TH}>Creator</th>
              <th scope="col" className={TH}>GWs</th>
              <th scope="col" className={TH}>Captain avg</th>
              <th scope="col" className={TH}>vs consensus</th>
              <th scope="col" className={TH}>Transfers 1 GW</th>
              <th scope="col" className={TH}>3 GWs</th>
              <th scope="col" className={TH}>6 GWs</th>
            </tr>
          </thead>
          <tbody>
            {records.map((r) => (
              <tr key={r.creator} className="border-t border-row-line">
                <td className="py-1.5 pr-4 whitespace-nowrap">{r.creator}</td>
                <td className={TD}>{r.gameweeks}</td>
                <td className={TD}>{r.captainAverage ? r.captainAverage.text : <span className="text-subtle">—</span>}</td>
                <td className={TD}>
                  <Stat stat={r.captainDelta} />
                  {r.captainDelta && <span className="text-subtle"> ({r.captainDelta.split})</span>}
                </td>
                <td className={TD}>
                  <Stat stat={r.transfers[1]} count />
                </td>
                <td className={TD}>
                  <Stat stat={r.transfers[3]} count />
                </td>
                <td className={TD}>
                  <Stat stat={r.transfers[6]} count />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="mt-3 max-w-prose text-xs leading-normal text-subtle">
        Final teams only. Captain points aren&apos;t doubled; &quot;vs consensus&quot; is the total against the most-named
        captain each week, with weeks they beat, matched and lost to it. Transfers are the average points bought minus
        sold per call, with the number of calls in brackets. Wildcard and Free Hit weeks and hits aren&apos;t counted.
        These are small samples: a few gameweeks say little about skill.
      </p>
    </section>
  );
}
