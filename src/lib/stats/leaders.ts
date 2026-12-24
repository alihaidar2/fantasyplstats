// The season leaders (/players/leaders/): who has the most of each thing, over
// the season or the last few gameweeks, in total or per 90 minutes, for every
// position or one. The build packs one row per player who has played; the
// browser ranks them for the view it shows, with the same functions. It imports
// nothing but types, so the page loads no schemas.

import type { Bootstrap, ElementSummary, Fixture, FplEvent } from "../fpl/schemas";

/** How many gameweeks the recent view covers. */
export const RECENT_GAMEWEEKS = 5;
/** Players shown in a list: "Top 5" and "Top 10". */
export const SHORT_LIST: number = 5;
export const LONG_LIST = 10;

/** What is added up for each player, in this order in a packed row. xG and xA are in hundredths. */
export const SUMS = ["minutes", "points", "goals", "assists", "xg", "xa", "bonus", "defensive", "saves", "cleanSheets"] as const;
export type Sum = (typeof SUMS)[number];
/** The recent sums: the same without the clean sheets, which FPL's match rows in the snapshot don't have. */
export const RECENT_SUMS = SUMS.slice(0, -1);

/** One player who has played this season. */
export type LeaderRow = readonly [
  code: number,
  name: string,
  /** Index into `clubs`. */
  club: number,
  /** 1 goalkeeper to 4 forward. */
  position: number,
  /** Tenths of £1m. */
  price: number,
  season: readonly number[],
  /** RECENT_SUMS over the last gameweeks; left out when he hasn't played in them. */
  recent?: readonly number[],
];

export interface LeadersData {
  clubs: string[];
  /** Highest total points first. */
  rows: LeaderRow[];
  /** The gameweeks the recent view covers; null until the season is longer than it. */
  recent: { from: number; to: number } | null;
  /** Minutes needed to be ranked per 90. */
  floors: { season: number; recent: number };
}

export type LeaderStat = "points" | "value" | "bonus" | "minutes" | "goals" | "assists" | "xg" | "xa" | "over" | "under" | "cleanSheets" | "defensive" | "saves";

export interface LeadersView {
  recent: boolean;
  per90: boolean;
  /** 1 to 4; null for every position. */
  position: number | null;
}

export const DEFAULT_LEADERS_VIEW: LeadersView = { recent: false, per90: false, position: null };

const POSITION_CODES = ["", "gk", "def", "mid", "fwd"];

/** The view in an address's query; anything unknown is the default. */
export function decodeLeadersView(search: string): LeadersView {
  const params = new URLSearchParams(search);
  const position = POSITION_CODES.indexOf(params.get("pos") ?? "");
  return { recent: params.get("over") === `last${RECENT_GAMEWEEKS}`, per90: params.get("per") === "90", position: position > 0 ? position : null };
}

/** The query for a view: "" for the page as it opens. */
export function encodeLeadersView(view: LeadersView): string {
  const params = new URLSearchParams();
  if (view.recent) params.set("over", `last${RECENT_GAMEWEEKS}`);
  if (view.per90) params.set("per", "90");
  if (view.position !== null) params.set("pos", POSITION_CODES[view.position]);
  return params.toString();
}

/** Whether a list exists in a view: value and minutes have no per-90 version, and clean sheets no recent one. */
export function hasList(stat: LeaderStat, view: LeadersView): boolean {
  if (view.per90 && (stat === "value" || stat === "minutes")) return false;
  return !(view.recent && stat === "cleanSheets");
}

export interface Leader {
  row: LeaderRow;
  /** 1, 2, 2, 4: level players share a place. */
  place: number;
  tied: boolean;
  value: number;
}

export interface LeaderList {
  leaders: Leader[];
  /** Players level with the last one shown who didn't fit, and their value. */
  more: number;
}

const at = (sums: readonly number[], key: Sum) => sums[SUMS.indexOf(key)] ?? 0;

/** Decimals a value is shown with; players level at that precision are level. */
export function decimalsOf(stat: LeaderStat, view: LeadersView): number {
  if (stat === "xg" || stat === "xa" || stat === "over" || stat === "under" || view.per90) return 2;
  return stat === "value" ? 1 : 0;
}

function valueOf(row: LeaderRow, sums: readonly number[], stat: LeaderStat, per90: boolean): number {
  const rate = per90 ? 90 / at(sums, "minutes") : 1;
  switch (stat) {
    case "value":
      return at(sums, "points") / (row[4] / 10);
    case "xg":
    case "xa":
      return (at(sums, stat) / 100) * rate;
    case "over":
    case "under":
      return (at(sums, "goals") - at(sums, "xg") / 100) * rate;
    default:
      return at(sums, stat) * rate;
  }
}

/**
 * The top `size` players of one list. Players level on the figure as shown
 * share a place. Within a place, fewer minutes comes first, then the name.
 * When more are level with the last one than fit, `more` counts the rest.
 * Only figures over zero are listed (under zero for "under").
 */
export function leadersOf(data: Pick<LeadersData, "rows" | "floors">, stat: LeaderStat, view: LeadersView, size: number): LeaderList {
  if (!hasList(stat, view)) return { leaders: [], more: 0 };
  const scale = 10 ** decimalsOf(stat, view);
  const sign = stat === "under" ? -1 : 1;
  const floor = view.per90 ? data.floors[view.recent ? "recent" : "season"] : 1;
  const ranked = data.rows
    .flatMap((row) => {
      const sums = view.recent ? row[6] : row[5];
      if (!sums || at(sums, "minutes") < floor || (view.position !== null && row[3] !== view.position)) return [];
      const value = Math.round(valueOf(row, sums, stat, view.per90) * scale) / scale;
      return value * sign > 0 ? [{ row, value, minutes: at(sums, "minutes") }] : [];
    })
    .sort((a, b) => (b.value - a.value) * sign || a.minutes - b.minutes || (a.row[1] < b.row[1] ? -1 : a.row[1] > b.row[1] ? 1 : a.row[0] - b.row[0]));
  const shown = ranked.slice(0, size);
  const last = shown.at(-1)?.value;
  const leaders = shown.map(({ row, value }): Leader => ({
    row,
    value,
    place: ranked.findIndex((r) => r.value === value) + 1,
    tied: ranked.filter((r) => r.value === value).length > 1,
  }));
  return { leaders, more: ranked.slice(size).filter((r) => r.value === last).length };
}

/** Half the minutes of `gameweeks` gameweeks, and at least one full match: the rule of the value rankings. */
export const minutesFloor = (gameweeks: number) => Math.max(90, 45 * gameweeks);

type Input = {
  bootstrap: Pick<Bootstrap, "teams" | "elements"> & { events: readonly Pick<FplEvent, "id" | "finished" | "is_current">[] };
  fixtures: readonly Pick<Fixture, "event" | "stats">[];
  summaries: Readonly<Record<string, ElementSummary>>;
};

const hundredths = (decimal: string) => Math.round(Number(decimal) * 100);
const within = (gameweek: number | null, { from, to }: { from: number; to: number }) => gameweek !== null && gameweek >= from && gameweek <= to;

/** Every player who has played this season, packed, or null before anyone has. */
export function buildLeaders({ bootstrap, fixtures, summaries }: Input): LeadersData | null {
  const clubAt = new Map(bootstrap.teams.map((t, i) => [t.id, i]));
  const finished = bootstrap.events.filter((e) => e.finished).length;
  // The newest gameweek anyone has played in: the current one from its first match.
  const played = new Set(Object.values(summaries).flatMap((s) => s.history.filter((h) => h.minutes > 0).map((h) => h.round)));
  const to = Math.max(0, ...played);
  const recent = to > RECENT_GAMEWEEKS ? { from: to - RECENT_GAMEWEEKS + 1, to } : null;
  const finishedRecent = recent ? bootstrap.events.filter((e) => e.finished && e.id >= recent.from && e.id <= to).length : 0;

  // Saves aren't in the match rows, but each match lists them.
  const saves = new Map<number, number>();
  for (const f of recent ? fixtures.filter((f) => within(f.event, recent)) : []) {
    const stat = f.stats.find((x) => x.identifier === "saves");
    for (const { element, value } of stat ? [...stat.h, ...stat.a] : []) saves.set(element, (saves.get(element) ?? 0) + value);
  }
  const recentSums = (id: number) => {
    const history = recent ? (summaries[id]?.history ?? []).filter((h) => within(h.round, recent)) : [];
    const sum = (pick: (h: (typeof history)[number]) => number) => history.reduce((n, h) => n + pick(h), 0);
    const minutes = sum((h) => h.minutes);
    if (minutes === 0) return null;
    return [
      minutes, sum((h) => h.total_points), sum((h) => h.goals_scored), sum((h) => h.assists), sum((h) => hundredths(h.expected_goals)),
      sum((h) => hundredths(h.expected_assists)), sum((h) => h.bonus), sum((h) => h.defensive_contribution), saves.get(id) ?? 0,
    ];
  };

  const rows = bootstrap.elements
    .filter((e) => e.minutes > 0 && clubAt.has(e.team) && e.element_type >= 1 && e.element_type <= 4)
    .sort((a, b) => b.total_points - a.total_points || a.id - b.id)
    .map((e): LeaderRow => {
      const season = [
        e.minutes, e.total_points, e.goals_scored, e.assists, hundredths(e.expected_goals), hundredths(e.expected_assists),
        e.bonus, e.defensive_contribution, e.saves, e.clean_sheets,
      ];
      const row = [e.code, e.web_name, clubAt.get(e.team)!, e.element_type, e.now_cost, season] as const;
      const sums = recentSums(e.id);
      return sums ? [...row, sums] : row;
    });
  return rows.length ? { clubs: bootstrap.teams.map((t) => t.short_name), rows, recent, floors: { season: minutesFloor(finished), recent: minutesFloor(finishedRecent) } } : null;
}
