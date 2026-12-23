// The tracked managers' captains over the season, worked out from the teams
// file (teams.ts) and FPL's points. Pure: player ids only, no names, and the
// caller supplies the points (as for score.ts).
//
// The captain is whoever really had the armband: the vice-captain when the
// captain didn't play. Points are the player's own, not doubled or tripled, so
// a Triple Captain week counts the same as any other. Each captain is set
// beside two others: the one most of these managers had that week, and the one
// most of the whole game had.

import type { ScoreInputs } from "./score";
import type { ManagerGameweek, ManagerTeams } from "./teams";

export interface CaptaincyInputs extends ScoreInputs {
  /** The game's most-captained player by gameweek (FPL's `most_captained`). */
  mostCaptained: ReadonlyMap<number, number>;
}

export interface Captain {
  /** The player with the armband, or the captain they named when neither he nor the vice played. */
  element: number;
  /** The captain they named, when he didn't play and the vice took over. */
  replaced: number | null;
  /** Whether they played their Triple Captain. */
  triple: boolean;
}

/** Who captained a team as fielded, or null when it names nobody. */
export function captainOf(team: ManagerGameweek): Captain | null {
  const named = team.picks.find((p) => p.captain);
  const armband = team.picks.find((p) => p.multiplier >= 2) ?? named;
  if (!armband) return null;
  return {
    element: armband.element,
    replaced: named && named.element !== armband.element ? named.element : null,
    triple: team.chip === "3xc",
  };
}

export interface CaptainChoice {
  element: number;
  /** The player's points that gameweek; null until it is settled, or for a player we have no history for. */
  points: number | null;
}

export interface ManagerCaptain extends Captain, CaptainChoice {
  /** The manager's id. */
  id: string;
  /** Points minus the group's choice's, and minus the game's: 0 when it is the same player, null when either isn't known. */
  vsCohort: number | null;
  vsGame: number | null;
}

export interface CaptaincyWeek {
  gameweek: number;
  /** Whether its points are final. */
  settled: boolean;
  /** Every captain these managers had, most first (ties to the lower id), with how many had each. */
  split: (CaptainChoice & { count: number })[];
  /** The first of the split: the group's choice. */
  cohort: CaptainChoice;
  /** The whole game's most-captained player; null when FPL hasn't said. */
  game: CaptainChoice | null;
  /** One per manager with a team that week, in the file's order. */
  captains: ManagerCaptain[];
}

/** Every gameweek anyone has a team for, oldest first. */
export function captaincyWeeks(teams: ManagerTeams, inputs: CaptaincyInputs): CaptaincyWeek[] {
  const weeks: CaptaincyWeek[] = [];
  for (let gameweek = 1; gameweek <= teams.gameweek; gameweek++) {
    const settled = inputs.settled.has(gameweek);
    const choice = (element: number): CaptainChoice => ({ element, points: settled ? inputs.points(element, gameweek) : null });

    const fielded = teams.managers.flatMap(({ id, gameweeks }) => {
      const team = gameweeks[gameweek];
      const captain = team && captainOf(team);
      return captain ? [{ id, captain, final: team.final }] : [];
    });
    const counts = new Map<number, number>();
    for (const { captain } of fielded) counts.set(captain.element, (counts.get(captain.element) ?? 0) + 1);
    const split = [...counts]
      .map(([element, count]) => ({ ...choice(element), count }))
      .sort((a, b) => b.count - a.count || a.element - b.element);
    if (split.length === 0) continue;

    const cohort: CaptainChoice = { element: split[0].element, points: split[0].points };
    const mostCaptained = inputs.mostCaptained.get(gameweek);
    const game = mostCaptained === undefined ? null : choice(mostCaptained);
    const against = (own: CaptainChoice, other: CaptainChoice | null) =>
      own.points === null || other === null || other.points === null ? null : own.points - other.points;

    weeks.push({
      gameweek,
      settled,
      split,
      cohort,
      game,
      captains: fielded.map(({ id, captain, final }): ManagerCaptain => {
        // A team fetched before the gameweek settled can still show the armband on a captain who didn't play.
        const own = final ? choice(captain.element) : { element: captain.element, points: null };
        return { id, ...captain, ...own, vsCohort: against(own, cohort), vsGame: against(own, game) };
      }),
    });
  }
  return weeks;
}

export interface Differential {
  gameweek: number;
  /** Their captain, and whom they went against. */
  element: number;
  against: number;
  /** Their captain's points minus the other's. */
  gain: number;
}

export interface Differed {
  /** Scored gameweeks they had someone else. */
  weeks: number;
  /** Points gained (or lost, below zero) by it, over those weeks. */
  gain: number;
}

export interface CaptaincyRecord {
  /** The manager's id. */
  id: string;
  /** Gameweeks counted: settled, with a team. */
  scored: number;
  /** Their captains' points over those, not doubled, and per gameweek (null before the first). */
  points: number;
  average: number | null;
  vsCohort: Differed;
  vsGame: Differed;
  /** The week going against the group gained most, and the one it cost most; null when none did. The earlier on a tie. */
  best: Differential | null;
  worst: Differential | null;
  /** The players they captained most, at most FAVOURITES of them, counting a gameweek still being played. Ties to the lower id. */
  favourites: { element: number; times: number }[];
}

/** How many of a manager's most-captained players a record names. */
export const FAVOURITES = 3;

/** Each manager's record over those weeks, in the file's order. A manager with no captain in any is left out. */
export function captaincyRecords(teams: ManagerTeams, weeks: readonly CaptaincyWeek[]): CaptaincyRecord[] {
  return teams.managers.flatMap(({ id }): CaptaincyRecord[] => {
    const own = weeks.flatMap((week) => week.captains.filter((c) => c.id === id).map((captain) => ({ week, captain })));
    if (own.length === 0) return [];
    const scored = own.flatMap(({ captain }) => (captain.points === null ? [] : [captain.points]));
    const points = scored.reduce((sum, p) => sum + p, 0);

    const differentials = (other: "cohort" | "game", delta: "vsCohort" | "vsGame"): Differential[] =>
      own.flatMap(({ week, captain }) => {
        const against = week[other]?.element;
        const gain = captain[delta];
        if (against === undefined || gain === null || against === captain.element) return [];
        return [{ gameweek: week.gameweek, element: captain.element, against, gain }];
      });
    const total = (list: readonly Differential[]): Differed => ({ weeks: list.length, gain: list.reduce((sum, d) => sum + d.gain, 0) });
    const cohort = differentials("cohort", "vsCohort");

    const times = new Map<number, number>();
    for (const { captain } of own) times.set(captain.element, (times.get(captain.element) ?? 0) + 1);

    return [
      {
        id,
        scored: scored.length,
        points,
        average: scored.length ? points / scored.length : null,
        vsCohort: total(cohort),
        vsGame: total(differentials("game", "vsGame")),
        best: cohort.reduce<Differential | null>((best, d) => (d.gain > (best?.gain ?? 0) ? d : best), null),
        worst: cohort.reduce<Differential | null>((worst, d) => (d.gain < (worst?.gain ?? 0) ? d : worst), null),
        favourites: [...times]
          .map(([element, n]) => ({ element, times: n }))
          .sort((a, b) => b.times - a.times || a.element - b.element)
          .slice(0, FAVOURITES),
      },
    ];
  });
}
