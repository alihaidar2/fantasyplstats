"use client";

// The gameweek's scores on the home page. The tiles come with the static HTML,
// so they hold their place, and change by themselves while a match is on.

import * as React from "react";
import Link from "next/link";
import { IntentLink } from "@/components/common/intent-link";
import { Shirt } from "@/components/common/shirt";
import { LiveLine } from "@/components/features/live/live-age";
import { useLive } from "@/components/features/live/use-live";
import { PATHS } from "@/lib/site";
import { scoreTiles, type ScoreTile } from "@/lib/stats/score-tiles";

function Side({ club, goals, lost }: Readonly<{ club: string; goals: number | null; lost: boolean }>) {
  return (
    <span className="flex items-center gap-2 text-base leading-7 font-[700]">
      <Shirt club={club} size={22} />
      <span>{club}</span>
      <span className={`ml-auto text-lg font-[850] ${lost ? "text-subtle" : ""}`}>{goals}</span>
    </span>
  );
}

function Tile({ tile }: Readonly<{ tile: ScoreTile }>) {
  const { score, state } = tile;
  const over = state === "finished" || state === "confirmed";
  const content = (
    <>
      <span className={`flex items-center text-[13px] leading-5 ${state === "live" ? "font-[700] text-fg" : "text-subtle"}`}>
        {state === "live" && <span aria-hidden className="mr-1.5 size-2 rounded-full bg-danger" />}
        {state === "live" && <span className="sr-only">Live, </span>}
        {tile.when}
      </span>
      <Side club={tile.home} goals={score && score[0]} lost={over && score !== null && score[0] < score[1]} />
      <Side club={tile.away} goals={score && score[1]} lost={over && score !== null && score[1] < score[0]} />
    </>
  );
  const box = "panel block h-full rounded-[18px] px-3.5 py-2.5";
  return tile.path ? (
    <Link href={tile.path} prefetch={false} className={`${box} transition-transform hover:-translate-y-[2px]`}>
      {content}
    </Link>
  ) : (
    <div className={box}>{content}</div>
  );
}

export function ScoresPanel({
  season,
  gameweek,
  tiles,
  clubs,
  builtAt,
  kickoffs,
  matchPages,
  className,
}: Readonly<{
  /** The snapshot's: "2026-27". */
  season: string;
  gameweek: number;
  tiles: ScoreTile[];
  /** Every club's code by id, for the feed's matches. */
  clubs: Record<number, string>;
  builtAt: string;
  kickoffs: number[];
  matchPages: number[];
  className?: string;
}>) {
  const state = useLive({ kickoffs }, season, builtAt);
  const { data } = state;
  const isNews = data !== null && data.live.gameweek >= gameweek;
  const shown = React.useMemo(
    () => (isNews && data ? scoreTiles(data.fixtures, data.live.gameweek, clubs, matchPages, season) : tiles),
    [isNews, data, clubs, matchPages, season, tiles],
  );
  return (
    <section aria-labelledby="scores" className={className}>
      <div className="mb-3.5 flex items-start justify-between gap-3 md:mb-[18px] md:items-center">
        <div className="min-w-0">
          <h2 id="scores" className="sec-title">
            Gameweek {isNews ? data.live.gameweek : gameweek} scores
          </h2>
          <p className="mt-[3px] min-h-[3rem] text-subtle sm:min-h-0">
            <LiveLine state={isNews ? state : { ...state, feed: null }} builtAt={builtAt} />
          </p>
        </div>
        <IntentLink href={PATHS.live} className="more -my-2.5 flex-none py-2.5">
          Live points
        </IntentLink>
      </div>
      <ul className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 md:gap-3.5 lg:grid-cols-5">
        {shown.map((tile) => (
          <li key={tile.id} className="min-w-0">
            <Tile tile={tile} />
          </li>
        ))}
      </ul>
    </section>
  );
}
