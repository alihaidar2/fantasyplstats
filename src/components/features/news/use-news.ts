"use client";

import * as React from "react";
import { isNewsFeed } from "@/lib/stats/news-feed";
import { createNewsStore, newsFor, type NewsState, type NewsStore } from "@/lib/stats/news-store";

const TIMEOUT_MS = 30_000;

/** GET /api/news: the site's own API. FPL is never called from the browser. */
async function load() {
  // Past the browser's cache, so the answer's age is what it says.
  const response = await fetch("/api/news", { cache: "no-store", signal: AbortSignal.timeout(TIMEOUT_MS) });
  const body: unknown = await response.json();
  if (!response.ok || !isNewsFeed(body)) throw new Error(`No news (HTTP ${response.status})`);
  // A shared cache says how long it has held the answer.
  const held = Number(response.headers.get("age") ?? 0);
  return held > 0 ? { ...body, sentAt: body.sentAt + held * 1000 } : body;
}

let shared: NewsStore | undefined;

/** The tab's one store: it keeps its answer as the visitor moves between pages. */
const store = () =>
  (shared ??= createNewsStore({
    now: Date.now,
    isVisible: () => document.visibilityState === "visible",
    onVisibility: (run) => {
      document.addEventListener("visibilitychange", run);
      return () => document.removeEventListener("visibilitychange", run);
    },
    load,
  }));

const subscribe = (listener: () => void) => store().subscribe(listener);
const getState = () => store().getState();
const getServerState = () => null;

/**
 * FPL's flags and prices since the page was built at `builtAt`: asked for once
 * when the page is opened, and again when its tab is come back to after 15
 * minutes. Null in the static HTML, until there is an answer newer than the
 * page, and when the API or FPL is down: the page then keeps its own figures.
 */
export function useNews(season: string, builtAt: string): NewsState | null {
  React.useEffect(() => store().open(builtAt), [builtAt]);
  return newsFor(React.useSyncExternalStore(subscribe, getState, getServerState), season, builtAt);
}

/** Asks for the news, and turns true once there is an answer, or none is coming, or `patience` ms have passed. */
export function useNewsAsked(builtAt: string, patience: number): boolean {
  const [asked, setAsked] = React.useState(false);
  React.useEffect(() => {
    const close = store().open(builtAt);
    const done = () => setAsked(true);
    const timer = window.setTimeout(done, patience);
    void store().settled().then(done);
    return () => {
      window.clearTimeout(timer);
      close();
    };
  }, [builtAt, patience]);
  return asked;
}
