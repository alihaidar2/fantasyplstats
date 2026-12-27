// Pure builders for sitemap.xml and robots.txt (src/app/sitemap.ts and
// src/app/robots.ts call them). Relative imports, not `@/`, so the Vitest
// tests can import this file without the Next.js path alias.

import type { MetadataRoute } from "next";
import { settledGameweeks, type Snapshot } from "./fpl";
import { creatorPageIds } from "./creator-pages";
import { isEmptyPlayer } from "./metadata";
import type { PublishedRecap } from "./recaps";
import { absoluteUrl, creatorPath, gameweekPath, managerPath, matchPath, PATHS, playerPath, SITE_URL } from "./site";
import { hasMatchPage, startedGameweeks } from "./stats/matches/shared";
import { seasonOf } from "./recap/context";
import { buildClubs } from "./stats/teams";
import { latestDate, noLaterThan, sitemapDates } from "./sitemap-dates";

export const SITEMAP_URL = absoluteUrl("/sitemap.xml");

type Entry = MetadataRoute.Sitemap[number];
type ChangeFrequency = NonNullable<Entry["changeFrequency"]>;

/** The site's fixed pages: path, priority and how often each changes. */
const FIXED_PAGES: readonly [path: string, priority: number, changeFrequency: ChangeFrequency][] = [
  [PATHS.home, 1, "daily"],
  [PATHS.fixtures, 0.9, "daily"],
  [PATHS.players, 0.9, "daily"],
  [PATHS.teams, 0.9, "daily"],
  [PATHS.briefing, 0.9, "daily"],
  [PATHS.live, 0.8, "hourly"],
  [PATHS.gameweeks, 0.8, "daily"],
  [PATHS.schedule, 0.8, "daily"],
  [PATHS.swings, 0.8, "daily"],
  [PATHS.leaders, 0.8, "daily"],
  [PATHS.rotation, 0.8, "daily"],
  [PATHS.availability, 0.8, "daily"],
  [PATHS.suspensions, 0.8, "daily"],
  [PATHS.prices, 0.8, "daily"],
  [PATHS.template, 0.8, "daily"],
  [PATHS.projections, 0.8, "daily"],
  [PATHS.opinions, 0.7, "daily"],
  [PATHS.differentials, 0.8, "daily"],
  [PATHS.planner, 0.8, "daily"],
  [PATHS.value, 0.7, "daily"],
  [PATHS.setPieces, 0.7, "daily"],
  [PATHS.compare, 0.7, "daily"],
  [PATHS.rivals, 0.7, "weekly"],
  [PATHS.season, 0.7, "weekly"],
  [PATHS.chips, 0.7, "daily"],
  [PATHS.captain, 0.7, "daily"],
  [PATHS.tools, 0.6, "weekly"],
  [PATHS.points, 0.5, "weekly"],
  [PATHS.privacy, 0.2, "yearly"],
];

/**
 * Every page on the site worth finding in a search, as absolute URLs ending in
 * "/" (trailingSlash: true). Pages of zeros are left out (isEmptyPlayer).
 * Each page's date moves only when its content does: sitemap-dates.ts works
 * them out from the snapshot, and a page nothing has happened to yet (a club
 * before its first match) has none. Recap pages don't change once published,
 * so each is dated from its recap; the archive is listed only once there is a
 * recap (until then it is an empty, noindex page). The same goes for the
 * Creator calls page, dated from its newest calls file, and each creator's
 * page, dated from the newest file with a call of theirs; or, when newer, from
 * the latest gameweek to settle, which is when calls are graded.
 */
export function buildSitemap(
  snapshot: Pick<Snapshot, "generatedAt" | "bootstrap" | "fixtures">,
  recaps: readonly Pick<PublishedRecap, "path" | "generatedAt">[] = [],
  creatorCalls: readonly { updatedAt: string; calls: readonly { creatorId: string }[] }[] = [],
  /** When the tracked managers' teams were fetched; null when the Elite teams page has nothing to show. */
  managerTeamsAt: string | null = null,
  /** The tracked managers who have a page (their ids), listed with the same date. */
  managerIds: readonly string[] = [],
  /** The build time: no content file's date may be later. (They can be newer than the snapshot.) */
  now: Date = new Date(),
  /** Whether Second opinions has enough sources; without them it is a short noindex page and isn't listed. */
  hasOpinions = true,
  /** When the top managers' groups were last counted; null when that page has nothing to show. */
  topManagersAt: string | null = null,
): MetadataRoute.Sitemap {
  const dates = sitemapDates(snapshot);
  const season = seasonOf(snapshot);
  const players = [...new Map(snapshot.bootstrap.elements.map((e) => [e.id, e])).values()].filter((e) => e.code > 0 && !isEmptyPlayer(e.minutes, e.status === "u")).sort((a, b) => a.id - b.id);
  const fileDate = (date: string) => noLaterThan(date, now.toISOString());
  const newestRecap = latestDate(recaps.map((r) => fileDate(r.generatedAt)));
  const newestCalls = latestDate(creatorCalls.map((c) => fileDate(c.updatedAt)));
  const settled = settledGameweeks(snapshot.bootstrap.events);
  const lastGraded = latestDate(settled.map(dates.gameweek));
  const teamsAt = managerTeamsAt && fileDate(managerTeamsAt);
  const gameweekEntry = (gameweek: number | null, url: string, lastModified: string | undefined, priority: number): Entry => ({
    url,
    lastModified,
    changeFrequency: gameweek !== null && settled.includes(gameweek) ? "monthly" : "daily",
    priority,
  });

  return [
    ...FIXED_PAGES.filter(([path]) => hasOpinions || path !== PATHS.opinions).map(([path, priority, changeFrequency]) => ({
      url: absoluteUrl(path),
      lastModified: dates.fixedPage(path),
      changeFrequency,
      priority,
    })),
    ...(newestRecap
      ? [{ url: absoluteUrl(PATHS.recaps), lastModified: newestRecap, changeFrequency: "weekly" as const, priority: 0.8 }]
      : []),
    ...recaps.map((r) => ({
      url: absoluteUrl(r.path),
      lastModified: fileDate(r.generatedAt),
      changeFrequency: "yearly" as const,
      priority: 0.7,
    })),
    ...(newestCalls
      ? [
          {
            url: absoluteUrl(PATHS.creators),
            lastModified: latestDate([newestCalls, lastGraded]),
            changeFrequency: "daily" as const,
            priority: 0.8,
          },
        ]
      : []),
    ...creatorPageIds(creatorCalls).map((id) => ({
      url: absoluteUrl(creatorPath(id)),
      lastModified: latestDate([
        ...creatorCalls.filter((f) => f.calls.some((c) => c.creatorId === id)).map((f) => fileDate(f.updatedAt)),
        lastGraded,
      ]),
      changeFrequency: "daily" as const,
      priority: 0.5,
    })),
    ...(teamsAt
      ? [
          { url: absoluteUrl(PATHS.creatorTeams), lastModified: latestDate([teamsAt, newestCalls]), changeFrequency: "daily" as const, priority: 0.8 },
          ...managerIds.map((id) => ({
            url: absoluteUrl(managerPath(id)),
            lastModified: teamsAt,
            changeFrequency: "daily" as const,
            priority: 0.5,
          })),
        ]
      : []),
    ...(topManagersAt
      ? [{ url: absoluteUrl(PATHS.topManagers), lastModified: fileDate(topManagersAt), changeFrequency: "daily" as const, priority: 0.7 }]
      : []),
    ...buildClubs(snapshot.bootstrap.teams).map((club) => ({
      url: absoluteUrl(club.path),
      lastModified: dates.club(club.id),
      changeFrequency: "daily" as const,
      priority: 0.7,
    })),
    ...startedGameweeks(snapshot.bootstrap.events, snapshot.fixtures).map((gw) =>
      gameweekEntry(gw, absoluteUrl(gameweekPath(season, gw)), dates.gameweek(gw), 0.6),
    ),
    ...snapshot.fixtures
      .filter(hasMatchPage)
      .sort((a, b) => a.id - b.id)
      .map((f) => gameweekEntry(f.event, absoluteUrl(matchPath(season, f.id)), dates.match(f), 0.5)),
    ...players.map((player) => ({
      url: absoluteUrl(playerPath(player)),
      lastModified: dates.player(player),
      changeFrequency: "daily" as const,
      priority: 0.6,
    })),
  ];
}

/** Crawl everything and point crawlers at the sitemap. */
export function buildRobots(): MetadataRoute.Robots {
  return {
    rules: { userAgent: "*", allow: "/" },
    sitemap: SITEMAP_URL,
    host: SITE_URL,
  };
}
