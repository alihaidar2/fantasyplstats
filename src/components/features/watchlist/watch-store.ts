// The visitor's watchlist in their browser (localStorage), shared by every
// star button and the watchlist page. The static HTML and hydration show no
// one watched; the saved list takes over right after. When the browser blocks
// storage the list still works until the page is reloaded or closed.

import * as React from "react";
import { decodeWatchlist, encodeWatchlist, withoutPlayer, withPlayer, type Watched, type WatchablePlayer } from "@/lib/stats/watchlist";

export const WATCHLIST_STORAGE_KEY = "fplstats-watchlist";
const CHANGE_EVENT = "fplstats-watchlist-change";

/** The list when storage doesn't hold it: null while storage works. */
let unsaved: Watched[] | null = null;
/** The last list read, so an unchanged list is the same object on every read. */
let cache: { raw: string | null; list: Watched[]; codes: ReadonlySet<number> } | null = null;

function read() {
  let raw: string | null = null;
  if (unsaved) raw = encodeWatchlist(unsaved);
  else {
    try {
      raw = window.localStorage.getItem(WATCHLIST_STORAGE_KEY);
    } catch {
      // Blocked: nobody is watched until someone is starred.
    }
  }
  if (!cache || cache.raw !== raw) {
    const list = decodeWatchlist(raw);
    cache = { raw, list, codes: new Set(list.map((w) => w.code)) };
  }
  return cache;
}

function subscribe(onChange: () => void) {
  const onStorage = (event: StorageEvent) => {
    // A null key means everything was cleared.
    if (event.key === WATCHLIST_STORAGE_KEY || event.key === null) onChange();
  };
  window.addEventListener("storage", onStorage);
  window.addEventListener(CHANGE_EVENT, onChange);
  return () => {
    window.removeEventListener("storage", onStorage);
    window.removeEventListener(CHANGE_EVENT, onChange);
  };
}

/** Changes the list as it is now, so a star in another tab isn't lost. */
export function updateWatchlist(change: (list: readonly Watched[]) => Watched[]) {
  const next = change(read().list);
  try {
    if (next.length === 0) window.localStorage.removeItem(WATCHLIST_STORAGE_KEY);
    else window.localStorage.setItem(WATCHLIST_STORAGE_KEY, encodeWatchlist(next));
    unsaved = null;
  } catch {
    unsaved = next;
  }
  window.dispatchEvent(new Event(CHANGE_EVENT));
}

/** Today in the visitor's own time zone, "2026-12-24". */
export function today(): string {
  const now = new Date();
  return [now.getFullYear(), now.getMonth() + 1, now.getDate()].map((n) => String(n).padStart(2, "0")).join("-");
}

export function toggleWatched(player: WatchablePlayer, season: string) {
  // Only the fields that are kept: a caller may hand over a whole row.
  const { code, name, price, status, chance } = player;
  updateWatchlist((list) =>
    list.some((w) => w.code === code) ? withoutPlayer(list, code) : withPlayer(list, { code, name, price, status, chance, season, added: today() }),
  );
}

/** The watched players, oldest first; null in the static HTML and until the page is live. */
export const useWatchlist = (): readonly Watched[] | null => React.useSyncExternalStore(subscribe, () => read().list, () => null);

const NOBODY: ReadonlySet<number> = new Set();
/** The watched players' codes. */
export const useWatchedCodes = (): ReadonlySet<number> => React.useSyncExternalStore(subscribe, () => read().codes, () => NOBODY);

export const useIsWatched = (code: number): boolean => React.useSyncExternalStore(subscribe, () => read().codes.has(code), () => false);

/** Whether the browser is refusing to keep the list. */
export const useWatchlistUnsaved = (): boolean => React.useSyncExternalStore(subscribe, () => unsaved !== null, () => false);
