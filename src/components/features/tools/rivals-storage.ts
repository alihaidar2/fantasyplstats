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

/**
 * Puts data-season-team on <html> before the first paint when a team is saved,
 * so "Your season" holds the room for that team instead of showing its example
 * and then swapping it (your-season.module.css). It answers as `readTeamId`
 * does; a test keeps the two together.
 */
export const seasonTeamScript = (season: string): string =>
  `try{var s=(localStorage.getItem(${JSON.stringify(KEY)})||"").split("@");if(/^[1-9]\\d{0,9}$/.test(s[0])&&(s[1]===undefined?${JSON.stringify(UNTAGGED_SEASON)}:s[1])===${JSON.stringify(season)})document.documentElement.dataset.seasonTeam=""}catch(e){}`;

export function saveTeamId(id: number, season: string): void {
  try {
    window.localStorage.setItem(KEY, `${id}@${season}`);
  } catch {
    // Private browsing or storage turned off: they type it again next time.
  }
}

// The league and rival last looked at, so the hub opens on them next time.
// Kept with the team they were chosen for and the season, like the id above.

const LEAGUE_KEY = "fplstats-league";

export interface SavedLeague {
  entry: number;
  league: number;
  rival: number | null;
}

export function readLeague(season: string): SavedLeague | null {
  try {
    const [ids, savedSeason] = (window.localStorage.getItem(LEAGUE_KEY) ?? "").split("@");
    const [entry, league, rival] = ids.split(":").map(parseId);
    return savedSeason === season && entry && league ? { entry, league, rival: rival ?? null } : null;
  } catch {
    return null;
  }
}

export function saveLeague({ entry, league, rival }: SavedLeague, season: string): void {
  try {
    window.localStorage.setItem(LEAGUE_KEY, `${entry}:${league}${rival === null ? "" : `:${rival}`}@${season}`);
  } catch {
    // As above: they choose again next time.
  }
}
