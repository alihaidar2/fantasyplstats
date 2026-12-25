// Where the squad planner keeps a visitor's own figures ("Your view",
// src/lib/stats/your-view.ts): in their browser and nowhere else. A key of its
// own, apart from the saved squad, so neither can spoil the other. They are
// saved with the season and the gameweek, and not read back after either.

import { decodeViews, encodeViews, NO_VIEWS, type Views } from "@/lib/stats/your-view";

export const VIEWS_STORAGE_KEY = "fplstats-planner-views";

export function readViews(season: string, gameweek: number | undefined): Views {
  if (gameweek === undefined) return NO_VIEWS;
  try {
    return decodeViews(window.localStorage.getItem(VIEWS_STORAGE_KEY), season, gameweek);
  } catch {
    return NO_VIEWS;
  }
}

/** False when the browser won't keep them: they still hold until the page is closed. */
export function saveViews(views: Views, season: string, gameweek: number): boolean {
  try {
    if (views.size === 0) window.localStorage.removeItem(VIEWS_STORAGE_KEY);
    else window.localStorage.setItem(VIEWS_STORAGE_KEY, encodeViews(views, season, gameweek));
    return true;
  } catch {
    return false;
  }
}
