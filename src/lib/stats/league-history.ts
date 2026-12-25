// A mini-league's season, gameweek by gameweek: what GET /api/league-history
// answers with, and what the Mini-league hub (/tools/rivals/) works out from
// it in the browser. Everything comes from one FPL answer per team,
// entry/{id}/history/ (docs/fpl-api.md). Pure and framework-free, so the API,
// the page and the tests share it.
//
// For anything that needs a league's past or its chips (a season simulator,
// say): decodeHistories, then weeklyPoints and chipsLeft.

import { CHIP_NAMES, CHIP_RULES_SEASON, CHIP_SETS, openSet, type ChipName, type ChipState } from "../creators/chips";

// ─── What the API answers with ──────────────────────────────────────────────

/** [gameweek, points before any transfer cost, transfer cost, season total after it, points on the bench, transfers, overall rank]. */
export type WeekTuple = [gameweek: number, points: number, cost: number, total: number, bench: number, transfers: number, rank: number | null];
/** [chip as FPL names it, gameweek]. */
export type ChipTuple = [name: string, gameweek: number];

export interface TeamHistoryFile {
  entry: number;
  weeks: WeekTuple[];
  chips: ChipTuple[];
}

/** GET /api/league-history?entry=..&league=.. */
export interface LeagueHistoryAnswer {
  /** The newest gameweek whose deadline has passed. */
  gameweek: number;
  /** The league's first scoring gameweek: its table counts points from here on. */
  from: number;
  /** The visitor's team and the rivals nearest them, in no promised order. */
  teams: TeamHistoryFile[];
  /** Teams whose history FPL didn't give in time. */
  missing: number;
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null;
const isInt = (v: unknown): v is number => Number.isInteger(v);

const isWeek = (v: unknown): v is WeekTuple => Array.isArray(v) && v.length >= 7 && v.slice(0, 6).every(isInt) && (v[6] === null || isInt(v[6]));
const isChip = (v: unknown): v is ChipTuple => Array.isArray(v) && typeof v[0] === "string" && isInt(v[1]);

export const isLeagueHistoryAnswer = (v: unknown): v is LeagueHistoryAnswer =>
  isObject(v) &&
  isInt(v.gameweek) &&
  isInt(v.from) &&
  isInt(v.missing) &&
  Array.isArray(v.teams) &&
  v.teams.every((t) => isObject(t) && isInt(t.entry) && Array.isArray(t.weeks) && t.weeks.every(isWeek) && Array.isArray(t.chips) && t.chips.every(isChip));

// ─── A team's season ────────────────────────────────────────────────────────

export interface TeamWeek {
  gameweek: number;
  /** After the transfer cost: what the gameweek added to the total. */
  net: number;
  points: number;
  cost: number;
  total: number;
  bench: number;
  transfers: number;
  overallRank: number | null;
}

export interface TeamHistory {
  entry: number;
  /** Oldest first. A team that joined late starts late; a gameweek FPL has no row for is left out. */
  weeks: TeamWeek[];
  chips: { name: string; gameweek: number }[];
}

export function decodeHistories({ teams }: Pick<LeagueHistoryAnswer, "teams">): Map<number, TeamHistory> {
  return new Map(
    teams.map(({ entry, weeks, chips }) => [
      entry,
      {
        entry,
        weeks: weeks
          .map(([gameweek, points, cost, total, bench, transfers, overallRank]) => ({ gameweek, net: points - cost, points, cost, total, bench, transfers, overallRank }))
          .sort((a, b) => a.gameweek - b.gameweek),
        chips: chips.map(([name, gameweek]) => ({ name, gameweek })),
      },
    ]),
  );
}

/** A team's points after transfer costs in each gameweek from `from` to `to`; null where it has none. */
export function weeklyPoints(team: TeamHistory, from: number, to: number): (number | null)[] {
  const byWeek = new Map(team.weeks.map((w) => [w.gameweek, w.net]));
  return Array.from({ length: Math.max(0, to - from + 1) }, (_, i) => byWeek.get(from + i) ?? null);
}

// ─── Chips ──────────────────────────────────────────────────────────────────

/**
 * One set of chips for a team, in CHIP_NAMES' order, after `gameweek`'s
 * deadline. Null in a season whose rules haven't been checked (chips.ts).
 */
export function teamChips(team: TeamHistory, gameweek: number, season: string, index: number = openSet(gameweek)): ChipState[] | null {
  const set = CHIP_SETS[index];
  if (season !== CHIP_RULES_SEASON || !set) return null;
  return CHIP_NAMES.map((name) => {
    const played = team.chips.find((c) => c.name === name && c.gameweek >= set.from && c.gameweek <= set.to);
    if (played) return { state: "played", gameweek: played.gameweek, points: team.weeks.find((w) => w.gameweek === played.gameweek)?.net ?? 0 };
    return { state: gameweek < set.to ? "left" : "lapsed" };
  });
}

/** The chips a team can still play after `gameweek`'s deadline, from every set that isn't over. Null as for teamChips. */
export function chipsLeft(team: TeamHistory, gameweek: number, season: string): { name: ChipName; from: number; to: number }[] | null {
  if (season !== CHIP_RULES_SEASON) return null;
  return CHIP_SETS.flatMap((set, index) =>
    (teamChips(team, gameweek, season, index) ?? []).flatMap((chip, i) => (chip.state === "left" ? [{ name: CHIP_NAMES[i], from: Math.max(set.from, gameweek + 1), to: set.to }] : [])),
  );
}

// ─── The title race ─────────────────────────────────────────────────────────

export interface RacePoint {
  gameweek: number;
  /** Points since the league started. */
  total: number;
  /** Points behind whoever led these teams after that gameweek; 0 for the leader. */
  gap: number;
  /** Place among these teams; level teams share it. */
  place: number;
}

export interface Race {
  gameweeks: number[];
  /** By entry: one point per gameweek, null before the team's first. */
  lines: Map<number, (RacePoint | null)[]>;
}

/**
 * Each team's total, gap and place after every gameweek of the league. A
 * league can start counting after Gameweek 1, so what a team had before then
 * is taken off. A gameweek with no row keeps the total from the one before.
 */
export function titleRace(teams: readonly TeamHistory[], from: number, to: number): Race {
  const gameweeks = Array.from({ length: Math.max(0, to - from + 1) }, (_, i) => from + i);
  const totals = teams.map((team) => {
    const before = team.weeks.filter((w) => w.gameweek < from).at(-1)?.total ?? 0;
    let total: number | null = null;
    return gameweeks.map((gw) => {
      const week = team.weeks.find((w) => w.gameweek === gw);
      if (week) total = week.total - before;
      return total;
    });
  });
  const lines = new Map<number, (RacePoint | null)[]>();
  teams.forEach((team, t) => {
    lines.set(
      team.entry,
      gameweeks.map((gameweek, i) => {
        const total = totals[t][i];
        if (total === null) return null;
        const others = totals.map((row) => row[i]).filter((n) => n !== null);
        return { gameweek, total, gap: Math.max(...others) - total, place: 1 + others.filter((n) => n > total).length };
      }),
    );
  });
  return { gameweeks, lines };
}

// ─── Two teams ──────────────────────────────────────────────────────────────

export interface Duel {
  /** Every gameweek both teams have, oldest first. */
  weeks: { gameweek: number; yours: number; theirs: number; /** Your league total minus theirs after it. */ lead: number }[];
  /** Settled gameweeks each side won, after transfer costs, and level ones. */
  won: number;
  lost: number;
  level: number;
  /** How the lead changed over the last few settled gameweeks; null without enough of them. */
  recent: { weeks: number; change: number } | null;
}

export const RECENT_WEEKS = 4;

/** `settled` is the newest gameweek whose points are final: later ones are listed but not counted. */
export function duel(you: TeamHistory, them: TeamHistory, race: Race, settled: number): Duel {
  const mine = race.lines.get(you.entry) ?? [];
  const theirs = race.lines.get(them.entry) ?? [];
  const weeks = race.gameweeks.flatMap((gameweek, i) => {
    const a = you.weeks.find((w) => w.gameweek === gameweek);
    const b = them.weeks.find((w) => w.gameweek === gameweek);
    const [p, q] = [mine[i], theirs[i]];
    return a && b && p && q ? [{ gameweek, yours: a.net, theirs: b.net, lead: p.total - q.total }] : [];
  });
  const final = weeks.filter((w) => w.gameweek <= settled);
  const span = final.slice(-RECENT_WEEKS);
  return {
    weeks,
    won: final.filter((w) => w.yours > w.theirs).length,
    lost: final.filter((w) => w.yours < w.theirs).length,
    level: final.filter((w) => w.yours === w.theirs).length,
    recent: span.length === RECENT_WEEKS ? { weeks: RECENT_WEEKS, change: span.reduce((sum, w) => sum + w.yours - w.theirs, 0) } : null,
  };
}

// ─── Gained and lost ────────────────────────────────────────────────────────

export interface SeasonSummary {
  entry: number;
  /** Settled gameweeks counted. */
  played: number;
  bench: number;
  hits: number;
  transfers: number;
  /** After transfer costs; the earliest when two are level. Null before a settled gameweek. */
  best: { gameweek: number; points: number } | null;
  worst: { gameweek: number; points: number } | null;
  /** Gameweeks with the most points of these teams, shared ones included. */
  topped: number;
}

/** Each team's season in figures, over the league's settled gameweeks. */
export function seasonSummaries(teams: readonly TeamHistory[], from: number, settled: number): SeasonSummary[] {
  const counted = teams.map((t) => t.weeks.filter((w) => w.gameweek >= from && w.gameweek <= settled));
  const top = new Map<number, number>();
  for (const w of counted.flat()) top.set(w.gameweek, Math.max(top.get(w.gameweek) ?? -Infinity, w.net));
  const sum = (weeks: TeamWeek[], of: (w: TeamWeek) => number) => weeks.reduce((n, w) => n + of(w), 0);
  const pick = (weeks: TeamWeek[], better: (a: number, b: number) => boolean) => {
    const best = weeks.reduce<TeamWeek | null>((b, w) => (b === null || better(w.net, b.net) ? w : b), null);
    return best && { gameweek: best.gameweek, points: best.net };
  };
  return teams.map((team, i) => {
    const weeks = counted[i];
    return {
      entry: team.entry,
      played: weeks.length,
      bench: sum(weeks, (w) => w.bench),
      hits: sum(weeks, (w) => w.cost),
      transfers: sum(weeks, (w) => w.transfers),
      best: pick(weeks, (a, b) => a > b),
      worst: pick(weeks, (a, b) => a < b),
      // Being top of a league of one says nothing.
      topped: teams.length > 1 ? weeks.filter((w) => w.net === top.get(w.gameweek)).length : 0,
    };
  });
}

/** The mean of the other teams' figures, or null when there are none with a settled gameweek. */
export function othersAverage(rows: readonly SeasonSummary[], entry: number, of: (row: SeasonSummary) => number): number | null {
  const others = rows.filter((r) => r.entry !== entry && r.played > 0);
  return others.length === 0 ? null : others.reduce((n, r) => n + of(r), 0) / others.length;
}
