// The Creator calls page's panels: the consensus across creators (most bought,
// most sold, captains) and one card per creator. Server components with no
// hooks: they ship no client JavaScript.

import Link from "next/link";
import { PROSE_LINK_CLASS } from "@/components/common/styles";
import type { CreatorPage, CreatorWeek, GradedGameweek, PageCall, PageCount, PageGameweek, PagePlayer, PageRecord, PageStat } from "@/lib/creator-pages";
import { levelTop } from "@/lib/creator-pages";
import { cn } from "@/lib/utils";
import { Arrow, Player as Name, PlayerChips, posClass, Sec, signClass, Tile } from "./creators-ui";

/** A player's name with an underline on hover (the briefing uses it too). */
export function Player({ player, className }: { player: PagePlayer; className?: string }) {
  return player.path ? (
    <Link href={player.path} prefetch={false} className={cn("hover:underline", className)}>
      {player.name}
    </Link>
  ) : (
    <span className={className}>{player.name}</span>
  );
}

/** A short list of players with a count and its share as a bar in the position's colour. */
export function CountList({ id, title, players, of, empty, sign = 0 }: { id: string; title: string; players: PageCount[]; of: string; empty: string; sign?: -1 | 0 | 1 }) {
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
          {players.map((p, i) => (
            <li key={i} className={posClass(p)}>
              <Tile player={p} />
              <span>
                <Name player={p} /> <small>{p.club}</small>
                <span className="bar">
                  <span style={{ width: `${p.percent}%` }} />
                </span>
              </span>
              <span>
                {p.count}
                <small>{of}</small>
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

/** Most bought, most sold and the captaincy split across the gameweek's creators. */
export function ConsensusPanels({ gameweek }: { gameweek: PageGameweek }) {
  const creators = `of ${gameweek.calls.length}`;
  const captainCalls = gameweek.calls.filter((c) => c.captain).length;
  return (
    <div className="cr-three">
      <CountList id="captains" title="Captains" players={gameweek.captains} of={`of ${captainCalls}`} empty="No captain named yet." />
      <CountList id="most-bought" title="Most bought" sign={1} players={gameweek.bought} of={creators} empty="No transfers in named yet." />
      <CountList id="most-sold" title="Most sold" sign={-1} players={gameweek.sold} of={creators} empty="No transfers out named yet." />
    </div>
  );
}

/** The consensus as shirt cards for the band: the top captain, the most bought and the most sold. */
export function ConsensusPicks({ gameweek }: { gameweek: PageGameweek }) {
  const creators = gameweek.calls.length;
  const captainCalls = gameweek.calls.filter((c) => c.captain).length;
  const top = levelTop(gameweek.captains);
  // With more than three level there is no consensus to show: the list below has them all.
  const level = top.length <= 3 ? top : [];
  const picks = (
    [
      // A tie is a tie: every captain level at the top, not the first by name.
      ...level.map((player) => [level.length > 1 ? "Captain, tied" : "Captain", player, captainCalls] as const),
      ["Most bought", gameweek.bought[0], creators],
      ["Most sold", gameweek.sold[0], creators],
    ] as const
  ).filter(([, player]) => player);
  if (picks.length === 0) return null;
  return (
    <section aria-labelledby="consensus-picks">
      <h2 id="consensus-picks" className="sr-only">
        The consensus
      </h2>
      <ul className="cr-picks">
        {picks.map(([label, player, of]) => (
          <li key={`${label} ${player.name}`} className="panel">
            <Tile player={player} size={34} />
            <span>
              <small>{label}</small>
              <b>
                <Name player={player} />
              </b>
              <small>{`${player.club ? `${player.club} · ` : ""}${player.count} of ${of}`}</small>
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

const published = (iso: string) =>
  new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: "Europe/London" }).format(new Date(iso));

/** A creator's name, linked to their page. */
function Creator({ name, path }: { name: string; path: string }) {
  return (
    <Link href={path} prefetch={false}>
      {name}
    </Link>
  );
}

/** One call. Its heading is the creator, or `title`; `result` adds rows on how it did. */
function CallCard({ call, title, result }: { call: PageCall; title?: string; result?: React.ReactNode }) {
  const moves = call.out.length > 0 || call.in.length > 0;
  const final = call.status === "final";
  return (
    <li className="panel cr-callcard">
      <header>
        <h3 className="kicker">{title ?? <Creator name={call.creator} path={call.path} />}</h3>
        <span className="cr-badge" data-yes={final ? "" : undefined}>
          {final ? "Final team" : "Early thoughts"}
        </span>
      </header>
      <dl className="cr-dl">
        <div>
          <dt>
            <span className="cr-dn" aria-hidden="true">
              ▼{" "}
            </span>
            Out
          </dt>
          <dd>
            <PlayerChips players={call.out} />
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
            <PlayerChips players={call.in} empty={moves ? "—" : "no transfers"} />
          </dd>
        </div>
        <div>
          <dt>Captain</dt>
          <dd>
            {call.captain ? <PlayerChips players={[call.captain]} /> : <span className="cr-mut">not said</span>}
            {call.viceCaptain && (
              <span className="cr-mut font-normal">
                vice <Name player={call.viceCaptain} />
              </span>
            )}
          </dd>
        </div>
        {call.chip && call.chip !== "none" && (
          <div>
            <dt>Chip</dt>
            <dd>
              <span className="pill">{call.chip}</span>
            </dd>
          </div>
        )}
        {result}
      </dl>
      {call.notes && <p>{call.notes}</p>}
      <footer>
        <a href={call.episode.url} rel="noopener nofollow" className={PROSE_LINK_CLASS}>
          Listen
        </a>{" "}
        · {call.episode.title} · <time dateTime={call.episode.published}>{published(call.episode.published)}</time>
      </footer>
    </li>
  );
}

/** One card per creator: final teams first. */
export function CallCards({ calls }: { calls: PageCall[] }) {
  return (
    <ul className="cr-three">
      {calls.map((call) => (
        <CallCard key={call.creatorId} call={call} />
      ))}
    </ul>
  );
}

/** A signed number with ▲ or ▼, green above zero and red below; "—" when there is none. With `count`, its sample size beside it. */
export function Stat({ stat, count }: { stat: PageStat | null; count?: boolean }) {
  if (!stat) return <span className="cr-mut">—</span>;
  return (
    <>
      <span className={signClass[stat.sign]}>
        <Arrow sign={stat.sign} />
        {stat.text}
      </span>
      {count && <span className="cr-mut"> ({stat.n})</span>}
    </>
  );
}

/** How the newest settled gameweek's calls did: each captain against the consensus captain, and the transfers' points that week. */
export function GradedPanel({ graded }: { graded: GradedGameweek }) {
  return (
    <section aria-labelledby="graded" className="panel cr-card">
      <h3 id="graded" className="kicker">
        How GW{graded.gameweek} went
      </h3>
      {graded.consensusCaptain && (
        <p className="cr-note">
          Consensus captain: <Name player={graded.consensusCaptain} className={PROSE_LINK_CLASS} /> ({graded.consensusCaptain.points} pts).
        </p>
      )}
      <table aria-labelledby="graded" className="cr-tblx cr-stack cr-grd mt-2">
        <thead>
          <tr>
            <th scope="col">Creator</th>
            <th scope="col">Captain</th>
            <th scope="col">vs consensus</th>
            <th scope="col">Transfers</th>
          </tr>
        </thead>
        <tbody>
          {graded.calls.map((call) => (
            <tr key={call.creator}>
              <th scope="row">
                <Creator name={call.creator} path={call.path} />
                {call.status === "provisional" && <span className="cr-mut font-normal"> (early)</span>}
              </th>
              <td>
                {call.captain ? (
                  <>
                    <Name player={call.captain} /> <span className="cr-mut">{call.captain.points}</span>
                  </>
                ) : (
                  <span className="cr-mut">—</span>
                )}
              </td>
              <td>
                <Stat stat={call.captainDelta} />
              </td>
              <td>{call.transferNote ? <span className="cr-mut">{call.transferNote}</span> : <Stat stat={call.transferGain} />}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

/** Each creator's running record from their final teams, with the number of calls behind every figure. */
export function RecordsPanel({ records }: { records: PageRecord[] }) {
  return (
    <section aria-labelledby="records" className="panel cr-card">
      <h3 id="records" className="kicker">
        Records this season
      </h3>
      <table aria-labelledby="records" className="cr-tblx cr-stack cr-rec cr-nums mt-2">
        <thead>
          <tr>
            <th scope="col">Creator</th>
            <th scope="col">GWs</th>
            <th scope="col">Captain avg</th>
            <th scope="col">vs consensus</th>
            <th scope="col">Transfers 1 GW</th>
            <th scope="col">3 GWs</th>
            <th scope="col">6 GWs</th>
          </tr>
        </thead>
        <tbody>
          {records.map((r) => (
            <tr key={r.creator}>
              <th scope="row">
                <Creator name={r.creator} path={r.path} />
              </th>
              <td>{r.gameweeks}</td>
              <td>{r.captainAverage ? r.captainAverage.text : <span className="cr-mut">—</span>}</td>
              <td>
                <Stat stat={r.captainDelta} />
                {r.captainDelta && <span className="cr-mut"> ({r.captainDelta.split})</span>}
              </td>
              <td>
                <Stat stat={r.transfers[1]} count />
              </td>
              <td>
                <Stat stat={r.transfers[3]} count />
              </td>
              <td>
                <Stat stat={r.transfers[6]} count />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="cr-note mt-3">
        Final teams only. Captain points aren&apos;t doubled; &quot;vs consensus&quot; is the total against the most-named
        captain each week, with weeks they beat, matched and lost to it. Transfers are the average points bought minus
        sold per call, with the number of calls in brackets. Wildcard and Free Hit weeks and hits aren&apos;t counted.
        These are small samples: a few gameweeks say little about skill.
      </p>
    </section>
  );
}

// ─── One creator's page ─────────────────────────────────────────────────────

const inGameweeks = (n: number) => `${n} ${n === 1 ? "GW" : "GWs"}`;

/** The rows a card gains once its gameweek settles. */
function ResultRows({ result }: { result: CreatorWeek["result"] }) {
  if (result === null) return null;
  if (result === "pending") {
    return (
      <div>
        <dt>How it went</dt>
        <dd className="cr-mut font-normal">after the gameweek</dd>
      </div>
    );
  }
  const { captain, transfers, transferNote } = result;
  return (
    <>
      {captain && (
        <div>
          <dt>Captain&apos;s points</dt>
          <dd>
            {captain.points}
            {captain.delta && (
              <span className="cr-mut font-normal">
                (<Stat stat={captain.delta} /> vs consensus)
              </span>
            )}
          </dd>
        </div>
      )}
      {transfers.map(({ horizon, gain }) => (
        <div key={horizon}>
          <dt>Transfers, {inGameweeks(horizon)}</dt>
          <dd>
            <Stat stat={gain} />
          </dd>
        </div>
      ))}
      {transferNote && (
        <div>
          <dt>Transfers</dt>
          <dd className="cr-mut font-normal">{transferNote}</dd>
        </div>
      )}
    </>
  );
}

/** Every gameweek's call by one creator, newest first. */
export function CreatorWeeks({ weeks }: { weeks: CreatorWeek[] }) {
  // The season is in the heading only once there is more than one.
  const seasons = new Set(weeks.map((w) => w.seasonLabel)).size > 1;
  return (
    <ul className="cr-three">
      {weeks.map((w) => (
        <CallCard
          key={`${w.seasonLabel}-${w.gameweek}`}
          call={w.call}
          title={`${seasons ? `${w.seasonLabel} ` : ""}Gameweek ${w.gameweek}`}
          result={<ResultRows result={w.result} />}
        />
      ))}
    </ul>
  );
}

/** One creator's record this season as one strip of figures, or why there isn't one yet. */
export function CreatorRecord({ record }: { record: CreatorPage["record"] }) {
  const calls = (n: number) => `${n} ${n === 1 ? "call" : "calls"}`;
  return (
    <Sec id="record" title="Their record this season">
      {record ? (
        <>
          <dl className="strip">
            <div>
              <dt>Captain average</dt>
              <dd>{record.captainAverage?.text ?? "—"}</dd>
              <dd>{record.captainAverage ? `points, ${calls(record.captainAverage.n)}` : "no captain graded"}</dd>
            </div>
            <div>
              <dt>vs consensus captain</dt>
              <dd>
                <Stat stat={record.captainDelta} />
              </dd>
              <dd>{record.captainDelta ? `${record.captainDelta.split}, ${calls(record.captainDelta.n)}` : "no captain graded"}</dd>
            </div>
            {([1, 3, 6] as const).map((horizon) => {
              const gain = record.transfers[horizon];
              return (
                <div key={horizon}>
                  <dt>Transfers, {inGameweeks(horizon)}</dt>
                  <dd>
                    <Stat stat={gain} />
                  </dd>
                  <dd>{gain ? `points a call, ${calls(gain.n)}` : "none graded yet"}</dd>
                </div>
              );
            })}
          </dl>
          <p className="cr-note">
            Final teams only, over {record.gameweeks} {record.gameweeks === 1 ? "gameweek" : "gameweeks"}. Captain points
            aren&apos;t doubled, and the consensus captain is the one most creators named that week: the three figures are the weeks they beat, matched
            and lost to it. Transfers are the
            points bought minus sold; Wildcard and Free Hit weeks and hits aren&apos;t counted. A few gameweeks say little
            about skill.
          </p>
        </>
      ) : (
        <p className="cr-note">
          No record yet. It counts final teams only, once their gameweek is settled, and none of theirs has been graded.
        </p>
      )}
    </Sec>
  );
}
