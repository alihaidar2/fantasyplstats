// Who two small groups of managers picked for the recapped gameweek:
//
// - the tracked managers: well-known managers whose real teams the site
//   follows (../creators/managers.ts, teams.ts). What they owned, captained,
//   bought and sold.
// - the creators: what FPL creators said on their podcasts before the deadline
//   (../creators/calls.ts). Whom they named as captain, as a buy and as a sale.
//
// Both are optional. With neither, the context, the tools and the prompt are
// what they were before this file existed. The recap may only repeat these
// facts in the few forms pick-claims.ts can read back and look up.

import type { CreatorCallsFile } from "../creators/calls";
import { managerById } from "../creators/managers";
import { creatorById } from "../creators/sources";
import { teamStats } from "../creators/team-stats";
import type { ManagerTeams } from "../creators/teams";

/** The optional inputs, as loaded: every gameweek they hold. buildPicks takes only the recapped one. */
export interface PickSources {
  /** .data/managers.json */
  managerTeams?: ManagerTeams | null;
  /** content/creator-calls/, any gameweeks. */
  creatorCalls?: readonly CreatorCallsFile[];
}

export const PICK_GROUPS = ["tracked managers", "creators"] as const;
export type PickGroupName = (typeof PICK_GROUPS)[number];

/** What a group can have done with a player. The creators' are what they said, never what they did. */
export const GROUP_ACTIONS = {
  "tracked managers": ["owned", "captained", "bought", "sold"],
  creators: ["captain", "buy", "sale"],
} as const satisfies Record<PickGroupName, readonly string[]>;
export type PickAction = (typeof GROUP_ACTIONS)[PickGroupName][number];

/** Who did one thing with one player. */
export interface PickCount {
  count: number;
  /** Those of them a recap may name. */
  names: string[];
}

export interface PickGroup {
  group: PickGroupName;
  /** Everyone counted: the total in "12 of the 18". */
  of: number;
  /** The actions known for this gameweek. One that isn't (transfers in gameweek 1) is absent, not zero. */
  actions: PickAction[];
  /** By player id. A player with no entry was picked by nobody. */
  players: ReadonlyMap<number, Partial<Record<PickAction, PickCount>>>;
}

export interface GameweekPicks {
  managers: PickGroup | null;
  creators: PickGroup | null;
}

type MutablePlayers = Map<number, Partial<Record<PickAction, PickCount>>>;

function addPick(players: MutablePlayers, playerId: number, action: PickAction, name: string | null): void {
  const row = players.get(playerId) ?? {};
  const pick = (row[action] ??= { count: 0, names: [] });
  pick.count += 1;
  if (name !== null) pick.names.push(name);
  players.set(playerId, row);
}

/**
 * The tracked managers' teams in one gameweek. Null unless every team the file
 * has for that gameweek was fetched after it settled.
 *
 * Captained means given the armband before the deadline, as in FPL's own
 * most-captained figure: when that player didn't play, they are still the
 * captain the story is about. Moves are left out unless they are known for
 * everyone but those on a Free Hit, whose teams are undone a week later; a
 * count from fewer managers would understate them.
 */
export function managerPicks(teams: ManagerTeams, season: string, gameweek: number): PickGroup | null {
  if (teams.season !== season) return null;
  const fielded = teams.managers.flatMap((m) => (m.gameweeks[gameweek] ? [m.gameweeks[gameweek]] : []));
  if (fielded.length === 0 || fielded.some((team) => !team.final)) return null;

  const stats = teamStats({ ...teams, gameweek });
  const freeHits = stats.rows.filter((r) => r.chip === "freehit").length;
  const movesKnown = stats.movers > 0 && stats.movers + freeHits === stats.managers;

  const players: MutablePlayers = new Map();
  for (const row of stats.ownership) players.set(row.element, { owned: { count: row.owned, names: [] } });
  for (const row of stats.rows) {
    const name = managerById(row.id)?.name ?? null;
    if (row.captain !== null) addPick(players, row.captain, "captained", name);
    if (movesKnown && row.chip !== "freehit") {
      for (const id of row.moves.in) addPick(players, id, "bought", name);
      for (const id of row.moves.out) addPick(players, id, "sold", name);
    }
  }
  return {
    group: "tracked managers",
    of: stats.managers,
    actions: movesKnown ? ["owned", "captained", "bought", "sold"] : ["owned", "captained"],
    players,
  };
}

/**
 * The creators' calls for one gameweek. A call counts when its episode came
 * out between the previous deadline and this one. Early thoughts count too,
 * since most calls are, but a creator is only named for a call they had
 * settled on: the others may have changed their mind before the deadline.
 */
export function creatorPicks(
  files: readonly CreatorCallsFile[],
  season: string,
  gameweek: number,
  deadlines: { previous: string | null; own: string | null },
): PickGroup | null {
  const file = files.find((f) => f.season === season && f.gameweek === gameweek);
  if (!file) return null;
  const to = Math.min(Date.parse(file.deadline), deadlines.own ? Date.parse(deadlines.own) : Infinity);
  const from = deadlines.previous ? Date.parse(deadlines.previous) : -Infinity;
  const calls = file.calls.filter((c) => {
    const published = Date.parse(c.episode.published);
    return published > from && published < to;
  });
  if (calls.length === 0) return null;

  const players: MutablePlayers = new Map();
  for (const call of calls) {
    const name = call.status === "final" ? (creatorById(call.creatorId)?.name ?? null) : null;
    if (call.captain) addPick(players, call.captain.id, "captain", name);
    for (const id of new Set(call.transfersIn.map((p) => p.id))) addPick(players, id, "buy", name);
    for (const id of new Set(call.transfersOut.map((p) => p.id))) addPick(players, id, "sale", name);
  }
  return { group: "creators", of: calls.length, actions: ["captain", "buy", "sale"], players };
}

/** Both groups for one gameweek, or null when neither has anything for it. */
export function buildPicks(
  sources: PickSources | null | undefined,
  season: string,
  gameweek: number,
  deadlines: { previous: string | null; own: string | null },
): GameweekPicks | null {
  const managers = sources?.managerTeams ? managerPicks(sources.managerTeams, season, gameweek) : null;
  const creators = sources?.creatorCalls ? creatorPicks(sources.creatorCalls, season, gameweek, deadlines) : null;
  return managers || creators ? { managers, creators } : null;
}

/** Everyone a recap may name from these picks. */
export function pickNames(picks: GameweekPicks | null): string[] {
  const names = [picks?.managers, picks?.creators].flatMap((group) =>
    group ? [...group.players.values()].flatMap((row) => Object.values(row).flatMap((pick) => pick.names)) : [],
  );
  return [...new Set(names)].sort();
}

/** Name the people behind a count only up to this many: beyond it, the count is the story. */
export const MAX_NAMED = 4;

/**
 * A player's picks as a tool returns them:
 * { group: "tracked managers", of: 18, captained: 12, owned: 15, soldBy: [...] }.
 * The checker reads this object whole (readPickFact), never as loose numbers.
 */
export interface PickFact {
  group: PickGroupName;
  of: number;
  [field: string]: number | string | string[];
}

export function pickFact(group: PickGroup, playerId: number): PickFact {
  const row = group.players.get(playerId);
  const fact: PickFact = { group: group.group, of: group.of };
  for (const action of group.actions) {
    const pick = row?.[action];
    fact[action] = pick?.count ?? 0;
    if (pick && pick.names.length > 0 && pick.count <= MAX_NAMED) fact[`${action}By`] = pick.names;
  }
  return fact;
}
