// When a page asks /api/news: once when it is opened, and again when its tab
// is come back to 15 minutes or more after the last time. Never on a timer.
// One per tab, so moving between pages doesn't ask again either
// (src/components/features/news/use-news.ts). Framework-free, with its clock
// and tab passed in, so the tests drive it.

import { unpackNewsFeed, type NewsData, type NewsFeed } from "./news-feed";

const MINUTE = 60_000;

/** The news is asked for again after this long, when someone opens a page or comes back to one. */
export const ASK_AGAIN_MS = 15 * MINUTE;
/** After a failure, the next page opened may ask again after this long. */
export const RETRY_MS = MINUTE;
/**
 * FPL's own answers are up to 5 minutes old, so a feed read within this long
 * of the build may be from before it. Only a later one can replace its figures.
 */
export const NEWER_BY_MS = 6 * MINUTE;

export interface NewsEnv {
  now: () => number;
  isVisible: () => boolean;
  /** Calls back whenever the tab is shown or hidden. Returns how to stop. */
  onVisibility: (run: () => void) => () => void;
  load: () => Promise<NewsFeed>;
}

export interface NewsState {
  data: NewsData;
  /** How old the feed was when it arrived (ms), by the server's clock. */
  age: number;
  /** When it arrived, by this device's clock. */
  receivedAt: number;
}

/** What a page may use: news from its own season, read after it was built. */
export const newsFor = (state: NewsState | null, season: string, builtAt: string): NewsState | null =>
  state && state.data.season === season && state.data.fetchedAt - NEWER_BY_MS > Date.parse(builtAt) ? state : null;

/** How old the news is now: right even when the device's clock isn't. */
export const newsAge = (state: NewsState, now: number) => state.age + Math.max(0, now - state.receivedAt);

export function createNewsStore(env: NewsEnv) {
  let state: NewsState | null = null;
  let asking: Promise<void> | null = null;
  let askedAt = -Infinity;
  let wait = 0;
  let stopListening: (() => void) | null = null;
  /** The pages (or parts of one) that are open, by when they were built. */
  const open = new Set<{ builtAt: number }>();
  const listeners = new Set<() => void>();

  async function request(): Promise<void> {
    try {
      const feed = await env.load();
      // Another of the API's instances can be behind the last one.
      if (state && feed.season === state.data.season && feed.fetchedAt <= state.data.fetchedAt) return;
      state = { data: unpackNewsFeed(feed), age: Math.max(0, feed.sentAt - feed.fetchedAt), receivedAt: env.now() };
      for (const listener of listeners) listener();
    } catch {
      wait = RETRY_MS;
    }
  }

  function ask() {
    const now = env.now();
    if (asking || !env.isVisible() || now - askedAt < wait) return;
    // Nothing can be newer than a page built a moment ago.
    if ([...open].every(({ builtAt }) => now >= builtAt && now - builtAt < NEWER_BY_MS)) return;
    askedAt = now;
    wait = ASK_AGAIN_MS;
    asking = request().finally(() => {
      asking = null;
    });
  }

  return {
    getState: () => state,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    /** Resolves when no request is under way. */
    settled: () => asking ?? Promise.resolve(),
    /** A page is open until the function it returns is called. */
    open(builtAt: string): () => void {
      const page = { builtAt: Date.parse(builtAt) };
      open.add(page);
      stopListening ??= env.onVisibility(ask);
      ask();
      return () => {
        open.delete(page);
        if (open.size > 0) return;
        stopListening?.();
        stopListening = null;
      };
    },
  };
}

export type NewsStore = ReturnType<typeof createNewsStore>;
