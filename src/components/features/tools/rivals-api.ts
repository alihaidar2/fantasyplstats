// The page's calls to the site's own API (api/). FPL is never called from the
// browser. Anything but the API's own JSON (no API in local dev, a host's
// error page, no connection) reads as "unavailable".

import { errorCodeOf, isEntryAnswer, isRivalsAnswer, type ApiErrorCode, type EntryAnswer, type RivalsAnswer } from "@/lib/stats/rivals";

import { isLeagueHistoryAnswer, type LeagueHistoryAnswer } from "@/lib/stats/league-history";
import { isTeamAnswer, type TeamAnswer } from "@/lib/stats/team-import";

export type Result<T> = { ok: true; data: T } | { ok: false; error: ApiErrorCode };

/** Longer than the API's own limit (25 seconds), so its explanation arrives first. */
const TIMEOUT_MS = 40_000;

export async function call<T>(url: string, isAnswer: (body: unknown) => body is T): Promise<Result<T>> {
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS) });
    const body: unknown = await response.json();
    return response.ok && isAnswer(body) ? { ok: true, data: body } : { ok: false, error: errorCodeOf(body) };
  } catch {
    return { ok: false, error: "unavailable" };
  }
}

export const fetchEntry = (id: number): Promise<Result<EntryAnswer>> => call(`/api/entry/${id}`, isEntryAnswer);

export const fetchRivals = (entry: number, league: number): Promise<Result<RivalsAnswer>> =>
  call(`/api/rivals?entry=${entry}&league=${league}`, isRivalsAnswer);

/** Every gameweek of the same teams' seasons, for the parts of the hub that load after the comparison. */
export const fetchLeagueHistory = (entry: number, league: number): Promise<Result<LeagueHistoryAnswer>> =>
  call(`/api/league-history?entry=${entry}&league=${league}`, isLeagueHistoryAnswer);

/** A team for the squad planner's import. */
export const fetchTeam = (id: number): Promise<Result<TeamAnswer>> => call(`/api/team/${id}`, isTeamAnswer);
