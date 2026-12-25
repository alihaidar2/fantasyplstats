// When each kind of page last changed, for the sitemap's <lastmod>. Search
// engines only use lastmod while it is believable, so a page's date moves only
// when its content does. Everything is worked out from the snapshot, with no
// state kept between builds: the same snapshot always gives the same dates.
//
// FPL doesn't say when a match ended or a gameweek settled, so those are
// estimated from kickoff times (see the two constants). Every date is capped
// at the snapshot's own time. That keeps it out of the future, and means a
// page's date can only move forwards while a match or gameweek is finishing:
// it follows the snapshot until the estimate is reached, then stays there.

import { settledGameweeks, startOfUkDay, ukDateKey, type Fixture, type Snapshot } from "./fpl";
import { PATHS } from "./site";
import { hasMatchPage, startedGameweeks } from "./stats/matches/shared";

const HOUR_MS = 60 * 60 * 1000;

/**
 * A match page is final about this long after the day's last kickoff: two
 * hours of football, then FPL adds the day's bonus points about an hour later.
 */
export const RESULTS_FINAL_AFTER_MS = 3 * HOUR_MS;

/**
 * FPL checks a gameweek's data and names its team of the week during the day
 * after its last match (this season's recaps, written once that is done, came
 * 19 to 36 hours after the last kickoff), so a settled gameweek is dated from
 * the end of that day: the start of the UK day this long after the last kickoff.
 */
const GAMEWEEK_SETTLED_AFTER_MS = 48 * HOUR_MS;

/**
 * Pages whose words are written by hand and whose player data loads in the
 * browser, with the day each last changed. Bump a page's date (YYYY-MM-DD)
 * when you change what it says or does; restyling alone doesn't count.
 */
export const EVERGREEN_PAGE_DATES: Readonly<Record<string, string>> = {
  [PATHS.tools]: "2026-12-24",
  [PATHS.planner]: "2026-12-24",
  [PATHS.compare]: "2026-12-23",
};

type DatedSnapshot = Pick<Snapshot, "generatedAt" | "bootstrap" | "fixtures">;

/** The latest of some ISO times, ignoring missing and unreadable ones; undefined when none is left. */
export function latestDate(dates: Iterable<string | null | undefined>): string | undefined {
  let latest: string | undefined;
  for (const date of dates) {
    if (!date || !Number.isFinite(Date.parse(date))) continue;
    if (latest === undefined || Date.parse(date) > Date.parse(latest)) latest = date;
  }
  return latest;
}

/** `date`, or `limit` when `date` is later than it. */
export const noLaterThan = (date: string, limit: string): string =>
  Date.parse(date) > Date.parse(limit) ? limit : date;

export interface SitemapDates {
  /** The snapshot's time: pages that change with every build. */
  snapshot: string;
  /** Any fixed page: its evergreen date, the date of the results it is built from, or the snapshot's time. */
  fixedPage(path: string): string | undefined;
  /** A match that has kicked off. */
  match(fixture: Fixture): string;
  /** A gameweek that has started: its deadline, then its latest match, then when it settled. */
  gameweek(gameweek: number): string | undefined;
  /** A club's latest match; undefined before its first of the season. */
  club(teamId: number): string | undefined;
  /** A player: the club's latest match or FPL's latest news on the player, whichever is newer. */
  player(element: Pick<Snapshot["bootstrap"]["elements"][number], "team" | "news_added">): string | undefined;
}

/** Dates for every page built from `snapshot`. Undefined means nothing has happened yet to date the page by. */
export function sitemapDates(snapshot: DatedSnapshot): SitemapDates {
  const { generatedAt, bootstrap, fixtures } = snapshot;
  const capped = (ms: number) => (ms < Date.parse(generatedAt) ? new Date(ms).toISOString() : generatedAt);

  const lastKickoffOfDay = new Map<string, number>();
  for (const f of fixtures) {
    if (!f.kickoff_time) continue;
    const kickoff = Date.parse(f.kickoff_time);
    const day = ukDateKey(new Date(kickoff));
    lastKickoffOfDay.set(day, Math.max(kickoff, lastKickoffOfDay.get(day) ?? kickoff));
  }

  // While a match is being played this is the snapshot's time, through the cap.
  const match = (f: Fixture): string => {
    if (!f.kickoff_time) return generatedAt;
    const day = ukDateKey(new Date(f.kickoff_time));
    return capped(lastKickoffOfDay.get(day)! + RESULTS_FINAL_AFTER_MS);
  };

  const started = fixtures.filter(hasMatchPage);
  const clubDates = new Map<number, string>();
  for (const f of started) {
    for (const team of [f.team_h, f.team_a]) clubDates.set(team, latestDate([clubDates.get(team), match(f)])!);
  }

  const settled = new Set(settledGameweeks(bootstrap.events));
  const gameweek = (id: number): string | undefined => {
    const deadline = bootstrap.events.find((e) => e.id === id)?.deadline_time;
    const matches = started.filter((f) => f.event === id);
    const lastKickoff = latestDate(matches.map((f) => f.kickoff_time));
    return latestDate([
      deadline ? capped(Date.parse(deadline)) : undefined,
      ...matches.map(match),
      settled.has(id) && lastKickoff
        ? capped(startOfUkDay(new Date(Date.parse(lastKickoff) + GAMEWEEK_SETTLED_AFTER_MS)).getTime())
        : undefined,
    ]);
  };

  // Fixed pages rebuilt from match results: the league table, the list of
  // gameweeks, and how points work, whose rules and examples are learnt from
  // the points FPL awarded. Before the season starts they have no date.
  const played = new Set(started.map((f) => f.event));
  const gameweeks = startedGameweeks(bootstrap.events, fixtures);
  const resultPages: Record<string, string | undefined> = {
    [PATHS.teams]: latestDate(clubDates.values()),
    [PATHS.gameweeks]: latestDate(gameweeks.map(gameweek)),
    [PATHS.points]: latestDate(gameweeks.filter((id) => played.has(id)).map(gameweek)),
  };

  return {
    snapshot: generatedAt,
    fixedPage: (path) => {
      if (path in EVERGREEN_PAGE_DATES) return noLaterThan(EVERGREEN_PAGE_DATES[path], generatedAt);
      return path in resultPages ? resultPages[path] : generatedAt;
    },
    match,
    gameweek,
    club: (teamId) => clubDates.get(teamId),
    player: ({ team, news_added }) => {
      const news = news_added ? Date.parse(news_added) : NaN;
      return latestDate([clubDates.get(team), Number.isFinite(news) ? capped(news) : undefined]);
    },
  };
}
