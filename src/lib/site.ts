// Site-wide constants for metadata, the sitemap, robots.txt and OG images.
// Paths end with "/" because next.config.ts sets trailingSlash: true, so these
// match the URLs the static site actually serves (players/223094/index.html).

export const SITE_URL = "https://fantasyplstats.com";
export const SITE_NAME = "FPL Stats";
/** The domain read as words: what people who have only seen the address type. The home page says both. */
export const SITE_OTHER_NAME = "Fantasy PL Stats";
export const SITE_DESCRIPTION =
  "Fantasy Premier League fixture difficulty, player stats and form, rebuilt from Fantasy Premier League's public data through the day.";

/** Shown in every page's footer. The FPL API is unofficial and the names are trademarks. */
export const FOOTER_DISCLAIMER =
  "Unofficial fan site, not affiliated with the Premier League or Fantasy Premier League.";

/** Every fixed page on the site. The feature areas' own path constants point here. */
export const PATHS = {
  home: "/",
  briefing: "/briefing/",
  fixtures: "/fixtures/",
  schedule: "/fixtures/schedule/",
  swings: "/fixtures/swings/",
  rotation: "/fixtures/rotation/",
  players: "/players/",
  leaders: "/players/leaders/",
  availability: "/players/availability/",
  suspensions: "/players/suspensions/",
  prices: "/players/prices/",
  value: "/players/value/",
  setPieces: "/players/set-pieces/",
  template: "/players/template/",
  opinions: "/players/opinions/",
  watchlist: "/players/watchlist/",
  differentials: "/players/differentials/",
  projections: "/projections/",
  teams: "/teams/",
  gameweeks: "/gameweeks/",
  live: "/live/",
  points: "/points/",
  tools: "/tools/",
  planner: "/tools/planner/",
  compare: "/tools/compare/",
  rivals: "/tools/rivals/",
  chips: "/tools/chips/",
  captain: "/tools/captain/",
  season: "/tools/season/",
  recaps: "/recap/",
  creators: "/creators/",
  creatorTeams: "/creators/teams/",
  topManagers: "/creators/teams/top-managers/",
  privacy: "/privacy/",
} as const;

/**
 * Where visitors can write: an email address or a web page's full address
 * ("https://..."). This is the one switch for the feedback link, in the footer
 * and on the privacy page: while it is null neither shows anything about it.
 */
export const FEEDBACK_ADDRESS: string | null = null;

/** What the feedback link opens, or null while there is no address. */
export function feedbackHref(address: string | null): string | null {
  const to = address?.trim();
  if (!to) return null;
  return /^https:\/\//.test(to) ? to : `mailto:${to}`;
}

/** The RSS feed (src/app/feed.xml): a file, not a page, so it isn't in PATHS. */
export const FEED_PATH = "/feed.xml";
export const FEED_TITLE = `${SITE_NAME}: recaps and creator calls`;

/** The deadline calendar (src/app/deadlines.ics): a file too. */
export const DEADLINES_PATH = "/deadlines.ics";
/** The briefing's section with the links to subscribe to it. */
export const REMINDERS_ID = "reminders";
/** The doubles and blanks page's list of every deadline still to come. */
export const DEADLINES_ID = "deadlines";

/**
 * The site's own share image, rendered by src/app/opengraph-image.tsx (the main
 * pages have theirs: share-images.ts). Its
 * generateImageMetadata id ("og.png") makes the export write it to
 * out/opengraph-image/og.png. Pages set their own openGraph object, which
 * replaces the one that file would inject, so src/lib/metadata.ts adds this
 * to every page explicitly.
 */
export const SITE_OG_IMAGE = {
  url: "/opengraph-image/og.png",
  width: 1200,
  height: 630,
  type: "image/png",
  alt: `${SITE_NAME}: Fantasy Premier League stats and tools`,
} as const;

/**
 * A player's page: /players/223094/. The number is FPL's `code`, which stays
 * with a player from season to season, never his `id`, which FPL gives to
 * someone else every August. That is why this takes the player, not a number.
 * A player whose code isn't known (0) has no page, so his link is the list's.
 */
export const playerPath = ({ code = 0 }: { code?: number }) => (code > 0 ? `/players/${code}/` : PATHS.players);

/** A tracked manager's page: /creators/teams/fpl-harry/ (ids come from src/lib/creators/managers.ts). */
export const managerPath = (id: string) => `${PATHS.creatorTeams}${id}/`;

/** A creator's page: /creators/fpl-harry/ (ids come from src/lib/creators/sources.ts). */
export const creatorPath = (id: string) => `${PATHS.creators}${id}/`;

/** A club page: /teams/manchester-city/ (slugs come from src/lib/stats/teams.ts). */
export const teamPath = (slug: string) => `${PATHS.teams}${slug}/`;

/** A gameweek page: /gameweeks/2026-27/7/. The season is in it because gameweek numbers restart every August. */
export const gameweekPath = (season: string, gameweek: number) => `${PATHS.gameweeks}${season}/${gameweek}/`;

/** A match page: /matches/2026-27/123/ (FPL's fixture id, which restarts each season). */
export const matchPath = (season: string, fixtureId: number) => `/matches/${season}/${fixtureId}/`;

/** A recap's permanent page: /recap/2026-27/gw4/ (the gameweek is not zero-padded). */
export const recapPath = (season: string, gameweek: number) => `/recap/${season}/gw${gameweek}/`;

/** Absolute URL for a site path. */
export const absoluteUrl = (path: string) => new URL(path, SITE_URL).toString();
