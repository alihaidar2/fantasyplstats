// The chip planner (/tools/chips/) without the page: what each chip is worth
// to a squad in the gameweeks the site has expected points for, which chips
// can still be played when, and what FPL's fixture list says about the
// gameweeks after that. Pure, and light enough to load with the page: the two
// values that need a search (Free Hit and Wildcard) are chip-search.ts, which
// only the page's Web Worker loads.
//
// What can be known, and what this file does with it:
//
// - Expected points exist for the next three gameweeks only
//   (docs/projections.md). A value in expected points is given for those and
//   for no other gameweek.
// - FPL's fixture list shows a double or a blank only once the match has been
//   moved. Later gameweeks are compared on what the list says today, and every
//   gameweek without a double or blank is marked "none announced", never "none".
// - The chip rules (two sets, each with its own last gameweek) are this
//   season's, checked by hand: CHIP_RULES_SEASON in creators/chips.ts. For any
//   other season nothing that depends on them is worked out.
//
// See docs/chip-planner.md.

import { CHIP_NAMES, CHIP_RULES_SEASON, CHIP_SETS, type ChipName } from "../creators/chips";
import { LOW_START_CHANCE, POSITION_RULES, XI_SIZE, type FixtureTuple, type PositionId, type ToolPlayer } from "./tools";
import { BENCH_WEIGHT, type SolveInput, type SolverPlayer } from "./transfer-plan";

export { CHIP_NAMES, CHIP_RULES_SEASON, CHIP_SETS, type ChipName };

/** The chips in the order the page lists them: the two that change how points count, then the two that change the squad. */
export const CHIP_ORDER: readonly ChipName[] = ["bboost", "3xc", "freehit", "wildcard"];

export const CHIP_LABELS: Readonly<Record<ChipName, string>> = {
  bboost: "Bench Boost",
  "3xc": "Triple Captain",
  freehit: "Free Hit",
  wildcard: "Wildcard",
};

// ─── The line-up ────────────────────────────────────────────────────────────

const hundredths = (points: number) => Math.round(points * 100);

export interface Lineup {
  starters: number[];
  /** The reserve goalkeeper, then the rest by expected points. */
  bench: number[];
  captain: number;
}

/**
 * The XI with the most expected points a legal formation holds, for one gameweek. The same rule and the
 * same ties as the transfer solver's `bestLineup` (a test holds them together), written again here so the
 * page doesn't load the search to add up a bench.
 */
export function lineupOf(squad: readonly SolverPlayer[], week: number): Lineup {
  const order = (a: SolverPlayer, b: SolverPlayer) => hundredths(b.points[week]) - hundredths(a.points[week]) || a.id - b.id;
  const lines = POSITION_RULES.map((r) => squad.filter((p) => p.position === r.id).sort(order));
  // Every line's least first, then the best of the rest while its line has room: exact, because lines only have limits.
  const starters = POSITION_RULES.flatMap((r, i) => lines[i].slice(0, r.minXI));
  const rest = POSITION_RULES.flatMap((r, i) => lines[i].slice(r.minXI, r.maxXI)).sort(order);
  starters.push(...rest.slice(0, XI_SIZE - starters.length));
  const starting = new Set(starters.map((p) => p.id));
  const bench = squad.filter((p) => !starting.has(p.id)).sort((a, b) => Number(b.position === 1) - Number(a.position === 1) || order(a, b));
  return {
    starters: starters.sort((a, b) => a.position - b.position || order(a, b)).map((p) => p.id),
    bench: bench.map((p) => p.id),
    captain: [...starters].sort(order)[0].id,
  };
}

// ─── The two chips that only change the sum ─────────────────────────────────

export interface QuickValue {
  /** Index into the input's gameweeks. */
  week: number;
  lineup: Lineup;
  /** The XI's expected points with the captain's counted twice: the gameweek without a chip. */
  lineupPoints: number;
  /** Bench Boost: the four substitutes' expected points, which the chip adds in full. */
  bench: number;
  /** What automatic substitutions are expected to bring in from the bench without the chip (BENCH_WEIGHT). */
  benchAnyway: number;
  /** Triple Captain: the best starter's expected points, which the chip counts once more. */
  captain: number;
  /** The next best starter's, to show how much rests on one player. */
  runnerUp: { id: number; points: number } | null;
}

/**
 * Bench Boost and Triple Captain for the squad as it stands, in each gameweek of the input: sums of
 * published figures and nothing more. The line-up is the one with the most expected points that week.
 */
export function quickValues(input: Pick<SolveInput, "players" | "squad" | "weights">): QuickValue[] {
  const byId = new Map(input.players.map((p) => [p.id, p]));
  const squad = input.squad.flatMap((id) => byId.get(id) ?? []);
  return input.weights.map((_, week): QuickValue => {
    const lineup = lineupOf(squad, week);
    const points = (id: number) => hundredths(byId.get(id)!.points[week]);
    const sum = (ids: readonly number[], weight: (id: number) => number = () => 1) => ids.reduce((total, id) => total + points(id) * weight(id), 0);
    const ranked = [...lineup.starters].sort((a, b) => points(b) - points(a) || a - b);
    return {
      week,
      lineup,
      lineupPoints: (sum(lineup.starters) + points(lineup.captain)) / 100,
      bench: sum(lineup.bench) / 100,
      benchAnyway: Math.round(sum(lineup.bench, (id) => BENCH_WEIGHT[byId.get(id)!.position as PositionId])) / 100,
      captain: points(lineup.captain) / 100,
      runnerUp: ranked.length > 1 ? { id: ranked[1], points: points(ranked[1]) / 100 } : null,
    };
  });
}

// ─── Which chips are left ───────────────────────────────────────────────────

/** The chips a visitor has played, by set (CHIP_SETS' order). Kept per season: a new season brings new chips. */
export interface ChipsPlayed {
  season: string;
  sets: ChipName[][];
}

export const noChipsPlayed = (season: string): ChipsPlayed => ({ season, sets: CHIP_SETS.map(() => []) });

const isChip = (name: unknown): name is ChipName => (CHIP_NAMES as readonly unknown[]).includes(name);

/** Whether the chip rules in creators/chips.ts are this season's. When they aren't, nothing that rests on them is shown. */
export const rulesKnown = (season: string): boolean => season === CHIP_RULES_SEASON;

/** The index of the set a gameweek's chips come from; -1 for a gameweek outside every set. */
export const chipSetOf = (gameweek: number): number => CHIP_SETS.findIndex((s) => gameweek >= s.from && gameweek <= s.to);

/**
 * The chips played, from a list of `[chip, gameweek]` as FPL's history gives them. A chip FPL adds one
 * day, or a gameweek outside the sets, is ignored rather than guessed at.
 */
export function playedFromHistory(season: string, chips: readonly (readonly [name: string, gameweek: number])[]): ChipsPlayed {
  const played = noChipsPlayed(season);
  for (const [name, gameweek] of chips) {
    const set = chipSetOf(gameweek);
    if (set >= 0 && isChip(name) && !played.sets[set].includes(name)) played.sets[set].push(name);
  }
  return played;
}

/** Marks a chip of a set played or not. */
export function setPlayed(played: ChipsPlayed, set: number, chip: ChipName, on: boolean): ChipsPlayed {
  return { season: played.season, sets: played.sets.map((list, i) => (i !== set ? list : on ? [...list.filter((c) => c !== chip), chip] : list.filter((c) => c !== chip))) };
}

/** What is saved in the browser, read back with nothing trusted: unknown chips and sets are dropped; null for another season's or anything else. */
export function readChipsPlayed(saved: unknown, season: string): ChipsPlayed | null {
  if (typeof saved !== "object" || saved === null) return null;
  const { season: from, sets } = saved as { season?: unknown; sets?: unknown };
  if (from !== season || !Array.isArray(sets)) return null;
  return {
    season,
    sets: CHIP_SETS.map((_, i) => {
      const list: unknown = sets[i];
      return Array.isArray(list) ? CHIP_NAMES.filter((c) => list.includes(c)) : [];
    }),
  };
}

/** Whether the chip can be played in the gameweek: the gameweek is in a set, and that set's chip hasn't been played. */
export function chipOpen(chip: ChipName, gameweek: number, played: ChipsPlayed): boolean {
  const set = chipSetOf(gameweek);
  return set >= 0 && !played.sets[set]?.includes(chip);
}

export interface ChipStatus {
  chip: ChipName;
  /** The set the next gameweek's chips come from. */
  set: number;
  played: boolean;
  /** The last gameweek it can be played in, and how many deadlines are left to play it at, the next one included. */
  lastGameweek: number;
  deadlinesLeft: number;
}

/** Each chip of the set in use at the next deadline, in CHIP_ORDER. Empty when the gameweek is in no set (the season is over). */
export function chipStatus(nextGameweek: number, played: ChipsPlayed): ChipStatus[] {
  const set = chipSetOf(nextGameweek);
  if (set < 0) return [];
  const { to } = CHIP_SETS[set];
  return CHIP_ORDER.map((chip) => ({ chip, set, played: played.sets[set]?.includes(chip) ?? false, lastGameweek: to, deadlinesLeft: to - nextGameweek + 1 }));
}

// ─── The gameweeks ahead ────────────────────────────────────────────────────

/**
 * What the page hands the browser about the rest of the season, from FPL's fixture list as it stood at
 * the build: every gameweek that hasn't started, and each club's matches in them.
 */
export interface ChipCalendar {
  season: string;
  /** `[gameweek, deadline]`, oldest first; the deadline is FPL's ISO time, "" when FPL hasn't set one. */
  gameweeks: [gameweek: number, deadline: string][];
  /** Club id (as a string key) to one entry per gameweek in `gameweeks`: none in a blank, two in a double. */
  fixtures: Record<string, FixtureTuple[][]>;
  /** Matches FPL has taken out of their gameweek and not yet put in another: `[home club, away club]`. */
  unscheduled: [home: number, away: number][];
}

export interface OutlookWeek {
  gameweek: number;
  deadline: string;
  /** The set its chips come from; -1 when the rules aren't this season's. */
  set: number;
  /** Squad players (ids) whose club plays more than once, and whose club doesn't play. */
  doubles: number[];
  blanks: number[];
  /** Matches the squad's 15 players have between them (15 in an ordinary gameweek). */
  matches: number;
  /** Mean FPL difficulty over those matches; null when the squad has none. */
  difficulty: number | null;
  /** Clubs in the whole league with a double, and with a blank. */
  clubDoubles: number;
  clubBlanks: number;
  /** Whether FPL's list has anything but one match a club here: a double or blank someone has announced. */
  announced: boolean;
  /** The chips that can be played in it; empty when the rules aren't this season's. */
  open: ChipName[];
}

export interface ChipOutlook {
  weeks: OutlookWeek[];
  /** Unscheduled matches of clubs the squad has players from: `[home club, away club, squad players affected]`. */
  unscheduled: [home: number, away: number, players: number][];
  /** Every unscheduled match in the league. */
  unscheduledTotal: number;
}

/**
 * Every gameweek still to come for this squad, from FPL's fixture list alone: who doubles, who blanks,
 * how hard the matches are rated and which chips could be played. Nothing here is a forecast. A
 * gameweek with no double today may get one, which is what `announced: false` stands for.
 */
export function chipOutlook(squad: readonly Pick<SolverPlayer, "id" | "teamId">[], calendar: ChipCalendar, played: ChipsPlayed): ChipOutlook {
  const known = rulesKnown(calendar.season);
  const clubs = Object.values(calendar.fixtures);
  const weeks = calendar.gameweeks.map(([gameweek, deadline], w): OutlookWeek => {
    const of = (p: Pick<SolverPlayer, "teamId">) => calendar.fixtures[String(p.teamId)]?.[w] ?? [];
    const fixtures = squad.flatMap(of);
    const clubDoubles = clubs.filter((weeks) => (weeks[w]?.length ?? 0) > 1).length;
    const clubBlanks = clubs.filter((weeks) => (weeks[w]?.length ?? 0) === 0).length;
    return {
      gameweek,
      deadline,
      set: known ? chipSetOf(gameweek) : -1,
      doubles: squad.filter((p) => of(p).length > 1).map((p) => p.id),
      blanks: squad.filter((p) => of(p).length === 0).map((p) => p.id),
      matches: fixtures.length,
      difficulty: fixtures.length ? Math.round((fixtures.reduce((sum, f) => sum + f[2], 0) / fixtures.length) * 100) / 100 : null,
      clubDoubles,
      clubBlanks,
      announced: clubDoubles > 0 || clubBlanks > 0,
      open: known ? CHIP_ORDER.filter((chip) => chipOpen(chip, gameweek, played)) : [],
    };
  });
  const count = (club: number) => squad.filter((p) => p.teamId === club).length;
  const mine = calendar.unscheduled.map(([home, away]): [number, number, number] => [home, away, count(home) + count(away)]).filter(([, , n]) => n > 0);
  return { weeks, unscheduled: mine, unscheduledTotal: calendar.unscheduled.length };
}

// ─── What is known for the two chips without a figure ───────────────────────
//
// Free Hit and Wildcard get no value in points: the one the site can work out
// (chip-search.ts) didn't hold up when tested (docs/chip-planner.md). Their
// cards show what is known instead: who in the squad may not play, and how
// the fixtures ahead are rated.

export interface SquadConcerns {
  /** Players FPL has news on (injured, suspended, a doubt), in the squad's order. */
  flagged: number[];
  /** Players with no flag whose chance of starting the next gameweek the site puts under LOW_START_CHANCE. A blank (no chance at all) isn't one: the fixtures say that. */
  unlikely: number[];
}

/** Who in the squad may not play the next gameweek, from FPL's flags and the site's start chances as they stand. Both are about the next gameweek only. */
export function squadConcerns(squad: readonly Pick<ToolPlayer, "id" | "availability" | "startChance">[]): SquadConcerns {
  return {
    flagged: squad.filter((p) => p.availability !== null).map((p) => p.id),
    unlikely: squad.filter((p) => p.availability === null && p.startChance !== null && p.startChance !== undefined && p.startChance < LOW_START_CHANCE).map((p) => p.id),
  };
}

/** The mean difficulty of every match the squad has in the first `count` gameweeks of the outlook, so a double counts twice; null with no match. */
export function runDifficulty(weeks: readonly Pick<OutlookWeek, "matches" | "difficulty">[], count: number): number | null {
  const run = weeks.slice(0, count).filter((w) => w.difficulty !== null);
  const matches = run.reduce((sum, w) => sum + w.matches, 0);
  return matches ? Math.round((run.reduce((sum, w) => sum + w.difficulty! * w.matches, 0) / matches) * 100) / 100 : null;
}
