// GET /api/news: FPL's flags, its news and every price as they are now, packed
// small (src/lib/stats/news-feed.ts), for pages built hours ago to compare
// with their own.
//
// Every visitor shares one answer, made from one FPL request. It is read again
// only when someone asks after it has run out, one request at a time however
// many are waiting, and never twice in a minute. Nothing a caller sends is
// read, so nothing a caller sends can reach FPL. When FPL fails, the last
// answer is sent again with the time it was really fetched, and FPL is left
// alone for a while.
//
// All of this is per running instance, as in live.ts.

import { FplRequestError, type FplNewsClient } from "../../src/lib/fpl/client";
import { seasonOfEvents } from "../../src/lib/fpl/deadline-archive";
import { packNewsFeed, type NewsFeed } from "../../src/lib/stats/news-feed";
import type { Answer } from "./handlers";

const MINUTE = 60_000;

/** How long an answer is good for, and in the hours before a deadline, when news matters most. FPL itself caches for 5 minutes. */
export const NEWS_TTL_MS = 15 * MINUTE;
export const DEADLINE_TTL_MS = 5 * MINUTE;
export const DEADLINE_WINDOW_MS = 3 * 60 * MINUTE;
/** After a failure FPL is left alone this long, doubling with each further one. */
const RETRY_MS = MINUTE;
const MAX_RETRY_MS = 15 * MINUTE;
/** An older answer than this isn't sent. */
export const MAX_STALE_MS = 6 * 60 * MINUTE;
/** With an answer to fall back on, a visitor waits this long for a new one; without one, longer. Azure cuts a request off after 45 seconds. */
const PATIENCE_MS = 3_000;
const TIMEOUT_MS = 25_000;
/** How long a shared cache may reuse a fresh answer. The page asks past its own cache. */
const MAX_AGE_SECONDS = 60;

const HEADERS = { "Content-Type": "application/json; charset=utf-8", "X-Content-Type-Options": "nosniff" };

export interface NewsOptions {
  client: FplNewsClient;
  now?: () => number;
  log?: (message: string) => void;
  /** Resolves after a time; the tests drive it by hand. */
  wait?: (ms: number) => Promise<void>;
}

/** When an answer read at `at` runs out: sooner in a deadline's last hours, and an answer from before them doesn't run far into them. */
export function newsExpiry(deadlines: readonly number[], at: number): number {
  const next = Math.min(...deadlines.filter((d) => d > at));
  const window = next - DEADLINE_WINDOW_MS;
  if (at >= window) return at + DEADLINE_TTL_MS;
  return Math.min(at + NEWS_TTL_MS, Math.max(window, at + DEADLINE_TTL_MS));
}

export function createNews({
  client,
  now = Date.now,
  log = () => {},
  wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms).unref?.()),
}: NewsOptions) {
  let last: { feed: Omit<NewsFeed, "sentAt">; expires: number } | null = null;
  let refreshing: Promise<void> | null = null;
  let failures = 0;
  let retryAt = 0;
  let reason = "fpl_unavailable";

  async function refresh(): Promise<void> {
    const at = now();
    const bootstrap = await client.getNewsBootstrap();
    const season = seasonOfEvents(bootstrap.events);
    if (!season) throw new Error("gameweek 1 has no deadline, so the season isn't known");
    const deadlines = bootstrap.events.flatMap((e) => (e.deadline_time === null ? [] : [Date.parse(e.deadline_time)]));
    // Only the packed answer is kept: FPL's 1.8 MB is let go here.
    last = { feed: packNewsFeed(bootstrap, season, at), expires: newsExpiry(deadlines, at) };
  }

  /** Starts a refresh unless one is running or FPL is being left alone. */
  function update(): Promise<void> | null {
    if (refreshing) return refreshing;
    const at = now();
    if ((last && at < last.expires) || at < retryAt) return null;
    refreshing = refresh()
      .then(
        () => {
          failures = 0;
        },
        (error: unknown) => {
          failures++;
          retryAt = now() + Math.min(RETRY_MS * 2 ** (failures - 1), MAX_RETRY_MS);
          reason = error instanceof FplRequestError && (error.updating || error.status === 503) ? "fpl_updating" : "fpl_unavailable";
          log(`news: ${error instanceof Error ? error.message : "unknown error"}`);
        },
      )
      .finally(() => {
        refreshing = null;
      });
    return refreshing;
  }

  const usable = () => last !== null && now() - last.feed.fetchedAt < MAX_STALE_MS;

  return async function news(): Promise<Answer> {
    const pending = update();
    if (pending) await Promise.race([pending, wait(usable() ? PATIENCE_MS : TIMEOUT_MS)]);
    if (!last || !usable()) {
      return { status: reason === "fpl_updating" ? 503 : 502, headers: { ...HEADERS, "Cache-Control": "no-store" }, body: { error: reason } };
    }
    const body: NewsFeed = { ...last.feed, sentAt: now() };
    return {
      status: 200,
      headers: { ...HEADERS, "Cache-Control": now() < last.expires ? `public, max-age=${MAX_AGE_SECONDS}` : "no-store" },
      body,
    };
  };
}
