// The live players table's rows travel to the browser as compact arrays
// (about a third of the size of objects with named keys), since every player
// who has played is in the page. The server packs them; the table unpacks.

import type { LivePlayerRow } from "@/lib/stats/live";

/** [id, name, fullName, team, positionId, points, provisionalBonus, bonus, minutes, goals, assists, cleanSheets, bps, matches, code] */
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
  cleanSheets: number;
  bps: number;
  matches: number[];
  code: number;
}

export function packLiveRows(rows: readonly LivePlayerRow[]): PackedLiveRow[] {
  return rows.map((r) => [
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
  ]);
}

export function unpackLiveRows(rows: readonly PackedLiveRow[]): LiveTableRow[] {
  return rows.map(([id, name, fullName, team, positionId, points, provisionalBonus, bonus, minutes, goals, assists, cleanSheets, bps, matches, code]) => ({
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
