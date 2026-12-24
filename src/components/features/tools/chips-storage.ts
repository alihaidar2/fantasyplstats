// Where the chip planner keeps which chips a visitor has played, in their
// browser, with the season: a new season brings new chips.

import { noChipsPlayed, readChipsPlayed, type ChipsPlayed } from "@/lib/stats/chip-planner";

export const CHIPS_STORAGE_KEY = "fplstats-chips";

/** The chips marked as played for this season; none when storage is empty, broken or another season's. */
export function readSavedChips(season: string): ChipsPlayed {
  try {
    return readChipsPlayed(JSON.parse(window.localStorage.getItem(CHIPS_STORAGE_KEY) ?? "null"), season) ?? noChipsPlayed(season);
  } catch {
    return noChipsPlayed(season);
  }
}

export function saveChips(played: ChipsPlayed): void {
  try {
    window.localStorage.setItem(CHIPS_STORAGE_KEY, JSON.stringify(played));
  } catch {
    // Storage is full or blocked: the page works without it.
  }
}
