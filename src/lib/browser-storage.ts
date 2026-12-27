// Everything the site keeps in a visitor's browser, all of it in localStorage,
// for the privacy page to list and clear. The code that uses each key is
// elsewhere; test/privacy.test.ts fails when it saves under a key that isn't here.

export interface SavedItem {
  key: string;
  what: string;
  /** Where on the site it is saved. */
  where: string;
}

export const SAVED_ITEMS: readonly SavedItem[] = [
  {
    key: "fplstats-planner",
    what: "Your squad: its players, captain, bank, transfers and chip, what each player cost when he was saved, and how the team lined up if you imported it",
    where: "Squad planner, and wherever you can import a team",
  },
  { key: "fplstats-planner-views", what: "Your own start chances and points for players, for one gameweek", where: "Squad planner" },
  { key: "fplstats-chips", what: "The chips you have marked as played", where: "Chip planner" },
  { key: "fplstats-watchlist", what: "The players you starred, the day you did, and their price and fitness then", where: "Any star button" },
  { key: "fplstats-team-id", what: "The last FPL team id you entered", where: "Squad planner, Mini-league hub and Your season" },
  { key: "fplstats-league", what: "The league and rival you last looked at, with your team id", where: "Mini-league hub" },
  { key: "fplstats-recent-searches", what: "The last few results you picked in the search", where: "Search" },
  { key: "players-table-rows", what: "How many rows you chose to see", where: "Players table" },
  { key: "players-table-compact", what: "Whether you chose compact rows", where: "Players table" },
  { key: "fpl-theme", what: "Light, dark or system colours", where: "Colour theme" },
];

/** Removes all of it. False when the browser doesn't let the site use its storage. */
export function clearSavedItems(storage: () => Pick<Storage, "removeItem">): boolean {
  try {
    const saved = storage();
    for (const { key } of SAVED_ITEMS) saved.removeItem(key);
    return true;
  } catch {
    return false;
  }
}
