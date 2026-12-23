// The team id last used on /tools/rivals/, kept in the visitor's browser so
// the box is filled in next time. (The squad planner saves a squad, not a team
// id, so there is nothing to take from it.) FPL gives every team a new id each
// season, so the id is kept with its season and forgotten after it: last
// season's id would open a stranger's team.

import { parseId } from "@/lib/stats/rivals";

const KEY = "fplstats-team-id";
/** The season of an id saved on its own, before the season was kept with it. */
const UNTAGGED_SEASON = "2026-27";

export function readTeamId(season: string): string {
  try {
    const saved = window.localStorage.getItem(KEY) ?? "";
    const [id, savedSeason = UNTAGGED_SEASON] = saved.split("@");
    return savedSeason === season && parseId(id) !== null ? id : "";
  } catch {
    return "";
  }
}

export function saveTeamId(id: number, season: string): void {
  try {
    window.localStorage.setItem(KEY, `${id}@${season}`);
  } catch {
    // Private browsing or storage turned off: they type it again next time.
  }
}
