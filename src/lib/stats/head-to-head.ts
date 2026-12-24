// The Mini-league hub's head to head: one rival's squad beside the visitor's,
// and the site's expected points for both elevens. Pure and framework-free.

import type { RivalTeam } from "./rivals";
import type { TeamAnswer } from "./team-import";

const FREE_HIT = "freehit";
const STARTERS = 11;

export interface SquadSplit {
  shared: number[];
  theirs: number[];
  yours: number[];
}

/** Which players two squads share, and which only one has, each in its own team's order. */
export function splitSquads(you: Pick<RivalTeam, "picks">, them: Pick<RivalTeam, "picks">): SquadSplit {
  const mine = you.picks.map(([id]) => id);
  const other = them.picks.map(([id]) => id);
  return { shared: mine.filter((id) => other.includes(id)), theirs: other.filter((id) => !mine.includes(id)), yours: mine.filter((id) => !other.includes(id)) };
}

/** The player whose points counted double or more; null when neither armband played. */
export const captainOf = (team: Pick<RivalTeam, "picks">): number | null => team.picks.find(([, multiplier]) => multiplier >= 2)?.[0] ?? null;

/** Eleven players and the one whose points count twice. */
export interface Eleven {
  starters: number[];
  captain: number | null;
}

/** A Free Hit squad is gone after its gameweek: the next one starts from the squad before it. */
export const playedFreeHit = (team: Pick<RivalTeam, "chip">) => team.chip === FREE_HIT;

/** The eleven named at the deadline: FPL's order, starters first, so a Bench Boost's bench isn't in it. */
export const elevenOf = (team: Pick<RivalTeam, "picks" | "named">): Eleven =>
  team.named
    ? { starters: team.named.xi, captain: team.named.captain }
    : { starters: team.picks.slice(0, STARTERS).map(([id]) => id), captain: captainOf(team) };

/** The same from GET /api/team/{id}, which goes back to the squad before a Free Hit. */
export const elevenFromTeam = ({ picks, captain }: Pick<TeamAnswer, "picks" | "captain">): Eleven => ({ starters: picks.slice(0, STARTERS), captain });

/** Whether an /api/team answer is this gameweek's Free Hit undone, and not another season's or gameweek's team. */
export const isSquadBefore = (answer: TeamAnswer, gameweek: number, season: string): boolean =>
  answer.freeHit && answer.gameweek === gameweek && (answer.season === null || answer.season === season);

export interface ElevenPoints {
  /** The starters' expected points, the captain's twice. */
  points: number;
  /** Starters with no figure: signed since the site was built. They count as 0. */
  unknown: number;
}

/** Null when no starter has a figure. No chips, substitutions or transfers: the sum of the published figures and nothing more. */
export function elevenPoints({ starters, captain }: Eleven, xp: (id: number) => number | undefined): ElevenPoints | null {
  const known = starters.filter((id) => xp(id) !== undefined);
  if (known.length === 0) return null;
  const points = starters.reduce((sum, id) => sum + (xp(id) ?? 0) * (id === captain ? 2 : 1), 0);
  return { points, unknown: starters.length - known.length };
}

/** Whoever is next above the visitor in the table, or next below for the leader: the default rival. */
export function nextRival(you: Pick<RivalTeam, "rank">, rivals: readonly Pick<RivalTeam, "entry" | "rank">[]): number | null {
  const above = rivals.filter((r) => r.rank <= you.rank).at(-1);
  return (above ?? rivals[0])?.entry ?? null;
}
