// The build's part of the home page's live top (src/lib/stats/home-round.ts
// has the rules): whether the page is about a gameweek being played, what it
// knows about it, and the next gameweek, in case its deadline passes before
// the site is built again. Pure; relative imports, so the tests can use it.

import { formatDeadline } from "./deadline";
import { isSettled, type Snapshot } from "./fpl";
import { buildRound, justLocked, longestLead, type NextRound, type Round, type RoundSources } from "./stats/home-round";
import { roundPlayers, type RoundPlayers } from "./stats/home-round-players";
import { buildLivePage } from "./stats/live";
import { SCORES_LEAD_MS, scoresGameweek } from "./stats/score-tiles";

type Parts = Pick<Snapshot, "bootstrap" | "fixtures" | "live" | "generatedAt">;

export interface HomeLive extends RoundSources {
  /** For `built`'s gameweek; null before it has points, or without a gameweek being played. */
  players: RoundPlayers | null;
  /** The most-captained player of `built`'s gameweek, once FPL says. */
  captain: { gameweek: number; id: number } | null;
  /** The deadlines still to come when the site was built (and the next one by FPL's word), soonest first: the one to show and the one after it. */
  deadlines: { gameweek: number; time: string; label: string }[];
  /** Keeps the room of the band's line: see longestLead. */
  longestLead: string;
}

/** A gameweek's matches, unless some are moved. */
const USUAL_MATCHES = 10;

/**
 * Null when no gameweek is being played and none is near: the page is then
 * a settled gameweek's and can't change before the next build. `page` is the
 * gameweek it would be about otherwise (homeGameweek in src/lib/home.ts).
 */
export function buildHomeLive({ bootstrap, fixtures, live, generatedAt }: Parts, page: { gameweek: number; over: boolean; lead: string } | null): HomeLive | null {
  const at = Date.parse(generatedAt);
  const clubs = Object.fromEntries(bootstrap.teams.map((t) => [t.id, t.short_name]));
  const events = [...bootstrap.events].sort((a, b) => a.id - b.id);
  const settled = page?.over ? page.gameweek : null;

  const current = events.find((e) => e.is_current && !isSettled(e) && e.id > (settled ?? 0));
  const upcoming = events.find((e) => e.is_next && e.id > (settled ?? 0));
  const locks = upcoming?.deadline_time ? Date.parse(upcoming.deadline_time) : null;
  // FPL takes a while to move on after a deadline: a build in between goes by the time.
  const locked = locks !== null && justLocked(upcoming!.deadline_time!, at);
  const now = locked ? upcoming! : current;
  const built: Round | null = now ? buildRound(fixtures, now.id, clubs, at) : null;

  const nextRound = locks !== null && locks > at && locks - at < SCORES_LEAD_MS ? buildRound(fixtures, upcoming!.id, clubs, at) : null;
  const next: NextRound | null = nextRound && { deadline: upcoming!.deadline_time!, round: nextRound };
  // Before the season the page is the site's introduction, which is no gameweek's. Otherwise, while the page
  // follows matches at all (its scores), the feed can bring it a gameweek the build knew nothing of.
  if (!built && (settled === null || scoresGameweek(events, fixtures, at) === null)) return null;

  const captain = built && now!.most_captained ? { gameweek: now!.id, id: now!.most_captained } : null;
  const figures = built && live?.gameweek === built.gameweek ? buildLivePage({ bootstrap, fixtures, live }) : null;
  return {
    built,
    settled,
    next,
    players: figures && roundPlayers(figures, bootstrap, captain?.id ?? null),
    captain,
    deadlines: events
      .filter((e) => e.deadline_time && (Date.parse(e.deadline_time) > at || (e.is_next && e !== now)))
      .slice(0, 2)
      .map((e) => ({ gameweek: e.id, time: e.deadline_time!, label: formatDeadline(e.deadline_time!) })),
    longestLead: longestLead(Math.max(built?.total ?? 0, next?.round.total ?? 0, USUAL_MATCHES), built ? [] : [page?.lead ?? ""]),
  };
}
