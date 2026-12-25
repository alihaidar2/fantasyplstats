// The live players table's rows travel to the browser as compact arrays
// (about a third of the size of objects with named keys), since every player
// who has played is in the page. The server packs them; the table unpacks.

import type { LiveMatchFigures, LivePlayerRow } from "@/lib/stats/live";

/** One match's figures: [points, provisionalBonus, bonus, minutes, goals, assists, cleanSheets, bps] */
type PackedFigures = [number, number, number, number, number, number, number | null, number];

/** [id, name, fullName, team, positionId, points, provisionalBonus, bonus, minutes, goals, assists, cleanSheets, bps, matches, code], then each match's figures for a player with more than one */
export type PackedLiveRow = [
  number,
  string,
  string,
  string,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number[],
  number,
  PackedFigures[]?,
];

export interface LiveTableRow {
  id: number;
  name: string;
  fullName: string;
  team: string;
  positionId: number;
  points: number;
  provisionalBonus: number;
  bonus: number;
  projected: number;
  minutes: number;
  goals: number;
  assists: number;
  /** Null only for one match of several, where FPL's breakdown doesn't say. */
  cleanSheets: number | null;
  bps: number;
  matches: number[];
  code: number;
  /** The figures match by match, in the order of `matches`: only for a player with more than one. */
  perMatch?: LiveMatchFigures[];
}

const packFigures = (f: LiveMatchFigures): PackedFigures => [f.points, f.provisionalBonus, f.bonus, f.minutes, f.goals, f.assists, f.cleanSheets, f.bps];

const unpackFigures = ([points, provisionalBonus, bonus, minutes, goals, assists, cleanSheets, bps]: PackedFigures): LiveMatchFigures => ({
  points,
  provisionalBonus,
  bonus,
  minutes,
  goals,
  assists,
  cleanSheets,
  bps,
});

/**
 * The rows of the players in one match, each with his figures in that match
 * alone. A player whose double can't be split keeps his gameweek totals, and
 * `totals` counts them, so the page can say so.
 */
export function rowsInMatch(rows: readonly LiveTableRow[], match: number): { rows: LiveTableRow[]; totals: number } {
  let totals = 0;
  const inMatch = rows.flatMap((row): LiveTableRow[] => {
    const at = row.matches.indexOf(match);
    if (at < 0) return [];
    if (row.matches.length < 2) return [row];
    const figures = row.perMatch?.[at];
    if (!figures) {
      totals++;
      return [row];
    }
    return [{ ...row, ...figures, projected: figures.points + figures.provisionalBonus }];
  });
  return { rows: inMatch, totals };
}

export function packLiveRows(rows: readonly LivePlayerRow[]): PackedLiveRow[] {
  return rows.map((r): PackedLiveRow => [
    r.id,
    r.name,
    // Only needed for search when it adds something to the short name.
    r.fullName === r.name ? "" : r.fullName,
    r.team,
    r.positionId,
    r.points,
    r.provisionalBonus,
    r.bonus,
    r.minutes,
    r.goals,
    r.assists,
    r.cleanSheets,
    r.bps,
    r.matches,
    r.code,
    ...(r.perMatch ? ([r.perMatch.map(packFigures)] as const) : ([] as const)),
  ]);
}

export function unpackLiveRows(rows: readonly PackedLiveRow[]): LiveTableRow[] {
  return rows.map(([id, name, fullName, team, positionId, points, provisionalBonus, bonus, minutes, goals, assists, cleanSheets, bps, matches, code, perMatch]) => ({
    id,
    name,
    fullName: fullName || name,
    team,
    positionId,
    points,
    provisionalBonus,
    bonus,
    projected: points + provisionalBonus,
    minutes,
    goals,
    assists,
    cleanSheets,
    bps,
    matches,
    code,
    ...(perMatch ? { perMatch: perMatch.map(unpackFigures) } : {}),
  }));
}

/** The figures the live table can be sorted by. */
export type LiveSortKey = "projected" | "points" | "bonus" | "minutes" | "goals" | "assists" | "cleanSheets" | "bps";

/**
 * The three figures a phone shows beside the player, from the table's columns
 * in order: the first three, or the first two and the sorted one.
 */
export function livePhoneColumns(columns: readonly LiveSortKey[], sorted: LiveSortKey): readonly LiveSortKey[] {
  const usual = columns.slice(0, 3);
  return usual.includes(sorted) ? usual : [...usual.slice(0, 2), sorted];
}
