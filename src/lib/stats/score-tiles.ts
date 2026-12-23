// The gameweek's scores on the home page: which gameweek, and a small tile per
// match. The build makes the tiles from the snapshot, and during a match the
// browser makes them again from the live feed. Framework-free, no zod.

import { formatShortDeadline } from "../deadline";
import type { Bootstrap, Fixture } from "../fpl";
import { fixturesInGameweek } from "../fpl/accessors";
import { isSettled } from "../fpl/transforms";
import { matchPath } from "../site";
import { matchState, type LiveFixture, type MatchState } from "./live";

/** A gameweek's scores come up this long before its first match: longer than the gap between two builds. */
export const SCORES_LEAD_MS = 48 * 60 * 60_000;

/**
 * The gameweek whose scores the home page shows: the current one until its
 * points are final, then the next one once its first match is near. Null in
 * between, when there is nothing to follow.
 */
export function scoresGameweek(
  events: readonly Pick<Bootstrap["events"][number], "id" | "is_current" | "is_next" | "finished" | "data_checked">[],
  fixtures: readonly Pick<Fixture, "event" | "kickoff_time">[],
  now: number,
): number | null {
  const current = events.find((e) => e.is_current);
  if (current && !isSettled(current)) return current.id;
  const next = events.find((e) => e.is_next)?.id;
  const soon = fixtures.some((f) => f.event === next && f.kickoff_time !== null && Date.parse(f.kickoff_time) - now < SCORES_LEAD_MS);
  return next !== undefined && soon ? next : null;
}

export interface ScoreTile {
  id: number;
  state: MatchState;
  /** "67′", "Full time", "Confirmed", or when it kicks off: "Sat 15:00". */
  when: string;
  home: string;
  away: string;
  /** Null until kick-off. */
  score: [home: number, away: number] | null;
  /** The match's page, when it has one worth opening. */
  path: string | null;
}

const whenOf = (f: LiveFixture, state: MatchState): string => {
  if (state === "live") return f.minutes > 0 ? `${f.minutes}′` : "Live";
  if (state === "finished") return "Full time";
  if (state === "confirmed") return "Confirmed";
  return f.kickoff_time ? formatShortDeadline(f.kickoff_time) : "Date to come";
};

/** `clubs` gives each club's code by id; `pages` holds the matches the site has a page for. */
export function scoreTiles(
  fixtures: readonly LiveFixture[],
  gameweek: number,
  clubs: Readonly<Record<number, string>>,
  pages: readonly number[],
  /** The season `fixtures` are from, for the pages' addresses. */
  season: string,
): ScoreTile[] {
  return fixturesInGameweek({ fixtures }, gameweek).map((f) => {
    const state = matchState(f);
    const scored = state !== "upcoming" && f.team_h_score !== null && f.team_a_score !== null;
    return {
      id: f.id,
      state,
      when: whenOf(f, state),
      home: clubs[f.team_h] ?? "—",
      away: clubs[f.team_a] ?? "—",
      score: scored ? [f.team_h_score!, f.team_a_score!] : null,
      path: state !== "upcoming" && pages.includes(f.id) ? matchPath(season, f.id) : null,
    };
  });
}
