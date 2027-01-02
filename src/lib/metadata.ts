// Pure builders for each page's <head> metadata (titles, descriptions,
// canonical URLs, Open Graph). The page files call them; relative imports, not
// `@/`, so the Vitest tests can import this file without the Next.js alias.
//
// Canonicals are relative paths ending in "/" (trailingSlash: true); the root
// layout's metadataBase turns them into absolute URLs under SITE_URL.
//
// Every page names its share picture explicitly (shareImageFor: its part of the
// site's, or the site's own): Next only injects src/app/opengraph-image.tsx
// into its own segment, and a child page's openGraph object replaces the
// inherited images.

import type { Metadata, Viewport } from "next";
import type { PlayerDetail } from "./fpl";
import { APPLE_ICON, THEME_COLOURS } from "./app-install";
import { formatSeason, type PublishedRecap } from "./recaps";
import { absoluteUrl, creatorPath, FEED_PATH, FEED_TITLE, managerPath, PATHS, playerPath, SITE_DESCRIPTION, SITE_NAME, SITE_OG_IMAGE, SITE_URL } from "./site";
import { shareImageFor } from "./share-images";

type OpenGraph = NonNullable<Metadata["openGraph"]>;

/** Open Graph fields every page shares. A page's `openGraph` replaces the layout's, so each page spreads these in. */
export const BASE_OPEN_GRAPH = {
  type: "website",
  siteName: SITE_NAME,
  locale: "en_GB",
  images: [SITE_OG_IMAGE],
} as const satisfies OpenGraph;

/** Twitter card fields every page shares. */
export const BASE_TWITTER = {
  card: "summary_large_image",
  images: [SITE_OG_IMAGE],
} as const satisfies NonNullable<Metadata["twitter"]>;

/** The RSS feed link in every page's <head>. A page's `alternates` replaces the layout's, so each page repeats it. */
const FEED_ALTERNATE = {
  "application/rss+xml": [{ url: absoluteUrl(FEED_PATH), title: FEED_TITLE }],
} satisfies NonNullable<Metadata["alternates"]>["types"];

/** Root layout metadata: site-wide defaults, no canonical (so not-found pages get none). */
export const rootMetadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: {
    template: `%s | ${SITE_NAME}`,
    default: `${SITE_NAME}: Fantasy Premier League fixtures and player stats`,
  },
  description: SITE_DESCRIPTION,
  applicationName: SITE_NAME,
  alternates: { types: FEED_ALTERNATE },
  openGraph: {
    ...BASE_OPEN_GRAPH,
    title: SITE_NAME,
    description: SITE_DESCRIPTION,
  },
  twitter: BASE_TWITTER,
  // Naming one kind makes Next.js leave out the link it adds for src/app/icon.svg, so that one is named too.
  icons: { icon: { url: "/icon.svg", sizes: "any", type: "image/svg+xml" }, apple: { url: APPLE_ICON.path, sizes: `${APPLE_ICON.size}x${APPLE_ICON.size}`, type: "image/png" } },
  appleWebApp: { title: SITE_NAME, statusBarStyle: "default" },
};

/**
 * The browser's own bars take the colour of the grass at the top of every page.
 * No `viewportFit: "cover"`: see "Installed on a phone" in globals.css.
 */
export const rootViewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: THEME_COLOURS.light },
    { media: "(prefers-color-scheme: dark)", color: THEME_COLOURS.dark },
  ],
};

interface PageMetadataInput {
  /** Page title. Templated with " | FPL Stats" unless `absoluteTitle` is set. */
  title: string;
  description: string;
  /** Site path ending in "/", e.g. PATHS.fixtures. */
  path: string;
  /** Use the title as is, ignoring the layout's template (needed for app/page.tsx, which shares the layout's segment). */
  absoluteTitle?: boolean;
  openGraph?: Partial<OpenGraph>;
}

/** Title, description, canonical and Open Graph for one indexable page. */
export function pageMetadata({ title, description, path, absoluteTitle, openGraph }: PageMetadataInput): Metadata {
  const images = [shareImageFor(path)];
  return {
    title: absoluteTitle ? { absolute: title } : title,
    description,
    alternates: { canonical: path, types: FEED_ALTERNATE },
    openGraph: {
      ...BASE_OPEN_GRAPH,
      images,
      title,
      description,
      url: path,
      ...openGraph,
    } as OpenGraph,
    twitter: { ...BASE_TWITTER, images, title, description },
  };
}

export const homeMetadata: Metadata = pageMetadata({
  // The domain is in it because a search for the address found pages that spell it out, and the site didn't.
  title: `${SITE_NAME}: free Fantasy Premier League tools | ${new URL(SITE_URL).host}`,
  description:
    "Free Fantasy Premier League tools and stats: fixture difficulty, price changes, injuries, live points, a transfer planner and figures for every player.",
  path: PATHS.home,
  absoluteTitle: true,
});

/** The Deadline briefing, named after the next gameweek (null once the season's last deadline has passed). */
export function briefingMetadata(gameweek: number | null): Metadata {
  return pageMetadata({
    title: gameweek ? `FPL Gameweek ${gameweek} deadline: when it is and what to check` : "FPL deadline briefing",
    description:
      "When the next FPL deadline is and what to check before it: what experts and top managers are doing, fixtures, injuries, suspensions and price changes.",
    path: PATHS.briefing,
  });
}

export const fixturesMetadata: Metadata = pageMetadata({
  title: "FPL fixture difficulty rating (FDR) for every club",
  description:
    "Fantasy Premier League fixture difficulty ratings for every Premier League team, gameweek by gameweek, to plan transfers and spot easy runs of fixtures.",
  path: PATHS.fixtures,
});

export const swingsMetadata: Metadata = pageMetadata({
  title: "FPL fixture swings: whose fixtures get easier or harder",
  description:
    "Which Premier League clubs' fixtures are about to turn easier or harder, the gameweek each run turns, and every club's best run in the next eight gameweeks.",
  path: PATHS.swings,
});

export const rotationMetadata: Metadata = pageMetadata({
  title: "FPL rotation planner: goalkeeper and defender pairs",
  description:
    "Which two Premier League clubs' fixtures fit together best, so you can start the cheap FPL goalkeeper or defender with the easier match each gameweek.",
  path: PATHS.rotation,
});

export const playersMetadata: Metadata = pageMetadata({
  title: "FPL player stats: points, price, form and xG",
  description:
    "Sortable Fantasy Premier League stats for every player: price, total points, form, ownership, goals, assists, expected goals and more.",
  path: PATHS.players,
});

/** "—" is the transforms' placeholder for a missing team or position. */
const known = (value: string) => (value && value !== "—" ? value : null);

/**
 * A player who can't be picked and hasn't played this season: his page is
 * zeros. It stays for anyone who follows a link, but search engines are asked
 * to leave it out, and so does the sitemap, until he plays or is available.
 */
export const isEmptyPlayer = (minutes: number, unavailable: boolean) => minutes === 0 && unavailable;

/**
 * Metadata for /players/[code]/. People search for "<name> fpl", so the title
 * starts with those words; the figures and next matches are in the description,
 * which search engines show beneath it. `next` is the opponents, "CRY (A)".
 */
export function playerMetadata(player: PlayerDetail, next: readonly string[] = []): Metadata {
  const team = known(player.teamName);
  const position = known(player.position);
  const title = `${player.name} FPL points, price and fixtures${team ? ` (${team})` : ""}`;

  const { total_points, form, selected_by_percent } = player.stats;
  const who = [team, position?.toLowerCase()].filter(Boolean).join(" ");
  const description =
    `${player.name} is a £${player.price.toFixed(1)}m ${who || "player"} in Fantasy Premier League with ` +
    `${total_points} points this season (form ${form}, owned by ${Number(selected_by_percent).toFixed(1)}% of managers). ` +
    (next.length ? `Next: ${next.join(", ")}.` : "Gameweek points, goals, assists, expected goals and more.");

  const metadata = pageMetadata({
    title,
    description,
    path: playerPath(player),
    openGraph: { type: "profile" },
  });
  return isEmptyPlayer(player.stats.minutes, player.availability?.status === "unavailable") ? { ...metadata, robots: { index: false } } : metadata;
}

/** For an unknown player id. dynamicParams = false makes this unreachable in the export, but keep it safe. */
export const playerNotFoundMetadata: Metadata = {
  title: "Player not found",
  robots: { index: false },
};

/** Cuts text to at most `max` characters at a word boundary, adding "…" if it was cut. */
export function truncateDescription(text: string, max = 160): string {
  const clean = text.replace(/\s+/g, " ").trim();
  if (clean.length <= max) return clean;
  const cut = clean.slice(0, max - 1);
  const space = cut.lastIndexOf(" ");
  return `${(space > max / 2 ? cut.slice(0, space) : cut).replace(/[\s,;:.\-–—]+$/, "")}…`;
}

/** Metadata for /recap/<season>/gw<N>/: the headline as the title, the opening (recapSummary) as the description and share text. */
export function recapMetadata(recap: PublishedRecap): Metadata {
  return pageMetadata({
    title: `FPL GW${recap.gameweek} recap: ${recap.headline}`,
    description: truncateDescription(
      `Fantasy Premier League ${formatSeason(recap.season)} Gameweek ${recap.gameweek} recap. ${recap.summary}`,
    ),
    path: recap.path,
    openGraph: { type: "article", publishedTime: recap.generatedAt },
  });
}

/** For an unknown recap. dynamicParams = false makes this unreachable in the export, but keep it safe. */
export const recapNotFoundMetadata: Metadata = {
  title: "Recap not found",
  robots: { index: false },
};

/** The archive. Until the first recap is published it is an empty page, so keep it out of search results. */
export function recapArchiveMetadata(recapCount: number): Metadata {
  const metadata = pageMetadata({
    title: "FPL gameweek recaps",
    description:
      "A short recap of every Fantasy Premier League gameweek: the biggest scores, captains, differentials and talking points, checked against FPL's data.",
    path: PATHS.recaps,
  });
  return recapCount > 0 ? metadata : { ...metadata, robots: { index: false } };
}

/** The Creator calls page. Until the first calls are captured it is an empty page, so keep it out of search results. */
export function creatorsMetadata(gameweeks: number): Metadata {
  const metadata = pageMetadata({
    title: "FPL creator calls: the experts' transfers and captains",
    description:
      "The transfers, captains and chips well-known FPL creators say they're going with before each deadline, from their free podcasts, and where most of them agree.",
    path: PATHS.creators,
  });
  return gameweeks > 0 ? metadata : { ...metadata, robots: { index: false } };
}

/** A creator's page, named after the newest gameweek they have a call for. */
export function creatorMetadata(creator: { id: string; name: string; gameweek: number; /** Their newest call in a few words, "Saka in, Palmer out". */ call?: string }): Metadata {
  return pageMetadata({
    title: `${creator.name}: FPL transfers and captain picks, Gameweek ${creator.gameweek}`,
    description: creator.call
      ? `What ${creator.name} said for Gameweek ${creator.gameweek}: ${creator.call}. Their transfers, captains and chips from their free podcast, and how earlier calls turned out.`
      : `The transfers, captains and chips ${creator.name} said they were going with before each Fantasy Premier League deadline, taken from their free podcast, and how those calls turned out.`,
    path: creatorPath(creator.id),
  });
}

export const creatorNotFoundMetadata: Metadata = {
  title: "Creator not found",
  robots: { index: false },
};

/** The Elite teams page. Without the managers' teams it is a short explanation, so keep it out of search results. */
export function creatorTeamsMetadata(hasTeams: boolean): Metadata {
  const metadata = pageMetadata({
    title: "FPL elite teams: who top managers own and captain",
    description:
      "The real FPL teams of well-known top managers after each deadline: who they own and captain beside everyone else, and the transfers they made.",
    path: PATHS.creatorTeams,
  });
  return hasTeams ? metadata : { ...metadata, robots: { index: false } };
}

/** The Top managers page. Until a gameweek has been counted it is a short explanation, so keep it out of search results. */
export function topManagersMetadata(hasCounts: boolean): Metadata {
  const metadata = pageMetadata({
    title: "What the top 1,000 FPL managers own, captain and buy",
    description:
      "Ownership, captains, transfers and chips of the top 1,000 FPL managers, and of managers with several top-10k finishes, counted each gameweek.",
    path: PATHS.topManagers,
  });
  return hasCounts ? metadata : { ...metadata, robots: { index: false } };
}

/** The Second opinions page. With fewer than two sources it is a short explanation, so keep it out of search results. */
export function opinionsMetadata(gameweek: number | null): Metadata {
  const metadata = pageMetadata({
    title: gameweek ? `FPL second opinions: Gameweek ${gameweek} players compared` : "FPL second opinions",
    description:
      "Expected points, elite managers, creators and the crowd side by side on the FPL players worth discussing before the deadline, and where they disagree.",
    path: PATHS.opinions,
  });
  return gameweek ? metadata : { ...metadata, robots: { index: false } };
}

/** The visitor's own watchlist: it is built empty, so it stays out of search results and the sitemap. */
export const watchlistMetadata: Metadata = {
  ...pageMetadata({
    title: "Your FPL watchlist",
    description: "The Fantasy Premier League players you've starred: price and availability changes since, form, expected points and next fixtures.",
    path: PATHS.watchlist,
  }),
  robots: { index: false },
};

export const privacyMetadata: Metadata = pageMetadata({
  title: "Privacy: what this site keeps and what it doesn't",
  description:
    "What FPL Stats saves in your browser, what its server receives when you enter a team id, how visits are counted without cookies, and how to clear it.",
  path: PATHS.privacy,
});

/** A tracked manager's page: their name and gameweek in the title. */
export function managerMetadata(manager: { id: string; name: string; gameweek: number }): Metadata {
  return pageMetadata({
    title: `${manager.name}'s FPL team: Gameweek ${manager.gameweek}`,
    description: `${manager.name}'s real Fantasy Premier League team in Gameweek ${manager.gameweek}: the XI, captain and transfers, their season week by week and their record in earlier seasons.`,
    path: managerPath(manager.id),
  });
}

export const managerNotFoundMetadata: Metadata = {
  title: "Manager not found",
  robots: { index: false },
};

/** The 404 page: no canonical. Next adds <meta name="robots" content="noindex"> to not-found pages itself. */
export const notFoundMetadata: Metadata = {
  title: { absolute: `Page not found | ${SITE_NAME}` },
};
