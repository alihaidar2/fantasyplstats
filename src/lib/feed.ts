// The site's RSS feed (/feed.xml): each published recap and each gameweek's
// creator calls, newest first. Pure; relative imports, not `@/`, so the Vitest
// tests can import it.
//
// RSS 2.0 rather than Atom: every reader and podcast-style app takes it, and a
// headline, a link, a plain summary and one date are all an item needs. Atom's
// one advantage here, a separate "updated" date, isn't needed (see itemDate).

import type { CreatorCallsFile } from "./creators/calls";
import { consensusOf, type PlayerCount } from "./creators/consensus";
import type { PublishedRecap } from "./recaps";
import { absoluteUrl, FEED_PATH, FEED_TITLE, PATHS, SITE_URL } from "./site";

export const FEED_DESCRIPTION =
  "Fantasy Premier League gameweek recaps, and what well-known FPL creators say they're doing before each deadline.";

export interface FeedItem {
  title: string;
  /** Absolute URL. */
  link: string;
  description: string;
  /** ISO timestamp. */
  date: string;
  /** Never changes for an item, whatever its title, text or date become. */
  guid: string;
  /** Whether the guid is the item's own URL. */
  guidIsLink: boolean;
  category: string;
}

type FeedRecap = Pick<PublishedRecap, "headline" | "summary" | "path" | "generatedAt">;

/** Characters XML 1.0 forbids even when escaped: control characters, lone surrogates and U+FFFE/U+FFFF. */
const NOT_XML = /[^\t\n\r\u{20}-\u{D7FF}\u{E000}-\u{FFFD}\u{10000}-\u{10FFFF}]/gu;
const ENTITIES: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;" };

/** Text made safe for an XML element or attribute. */
export const escapeXml = (text: string) => text.replace(NOT_XML, "").replace(/[&<>"']/g, (c) => ENTITIES[c]);

/** "Sat, 26 Dec 2026 11:00:00 GMT": the date format RSS asks for. */
export const rssDate = (iso: string) => new Date(iso).toUTCString();

function recapItem(recap: FeedRecap): FeedItem {
  const link = absoluteUrl(recap.path);
  return {
    title: recap.headline,
    link,
    description: recap.summary,
    date: recap.generatedAt,
    guid: link,
    guidIsLink: true,
    category: "Gameweek recap",
  };
}

/**
 * When a gameweek's calls were last updated, but never after its deadline:
 * re-reading old episodes later is housekeeping, and must not put a past
 * gameweek's calls above the next one's.
 */
const itemDate = (file: Pick<CreatorCallsFile, "updatedAt" | "deadline">) =>
  Date.parse(file.updatedAt) > Date.parse(file.deadline) ? file.deadline : file.updatedAt;

/** The page's one URL is shared by every gameweek's calls, so the guid is a name (a tag URI), not a link. */
function callsItem(file: CreatorCallsFile): FeedItem {
  const { bought, sold, captains, captainCalls } = consensusOf(file.calls);
  const creators = file.calls.length;
  const final = file.calls.filter((c) => c.status === "final").length;
  const top = (label: string, [first]: readonly PlayerCount[], of: number) =>
    first ? [`${label}: ${first.name} (${first.count} of ${of}).`] : [];
  const level = captains.filter((p) => p.count === captains[0].count);
  return {
    title: `Creator calls: Gameweek ${file.gameweek}`,
    link: absoluteUrl(PATHS.creators),
    description: [
      `${creators} FPL ${creators === 1 ? "creator's plans" : "creators' plans"} for Gameweek ${file.gameweek}: ${final} final, ${creators - final} early.`,
      ...(level.length > 1 ? [`Captain, tied: ${level.map((p) => p.name).join(", ")} (${level[0].count} each of ${captainCalls}).`] : top("Top captain", captains, captainCalls)),
      ...top("Most bought", bought, creators),
      ...top("Most sold", sold, creators),
    ].join(" "),
    date: itemDate(file),
    guid: `tag:${new URL(SITE_URL).hostname},2026:creator-calls/${file.season}/gw${file.gameweek}`,
    guidIsLink: false,
    category: "Creator calls",
  };
}

/** Every item, newest first; ties keep recaps before calls. A calls file with no calls has nothing to announce. */
export function feedItems(recaps: readonly FeedRecap[], calls: readonly CreatorCallsFile[]): FeedItem[] {
  return [...recaps.map(recapItem), ...calls.filter((f) => f.calls.length > 0).map(callsItem)].sort(
    (a, b) => Date.parse(b.date) - Date.parse(a.date),
  );
}

const element = (name: string, text: string, attributes = "") => `<${name}${attributes}>${escapeXml(text)}</${name}>`;

/**
 * The feed document. `lastBuildDate` is when its content last changed (the
 * newest item), so rebuilding the site with nothing new leaves the file as it
 * was; `builtAt` is used only while there are no items.
 */
export function buildFeed(recaps: readonly FeedRecap[], calls: readonly CreatorCallsFile[], builtAt: string): string {
  const items = feedItems(recaps, calls);
  const lines = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">',
    "<channel>",
    element("title", FEED_TITLE),
    element("link", absoluteUrl(PATHS.home)),
    element("description", FEED_DESCRIPTION),
    element("language", "en-gb"),
    element("lastBuildDate", rssDate(items[0]?.date ?? builtAt)),
    `<atom:link href="${escapeXml(absoluteUrl(FEED_PATH))}" rel="self" type="application/rss+xml"/>`,
    ...items.flatMap((item) => [
      "<item>",
      element("title", item.title),
      element("link", item.link),
      element("description", item.description),
      element("category", item.category),
      element("pubDate", rssDate(item.date)),
      element("guid", item.guid, ` isPermaLink="${item.guidIsLink}"`),
      "</item>",
    ]),
    "</channel>",
    "</rss>",
  ];
  return `${lines.join("\n")}\n`;
}
