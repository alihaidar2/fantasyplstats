// schema.org structured data (JSON-LD) for search engines. Pure builders,
// framework-free, with relative imports so the Vitest tests can import them;
// src/components/common/json-ld.tsx puts the result in a page.
//
// Only what the page itself shows, and only types that fit:
// - the home page: the site and who publishes it (WebSite, Organization);
// - pages below a section page: where they sit (BreadcrumbList);
// - a recap: an Article by the site. The page says it is written by AI, so no
//   person is ever named as its author.
// Creator and manager pages are about people who don't run them, so they get no
// ProfilePage or Person. Match pages get no SportsEvent: FPL's data has no
// venue. No ratings, FAQ or how-to markup.
//
// Player and match pages come in hundreds and each object is written to a page
// three times (the HTML, its payload and index.txt): keep them small.

import type { PublishedRecap } from "./recaps";
import { absoluteUrl, PATHS, SITE_NAME } from "./site";

export type JsonLdValue = string | number | boolean | JsonLdObject | readonly JsonLdValue[];
export interface JsonLdObject {
  readonly [key: string]: JsonLdValue;
}

const CONTEXT = "https://schema.org";
const HOME = absoluteUrl(PATHS.home);
const PUBLISHER_ID = `${HOME}#publisher`;

const publisher = { "@type": "Organization", "@id": PUBLISHER_ID, name: SITE_NAME, url: HOME } as const;

/** JSON that is safe inside a <script> element: "<" can't close it or open a comment. */
export function serializeJsonLd(data: JsonLdObject): string {
  return JSON.stringify(data).replace(/</g, "\\u003c");
}

/** The home page: the site's name and its publisher. */
export function websiteJsonLd(): JsonLdObject {
  return {
    "@context": CONTEXT,
    "@graph": [
      { "@type": "WebSite", "@id": `${HOME}#website`, name: SITE_NAME, url: HOME, inLanguage: "en-GB", publisher: { "@id": PUBLISHER_ID } },
      publisher,
    ],
  };
}

export type Crumb = readonly [name: string, path: string];

const breadcrumbList = (crumbs: readonly [Crumb, Crumb, ...Crumb[]]): JsonLdObject => ({
  "@type": "BreadcrumbList",
  itemListElement: crumbs.map(([name, path], i) => ({ "@type": "ListItem", position: i + 1, name, item: absoluteUrl(path) })),
});

/** Where a page sits, from its section's page down to itself: at least those two. The home page isn't listed. */
export function breadcrumbJsonLd(...crumbs: readonly [Crumb, Crumb, ...Crumb[]]): JsonLdObject {
  return { "@context": CONTEXT, ...breadcrumbList(crumbs) };
}

/** A recap page: the article, by the site, and its place in the archive. */
export function recapJsonLd(recap: Pick<PublishedRecap, "gameweek" | "headline" | "path" | "generatedAt">): JsonLdObject {
  const url = absoluteUrl(recap.path);
  return {
    "@context": CONTEXT,
    "@graph": [
      {
        "@type": "Article",
        headline: recap.headline,
        datePublished: recap.generatedAt,
        url,
        mainEntityOfPage: url,
        author: publisher,
        publisher: { "@id": PUBLISHER_ID },
      },
      breadcrumbList([
        ["Recaps", PATHS.recaps],
        [`Gameweek ${recap.gameweek}`, recap.path],
      ]),
    ],
  };
}
