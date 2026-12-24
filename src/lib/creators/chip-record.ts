// What the tracked managers got from each chip they have played, from their
// recorded teams. Pure: ids, gameweeks and points only, no names.
//
// A chip's "return" means something different for each one, and only two of
// the four can be measured cleanly:
//
// - Bench Boost: the points its four substitutes scored, which it added.
// - Triple Captain: the tripled player's points, which it counted once more.
// - Free Hit and Wildcard have no such sum: what the manager would have scored
//   without the chip isn't recorded. What can be said is how their gameweek
//   compared with the group's managers who played no chip that week, less the
//   margin they usually keep over the same managers. That is a rough guide,
//   and for a Wildcard, whose squad lasts for weeks, hardly one at all.

import { CHIP_NAMES, CHIP_RULES_SEASON, CHIP_SETS, type ChipName } from "./chips";
import type { ManagerTeams } from "./teams";

export interface ChipPlay {
  manager: string;
  gameweek: number;
  /** The gameweek's points after any transfer cost. */
  points: number;
  /** Bench Boost: the bench's points. Triple Captain: the tripled player's. Null when his team that week isn't recorded, and for the other chips. */
  added: number | null;
  /** The gameweek against the managers who played no chip in it, less this manager's usual margin over them; null without anyone to compare with. */
  againstGroup: number | null;
}

export interface Spread {
  n: number;
  mean: number;
  lowest: number;
  highest: number;
}

export interface ChipRecord {
  chip: ChipName;
  /** Managers whose season is recorded: the most `plays` could be. */
  managers: number;
  plays: ChipPlay[];
  /** `[gameweek, managers who played it then]`, for the gameweeks anyone did. */
  byGameweek: [gameweek: number, played: number][];
  /** What the chip added, over the plays that can say (Bench Boost and Triple Captain). */
  added: Spread | null;
  againstGroup: Spread | null;
}

export interface ChipRecords {
  /** The set's index in CHIP_SETS, and its gameweeks. */
  set: number;
  from: number;
  to: number;
  /** The newest gameweek whose deadline has passed: chips played up to it are counted. */
  through: number;
  /** One per chip, in CHIP_NAMES' order. */
  chips: ChipRecord[];
}

const spread = (values: readonly number[]): Spread | null =>
  values.length === 0
    ? null
    : {
        n: values.length,
        mean: Math.round((values.reduce((sum, v) => sum + v, 0) / values.length) * 10) / 10,
        lowest: Math.min(...values),
        highest: Math.max(...values),
      };

const isChip = (name: string | null): name is ChipName => (CHIP_NAMES as readonly (string | null)[]).includes(name);

/**
 * Each set's record so far, oldest first; a set nobody has played a chip of is left out. `pointsOf` is a
 * player's points in a gameweek (null when the data doesn't have him). Empty for a season whose chip
 * rules haven't been checked. A chip counts as played from its deadline on, but what it brought is
 * only added up once the gameweek has settled (`teams.settled` for the newest one): until then points
 * and substitutions can still move.
 */
export function chipRecords(
  teams: Pick<ManagerTeams, "season" | "gameweek" | "settled" | "managers">,
  pointsOf: (element: number, gameweek: number) => number | null,
): ChipRecords[] {
  if (teams.season !== CHIP_RULES_SEASON) return [];
  const through = teams.gameweek;
  const settled = teams.settled ? teams.gameweek : teams.gameweek - 1;
  const managers = teams.managers.filter((m) => m.season.length > 0);
  const net = (w: { points: number; transferCost: number }) => w.points - w.transferCost;

  // The group's managers who played no chip in a gameweek, and each manager's usual margin over them.
  const plain = new Map<number, number>();
  for (let gw = 1; gw <= settled; gw++) {
    const scores = managers.flatMap((m) => m.season.filter((w) => w.gameweek === gw && w.chip === null).map(net));
    if (scores.length > 0) plain.set(gw, scores.reduce((sum, v) => sum + v, 0) / scores.length);
  }
  const usual = new Map(
    managers.map((m) => {
      const margins = m.season.filter((w) => w.chip === null && plain.has(w.gameweek)).map((w) => net(w) - plain.get(w.gameweek)!);
      return [m.id, margins.length ? margins.reduce((sum, v) => sum + v, 0) / margins.length : 0];
    }),
  );

  return CHIP_SETS.flatMap((set, index): ChipRecords[] => {
    const chips = CHIP_NAMES.map((chip): ChipRecord => {
      const plays = managers.flatMap((m): ChipPlay[] => {
        const week = m.season.find((w) => w.chip === chip && w.gameweek >= set.from && w.gameweek <= Math.min(set.to, through));
        if (!week) return [];
        const picks = week.gameweek <= settled ? m.gameweeks[String(week.gameweek)]?.picks : undefined;
        const sum = (elements: readonly number[]) => {
          const points = elements.map((id) => pointsOf(id, week.gameweek));
          return points.some((p) => p === null) ? null : points.reduce((total: number, p) => total + p!, 0);
        };
        let added: number | null = null;
        if (picks && chip === "bboost") added = sum(picks.filter((p) => p.position > 11).map((p) => p.element));
        if (picks && chip === "3xc") {
          const tripled = picks.find((p) => p.multiplier === 3);
          added = tripled ? sum([tripled.element]) : null;
        }
        const base = plain.get(week.gameweek);
        return [
          {
            manager: m.id,
            gameweek: week.gameweek,
            points: net(week),
            added,
            againstGroup: base === undefined ? null : Math.round((net(week) - base - usual.get(m.id)!) * 10) / 10,
          },
        ];
      });
      const weeks = [...new Set(plays.map((p) => p.gameweek))].sort((a, b) => a - b);
      return {
        chip,
        managers: managers.length,
        plays,
        byGameweek: weeks.map((gw) => [gw, plays.filter((p) => p.gameweek === gw).length]),
        added: spread(plays.flatMap((p) => (p.added === null ? [] : [p.added]))),
        againstGroup: spread(plays.flatMap((p) => (p.againstGroup === null ? [] : [p.againstGroup]))),
      };
    });
    return managers.length > 0 && chips.some((c) => c.plays.length > 0) ? [{ set: index, from: set.from, to: set.to, through, chips }] : [];
  });
}

/** Whether a chip name FPL gives is one of the four this season's rules know. */
export { isChip };
