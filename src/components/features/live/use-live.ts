"use client";

import * as React from "react";
import { isLiveFeed } from "@/lib/stats/live-feed";
import { LIVE_NAMES_PATH, unpackLiveNames, type LiveNamesFile, type SeasonNames } from "@/lib/stats/live-names";
import { createLivePoller, OFF, stateFor, type LivePoller, type LiveState, type WatchOptions } from "@/lib/stats/live-poller";
import { createVersionedRequest } from "@/lib/stats/versioned-request";
import { withTimeout } from "@/lib/with-timeout";

const TIMEOUT_MS = 30_000;

/** GET /api/live: the site's own API. FPL is never called from the browser. */
async function load(signal: AbortSignal) {
  const limit = withTimeout(signal, TIMEOUT_MS);
  try {
    // Past the browser's cache, so the answer's age is what it says.
    const response = await fetch("/api/live", { cache: "no-store", signal: limit.signal });
    const body: unknown = await response.json();
    if (!response.ok || !isLiveFeed(body)) throw new Error(`No live feed (HTTP ${response.status})`);
    // A shared cache says how long it has held the answer.
    const held = Number(response.headers.get("age") ?? 0);
    return held > 0 ? { ...body, sentAt: body.sentAt + held * 1000 } : body;
  } finally {
    limit.done();
  }
}

let shared: LivePoller | undefined;

/** The tab's one poller: it keeps its feed as the visitor moves between pages. */
const poller = () =>
  (shared ??= createLivePoller({
    now: Date.now,
    setTimer: (run, ms) => window.setTimeout(run, ms),
    clearTimer: (timer) => window.clearTimeout(timer as number),
    random: Math.random,
    isVisible: () => document.visibilityState === "visible",
    onVisibility: (run) => {
      document.addEventListener("visibilitychange", run);
      return () => document.removeEventListener("visibilitychange", run);
    },
    load,
  }));

const subscribe = (listener: () => void) => poller().subscribe(listener);
const getState = () => poller().getState();
const getServerState = () => OFF;

/**
 * Follows the matches in `options` while the component is on the page. A page
 * has one component that does this and hands the result down. `builtAt` is when
 * the page's own figures were fetched: see stateFor.
 */
export function useLive(options: WatchOptions, season: string, builtAt?: string): LiveState {
  const key = JSON.stringify(options);
  React.useEffect(() => poller().start(JSON.parse(key) as WatchOptions), [key]);
  const state = React.useSyncExternalStore(subscribe, getState, getServerState);
  return stateFor(state, season, builtAt);
}

const names = createVersionedRequest<SeasonNames>((version) =>
  fetch(`${LIVE_NAMES_PATH}?v=${encodeURIComponent(version)}`)
    .then((response) => {
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      return response.json() as Promise<LiveNamesFile>;
    })
    .then(unpackLiveNames),
);

/** The same names for a part of the page that needs them with nothing on: one request, shared. */
export const loadLiveNames = (version: string) => names.load(version);

/** Every player's name and club, fetched once a feed needs them; null while there are none for `season`. A failure is tried again with the next feed. */
export function useLiveNames(version: string, season: string, fetchedAt: number | undefined): SeasonNames | null {
  const [loaded, setLoaded] = React.useState<SeasonNames | null>(null);
  React.useEffect(() => {
    if (loaded || fetchedAt === undefined) return;
    let here = true;
    names.load(version).then(
      (value) => here && setLoaded(value),
      () => {},
    );
    return () => {
      here = false;
    };
  }, [version, fetchedAt, loaded]);
  return loaded?.season === season ? loaded : null;
}
