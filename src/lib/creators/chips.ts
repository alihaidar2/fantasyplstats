// Which chips each tracked manager has played and which they still hold. Pure:
// ids and gameweeks only, no names.
//
// The 2026/27 rules: everyone gets two sets of four chips, one per half of the
// season. The first set must be played by the Gameweek 19 deadline and doesn't
// carry over; the second is for Gameweeks 20 to 38. Sources: the Premier
// League's "What's happening with FPL chips in 2026/27"
// (premierleague.com/en/news/4679879), and FPL's own `chips` list in
// bootstrap-static (docs/fpl-api.md). Check both every August.

import type { ManagerTeams } from "./teams";

export const CHIP_NAMES = ["wildcard", "freehit", "bboost", "3xc"] as const;
export type ChipName = (typeof CHIP_NAMES)[number];

/** The season the sets below were checked for. */
export const CHIP_RULES_SEASON = "2026-27";

export interface ChipSet {
  /** The gameweeks its chips can be played in. */
  from: number;
  to: number;
}

export const CHIP_SETS: readonly ChipSet[] = [
  { from: 1, to: 19 },
  { from: 20, to: 38 },
];

export type ChipState =
  | { state: "played"; gameweek: number; /** That gameweek's points, after any hit. */ points: number }
  /** Not played, and it still can be. */
  | { state: "left" }
  /** Not played, and its last deadline has gone. */
  | { state: "lapsed" };

export interface ManagerChips {
  id: string;
  overallRank: number | null;
  /** One per chip in CHIP_NAMES' order. */
  chips: ChipState[];
}

export interface ChipCount {
  name: ChipName;
  played: number;
  /** The managers who still have it. */
  left: string[];
  /** Managers who played it in each of the set's gameweeks, first to last. */
  byGameweek: number[];
}

export interface ChipTracker {
  set: ChipSet;
  /** 0 for the first set, 1 for the second. */
  index: number;
  /** Best overall rank first. */
  managers: ManagerChips[];
  counts: ChipCount[];
}

/**
 * The set in use after a gameweek's deadline. Once Gameweek 19's has passed,
 * the first set is gone (played or not) and the second is what can be played
 * next.
 */
export function openSet(gameweek: number): number {
  return gameweek >= CHIP_SETS[0].to ? 1 : 0;
}

/**
 * One set of chips across the managers. `teams.gameweek` is the newest whose
 * deadline has passed, so a chip not played by then can be played from the
 * next one on, while the set lasts. Managers whose history couldn't be fetched
 * are left out: a chip that isn't seen would look like one they still have.
 * Null for a season whose rules haven't been checked, or with nobody to show.
 */
export function chipTracker(teams: Pick<ManagerTeams, "season" | "gameweek" | "managers">, index: number = openSet(teams.gameweek)): ChipTracker | null {
  const set = CHIP_SETS[index];
  if (teams.season !== CHIP_RULES_SEASON || !set) return null;
  const open = teams.gameweek < set.to;

  const managers = teams.managers
    .filter((m) => m.season.length > 0)
    .map(
      (m): ManagerChips => ({
        id: m.id,
        overallRank: m.season[m.season.length - 1].overallRank,
        chips: CHIP_NAMES.map((name) => {
          const week = m.season.find((w) => w.chip === name && w.gameweek >= set.from && w.gameweek <= set.to);
          if (week) return { state: "played", gameweek: week.gameweek, points: week.points - week.transferCost };
          return { state: open ? "left" : "lapsed" };
        }),
      }),
    )
    .sort((a, b) => (a.overallRank ?? Infinity) - (b.overallRank ?? Infinity) || a.id.localeCompare(b.id));
  if (managers.length === 0) return null;

  const counts = CHIP_NAMES.map((name, i): ChipCount => {
    const byGameweek = new Array<number>(set.to - set.from + 1).fill(0);
    for (const m of managers) {
      const chip = m.chips[i];
      if (chip.state === "played") byGameweek[chip.gameweek - set.from] += 1;
    }
    return {
      name,
      played: byGameweek.reduce((sum, n) => sum + n, 0),
      left: managers.filter((m) => m.chips[i].state === "left").map((m) => m.id),
      byGameweek,
    };
  });
  return { set, index, managers, counts };
}
