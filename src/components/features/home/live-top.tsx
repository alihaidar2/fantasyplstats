"use client";

// The top of the home page while a gameweek is being played, or about to be:
// the band's title, line, buttons and top scorers, and the figure strip. What
// it says is home-round.ts's, from the build in the static HTML and then from
// the live feed and the clock. LiveTop asks for the feed, once for the whole
// page (the scores below read it too); the pieces take what it finds, or show
// the settled gameweek they are given. Each keeps the same room in every
// state, so nothing under them moves. The players' part is a chunk of its
// own, fetched with the names once there is a feed.

import * as React from "react";
import { IntentLink } from "@/components/common/intent-link";
import { Shirt } from "@/components/common/shirt";
import { useLiveAge } from "@/components/features/live/live-age";
import { useLive, useLiveNames } from "@/components/features/live/use-live";
import { LiveSquad } from "@/components/features/squad/live-squad";
import type { HomeLive } from "@/lib/home-live";
import { PATHS } from "@/lib/site";
import { buildRound, chooseRound, justLocked, roundFigures, roundLead, roundTitle, type Round } from "@/lib/stats/home-round";
import type { RoundPlayers } from "@/lib/stats/home-round-players";
import type { LiveState } from "@/lib/stats/live-poller";
import type { GameweekDeadline } from "@/lib/stats/saved-squad";
import { DeadlineLine, Podium } from "./band-pieces";

type PlayersOf = typeof import("./live-top-players").playersOf;
let loaded: PlayersOf | null = null;

interface Top {
  state: LiveState;
  /** Null: the settled gameweek the page was built with. */
  round: Round | null;
  /** For `round`'s gameweek; null until its players are known. */
  players: RoundPlayers | null;
  /** Matches should be on, and updates aren't getting through. */
  stale: boolean;
  live: HomeLive | null;
  /** Of `live.deadlines`, how many have passed since the build. */
  passed: number;
}

const TopContext = React.createContext<Top | null>(null);
const useTop = () => React.useContext(TopContext)! as Top & { live: HomeLive };
/** The page's one feed, for the scores. */
export const useTopFeed = () => useTop().state;

function everyQuarterMinute(run: () => void) {
  const timer = window.setInterval(run, 15_000);
  return () => window.clearInterval(timer);
}

export function LiveTop({
  live,
  season,
  builtAt,
  kickoffs,
  clubs,
  children,
}: Readonly<{
  /** Null before the season: only the scores are followed. */
  live: HomeLive | null;
  /** The snapshot's: "2026-27". */
  season: string;
  builtAt: string;
  /** Of every match that wasn't over when the site was built, in this gameweek and the next. */
  kickoffs: number[];
  /** Every club's code by id. */
  clubs: Record<number, string>;
  children: React.ReactNode;
}>) {
  const state = useLive({ kickoffs }, season, builtAt);
  const names = useLiveNames(builtAt, season, state.feed?.fetchedAt);
  const stale = useLiveAge(state).mode === "behind";
  const passed = React.useSyncExternalStore(
    everyQuarterMinute,
    () => live?.deadlines.filter((d) => Date.parse(d.time) <= Date.now()).length ?? 0,
    () => 0,
  );

  const clockAhead = React.useSyncExternalStore(
    everyQuarterMinute,
    () => Boolean(live?.next && justLocked(live.next.deadline, Date.now())),
    () => false,
  );

  const { data, feed } = state;
  const [playersOf, setPlayersOf] = React.useState<PlayersOf | null>(() => loaded);
  // Tried again with the next feed after a failure, as the names are.
  React.useEffect(() => {
    if (playersOf || !feed) return;
    let here = true;
    import("./live-top-players").then(
      (chunk) => {
        loaded = chunk.playersOf;
        if (here) setPlayersOf(() => chunk.playersOf);
      },
      () => {},
    );
    return () => {
      here = false;
    };
  }, [playersOf, feed]);

  const fromFeed = React.useMemo(() => (data && feed ? buildRound(data.fixtures, data.live.gameweek, clubs, feed.fetchedAt) : null), [data, feed, clubs]);
  const newPlayers = React.useMemo(() => {
    if (!data || !names || !playersOf) return null;
    return playersOf(data, names, live?.captain?.gameweek === data.live.gameweek ? live.captain.id : null);
  }, [data, names, playersOf, live]);

  const top = React.useMemo((): Top => {
    const round = live && (chooseRound(live, fromFeed, clockAhead)?.round ?? null);
    const players = [newPlayers, live?.players].find((p) => p && p.gameweek === round?.gameweek) ?? null;
    return { state, round, players, stale, live, passed };
  }, [state, live, fromFeed, newPlayers, passed, clockAhead, stale]);
  return <TopContext value={top}>{children}</TopContext>;
}

/** What it is given while the page is about the settled gameweek, else nothing: the build's own drawing of it. */
type Settled = Readonly<{ settled: React.ReactNode }>;

/** Two lines in every state, "Gameweek 17" and how it is going: left to itself, a long one takes a line more than a short one. */
export function TopTitle({ settled = "" }: Readonly<{ settled?: string }>) {
  const { round, stale } = useTop();
  const title = round ? roundTitle(round, stale) : settled;
  const end = /^Gameweek \d+/.exec(title)?.[0].length ?? title.length;
  return (
    <>
      <span className="block">{title.slice(0, end)}</span> <span className="block">{title.slice(end).trim()}</span>
    </>
  );
}

/** The longest line the gameweek can come to lies under this one, unseen (it is the stylesheet's, so nobody reads it). */
export function TopLead({ settled }: Settled) {
  const { round, stale, live } = useTop();
  return (
    <span className="grid *:[grid-area:1/1]">
      <span aria-hidden data-hold={live.longestLead} className="invisible before:content-[attr(data-hold)]" />
      <span>{round ? roundLead(round, stale) : settled}</span>
    </span>
  );
}

export function TopButtons({ settled }: Settled) {
  if (!useTop().round) return settled;
  return (
    <>
      <IntentLink href={PATHS.live} className="btn btn-brand max-sm:flex-1 max-sm:px-3.5 max-[24rem]:px-2">
        Live points
      </IntentLink>
      <IntentLink href={PATHS.planner} className="btn max-sm:flex-1 max-sm:px-3.5 max-[24rem]:px-2">
        Plan my squad
      </IntentLink>
    </>
  );
}

/** The first deadline that hasn't passed, whatever has happened since the build. */
export function TopDeadline() {
  const { live, passed } = useTop();
  return <DeadlineLine deadline={live.deadlines[passed] ?? live.deadlines.at(-1) ?? null} />;
}

/** In the top scorers' place until there are any: the next kick-off. */
function NextMatch({ round }: Readonly<{ round: Round }>) {
  const { next, phase } = round;
  return (
    <div className="panel flex h-full max-w-[620px] flex-col items-center justify-center px-4 py-5 text-center">
      {next && phase === "locked" ? (
        <>
          <p className="text-[15px] text-subtle">First match</p>
          <p className="mt-3 flex items-center gap-2.5 text-[26px] whitespace-nowrap min-[24rem]:gap-4 font-[850] tracking-[-0.04em] md:gap-6 md:text-[34px]">
            <Shirt club={next.home} size={56} />
            <span>
              {next.home} <span className="text-lg font-[650] text-subtle">v</span> {next.away}
            </span>
            <Shirt club={next.away} size={56} />
          </p>
          <p className="mt-3 font-[650]">{next.when} UK time</p>
          <p className="mt-1 text-sm text-subtle">The top scorers come in here once it has started.</p>
        </>
      ) : (
        <p className="text-fg2">The top scorers come in here as the points do.</p>
      )}
    </div>
  );
}

export function TopScorers({ settled }: Settled) {
  const { round, players } = useTop();
  const scorers = players?.scorers ?? [];
  const caption = round ? (scorers.length > 0 ? `Top scorers so far${round.phase === "live" || !round.bonusIn ? ", with provisional bonus" : ""}` : "") : "Top scorers";
  return (
    <>
      {/* As tall as the three cards. */}
      <div className="grid h-[268px] md:h-[290px]">
        {round ? scorers.length > 0 ? <Podium label={`Top scorers of Gameweek ${round.gameweek} so far`} scorers={scorers} live /> : <NextMatch round={round} /> : settled}
      </div>
      <p className="mt-2.5 min-h-[1.5em] text-sm">{caption}</p>
    </>
  );
}

const FIGURE_LINK = "font-[650] text-fg underline decoration-edge hover:decoration-current";

export function TopFigures({ settled }: Settled) {
  const { round, players, stale } = useTop();
  if (!round) return settled;
  const figures = roundFigures(round, { best: players?.scorers[0] ?? null, captain: players?.captain ?? null }, stale);
  return (
    <section aria-labelledby="gw-numbers">
      <h2 id="gw-numbers" className="sr-only">
        Gameweek {round.gameweek} so far
      </h2>
      <dl className="strip">
        {figures.map((f) => (
          <div key={f.label}>
            <dt>{f.label}</dt>
            <dd>{f.value}</dd>
            <dd className="truncate">
              {f.path ? (
                <IntentLink href={f.path} className={FIGURE_LINK}>
                  {f.note}
                </IntentLink>
              ) : (
                f.note
              )}
            </dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

const NOBODY: readonly { id: number; projected: number }[] = [];
const ignore = () => {};

/** A saved squad's points so far: the live page's own card. Only on a page built during the gameweek, which keeps its room. */
export function TopSquad({ season, version, deadlines, className }: Readonly<{ season: string; version: string; deadlines: GameweekDeadline[]; className?: string }>) {
  const { round, players } = useTop();
  const points = players?.points;
  const rows = React.useMemo(() => points?.flatMap((id, i) => (i % 2 === 0 ? [{ id, projected: points[i + 1] }] : [])) ?? NOBODY, [points]);
  if (!round) return null;
  return <LiveSquad id="live-squad" season={season} version={version} gameweek={round.gameweek} deadlines={deadlines} players={rows} onSquad={ignore} className={className} />;
}
