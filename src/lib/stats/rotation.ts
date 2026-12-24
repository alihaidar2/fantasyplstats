// The rotation planner's sums (/fixtures/rotation/): which clubs' fixtures fit
// together, so that the owner of a player from each can start whichever has
// the easier match. Pure functions, run at build time and in the browser, so
// this file imports types only. rotation-data.ts builds its input.
//
// How a week is judged, by one of two measures:
// - "cs", the clean sheet chance the site's team strength figures give the
//   club in each match (docs/projections.md). A week is worth the chances of
//   its matches added up: the clean sheets to expect from it.
// - "fdr", FPL's difficulty rating. A week is worth 6 minus the difficulty,
//   added up over its matches.
// Either way a double counts as two chances and a blank is worth nothing.

import type { MatrixFixture } from "../fpl/transforms";

export type RotationMeasure = "cs" | "fdr";

export interface RotationFixture extends MatrixFixture {
  /** The club's chance of a clean sheet, a whole percent; null when the site has no team strength figures. */
  cleanSheet: number | null;
}

export type RotationWeek = readonly RotationFixture[];

/** A clean sheet chance (percent) from which a match counts as good: a little above the average match. */
export const GOOD_CLEAN_SHEET = 25;
/** Below this a match counts as hard. */
export const HARD_CLEAN_SHEET = 20;
export const GOOD_DIFFICULTY = 2;
export const HARD_DIFFICULTY = 4;

/** What a week is worth to a club: more is better, 0 for a blank. */
export function weekWorth(week: RotationWeek, by: RotationMeasure): number {
  return week.reduce((sum, f) => sum + (by === "cs" ? (f.cleanSheet ?? 0) : 6 - f.difficulty), 0);
}

export const isGood = (f: RotationFixture, by: RotationMeasure) =>
  by === "cs" ? (f.cleanSheet ?? 0) >= GOOD_CLEAN_SHEET : f.difficulty <= GOOD_DIFFICULTY;

export const isHard = (f: RotationFixture, by: RotationMeasure) =>
  by === "cs" ? (f.cleanSheet ?? 0) < HARD_CLEAN_SHEET : f.difficulty >= HARD_DIFFICULTY;

const homeMatches = (week: RotationWeek) => week.filter((f) => f.home).length;
const total = (weeks: readonly RotationWeek[], by: RotationMeasure) => weeks.reduce((sum, w) => sum + weekWorth(w, by), 0);

/**
 * Which club to start each gameweek, as an index into `clubs`; null when none
 * of them has a match. The better week wins; level weeks go to the club with
 * more home matches in them, then to the one with the better fixtures over
 * the whole stretch, then to the first.
 */
export function pickStarts(clubs: readonly (readonly RotationWeek[])[], by: RotationMeasure): (number | null)[] {
  const overall = clubs.map((weeks) => total(weeks, by));
  return (clubs[0] ?? []).map((_, gw) => {
    let best: number | null = null;
    clubs.forEach((weeks, i) => {
      if (weeks[gw].length === 0) return;
      if (best === null) {
        best = i;
        return;
      }
      const rival = clubs[best][gw];
      const gap =
        weekWorth(weeks[gw], by) - weekWorth(rival, by) || homeMatches(weeks[gw]) - homeMatches(rival) || overall[i] - overall[best];
      if (gap > 0) best = i;
    });
    return best;
  });
}

/** A stretch of started weeks in figures. */
export interface RotationFigures {
  /** Clean sheets to expect, in hundredths (the chances added up); null without them. */
  cleanSheets: number | null;
  /** Average FPL difficulty by the site's rule: every match counts, a blank as 5. Null when no week has a match. */
  difficulty: number | null;
  matches: number;
  /** Matches that are good by the measure, and gameweeks with nothing but hard matches or no match. */
  good: number;
  hardWeeks: number;
  home: number;
  away: number;
}

/** What a blank counts as in an average difficulty: FPL's hardest rating, as across the site. */
const BLANK_DIFFICULTY = 5;

export function figuresOf(weeks: readonly RotationWeek[], by: RotationMeasure): RotationFigures {
  const played = weeks.flat();
  const ratings = weeks.flatMap((w) => (w.length ? w.map((f) => f.difficulty) : [BLANK_DIFFICULTY]));
  const home = played.filter((f) => f.home).length;
  return {
    cleanSheets: played.some((f) => f.cleanSheet === null) ? null : total(weeks, "cs"),
    difficulty: played.length ? ratings.reduce((a, b) => a + b, 0) / ratings.length : null,
    matches: played.length,
    good: played.filter((f) => isGood(f, by)).length,
    hardWeeks: weeks.filter((w) => w.every((f) => isHard(f, by))).length,
    home,
    away: played.length - home,
  };
}

export interface Rotation {
  /** Indexes into the clubs given, in their order. */
  clubs: number[];
  /** Position in `clubs` of the one to start each gameweek; null when all of them have a blank. */
  starts: (number | null)[];
  figures: RotationFigures;
  /** Each club on its own, started every week. */
  alone: RotationFigures[];
}

export function rotationOf(clubs: readonly number[], weeks: readonly (readonly RotationWeek[])[], by: RotationMeasure): Rotation {
  const own = clubs.map((c) => weeks[c]);
  const starts = pickStarts(own, by);
  return {
    clubs: [...clubs],
    starts,
    figures: figuresOf(starts.map((s, gw) => (s === null ? [] : own[s][gw])), by),
    alone: own.map((w) => figuresOf(w, by)),
  };
}

/** Best first. By clean sheets: the most to expect. By difficulty: the most easy matches, then the lowest average, then the most matches. */
function compare(a: RotationFigures, b: RotationFigures, by: RotationMeasure): number {
  if (by === "cs") return (b.cleanSheets ?? 0) - (a.cleanSheets ?? 0) || b.good - a.good || a.hardWeeks - b.hardWeeks;
  return b.good - a.good || (a.difficulty ?? 6) - (b.difficulty ?? 6) || b.matches - a.matches;
}

/** The figures of the best of a rotation's clubs on its own: what rotating is measured against. */
export const bestAlone = (r: Rotation, by: RotationMeasure): RotationFigures => [...r.alone].sort((a, b) => compare(a, b, by))[0];

/**
 * Every pair (or three) of the clubs in `among`, best first. With `fixed`,
 * only those with that club, whether or not it is in `among`.
 */
export function rankRotations(
  weeks: readonly (readonly RotationWeek[])[],
  { by, size = 2, among = weeks.map((_, i) => i), fixed = null }: { by: RotationMeasure; size?: 2 | 3; among?: readonly number[]; fixed?: number | null },
): Rotation[] {
  const pool = among.filter((c) => c !== fixed);
  const sets: number[][] = [];
  const grow = (set: number[], from: number) => {
    if (set.length === size) {
      sets.push([...set].sort((a, b) => a - b));
      return;
    }
    for (let i = from; i < pool.length; i++) grow([...set, pool[i]], i + 1);
  };
  grow(fixed === null ? [] : [fixed], 0);
  return sets
    .map((set) => rotationOf(set, weeks, by))
    .sort((a, b) => compare(a.figures, b.figures, by) || a.clubs.reduce((d, c, i) => d || c - b.clubs[i], 0));
}

// ─── Who counts as a regular ────────────────────────────────────────────────

/** A regular started (played an hour or more in) at least this many of his last RECENT_MATCHES club matches. */
export const REGULAR_STARTS = 3;
export const RECENT_MATCHES = 4;
const HOUR = 60;

/** `minutes` is his minutes in each club match so far, oldest first. */
export const isRegular = (minutes: readonly number[]) => minutes.slice(-RECENT_MATCHES).filter((m) => m >= HOUR).length >= REGULAR_STARTS;
