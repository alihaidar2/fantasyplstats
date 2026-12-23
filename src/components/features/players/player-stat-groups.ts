// The player page's season stats: which figures each panel shows, in order.
// The page packs a player's values with this list (packPlayerStats) and the
// panels unpack them with it (player-figures.tsx), so labels and values can't
// get out of step. Not a client module, because the server calls the packing.

import type { PlayerDetail } from "@/lib/fpl";
import { formatNumber, formatSigned } from "./player-format";

type Stats = PlayerDetail["stats"];
export type StatValue = string | number;

/** A KPI tile: label, value, note and the value's colour class. */
export type PlayerKpi = [label: string, value: StatValue, note: string, className?: string];

export interface StatRow {
  label: string;
  /** The label is an abbreviation of this. */
  abbr?: string;
  /** Plain text before the abbreviation. */
  prefix?: string;
  value: (s: Stats) => StatValue;
}

export const STAT_GROUPS: { title: string; rows: StatRow[] }[] = [
  {
    title: "Attack",
    rows: [
      { label: "Goals", value: (s) => s.goals_scored },
      { label: "Assists", value: (s) => s.assists },
      { label: "xG", abbr: "Expected goals", value: (s) => s.expected_goals },
      { label: "xA", abbr: "Expected assists", value: (s) => s.expected_assists },
      { label: "xGI", abbr: "Expected goal involvements", value: (s) => s.expected_goal_involvements },
      { prefix: "Goals − ", label: "xG", abbr: "expected goals", value: (s) => formatSigned(s.goalsMinusXg, 2) },
    ],
  },
  {
    title: "Defence",
    rows: [
      { label: "Clean sheets", value: (s) => s.clean_sheets },
      { label: "Conceded", value: (s) => s.goals_conceded },
      { label: "xGC", abbr: "Expected goals conceded", value: (s) => s.expected_goals_conceded },
      { label: "Saves", value: (s) => s.saves },
      { label: "Def. contribution", value: (s) => s.defensive_contribution },
      { label: "Def. contr. per 90", value: (s) => formatNumber(s.defensive_contribution_per_90, 2) },
    ],
  },
  {
    title: "Bonus and ICT",
    rows: [
      { label: "Bonus", value: (s) => s.bonus },
      { label: "BPS", abbr: "Bonus points system", value: (s) => s.bps },
      { label: "Influence", value: (s) => s.influence },
      { label: "Creativity", value: (s) => s.creativity },
      { label: "Threat", value: (s) => s.threat },
      { label: "ICT index", value: (s) => s.ict_index },
    ],
  },
  {
    title: "Time and cards",
    rows: [
      { label: "Minutes", value: (s) => formatNumber(s.minutes) },
      { label: "Starts", value: (s) => s.starts },
      { label: "Yellow cards", value: (s) => s.yellow_cards },
      { label: "Red cards", value: (s) => s.red_cards },
      { label: "Own goals", value: (s) => s.own_goals },
      { label: "Pens missed", value: (s) => s.penalties_missed },
    ],
  },
];

/** Every figure in STAT_GROUPS, one list per group, in the same order. */
export function packPlayerStats(stats: Stats): StatValue[][] {
  return STAT_GROUPS.map((g) => g.rows.map((r) => r.value(stats)));
}
