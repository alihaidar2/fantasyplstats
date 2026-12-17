// Reads podcast RSS feeds and finds each creator's team episode for a
// gameweek. A small parser for the handful of RSS fields we need (title,
// publication date, guid, audio enclosure), so no XML dependency.

import type { CreatorFeed, EpisodeKind } from "./sources";
import { matchTitle } from "./sources";

export interface FeedItem {
  title: string;
  guid: string;
  published: Date;
  /** The enclosure's URL as the feed gives it (often behind analytics redirects). */
  audioUrl: string | null;
  /** Length in seconds, from itunes:duration, when given. */
  durationSeconds: number | null;
}

export interface TeamEpisode {
  creatorId: string;
  kind: EpisodeKind;
  item: FeedItem;
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };

export function decodeXmlText(raw: string): string {
  const cdata = raw.match(/^\s*<!\[CDATA\[([\s\S]*?)\]\]>\s*$/);
  if (cdata) return cdata[1].trim();
  return raw
    .replace(/&#x([0-9a-f]+);/gi, (_, hex: string) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec: string) => String.fromCodePoint(Number(dec)))
    .replace(/&([a-z]+);/gi, (whole, name: string) => ENTITIES[name.toLowerCase()] ?? whole)
    .trim();
}

function tag(block: string, name: string): string | null {
  const m = block.match(new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`, "i"));
  return m ? decodeXmlText(m[1]) : null;
}

function parseDuration(text: string | null): number | null {
  if (!text) return null;
  const parts = text.trim().split(":").map(Number);
  if (parts.some((n) => !Number.isFinite(n))) return null;
  return parts.reduce((total, n) => total * 60 + n, 0);
}

/** Every <item> in an RSS feed, newest first. Items without a title or a valid date are skipped. */
export function parseFeed(xml: string): FeedItem[] {
  const items: FeedItem[] = [];
  for (const m of xml.matchAll(/<item(?:\s[^>]*)?>([\s\S]*?)<\/item>/gi)) {
    const block = m[1];
    const title = tag(block, "title");
    const pubDate = tag(block, "pubDate");
    const published = pubDate ? new Date(pubDate) : null;
    if (!title || !published || Number.isNaN(published.getTime())) continue;
    const enclosure = block.match(/<enclosure\b[^>]*\burl="([^"]+)"/i);
    items.push({
      title,
      guid: tag(block, "guid") ?? title,
      published,
      audioUrl: enclosure ? decodeXmlText(enclosure[1]) : null,
      durationSeconds: parseDuration(tag(block, "itunes:duration")),
    });
  }
  return items.sort((a, b) => b.published.getTime() - a.published.getTime());
}

/**
 * The audio file's own address, without analytics redirects in front of it.
 * Podcast hosts often wrap the file in tracker hops written as path prefixes
 * (".../redirect.mp3/pdst.fm/e/traffic.megaphone.fm/ABC.mp3"); the real host
 * is the last one in the chain. Plain URLs come back unchanged.
 */
export function directAudioUrl(url: string): string {
  const hosts = ["traffic.megaphone.fm/", "dcs.megaphone.fm/", "anchor.fm/"];
  let best = -1;
  for (const host of hosts) best = Math.max(best, url.lastIndexOf(host));
  if (best <= "https://".length) return url;
  return `https://${url.slice(best)}`;
}

/**
 * The creator's team episodes for `gameweek` published in the window (after
 * the previous deadline, before this one), newest first.
 */
export function teamEpisodes(
  creator: CreatorFeed,
  items: readonly FeedItem[],
  gameweek: number,
  window: { from: Date; to: Date },
): TeamEpisode[] {
  const out: TeamEpisode[] = [];
  for (const item of items) {
    if (item.published <= window.from || item.published >= window.to) continue;
    const pattern = matchTitle(creator, item.title, gameweek);
    if (pattern) out.push({ creatorId: creator.id, kind: pattern.kind, item });
  }
  return out.sort((a, b) => b.item.published.getTime() - a.item.published.getTime());
}

/** The episode to use: the newest "final" one, else the newest "provisional" one. */
export function bestEpisode(episodes: readonly TeamEpisode[]): TeamEpisode | null {
  return episodes.find((e) => e.kind === "final") ?? episodes[0] ?? null;
}
