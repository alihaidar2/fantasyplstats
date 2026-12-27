// The site's main navigation: the top bar's menus (and the phone menu's),
// which section a URL belongs to (for the active state), and the phone's tab
// bar. Pure data and functions; relative imports, not `@/`, so the Vitest
// tests can import it.

import { gameweekPath, PATHS } from "./site";

export interface NavLink {
  label: string;
  href: string;
}

export type NavSectionId = "fixtures" | "players" | "teams" | "gameweeks" | "tools" | "recap" | "creators";

export interface NavSection {
  id: NavSectionId;
  label: string;
  /** The section's main page: what its label links to, so it works without JavaScript. */
  href: string;
  /** A section with one page is a plain link; one with several is a menu. */
  links: readonly NavLink[];
}

export interface NavGameweeks {
  /** "2026-27": part of a gameweek page's address. */
  season: string;
  /** The newest gameweek with a page (the current one once it has started); null pre-season. */
  latest: number | null;
  /** The newest gameweek FPL has published a team of the week for; null before any is settled. */
  teamOfTheWeek: number | null;
  /** Whether any recap is published; the Recap item is left out until one is. */
  recaps: boolean;
  /** Whether any creator calls are captured; the Podcast calls item is left out until some are. */
  creators: boolean;
  /** Whether the tracked managers' teams are fetched; the Elite managers' teams item is left out until they are. */
  teams: boolean;
  /** Whether the top managers' group counts are there; the What the top 1,000 own item is left out until they are. */
  topManagers?: boolean;
  /** Whether at least two sources have a view on the next gameweek; the Second opinions item is left out otherwise. */
  opinions?: boolean;
}

/**
 * The navigation's sections, in order (the top bar's items). The gameweek links depend on the snapshot,
 * so they are passed in (and left out before the season starts).
 */
export function buildNav({ season, latest, teamOfTheWeek, recaps, creators, teams, opinions, topManagers = false }: NavGameweeks): NavSection[] {
  return [
    // First, because the phone's tab bar has Fixtures, Players and Live but no tools.
    {
      id: "tools",
      label: "Tools",
      href: PATHS.tools,
      links: [
        { label: "Squad planner", href: PATHS.planner },
        { label: "Compare players", href: PATHS.compare },
        { label: "Mini-league hub", href: PATHS.rivals },
        { label: "Chip planner", href: PATHS.chips },
        { label: "Captain comparison", href: PATHS.captain },
        { label: "Your season", href: PATHS.season },
        { label: "All tools", href: PATHS.tools },
      ],
    },
    {
      id: "fixtures",
      label: "Fixtures",
      href: PATHS.fixtures,
      links: [
        { label: "Fixture difficulty", href: PATHS.fixtures },
        { label: "Doubles and blanks", href: PATHS.schedule },
        { label: "Fixture swings", href: PATHS.swings },
        { label: "Rotation pairs", href: PATHS.rotation },
      ],
    },
    {
      id: "players",
      label: "Players",
      href: PATHS.players,
      links: [
        { label: "All players", href: PATHS.players },
        { label: "Season leaders", href: PATHS.leaders },
        { label: "Watchlist", href: PATHS.watchlist },
        { label: "Injuries", href: PATHS.availability },
        { label: "Suspension watch", href: PATHS.suspensions },
        { label: "Price changes", href: PATHS.prices },
        { label: "Value", href: PATHS.value },
        { label: "Set pieces", href: PATHS.setPieces },
        { label: "Template team", href: PATHS.template },
        { label: "Differentials", href: PATHS.differentials },
        { label: "Expected points", href: PATHS.projections },
        ...(opinions ? [{ label: "Second opinions", href: PATHS.opinions }] : []),
      ],
    },
    { id: "teams", label: "Clubs", href: PATHS.teams, links: [{ label: "Table and clubs", href: PATHS.teams }] },
    {
      id: "gameweeks",
      label: "Gameweeks",
      href: PATHS.gameweeks,
      links: [
        { label: "Live points", href: PATHS.live },
        ...(latest ? [{ label: `Gameweek ${latest} results`, href: gameweekPath(season, latest) }] : []),
        ...(teamOfTheWeek
          ? [{ label: `Team of the week (GW${teamOfTheWeek})`, href: `${gameweekPath(season, teamOfTheWeek)}#team-of-the-week` }]
          : []),
        { label: "All gameweeks", href: PATHS.gameweeks },
        { label: "Points and terms explained", href: PATHS.points },
      ],
    },
    ...(recaps
      ? [{ id: "recap" as const, label: "Recaps", href: PATHS.recaps, links: [{ label: "Gameweek recaps", href: PATHS.recaps }] }]
      : []),
    ...(creators || teams || topManagers
      ? [
          {
            id: "creators" as const,
            // One name for three pages a newcomer can't tell apart; each label says what its page holds.
            label: "Experts",
            href: creators ? PATHS.creators : teams ? PATHS.creatorTeams : PATHS.topManagers,
            links: [
              ...(creators ? [{ label: "Podcast calls", href: PATHS.creators }] : []),
              ...(teams ? [{ label: "Elite managers' teams", href: PATHS.creatorTeams }] : []),
              ...(topManagers ? [{ label: "What the top 1,000 own", href: PATHS.topManagers }] : []),
            ],
          },
        ]
      : []),
  ];
}

/** The pages above the sections in the menu, in order. */
export const TOP_LINKS: readonly NavLink[] = [
  { label: "Overview", href: PATHS.home },
  { label: "Deadline briefing", href: PATHS.briefing },
];

/** The footer's pages, which are in no menu: the search finds them all the same. */
export const FOOTER_LINKS: readonly NavLink[] = [{ label: "Privacy", href: PATHS.privacy }];

/** The top link that is the current page, if any; none on the not-found page, like navState. */
export function currentTopLink(pathname: string, segment: string | null): string | null {
  if (segment === NOT_FOUND_SEGMENT) return null;
  const path = normalisePath(pathname);
  return TOP_LINKS.find((l) => l.href === path)?.href ?? null;
}

/** "/players/1" -> "/players/1/" (the site's URLs end in "/"; usePathname may not). */
export function normalisePath(pathname: string): string {
  return pathname.endsWith("/") ? pathname : `${pathname}/`;
}

const SECTION_PREFIXES: readonly [string, NavSectionId][] = [
  [PATHS.fixtures, "fixtures"],
  [PATHS.players, "players"],
  [PATHS.projections, "players"],
  [PATHS.teams, "teams"],
  [PATHS.gameweeks, "gameweeks"],
  ["/matches/", "gameweeks"],
  [PATHS.live, "gameweeks"],
  [PATHS.points, "gameweeks"],
  [PATHS.tools, "tools"],
  [PATHS.recaps, "recap"],
  [PATHS.creators, "creators"],
];

/** The header section a page belongs to (player pages are under Players, match pages under Gameweeks). */
export function sectionOf(pathname: string): NavSectionId | null {
  const path = normalisePath(pathname);
  return SECTION_PREFIXES.find(([prefix]) => path.startsWith(prefix))?.[1] ?? null;
}

/** The link that is the current page, if any (the first one, when two point at the same page). */
export function currentHref(sections: readonly NavSection[], pathname: string): string | null {
  const path = normalisePath(pathname);
  for (const section of sections) {
    for (const link of section.links) {
      if (link.href.split("#")[0] === path) return link.href;
    }
  }
  return null;
}

/** The layout segment of the not-found page: `usePathname()` there is the real URL on the client, but "/_not-found/" in the exported HTML. */
export const NOT_FOUND_SEGMENT = "/_not-found";

/**
 * The current section and page for the header. On the not-found page neither
 * is set, so the client's render matches the exported HTML (which was made for
 * "/_not-found/", not the URL that was asked for).
 */
export function navState(
  sections: readonly NavSection[],
  pathname: string,
  segment: string | null,
): { active: NavSectionId | null; current: string | null } {
  if (segment === NOT_FOUND_SEGMENT) return { active: null, current: null };
  return { active: sectionOf(pathname), current: currentHref(sections, pathname) };
}

/** The phone's bottom tab bar; "More" (not listed) opens the full menu. */
export const TAB_BAR = [
  { id: "home", label: "Home", href: PATHS.home },
  { id: "fixtures", label: "Fixtures", href: PATHS.fixtures },
  { id: "players", label: "Players", href: PATHS.players },
  { id: "live", label: "Live", href: PATHS.live },
] as const;

export type TabId = (typeof TAB_BAR)[number]["id"] | "more";

/**
 * The tab to highlight: Home on the home page, Fixtures and Players for their
 * sections, Live on the live page, and More for every other page (its links
 * are in the menu). Null on the not-found page, like navState.
 */
export function activeTab(pathname: string, segment: string | null): TabId | null {
  if (segment === NOT_FOUND_SEGMENT) return null;
  const path = normalisePath(pathname);
  if (path === PATHS.home) return "home";
  if (path === PATHS.live) return "live";
  const section = sectionOf(path);
  return section === "fixtures" || section === "players" ? section : "more";
}
