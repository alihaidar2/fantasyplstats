// The match page's sections, server-rendered except the rows of the stats and
// player tables (see match-stats.tsx and player-table.tsx).
//
// There is a page per match (up to 380), and Next.js writes every page's
// content about four times (the HTML, its inline payload and the .txt
// payloads), so these keep markup small: player links are plain <a> tags
// styled from their container, and table cells take their classes from the table.

import { Shirt } from "@/components/common/shirt";
import type { GoalLine, MatchPageData, MatchPlayer, MatchSide } from "@/lib/stats/matches";
import { playerPath } from "@/lib/site";
import { MatchStateBadge } from "./bits";
import { Card, md } from "./md";
import MatchStatsTable, { type StatPlayer, type StatRow } from "./match-stats";
import PlayerTableRows, { type PlayerTuple } from "./player-table";

function Scorers({ goals }: Readonly<{ goals: GoalLine[] }>) {
  if (goals.length === 0) return <span />;
  return (
    <ul>
      {goals.map((g) => (
        <li key={`${g.id}-${g.ownGoal}`}>
          <a href={playerPath(g.id)}>{g.name}</a>
          {g.value > 1 && ` ×${g.value}`}
          {g.ownGoal && " (og)"}
        </li>
      ))}
    </ul>
  );
}

function Side({ side }: Readonly<{ side: MatchSide }>) {
  const { team } = side;
  return (
    <span>
      <Shirt club={team.short} size={64} />
      {team.path ? <a href={team.path}>{team.name}</a> : team.name}
    </span>
  );
}

/**
 * The band's title: the two shirts, the clubs and the score, as one heading
 * ("Arsenal 3 to 0 Coventry City"). Before kick-off, or with a postponed
 * match, the score is a "v".
 */
export function ScoreTitle({ match }: Readonly<{ match: MatchPageData }>) {
  const { home, away } = match;
  const scored = home.score !== null && away.score !== null;
  return (
    <span className={md.board}>
      <Side side={home} />
      {scored ? (
        <b>
          {home.score}
          <span aria-hidden>–</span>
          <span className="sr-only"> to </span>
          {away.score}
        </b>
      ) : (
        <b className="v">v</b>
      )}
      <Side side={away} />
    </span>
  );
}

/**
 * Under the title: who scored for each side, then the match's state and
 * kick-off time. `hold` keeps room for the first scorer on a page that updates.
 */
export function ScoreDetails({ match, hold }: Readonly<{ match: MatchPageData; hold?: boolean }>) {
  const { home, away } = match;
  return (
    <>
      {(hold || home.goals.length + away.goals.length > 0) && (
        <div className={`${md.board} ${md.scorers} ${hold ? "min-h-[33px]" : ""}`}>
          <Scorers goals={home.goals} />
          <span />
          <Scorers goals={away.goals} />
        </div>
      )}
      <p className={md.status}>
        <MatchStateBadge state={match.state} minutes={match.minutes} />
        {match.kickoff && (
          <span>
            Kick-off <time dateTime={match.kickoffIso ?? undefined}>{match.kickoff}</time>
          </span>
        )}
      </p>
    </>
  );
}

/** What is still provisional about a match that isn't confirmed yet. */
export function ProvisionalNote({ match, updated }: Readonly<{ match: MatchPageData; updated: string }>) {
  if (match.state === "finished") return null;
  return (
    <p className={`panel ${md.notice}`}>
      <span>
        {match.state === "live"
          ? `In progress when the data was last updated (${updated}, ${match.minutes} minutes played). Everything here is provisional.`
          : match.state === "provisional"
            ? `Full time, but FPL hasn't confirmed the result yet (data from ${updated}). Stats can still be corrected.`
            : match.state === "postponed"
              ? `This match was postponed (data from ${updated}). Its stats appear here once it is played.`
              : `This match hadn't kicked off when the data was last updated (${updated}). Its score and stats appear here once it starts.`}
        {match.bonusSource === "provisional"
          ? " Bonus points are worked out from the current BPS, the way FPL awards them, and may change."
          : match.bonusSource === "fpl"
            ? " FPL has added the bonus points."
            : ""}
      </span>
    </p>
  );
}

type ListKey = { [K in keyof MatchSide]: MatchSide[K] extends MatchPlayer[] ? K : never }[keyof MatchSide];

const BONUS_LABEL = "Bonus";

const STAT_ROWS: { key: ListKey; label: string; top?: number }[] = [
  { key: "assists", label: "Assists" },
  { key: "ownGoals", label: "Own goals" },
  { key: "penaltiesSaved", label: "Penalties saved" },
  { key: "penaltiesMissed", label: "Penalties missed" },
  { key: "saves", label: "Saves" },
  { key: "yellowCards", label: "Yellow cards" },
  { key: "redCards", label: "Red cards" },
  { key: "bonus", label: BONUS_LABEL },
  { key: "defensiveContributions", label: "Defensive contributions (top 3)", top: 3 },
];

/** The stats as compact lists for match-stats.tsx, leaving out the rows nobody is in (bonus always shows). */
export function MatchStats({ match }: Readonly<{ match: MatchPageData }>) {
  const { home, away } = match;
  const pack = (players: MatchPlayer[]): StatPlayer[] => players.map((p) => (p.value > 1 ? [p.id, p.name, p.value] : [p.id, p.name]));
  const rows = STAT_ROWS.filter((r) => home[r.key].length + away[r.key].length > 0 || r.key === "bonus").map(
    (r): StatRow => [r.label, pack(home[r.key].slice(0, r.top)), pack(away[r.key].slice(0, r.top))],
  );
  return (
    <Card id="match-stats" title="Match stats">
      <MatchStatsTable
        rows={rows}
        clubs={[home.team.short, away.team.short]}
        bonusRow={rows.findIndex(([label]) => label === BONUS_LABEL)}
        bonusSource={match.bonusSource}
      />
    </Card>
  );
}

export function PlayerTable({ match }: Readonly<{ match: MatchPageData }>) {
  const provisional = match.bonusSource === "provisional";
  const rows: PlayerTuple[] = match.players.map((p) => [
    p.id,
    p.name,
    p.side === "home" ? 0 : 1,
    p.rank,
    p.bps,
    p.bonus,
    p.defensiveContribution,
  ]);
  return (
    <Card
      id="players"
      title="Bonus points system (BPS)"
      corner={provisional ? <span className="pill">Bonus is provisional</span> : undefined}
    >
      {rows.length === 0 ? (
        <p className={md.note}>No BPS yet.</p>
      ) : (
        <>
          <PlayerTableRows rows={rows} clubs={[match.home.team.short, match.away.team.short]} />
          <p className={`mt-3 ${md.note}`}>
            The top three BPS get 3, 2 and 1 bonus points, and tied players share a place. DefCon counts clearances,
            blocks, interceptions and tackles (plus recoveries for midfielders and forwards). FPL leaves out players
            with neither BPS nor defensive contributions.
          </p>
        </>
      )}
    </Card>
  );
}
