"use client";

// The page of a match that isn't confirmed yet: drawn from the snapshot in the
// static HTML, and again from the live feed while the match is on. A confirmed
// match's page stays server-rendered (src/app/matches/[id]/page.tsx), so the
// hundreds of those carry none of this.

import * as React from "react";
import { FiguresTime, LiveLine } from "@/components/features/live/live-age";
import { useLive, useLiveNames } from "@/components/features/live/use-live";
import { Band } from "@/components/layout/band";
import { formatUpdatedAt } from "@/lib/fpl/transforms";
import { buildMatch, type MatchPageData } from "@/lib/stats/matches/match";
import { MatchStats, PlayerTable, ProvisionalNote, ScoreDetails, ScoreTitle } from "./match-view";
import { md } from "./md";

export function LiveMatch({
  initial,
  builtAt,
  crumb,
}: Readonly<{ initial: MatchPageData; builtAt: string; crumb: React.ReactNode }>) {
  const { id, kickoffIso } = initial;
  const state = useLive({ kickoffs: kickoffIso ? [Date.parse(kickoffIso)] : [], match: id }, builtAt);
  const names = useLiveNames(builtAt, state.feed?.fetchedAt);
  const { data } = state;
  // Not in the feed: another gameweek is current, or the match has been moved. The page's own figures stay.
  const fixture = data?.fixtures.find((f) => f.id === id);
  const live = React.useMemo(() => (fixture && names ? buildMatch({ bootstrap: names }, fixture) : null), [fixture, names]);
  const match = live ?? initial;
  const shown = live ? state : { ...state, feed: null };
  const updated = formatUpdatedAt(live && state.feed ? new Date(state.feed.fetchedAt).toISOString() : builtAt);

  return (
    <>
      <Band title={<ScoreTitle match={match} />} crumb={crumb}>
        <ScoreDetails match={match} hold />
        <p className="mt-2 min-h-[2.8em] text-center text-[15px] leading-[1.4] opacity-85 sm:min-h-0">
          <LiveLine state={shown} builtAt={builtAt} />
        </p>
      </Band>
      {match.state === "finished" ? (
        <p className={`panel ${md.notice}`}>
          <span>
            FPL has confirmed this match: the result, the stats and the bonus points are final (data from{" "}
            <FiguresTime state={shown} builtAt={builtAt} />).
          </span>
        </p>
      ) : (
        <ProvisionalNote match={match} updated={updated} />
      )}
      <div className="grid gap-3.5 md:gap-[18px] lg:grid-cols-2 lg:items-start">
        <MatchStats match={match} />
        <PlayerTable match={match} />
      </div>
    </>
  );
}
