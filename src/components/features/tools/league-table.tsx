"use client";

// The hub's League part: the table, each team opening on where its squad
// differs from the visitor's, and this gameweek's points so far.

import * as React from "react";
import { LiveLine } from "@/components/features/live/live-age";
import { useLive } from "@/components/features/live/use-live";
import { projectedPoints } from "@/lib/stats/live";
import { liveTeams, type RivalComparison, type RivalsAnswer } from "@/lib/stats/rivals";
import { CHIP_LABELS, gapWords, nameOf, number, Section, Squad, type LeagueData } from "./league-ui";
import styles from "./rivals.module.css";

export function LeagueTable({
  comparison,
  answer,
  data,
  selected,
  onCompare,
}: Readonly<{ comparison: RivalComparison; answer: RivalsAnswer; data: LeagueData; selected: number | null; onCompare: (entry: number) => void }>) {
  const { you } = answer;
  // The table's own order, with the visitor's row in its place.
  const above = comparison.lines.filter((l) => l.rank < you.rank).length;
  const yours = (
    <li key={you.entry} className="flex min-h-[60px] items-center gap-3 rounded-2xl bg-nav-active px-2.5 py-2 text-[15px]">
      <span className="w-8 flex-none text-fg2">{number(you.rank)}</span>
      <span className="min-w-0 flex-1 truncate font-[750]">
        {you.team} <span className="chip chip-plain ml-1 bg-panel">You</span>
      </span>
      <span className="flex-none font-[750]">{number(you.total)} pts</span>
    </li>
  );
  const rows = comparison.lines.map((line) => (
    <li key={line.entry} className={`relative ${styles.team}`}>
      <details className="group">
        <summary className={`flex min-h-[60px] cursor-pointer items-center gap-3 rounded-2xl py-2 pr-[112px] pl-2.5 text-[15px] ${styles.summary}`}>
          <span className="w-8 flex-none text-subtle">{number(line.rank)}</span>
          <span className="min-w-0 flex-1">
            <span className="block truncate font-[650]">{line.team}</span>
            <span className="block text-sm text-subtle">
              {gapWords(line.gap)},{" "}
              <span className="whitespace-nowrap">
                {line.theirs.length} different
                <span aria-hidden className="ml-1.5 inline-block transition-transform group-open:rotate-90">
                  ›
                </span>
              </span>
            </span>
          </span>
        </summary>
        <dl className="stats pr-2.5 pb-3 pl-2.5 sm:pl-[54px]">
          <div>
            <dt className="flex-none">Captain</dt>
            <dd>{line.captain === null ? "None played" : nameOf(data, line.captain)}</dd>
          </div>
          {line.chip && (
            <div>
              <dt className="flex-none">Chip</dt>
              <dd>{CHIP_LABELS[line.chip] ?? line.chip}</dd>
            </div>
          )}
          <div>
            <dt className="flex-none">They have</dt>
            <dd>
              <Squad ids={line.theirs} data={data} empty="Nobody you don't" className="justify-end" />
            </dd>
          </div>
          <div>
            <dt className="flex-none">You have</dt>
            <dd>
              <Squad ids={line.yours} data={data} empty="Nobody they don't" className="justify-end" />
            </dd>
          </div>
        </dl>
      </details>
      {/* Beside the summary, not in it: a button inside one is announced as part of it. */}
      <button
        type="button"
        onClick={() => onCompare(line.entry)}
        className={`btn absolute top-2 right-0 px-3.5 text-sm ${line.entry === selected ? "ring-2 ring-brand" : ""}`}
        aria-label={`Compare with ${line.team}`}
      >
        Compare
      </button>
    </li>
  ));
  return (
    <Section
      id="league-table"
      title="The table"
      note="The gap to you, and how many of their 15 players you don't own. Open a team to see who, or compare it with yours in full."
    >
      <ol className="flex flex-col gap-1">
        {rows.slice(0, above)}
        {yours}
        {rows.slice(above)}
      </ol>
    </Section>
  );
}

const FOLLOW = { kickoffs: [], always: true };

/**
 * The gameweek's points so far, you among the rivals compared. The table is
 * its full height from the start: only the figures arrive.
 */
export function GameweekPoints({ answer, data }: Readonly<{ answer: RivalsAnswer; data: LeagueData }>) {
  // The page has no points of its own, so it asks once even with nothing on.
  const live = useLive(FOLLOW, data.season);
  const points = React.useMemo(
    () => (live.data?.live.gameweek === answer.gameweek ? projectedPoints(live.data) : null),
    [live.data, answer.gameweek],
  );
  const rows = React.useMemo(() => liveTeams(answer, points ?? new Map()), [answer, points]);
  const missed = !points && (live.status === "failing" || live.data !== null);
  return (
    <section aria-labelledby="gameweek-points" className="panel min-w-0 p-[18px] md:p-6">
      <h3 id="gameweek-points" className="kicker">
        Gameweek {answer.gameweek} points
      </h3>
      <p className="mt-1.5 text-sm leading-normal text-subtle">
        {points && live.feed ? (
          <LiveLine state={live} builtAt={new Date(live.feed.fetchedAt).toISOString()} />
        ) : missed ? (
          "The gameweek's points can't be read right now. The rest of the page still works."
        ) : (
          "Loading the points…"
        )}
      </p>
      {!missed && (
        <ol className="mt-3.5">
          {rows.map((r) => (
            <li key={r.entry} className="flex min-h-13 break-inside-avoid items-center gap-3 border-b border-row-line py-1.5 text-[15px]">
              <span className="w-6 flex-none text-right text-subtle">{points ? r.place : ""}</span>
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-2">
                  <span className="truncate font-[650]">{r.team}</span>
                  {r.yours && <span className="chip chip-plain flex-none">You</span>}
                </span>
                <span className="block truncate text-sm text-subtle">
                  {r.captain ? `${nameOf(data, r.captain.id)} (C)${points ? ` ${r.captain.points}` : ""}` : "No captain played"}
                  {r.cost > 0 && `, ${r.cost}-point hit taken off`}
                </span>
              </span>
              <span className="flex-none text-lg font-[800]">
                {points ? r.points : <span className="text-subtle">–</span>}
                <span className="sr-only"> points</span>
              </span>
            </li>
          ))}
        </ol>
      )}
      <p className="mt-3 max-w-prose text-sm leading-normal text-subtle">
        FPL&apos;s points with provisional bonus, less transfer costs. Automatic substitutions, and an armband passing to the
        vice-captain, count only once FPL has made them after the gameweek, so a team can still gain from those.
      </p>
    </section>
  );
}
