import { Club, md } from "@/components/features/matches/md";
import type { LiveMatch, LiveMatchPlayer } from "@/lib/stats/live";
import { PlayerLink } from "./shared";

/** A match's state in words, for its badge. */
export function stateLabel(match: Pick<LiveMatch, "state" | "minutes" | "kickoffLabel">): string {
  switch (match.state) {
    case "upcoming":
      return match.kickoffLabel ? `Kick-off ${match.kickoffLabel}` : "Not started";
    case "live":
      return match.minutes > 0 ? `Live · ${match.minutes}′` : "Live";
    case "finished":
      return "Full time · provisional";
    case "confirmed":
      return "Confirmed";
  }
}

function Contributors({ label, players }: Readonly<{ label: string; players: LiveMatchPlayer[] }>) {
  if (players.length === 0) return null;
  return (
    <p className="text-[15px] leading-normal">
      <span className="text-subtle">{label}: </span>
      {players.map((p, i) => (
        <span key={p.id}>
          {i > 0 && ", "}
          <PlayerLink code={p.code} name={p.name} className="font-[650] hover:underline" />
          {p.value > 1 && <span> ×{p.value}</span>}
        </span>
      ))}
    </p>
  );
}

function BonusList({ match }: Readonly<{ match: LiveMatch }>) {
  if (match.bonusSource === "none") {
    return (
      <p className={md.note}>
        {match.state === "upcoming" ? "Bonus is worked out once the match starts." : "No bonus points yet."}
      </p>
    );
  }
  const provisional = match.bonusSource === "provisional";
  return (
    <div>
      <h5 className="kicker mb-1">{provisional ? "Provisional bonus (from BPS so far)" : "Bonus awarded by FPL"}</h5>
      <table className={`w-full ${md.bonus}`} data-provisional={provisional || undefined}>
        <thead className="sr-only">
          <tr>
            <th scope="col">Bonus</th>
            <th scope="col">Player</th>
            <th scope="col">BPS</th>
          </tr>
        </thead>
        <tbody>
          {match.bonus.map((b) => (
            <tr key={b.id}>
              <td>
                <b>{b.value}</b>
              </td>
              <td>
                <PlayerLink code={b.code} name={b.name} />
                <small>{b.side === "home" ? match.home.short : match.away.short}</small>
              </td>
              <td>{b.bps} BPS</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** One match of the gameweek: score, state, scorers and assisters, and bonus (provisional or FPL's). */
export function MatchCard({ match }: Readonly<{ match: LiveMatch }>) {
  const titleId = `match-${match.id}`;
  const { home, away } = match;
  return (
    <article aria-labelledby={titleId} className={`panel ${md.card} flex flex-col gap-3.5`}>
      <div className="flex items-center justify-between gap-2">
        <span className="pill">
          {match.state === "live" && <span className="size-2 rounded-full bg-danger" aria-hidden />}
          {stateLabel(match)}
        </span>
        {match.path && (
          <a href={match.path} className="more inline-flex min-h-6 items-center">
            Match stats<span className="sr-only">: {home.name} v {away.name}</span>
          </a>
        )}
      </div>
      <h4 id={titleId} className="well grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2 px-3 py-2.5 text-base">
        <Club code={home.short} name={home.name} short={home.short} href={home.path || undefined} size={32} codeOnly />
        <span className="text-[26px] font-[850] tracking-[-0.03em] whitespace-nowrap">
          {home.score !== null && away.score !== null ? (
            <>
              {home.score}
              <span aria-hidden>–</span>
              <span className="sr-only"> to </span>
              {away.score}
            </>
          ) : (
            <span className="text-base font-medium tracking-normal text-subtle">v</span>
          )}
        </span>
        <span className="flex min-w-0 justify-end">
          <Club code={away.short} name={away.name} short={away.short} href={away.path || undefined} size={32} reverse codeOnly />
        </span>
      </h4>
      {(match.goals.length > 0 || match.assists.length > 0) && (
        <div className="space-y-1">
          <Contributors label="Goals" players={match.goals} />
          <Contributors label="Assists" players={match.assists} />
        </div>
      )}
      <BonusList match={match} />
    </article>
  );
}
