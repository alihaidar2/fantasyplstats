import { Shirt } from "@/components/common/shirt";
import type { MatchListItem } from "@/lib/stats/matches";
import { MatchStateBadge } from "./bits";
import { md } from "./md";

// Rows take their styles from the list (`matches` in md.module.css), so each
// of the up to 38 gameweek pages carries less markup. Team names are the short
// name (an <abbr>) on phones and the full name from `sm` up.

function Name({ team }: Readonly<{ team: MatchListItem["home"] }>) {
  return (
    <>
      <abbr title={team.name}>{team.short}</abbr>
      <span className="full">{team.name}</span>
    </>
  );
}

function Row({ match }: Readonly<{ match: MatchListItem }>) {
  const scored = match.homeScore !== null && match.awayScore !== null;
  const body = (
    <>
      <span>
        <Name team={match.home} />
        <Shirt club={match.home.short} size={30} />
      </span>
      {scored ? (
        <b>
          {match.homeScore}–{match.awayScore}
        </b>
      ) : (
        <b className="v">v</b>
      )}
      <span>
        <Shirt club={match.away.short} size={30} />
        <Name team={match.away} />
      </span>
      <small>
        {match.state !== "finished" && (
          <>
            <MatchStateBadge state={match.state} minutes={match.minutes} />{" "}
          </>
        )}
        {match.kickoff}
      </small>
    </>
  );
  if (!match.path) return <div>{body}</div>;
  return (
    <a href={match.path}>
      {body}
      <span className="sr-only">match stats</span>
    </a>
  );
}

/** A gameweek's matches in kickoff order; each links to its match page once it has kicked off. */
export default function ResultsList({ matches }: Readonly<{ matches: MatchListItem[] }>) {
  if (matches.length === 0) {
    return <p className={md.note}>No matches are scheduled in this gameweek.</p>;
  }
  return (
    <ul className={md.matches}>
      {matches.map((m) => (
        <li key={m.id}>
          <Row match={m} />
        </li>
      ))}
    </ul>
  );
}
