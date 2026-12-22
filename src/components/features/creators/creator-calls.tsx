// The Creator calls page's panels: the consensus across creators (most bought,
// most sold, captains) and one card per creator. Server components with no
// hooks: they ship no client JavaScript.

import Link from "next/link";
import type { PageCall, PageCount, PageGameweek, PagePlayer } from "@/lib/creator-pages";
import { cn } from "@/lib/utils";

function Player({ player, className }: { player: PagePlayer; className?: string }) {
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

function CountList({ id, title, players, of, empty }: { id: string; title: string; players: PageCount[]; of: string; empty: string }) {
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
        <a href={call.episode.url} rel="noopener nofollow" className="text-brand hover:underline">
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
