// The match page's sections, server-rendered except the rows of the stats and
// player tables (see match-stats.tsx and player-table.tsx).
//
// There is a page per match (up to 380), and Next.js writes every page's
// content about four times (the HTML, its inline payload and the .txt
// payloads), so these keep markup small: player links are plain <a> tags
// styled from their container, and table cells take their classes from the table.

import { Info } from "lucide-react";
import { INNER_LINKS_CLASS } from "@/components/common/styles";
import type { GoalLine, MatchPageData, MatchPlayer, MatchSide } from "@/lib/stats/matches";
import { playerPath } from "@/lib/site";
import { MatchStateBadge, SectionCard, TeamBadge } from "./bits";
import MatchStatsTable, { type StatPlayer, type StatRow } from "./match-stats";
import PlayerTableRows, { type PlayerTuple } from "./player-table";

function A({ id, name }: { id: number; name: string }) {
  return <a href={playerPath(id)}>{name}</a>;
}

function Scorers({ goals }: { goals: GoalLine[] }) {
  if (goals.length === 0) return null;
  return (
    <ul className="mt-2 text-sm">
      {goals.map((g) => (
        <li key={`${g.id}-${g.ownGoal}`}>
          <A id={g.id} name={g.name} />
          {g.value > 1 && ` ×${g.value}`}
          {g.ownGoal && " (og)"}
        </li>
      ))}
    </ul>
  );
}

function TeamName({ side, align }: { side: MatchSide; align: "left" | "right" }) {
  const right = align === "right";
  return (
    <div className={`flex min-w-0 flex-1 flex-col ${right ? "items-end text-right" : "items-start"}`}>
      <div className={`flex items-center gap-2 ${right ? "flex-row-reverse" : ""}`}>
        <TeamBadge team={side.team} size={40} />
        {side.team.path ? (
          <a href={side.team.path} className="text-lg font-bold sm:text-xl">
            {side.team.name}
          </a>
        ) : (
          <span className="text-lg font-bold sm:text-xl">{side.team.name}</span>
        )}
      </div>
      <Scorers goals={side.goals} />
    </div>
  );
}

export function Scoreboard({ match, updated }: { match: MatchPageData; updated: string }) {
  const { home, away } = match;
  return (
    <section
      aria-label="Score"
      className={`rounded-xl border border-line bg-panel p-4 text-gray-900 shadow-sm sm:p-6 dark:text-white ${INNER_LINKS_CLASS}`}
    >
      <div className="flex items-start gap-3 sm:gap-6">
        <TeamName side={home} align="right" />
        <div className="flex shrink-0 flex-col items-center gap-2 pt-1">
          <span className="rounded-lg bg-gray-900 px-3 py-1 text-2xl font-extrabold tabular-nums text-white sm:text-3xl dark:bg-gray-950">
            {home.score ?? "–"}
            <span aria-hidden> – </span>
            <span className="sr-only"> to </span>
            {away.score ?? "–"}
          </span>
          <MatchStateBadge state={match.state} minutes={match.minutes} />
        </div>
        <TeamName side={away} align="left" />
      </div>
      {match.kickoff && (
        <p className="mt-4 text-center text-sm text-gray-600 dark:text-gray-400">
          Kick-off <time dateTime={match.kickoffIso ?? undefined}>{match.kickoff}</time>
        </p>
      )}
      {match.state !== "finished" && (
        <p className="mt-4 flex gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
          <Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
          <span>
            {match.state === "live"
              ? `In progress when the data was last updated (${updated}, ${match.minutes} minutes played). Everything here is provisional.`
              : `Full time, but FPL hasn't confirmed the result yet (data from ${updated}). Stats can still be corrected.`}
            {match.bonusSource === "provisional"
              ? " Bonus points are worked out from the current BPS, the way FPL awards them, and may change."
              : match.bonusSource === "fpl"
                ? " FPL has added the bonus points."
                : ""}
          </span>
        </p>
      )}
    </section>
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
export function MatchStats({ match }: { match: MatchPageData }) {
  const { home, away } = match;
  const pack = (players: MatchPlayer[]): StatPlayer[] => players.map((p) => (p.value > 1 ? [p.id, p.name, p.value] : [p.id, p.name]));
  const rows = STAT_ROWS.filter((r) => home[r.key].length + away[r.key].length > 0 || r.key === "bonus").map(
    (r): StatRow => [r.label, pack(home[r.key].slice(0, r.top)), pack(away[r.key].slice(0, r.top))],
  );
  return (
    <SectionCard id="match-stats" title="Match stats">
      <MatchStatsTable
        rows={rows}
        clubs={[home.team.short, away.team.short]}
        bonusRow={rows.findIndex(([label]) => label === BONUS_LABEL)}
        bonusSource={match.bonusSource}
      />
    </SectionCard>
  );
}

export function PlayerTable({ match }: { match: MatchPageData }) {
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
    <SectionCard
      id="players"
      title="Bonus points system (BPS)"
      aside={provisional ? <span className="text-xs text-amber-700 dark:text-amber-300">Bonus is provisional</span> : undefined}
    >
      {rows.length === 0 ? (
        <p className="text-sm text-gray-600 dark:text-gray-400">No BPS yet.</p>
      ) : (
        <div className="text-gray-900 dark:text-white">
          <PlayerTableRows rows={rows} clubs={[match.home.team.short, match.away.team.short]} />
          <p className="mt-2 text-xs text-gray-500 dark:text-gray-400">
            The top three BPS get 3, 2 and 1 bonus points, and tied players share a place. DefCon counts clearances,
            blocks, interceptions and tackles (plus recoveries for midfielders and forwards). FPL leaves out players
            with neither BPS nor defensive contributions.
          </p>
        </div>
      )}
    </SectionCard>
  );
}
