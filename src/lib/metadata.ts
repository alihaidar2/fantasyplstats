// Pure builders for each page's <head> metadata (titles, descriptions,
// canonical URLs, Open Graph). The page files call them; relative imports, not
// `@/`, so the Vitest tests can import this file without the Next.js alias.
//
// Canonicals are relative paths ending in "/" (trailingSlash: true); the root
// layout's metadataBase turns them into absolute URLs under SITE_URL.
//
// Every page carries the site-wide share image (SITE_OG_IMAGE) explicitly: Next
// only injects src/app/opengraph-image.tsx into its own segment, and a child
// page's openGraph object replaces the inherited images.

import type { Metadata } from "next";
import type { PlayerDetail } from "./fpl";
import { formatSeason, type PublishedRecap } from "./recaps";
import { absoluteUrl, creatorPath, FEED_PATH, FEED_TITLE, managerPath, PATHS, playerPath, SITE_DESCRIPTION, SITE_NAME, SITE_OG_IMAGE, SITE_URL } from "./site";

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
  return {
    title: absoluteTitle ? { absolute: title } : title,
    description,
    alternates: { canonical: path, types: FEED_ALTERNATE },
    openGraph: {
      ...BASE_OPEN_GRAPH,
      title,
      description,
      url: path,
      ...openGraph,
    } as OpenGraph,
    twitter: { ...BASE_TWITTER, title, description },
  };
}

export const homeMetadata: Metadata = pageMetadata({
  title: `${SITE_NAME}: Fantasy Premier League fixtures and player stats`,
  description:
    "Free Fantasy Premier League tools: a fixture difficulty matrix for every team and stats, prices and form for every FPL player, updated through the day.",
  path: PATHS.home,
  absoluteTitle: true,
});

/** The Deadline briefing, named after the next gameweek (null once the season's last deadline has passed). */
export function briefingMetadata(gameweek: number | null): Metadata {
  return pageMetadata({
    title: gameweek ? `FPL Gameweek ${gameweek} deadline briefing` : "FPL deadline briefing",
    description:
      "What to check before the next Fantasy Premier League deadline, on one page: what the experts and top managers are doing, fixtures, injuries, suspensions and price changes.",
    path: PATHS.briefing,
  });
}

export const fixturesMetadata: Metadata = pageMetadata({
  title: "FPL fixture difficulty matrix",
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
  title: "FPL player stats",
  description:
    "Sortable Fantasy Premier League stats for every player: price, total points, form, ownership, goals, assists, expected goals and more.",
  path: PATHS.players,
});

/** "—" is the transforms' placeholder for a missing team or position. */
const known = (value: string) => (value && value !== "—" ? value : null);

/** Metadata for /players/[code]/, built from the player's name, team, position and headline numbers. */
export function playerMetadata(player: PlayerDetail): Metadata {
  const team = known(player.teamName);
  const position = known(player.position);
  const context = [team, position].filter(Boolean).join(", ");
  const title = `${player.name}${context ? ` (${context})` : ""}: FPL stats, price and form`;

  const { total_points, form, selected_by_percent } = player.stats;
  const who = [team, position?.toLowerCase()].filter(Boolean).join(" ");
  const description =
    `${player.name} is a £${player.price.toFixed(1)}m ${who || "player"} in Fantasy Premier League with ` +
    `${total_points} points this season (form ${form}, owned by ${Number(selected_by_percent).toFixed(1)}% of managers). ` +
    "Gameweek points, goals, assists, expected goals and more.";

  return pageMetadata({
    title,
    description,
    path: playerPath(player),
    openGraph: { type: "profile" },
  });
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
    title: `GW${recap.gameweek} recap: ${recap.headline}`,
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
      "Every Fantasy Premier League gameweek recap on FPL Stats: the week's biggest scores, captains, differentials and talking points, written from verified FPL data.",
    path: PATHS.recaps,
  });
  return recapCount > 0 ? metadata : { ...metadata, robots: { index: false } };
}

/** The Creator calls page. Until the first calls are captured it is an empty page, so keep it out of search results. */
export function creatorsMetadata(gameweeks: number): Metadata {
  const metadata = pageMetadata({
    title: "FPL creator calls: what the experts are doing this gameweek",
    description:
      "The transfers, captains and chips well-known Fantasy Premier League creators say they're going with before each deadline, taken from their free podcasts, with the consensus across them.",
    path: PATHS.creators,
  });
  return gameweeks > 0 ? metadata : { ...metadata, robots: { index: false } };
}

/** A creator's page, named after the newest gameweek they have a call for. */
export function creatorMetadata(creator: { id: string; name: string; gameweek: number }): Metadata {
  return pageMetadata({
    title: `${creator.name}: FPL transfers and captain picks, Gameweek ${creator.gameweek}`,
    description: `The transfers, captains and chips ${creator.name} said they were going with before each Fantasy Premier League deadline, taken from their free podcast, and how those calls turned out.`,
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
    title: "FPL elite teams: what top managers own, captain and transfer",
    description:
      "The real Fantasy Premier League teams of well-known top managers after each deadline: who they own and captain against overall ownership, the transfers they made, and whether creators did what they said.",
    path: PATHS.creatorTeams,
  });
  return hasTeams ? metadata : { ...metadata, robots: { index: false } };
}

/** The Top managers page. Until a gameweek has been counted it is a short explanation, so keep it out of search results. */
export function topManagersMetadata(hasCounts: boolean): Metadata {
  const metadata = pageMetadata({
    title: "What the top 1,000 FPL managers own, captain and buy",
    description:
      "Ownership, effective ownership, captains, transfers and chips of the top 1,000 Fantasy Premier League managers and of managers with several top-10k finishes, counted as groups each gameweek, beside everyone else.",
    path: PATHS.topManagers,
  });
  return hasCounts ? metadata : { ...metadata, robots: { index: false } };
}

/** The Second opinions page. With fewer than two sources it is a short explanation, so keep it out of search results. */
export function opinionsMetadata(gameweek: number | null): Metadata {
  const metadata = pageMetadata({
    title: gameweek ? `FPL second opinions: Gameweek ${gameweek} players, source by source` : "FPL second opinions",
    description:
      "Expected points, elite managers, creators and the crowd side by side for the Fantasy Premier League players worth discussing before the next deadline, and where they disagree.",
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
