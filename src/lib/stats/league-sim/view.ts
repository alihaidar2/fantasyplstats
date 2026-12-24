// What the league outlook panel shows: plain data in, the simulator's input
// and the figures' wording out. Pure, so the panel, the Mini-league hub and
// the tests share it.
//
// Wording rules: a "chance", rounded, with "about"; never 0% or 100% while a
// result is still possible; nothing about odds, bets or tips.

import { CHIP_RULES_SEASON, CHIP_SETS } from "../../creators/chips";
import { MAX_TEAMS, type RivalsAnswer, type RivalTeam } from "../rivals";
import { DEFAULT_RUNS, type SimChip, type SimInput, type SimResult } from "./engine";
import { SIM_CHIPS, type SimChipName } from "./params";

export interface OutlookTeam {
  id: number;
  name: string;
  /** Points so far in this league, after transfer costs. */
  total: number;
  /** Gameweeks those points were scored over. */
  played: number;
  /** The 15 players owned at the last deadline; null when unknown. */
  squad: readonly number[] | null;
  /** Null when the team's chips aren't known. */
  chipsPlayed: readonly SimChipName[] | null;
  chipsLeft: readonly SimChip[] | null;
}

export interface OutlookInput {
  /** The visitor's team: one of `teams`. */
  you: number;
  teams: readonly OutlookTeam[];
  /** The last gameweek counted in the points. */
  gameweek: number;
  /** The season's last gameweek. */
  lastGameweek: number;
  /** Teams in the whole league, when known: more than `teams` means some weren't compared. */
  leagueSize: number | null;
}

/**
 * - `ready`: there is something to simulate.
 * - `finished`: no gameweeks are left, so the table is final.
 * - `alone`: nobody to finish above.
 */
export type OutlookState = "ready" | "finished" | "alone";

export function outlookState(input: OutlookInput): OutlookState {
  if (input.teams.length < 2 || !input.teams.some((t) => t.id === input.you)) return "alone";
  return input.gameweek >= input.lastGameweek ? "finished" : "ready";
}

/** Whether the league has teams that weren't compared: then nobody's chance of winning it can be given. */
export const isPartial = (input: Pick<OutlookInput, "teams" | "leagueSize">) => input.leagueSize !== null && input.leagueSize > input.teams.length;

/** The same league and points always give the same seed, so the figures don't flicker between visits. */
export function outlookSeed(input: OutlookInput): number {
  let hash = 2166136261 ^ input.gameweek;
  for (const team of input.teams) {
    hash = Math.imul(hash ^ team.id, 16777619);
    hash = Math.imul(hash ^ team.total, 16777619);
  }
  return hash >>> 0;
}

export function simInput(input: OutlookInput, runs: number = DEFAULT_RUNS): SimInput {
  // Chips count only when every team's are known: half-known chips would favour whoever's were missing.
  const chipsKnown = input.teams.every((t) => t.chipsPlayed !== null && t.chipsLeft !== null);
  return {
    teams: input.teams.map((t) => ({
      id: t.id,
      total: t.total,
      played: t.played,
      squad: t.squad,
      chipsPlayed: chipsKnown ? t.chipsPlayed : null,
      chipsLeft: chipsKnown ? t.chipsLeft : null,
    })),
    gameweek: input.gameweek,
    lastGameweek: input.lastGameweek,
    runs,
    seed: outlookSeed(input),
  };
}

export interface OutlookRival {
  id: number;
  name: string;
  /** The visitor's points minus theirs, now. */
  lead: number;
  /** Chance the visitor finishes above them, 0 to 1. */
  above: number;
  /** Their chance of winning the league; null when the league has teams that weren't compared. */
  win: number | null;
}

export interface Outlook {
  remaining: number;
  /** The visitor's chance of winning the league; null when the league has teams that weren't compared. */
  win: number | null;
  /** The visitor's likely final points, rounded to tens. */
  low: number;
  high: number;
  /** Their place now among the teams compared, and the place they finish in most often. */
  place: number;
  likelyPlace: number;
  /** Highest in the table first. */
  rivals: OutlookRival[];
  partial: boolean;
  chipsCounted: boolean;
}

const RANGE_STEP = 10;

export function buildOutlook(input: OutlookInput, result: SimResult): Outlook | null {
  const mine = input.teams.findIndex((t) => t.id === input.you);
  if (mine < 0 || result.teams.length !== input.teams.length) return null;
  const you = input.teams[mine];
  const sim = result.teams[mine];
  const partial = isPartial(input);
  return {
    remaining: result.remaining,
    win: partial ? null : sim.win,
    low: Math.floor(sim.low / RANGE_STEP) * RANGE_STEP,
    high: Math.ceil(sim.high / RANGE_STEP) * RANGE_STEP,
    place: 1 + input.teams.filter((t) => t.total > you.total).length,
    likelyPlace: 1 + sim.places.indexOf(Math.max(...sim.places)),
    rivals: input.teams
      .map((t, i) => ({ id: t.id, name: t.name, lead: you.total - t.total, above: sim.above[i], win: partial ? null : result.teams[i].win }))
      .filter((_, i) => i !== mine)
      .sort((a, b) => a.lead - b.lead || a.id - b.id),
    partial,
    chipsCounted: input.teams.every((t) => t.chipsPlayed !== null && t.chipsLeft !== null),
  };
}

/** A chance as a whole percentage: to the nearest 5 in the middle, the nearest 1 near the ends, and never 0 or 100. */
export function chancePercent(chance: number): number {
  const percent = 100 * chance;
  if (percent < 1) return 1;
  if (percent > 99) return 99;
  return percent < 10 || percent > 90 ? Math.round(percent) : Math.round(percent / 5) * 5;
}

/** "about 35%", "under 1%", "over 99%". */
export function chanceText(chance: number): string {
  if (chance < 0.01) return "under 1%";
  if (chance > 0.99) return "over 99%";
  return `about ${chancePercent(chance)}%`;
}

/** A team's season, as GET /api/league-history gives it (TeamHistoryFile of the Mini-league hub): only chips are read. */
export interface OutlookHistory {
  entry: number;
  chips: readonly (readonly [name: string, gameweek: number])[];
}

export interface FromRivalsOptions {
  /** The newest gameweek whose points are final, as the build knew it. */
  settled: number;
  lastGameweek: number;
  season: string;
  /** The league's first scoring gameweek (1 unless it started late). */
  from?: number;
  /** Every team's chips, when the page has them. */
  histories?: readonly OutlookHistory[] | null;
}

const isSimChip = (name: string): name is SimChipName => (SIM_CHIPS as readonly string[]).includes(name);

/** Chips played in the league's scoring gameweeks, and those still to play, under the season's rules; null in a season whose rules aren't known. */
export function chipsOf(history: OutlookHistory, gameweek: number, from: number, season: string): Pick<OutlookTeam, "chipsPlayed" | "chipsLeft"> {
  if (season !== CHIP_RULES_SEASON) return { chipsPlayed: null, chipsLeft: null };
  const played = history.chips.filter(([name, event]) => isSimChip(name) && event <= gameweek);
  return {
    chipsPlayed: played.filter(([, event]) => event >= from).map(([name]) => name as SimChipName),
    chipsLeft: CHIP_SETS.filter((set) => set.to > gameweek).flatMap((set) =>
      SIM_CHIPS.filter((chip) => !played.some(([name, event]) => name === chip && event >= set.from && event <= set.to)).map((name) => ({ name, by: set.to })),
    ),
  };
}

/**
 * The panel's input from the rival analysis answer. FPL's table is counted to
 * `answer.gameweek`; while that gameweek is being played it is simulated as a
 * whole one still to come, which overstates what is left by part of a
 * gameweek. A team on a Free Hit has a one-week squad, so its squad is left
 * out.
 */
export function outlookFromRivals(answer: RivalsAnswer, options: FromRivalsOptions): OutlookInput {
  const from = options.from ?? 1;
  const gameweek = Math.min(answer.gameweek, Math.max(options.settled, answer.gameweek - 1));
  const histories = new Map((options.histories ?? []).map((h) => [h.entry, h]));
  const team = (t: RivalTeam): OutlookTeam => {
    const history = histories.get(t.entry);
    return {
      id: t.entry,
      name: t.team,
      total: t.total,
      played: Math.max(1, answer.gameweek - from + 1),
      squad: t.chip === "freehit" || t.picks.length === 0 ? null : t.picks.map(([id]) => id),
      ...(history ? chipsOf(history, answer.gameweek, from, options.season) : { chipsPlayed: null, chipsLeft: null }),
    };
  };
  // Teams FPL has in the league as far as the answer says: the ones compared and any that couldn't be read.
  const compared = 1 + answer.rivals.length + answer.missing;
  return {
    you: answer.you.entry,
    teams: [answer.you, ...answer.rivals].map(team),
    gameweek,
    lastGameweek: options.lastGameweek,
    leagueSize: answer.league.size === null ? (compared >= MAX_TEAMS || answer.missing > 0 ? compared + 1 : null) : Math.max(answer.league.size, compared),
  };
}
