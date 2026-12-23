// Where the squad planner keeps a visitor's squad in their browser, shared
// with the pages that read it (the planner itself, and "your squad" on the
// Elite teams page).

export const PLANNER_STORAGE_KEY = "fplstats-planner";

export interface SavedPlan {
  season: string;
  /** The planner's link query (encodePlannerState). */
  search: string;
}

function read(): SavedPlan | null {
  try {
    const saved = JSON.parse(window.localStorage.getItem(PLANNER_STORAGE_KEY) ?? "null") as SavedPlan | null;
    return saved && typeof saved.season === "string" && typeof saved.search === "string" ? saved : null;
  } catch {
    return null;
  }
}

/** The saved squad for this season, if storage works and holds one. */
export function readSavedPlan(season: string): string {
  const saved = read();
  return saved?.season === season ? saved.search : "";
}

/**
 * The season of a squad saved in another season ("2026-27"), or null. Its ids
 * name other players now, so it can't be loaded, but the page should say why
 * the squad is gone.
 */
export function savedPlanFromOtherSeason(season: string): string | null {
  const saved = read();
  return saved && saved.search !== "" && saved.season !== season ? saved.season : null;
}
