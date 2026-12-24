"use client";

// The live page: drawn from the snapshot in the static HTML, then, while a
// match is on, drawn again from the API's feed (use-live.ts) by the same
// function, so the two can't disagree on a rule.

import * as React from "react";
import Link from "next/link";
import { POS_CLASS } from "@/components/common/pos";
import { Shirt } from "@/components/common/shirt";
import { Card, Group, Message, Strip, md, type Figure } from "@/components/features/matches/md";
import { LiveSquad, SquadFilter } from "@/components/features/squad/live-squad";
import { SquadLine } from "@/components/features/squad/squad-line";
import { Band } from "@/components/layout/band";
import { gameweekPath } from "@/lib/site";
import { buildLivePage, dayPointsLabel, type LiveDay, type LivePage } from "@/lib/stats/live";
import type { GameweekDeadline } from "@/lib/stats/saved-squad";
import { LiveFreshness } from "./live-age";
import { LivePlayersTable } from "./live-players-table";
import { packLiveRows, unpackLiveRows, type LiveTableRow, type PackedLiveRow } from "./live-table-data";
import { MatchCard } from "./match-card";
import { LIVE_PATHS, PlayerLink } from "./shared";
import { useLive, useLiveNames } from "./use-live";

const TOP_SCORERS = 10;
const POSITION_LABEL: Record<number, string> = { 1: "GKP", 2: "DEF", 3: "MID", 4: "FWD" };

/** The page's data with its players packed, as it travels in the HTML. */
export type LiveView = Omit<LivePage, "players"> & { players: PackedLiveRow[] };

const toLiveView = (page: LivePage): LiveView => ({ ...page, players: packLiveRows(page.players) });

function DayStatus({ status }: Readonly<{ status: LiveDay["status"] }>) {
  if (!status) return null;
  return (
    <span className="flex flex-wrap gap-2">
      <span className="pill">{dayPointsLabel(status.points)}</span>
      <span className="pill">{status.bonus_added ? "Bonus added" : "Bonus not added yet"}</span>
    </span>
  );
}

function summary({ counts, goals }: Pick<LivePage, "counts" | "goals">): Figure[] {
  return [
    { label: "Confirmed", value: counts.confirmed, note: "matches" },
    { label: "Full time", value: counts.finished, note: "provisional" },
    { label: "Live", value: counts.live, note: "being played" },
    { label: "To play", value: counts.upcoming, note: "matches" },
    { label: "Goals", value: goals, note: "so far" },
  ];
}

function TopScorers({ players }: Readonly<{ players: readonly LiveTableRow[] }>) {
  return (
    <Card id="top-scorers" title="Top scorers so far">
      <ol className={md.top}>
        {players.slice(0, TOP_SCORERS).map((p, i) => (
          <li key={p.id} className={POS_CLASS[p.positionId]}>
            <span>{i + 1}</span>
            <span className="shirt-tile">
              <Shirt club={p.team} />
            </span>
            <span>
              <PlayerLink code={p.code} name={p.name} />
              <small>
                {p.team} · {POSITION_LABEL[p.positionId] ?? "—"}
                {p.provisionalBonus > 0 && ` · incl. ${p.provisionalBonus} prov. bonus`}
              </small>
            </span>
            <span>
              {p.projected}
              <small>pts</small>
            </span>
          </li>
        ))}
      </ol>
    </Card>
  );
}

export function LiveBoard({
  season,
  initial,
  builtAt,
  kickoffs,
  matchPages,
  gameweekPages,
  deadlines,
  noGameweek,
}: Readonly<{
  /** The snapshot's: "2026-27". */
  season: string;
  /** From the snapshot; null when no gameweek is current. */
  initial: LiveView | null;
  /** When the snapshot was fetched. */
  builtAt: string;
  kickoffs: number[];
  /** Matches and gameweeks this build has a page for: the feed can name one it doesn't. */
  matchPages: number[];
  gameweekPages: number[];
  /** The current gameweek's and the next one's, to tell which gameweek a saved squad was for. */
  deadlines: GameweekDeadline[];
  /** What to show without a gameweek. */
  noGameweek: React.ReactNode;
}>) {
  const state = useLive({ kickoffs }, season, builtAt);
  const names = useLiveNames(builtAt, season, state.feed?.fetchedAt);
  const { data } = state;
  const fromFeed = React.useMemo(() => {
    // An answer about an earlier gameweek than the page's is no news.
    if (!data || !names || data.live.gameweek < (initial?.gameweek ?? 0)) return null;
    return toLiveView(buildLivePage({ bootstrap: names, ...data })!);
  }, [data, names, initial]);
  const page = fromFeed ?? initial;
  const players = React.useMemo(() => unpackLiveRows(page?.players ?? []), [page]);

  // The visitor's saved squad: its 15 players once they are known, and whether the table shows only them.
  const [squad, setSquad] = React.useState<ReadonlySet<number> | null>(null);
  const [onlySquad, setOnlySquad] = React.useState(false);
  const rows = React.useMemo(() => (page && squad && onlySquad ? page.players.filter(([id]) => squad.has(id)) : page?.players), [page, squad, onlySquad]);

  const started = page ? page.matches.length - page.counts.upcoming : 0;
  const hasProvisional = players.some((p) => p.provisionalBonus > 0);
  const firstDay = page?.days[0];

  return (
    <>
      <Band
        overlap={Boolean(page)}
        title="Live gameweek points"
        crumb={
          page &&
          (gameweekPages.includes(page.gameweek) ? (
            <Link href={gameweekPath(season, page.gameweek)}>Gameweek {page.gameweek}</Link>
          ) : (
            `Gameweek ${page.gameweek}`
          ))
        }
        lead={
          <>
            Every player&apos;s points so far, with provisional bonus worked out from each match&apos;s BPS until FPL
            adds the real thing. New to the scoring? <Link href={LIVE_PATHS.points}>See how FPL points work</Link>.
          </>
        }
        aside={
          <div className={md.turf}>
            {/* Its figures aren't on the page until the names have arrived, so neither is its time. */}
            <LiveFreshness state={fromFeed || !state.feed ? state : { ...state, feed: null, data: null }} builtAt={builtAt} />
          </div>
        }
      />

      {!page ? (
        noGameweek
      ) : (
        <>
          <Strip label={`Gameweek ${page.gameweek} so far`} figures={summary(page)} />

          <LiveSquad season={season} version={builtAt} gameweek={page.gameweek} deadlines={deadlines} players={players} onSquad={setSquad} />
          <SquadLine gives="your squad's points as they come in" />

          {started === 0 && (
            <Message title={`Gameweek ${page.gameweek} hasn't kicked off yet.`}>
              {firstDay && page.matches[0]?.kickoff && (
                <>
                  The first match is {page.matches[0].label} on {firstDay.label} at {page.matches[0].kickoffLabel} UK
                  time.{" "}
                </>
              )}
              Points appear here once it starts.
            </Message>
          )}

          {started > 0 && players.length > 0 && (
            <div className="grid gap-3.5 md:gap-[18px] lg:grid-cols-[23rem_minmax(0,1fr)] lg:items-start">
              <TopScorers players={players} />
              <Card id="all-players" title="Every player who has played">
                <SquadFilter squad={squad} players={players} on={onlySquad} onChange={setOnlySquad} />
                <LivePlayersTable
                  rows={rows ?? page.players}
                  matches={page.matches.filter((m) => m.state !== "upcoming").map((m) => ({ id: m.id, label: m.label }))}
                  hasProvisional={hasProvisional}
                />
                {hasProvisional && (
                  <p className={`mt-3 ${md.note}`}>
                    * includes provisional bonus. Proj. is FPL&apos;s live points plus provisional bonus; Pts is
                    FPL&apos;s figure, which only includes bonus once FPL adds it.
                  </p>
                )}
              </Card>
            </div>
          )}

          <Group id="matches" title="Matches">
            <div className="flex flex-col gap-7">
              {page.days.map((day) => (
                <section key={day.date ?? "tbc"} aria-labelledby={`day-${day.date ?? "tbc"}`}>
                  <div className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-2">
                    <h3 id={`day-${day.date ?? "tbc"}`} className="text-[19px] font-[750] tracking-[-0.02em]">
                      {day.label}
                    </h3>
                    <DayStatus status={day.status} />
                  </div>
                  <div className="grid gap-3.5 sm:grid-cols-2 md:gap-[18px] xl:grid-cols-3">
                    {day.matches.map((m) => (
                      <MatchCard key={m.id} match={matchPages.includes(m.id) ? m : { ...m, path: null }} />
                    ))}
                  </div>
                </section>
              ))}
            </div>
          </Group>
        </>
      )}
    </>
  );
}
