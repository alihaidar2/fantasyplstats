// What /api/news sends, and how a page finds what is new in it: FPL's flags,
// its news and every price, as they are now. The API can't know which build a
// visitor's page is from, so it sends the state and the page compares it with
// its own. The build makes the same rows (newsRows) from its snapshot, so the
// two sides can't disagree about what counts as a change.
//
// No zod and no React: this is in the pages' JavaScript.

import type { NewsBootstrap, NewsElement } from "../fpl/news";
import { availabilityOf, AVAILABILITY_LABELS, type Availability } from "../fpl/transforms";

export const NEWS_FEED_VERSION = 1;

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

/** A player who left his club this long ago is only an id in the feed: every build since has the rest. */
export const OLD_NEWS_MS = 14 * DAY;
/** FPL's news is a line. More than this isn't sent, or compared. */
const MAX_NEWS_LENGTH = 200;
const newsText = (news: string) => news.trim().slice(0, MAX_NEWS_LENGTH);
const MAX_NAME_LENGTH = 60;

/**
 * One flagged player: id, code, name, club, position (FPL's element_type),
 * percent who own him, FPL's status letter, his chance of playing next in
 * percent, the news, and when it was added (minutes since 1970).
 */
export type NewsRow = [
  id: number,
  code: number,
  name: string,
  club: string,
  position: number,
  owned: number,
  status: string,
  chance: number | null,
  news: string,
  added: number | null,
];

export interface NewsFeed {
  v: typeof NEWS_FEED_VERSION;
  /** "2026-27", so a page from another season never puts these ids to its own players. */
  season: string;
  /** When FPL was asked, by the server's clock (ms). */
  fetchedAt: number;
  /** When this answer was sent, by the same clock, so the page can tell its age whatever the visitor's clock says. */
  sentAt: number;
  flagged: NewsRow[];
  /** Ids of players who left long ago. */
  gone: number[];
  /** Every player's price in tenths of a million, at the place of his id; 0 where FPL has no player. */
  prices: number[];
}

// ─── Packing (the API and the build) ────────────────────────────────────────

type RowSource = Pick<NewsBootstrap, "teams"> & {
  elements: readonly NewsElement[];
};

/** Every player FPL flags, by id. */
export function newsRows({ teams, elements }: RowSource): NewsRow[] {
  const clubs = new Map(teams.map((t) => [t.id, t.short_name]));
  return elements
    .filter((e) => availabilityOf(e) !== null)
    .sort((a, b) => a.id - b.id)
    .map((e) => {
      const added = e.news_added ? Date.parse(e.news_added) : NaN;
      return [
        e.id,
        e.code,
        e.web_name.trim().slice(0, MAX_NAME_LENGTH),
        clubs.get(e.team) ?? "",
        e.element_type,
        Number(e.selected_by_percent),
        e.status,
        e.chance_of_playing_next_round,
        newsText(e.news),
        Number.isNaN(added) ? null : Math.floor(added / MINUTE),
      ];
    });
}

export function packNewsFeed(source: RowSource, season: string, fetchedAt: number): Omit<NewsFeed, "sentAt"> {
  const isGone = ([, , , , , , status, , , added]: NewsRow) => status === "u" && added !== null && fetchedAt - added * MINUTE > OLD_NEWS_MS;
  const rows = newsRows(source);
  const prices: number[] = Array(Math.max(0, ...source.elements.map((e) => e.id)) + 1).fill(0);
  for (const e of source.elements) prices[e.id] = e.now_cost;
  return {
    v: NEWS_FEED_VERSION,
    season,
    fetchedAt,
    flagged: rows.filter((r) => !isGone(r)),
    gone: rows.filter(isGone).map(([id]) => id),
    prices,
  };
}

// ─── Reading (the browser) ──────────────────────────────────────────────────

export function isNewsFeed(value: unknown): value is NewsFeed {
  const feed = value as Partial<NewsFeed> | null;
  return (
    typeof feed === "object" &&
    feed !== null &&
    feed.v === NEWS_FEED_VERSION &&
    typeof feed.season === "string" &&
    Number.isFinite(feed.fetchedAt) &&
    Number.isFinite(feed.sentAt) &&
    Array.isArray(feed.flagged) &&
    Array.isArray(feed.gone) &&
    Array.isArray(feed.prices)
  );
}

/** A flagged player, from the feed or from the build. */
export interface NewsPlayer {
  id: number;
  code: number;
  name: string;
  club: string;
  position: number;
  owned: number;
  availability: Availability;
  /** ms since 1970; null when FPL doesn't say. */
  added: number | null;
}

export function readRow([id, code, name, club, position, owned, status, chance, news, added]: NewsRow): NewsPlayer | null {
  const availability = availabilityOf({ status, chance_of_playing_next_round: chance, news });
  return availability && { id, code, name, club, position, owned, availability, added: added === null ? null : added * MINUTE };
}

export const readRows = (rows: readonly NewsRow[]): NewsPlayer[] => rows.flatMap((r) => readRow(r) ?? []);

export interface NewsData {
  season: string;
  fetchedAt: number;
  flagged: ReadonlyMap<number, NewsPlayer>;
  gone: ReadonlySet<number>;
  prices: readonly number[];
}

export function unpackNewsFeed(feed: NewsFeed): NewsData {
  return {
    season: feed.season,
    fetchedAt: feed.fetchedAt,
    flagged: new Map(readRows(feed.flagged).map((p) => [p.id, p])),
    gone: new Set(feed.gone),
    prices: feed.prices,
  };
}

// ─── What is new ────────────────────────────────────────────────────────────

/** A player whose availability isn't what the page was built with. `now` is null when FPL no longer flags him. */
export interface NewsChange {
  now: Availability | null;
}

/** For everyone but a doubt, no chance given and none at all are the same thing. */
const chanceOf = (a: Availability) => a.chance ?? (a.status === "doubtful" ? null : 0);

const same = (a: Availability | null, b: Availability | null) =>
  a === b || (a !== null && b !== null && a.status === b.status && chanceOf(a) === chanceOf(b) && newsText(a.news) === newsText(b.news));

/** Null when nothing about him has changed, or the feed doesn't have him. */
export function newsChange(before: Availability | null, data: NewsData, id: number): NewsChange | null {
  if (!data.prices[id]) return null;
  if (data.gone.has(id)) return before?.status === "unavailable" ? null : { now: { status: "unavailable", chance: null, news: "" } };
  const now = data.flagged.get(id)?.availability ?? null;
  return same(before, now) ? null : { now };
}

/** His price now, in tenths of a million, when it isn't `before`. */
export function newPrice(before: number, data: NewsData, id: number): number | null {
  const now = data.prices[id];
  return now && now !== before ? now : null;
}

/** "Doubtful, 50%: Knock", "Injured: Hamstring injury - Expected back 2 Jan", "Available". */
export function availabilityWords(a: Availability | null): string {
  if (a === null) return "Available";
  // FPL says the chance again at the end of its news: "Knock - 50% chance of playing".
  const news = a.news.trim().replace(/\s*-\s*\d+% chance of playing\.?$/i, "");
  return `${AVAILABILITY_LABELS[a.status]}${a.chance ? `, ${a.chance}%` : ""}${news ? `: ${news}` : ""}`;
}

/** The same as a change: "Now doubtful, 50%: Knock". */
export function changeWords({ now }: NewsChange): string {
  const words = availabilityWords(now);
  return `Now ${words[0].toLowerCase()}${words.slice(1)}`;
}

/** A player in a list of what is new. */
export interface ListedNews extends Omit<NewsPlayer, "availability"> {
  availability: Availability | null;
  /** Not what the page was built with. */
  changed: boolean;
}

/**
 * The flagged players as they are now, given those the page was built with: a
 * player whose flag has gone since stays in the list, as available. Ownership
 * stays the page's own figure.
 */
export function mergeNews(built: readonly NewsPlayer[], data: NewsData | null): ListedNews[] {
  if (!data) return built.map((p) => ({ ...p, changed: false }));
  const before = new Map(built.map((p) => [p.id, p]));
  const listed = built.map((p): ListedNews => {
    const change = newsChange(p.availability, data, p.id);
    if (!change) return { ...p, changed: false };
    return { ...p, availability: change.now, added: change.now ? (data.flagged.get(p.id)?.added ?? null) : null, changed: true };
  });
  return [...listed, ...[...data.flagged.values()].filter((p) => !before.has(p.id)).map((p) => ({ ...p, changed: true }))];
}

/** Flags that are news for a deadline. A player who has left his club, or can't play in FPL, isn't. */
const MIGHT_MISS: readonly Availability["status"][] = ["injured", "doubtful", "suspended"];
export const mightMiss = (p: Pick<NewsPlayer, "availability">) => MIGHT_MISS.includes(p.availability.status);

/**
 * The `count` most-owned players who might miss the next match, or whose flag
 * has changed since the page was built with `built` (every player it knew might
 * miss it).
 */
export function mostOwnedNews(built: readonly NewsPlayer[], data: NewsData | null, count: number): ListedNews[] {
  const known = new Set(built.map((p) => p.id));
  return mergeNews(built, data)
    .filter((p) => known.has(p.id) || (p.availability !== null && MIGHT_MISS.includes(p.availability.status)))
    .sort((a, b) => b.owned - a.owned || a.id - b.id)
    .slice(0, count);
}
