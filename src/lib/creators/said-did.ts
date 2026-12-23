// Creators' podcast calls beside the teams they fielded, over the season.
// Each gameweek is compared by saidAndDid (team-stats.ts), with its rules: a
// Wildcard or Free Hit, or a team with nothing to compare it with, isn't.
// Pure: player ids only, no names.

import type { CreatorCall, CreatorCallsFile } from "./calls";
import { MANAGERS, type TrackedManager } from "./managers";
import { saidAndDid, teamStats, type SaidAndDid } from "./team-stats";
import type { ManagerTeams } from "./teams";

export interface SaidDidWeek {
  gameweek: number;
  /** The manager's id. */
  id: string;
  result: SaidAndDid;
}

/**
 * Every call this season that can be compared, oldest gameweek first and in the
 * order of each file. A gameweek whose deadline hasn't passed has no team yet,
 * so its calls wait.
 */
export function saidDidWeeks(teams: ManagerTeams, files: readonly CreatorCallsFile[], managers: readonly TrackedManager[] = MANAGERS): SaidDidWeek[] {
  return files
    .filter((f) => f.season === teams.season && f.gameweek <= teams.gameweek)
    .sort((a, b) => a.gameweek - b.gameweek)
    .flatMap(({ gameweek, calls }) => {
      const { rows } = teamStats({ ...teams, gameweek });
      return calls.flatMap((call): SaidDidWeek[] => {
        const manager = managers.find((m) => m.creatorId === call.creatorId);
        const row = manager && rows.find((r) => r.id === manager.id);
        const result = row ? saidAndDid(call, row) : null;
        return result ? [{ gameweek, id: manager!.id, result }] : [];
      });
    });
}

export interface SaidDidTally {
  /** Calls compared with the team fielded. */
  compared: number;
  /** Those they followed exactly: every move and the captain, and nothing else. */
  asSaid: number;
  /** Player moves, so a transfer is two (one out, one in): named and made, named but not made, made but not named. */
  made: number;
  notMade: number;
  unannounced: number;
  /** Of the calls that named a captain: the same captain, or another. */
  captainKept: number;
  captainChanged: number;
}

export interface SaidDidRecord extends SaidDidTally {
  /** The same, from final teams and from early thoughts. */
  byStatus: Record<CreatorCall["status"], SaidDidTally>;
}

function tally(results: readonly SaidAndDid[]): SaidDidTally {
  const count = (test: (r: SaidAndDid) => boolean) => results.filter(test).length;
  const moves = (kind: "made" | "notMade" | "unannounced") => results.reduce((sum, r) => sum + r[kind].in.length + r[kind].out.length, 0);
  return {
    compared: results.length,
    asSaid: count((r) => r.asSaid),
    made: moves("made"),
    notMade: moves("notMade"),
    unannounced: moves("unannounced"),
    captainKept: count((r) => r.captain?.same === true),
    captainChanged: count((r) => r.captain?.same === false),
  };
}

/** Adds up any set of compared calls: one creator's, or everyone's. */
export function saidDidRecord(weeks: readonly SaidDidWeek[]): SaidDidRecord {
  const results = weeks.map((w) => w.result);
  return {
    ...tally(results),
    byStatus: {
      final: tally(results.filter((r) => r.status === "final")),
      provisional: tally(results.filter((r) => r.status === "provisional")),
    },
  };
}

/** Each creator's record, in the order of `managers`. One with nothing compared is left out. */
export function saidDidRecords(weeks: readonly SaidDidWeek[], managers: readonly TrackedManager[] = MANAGERS): (SaidDidRecord & { id: string })[] {
  return managers.flatMap(({ id }) => {
    const own = weeks.filter((w) => w.id === id);
    return own.length ? [{ id, ...saidDidRecord(own) }] : [];
  });
}
