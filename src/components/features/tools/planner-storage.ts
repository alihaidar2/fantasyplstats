// Where the squad planner keeps a visitor's squad in their browser, shared
// with the pages that read it (the planner itself, and "your squad" on the
// Elite teams page).

export const PLANNER_STORAGE_KEY = "fplstats-planner";

export interface SavedPlan {
  season: string;
  /** The planner's link query (encodePlannerState). */
  search: string;
}

/** The saved squad for this season, if storage works and holds one. */
export function readSavedPlan(season: string): string {
  try {
    const saved = JSON.parse(window.localStorage.getItem(PLANNER_STORAGE_KEY) ?? "null") as SavedPlan | null;
    return saved && saved.season === season && typeof saved.search === "string" ? saved.search : "";
  } catch {
    return "";
  }
}
