// The team id last used on /tools/rivals/, kept in the visitor's browser so
// the box is filled in next time. (The squad planner saves a squad, not a team
// id, so there is nothing to take from it.)

import { parseId } from "@/lib/stats/rivals";

const KEY = "fplstats-team-id";

export function readTeamId(): string {
  try {
    const saved = window.localStorage.getItem(KEY);
    return parseId(saved) === null ? "" : saved!;
  } catch {
    return "";
  }
}

export function saveTeamId(id: number): void {
  try {
    window.localStorage.setItem(KEY, String(id));
  } catch {
    // Private browsing or storage turned off: they type it again next time.
  }
}
