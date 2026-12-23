// Fixture swings (/fixtures/swings/): which clubs' fixtures are about to turn
// easier or harder, and each club's easiest stretch. Pure functions of the
// snapshot; relative imports, no Next.js, React or `@/`.
//
// How it is worked out:
// - Two windows of WINDOW_LENGTH gameweeks from the next deadline: "now" and
//   "later". Each window's figure is the mean of FPL's difficulty (1-5) over
//   its matches, so both matches of a double count.
// - A blank counts as one match of BLANK_DIFFICULTY, the hardest rating: a
//   player with no match can't score, so leaving blanks out (as the fixture
//   matrix's average does) would make a run with a blank look easier than it is.
// - The swing is now minus later: positive means the fixtures get easier. From
//   MIN_SWING up a club is improving or worsening; below it, steady.
// - The averages are rounded to two decimals before they are compared, so the
//   figures on the page always add up.
// - Near the end of the season the windows shrink to share the gameweeks left
//   (the later one takes the odd one), down to MIN_WINDOW each. With fewer
//   gameweeks than that there are no swings.

import { buildFixtureMatrix, type MatrixFixture, type Snapshot } from "../fpl";
import { buildClubs, type Club } from "./teams";

/** Gameweeks in each window. */
export const WINDOW_LENGTH = 4;
/** The shortest window worth comparing: one match against one match is not a run. */
export const MIN_WINDOW = 2;
/** The smallest swing listed: two difficulty points over a four-match window. */
export const MIN_SWING = 0.5;
/** What a blank gameweek counts as: FPL's hardest rating. */
export const BLANK_DIFFICULTY = 5;
/** The shortest stretch that counts as a run. */
export const MIN_RUN = 3;

export type SwingDirection = "improving" | "worsening" | "steady";

export interface GameweekSpan {
  from: number;
  to: number;
}

export interface ClubSwing {
  club: Club;
  /** One entry per gameweek of the horizon: empty for a blank, two matches for a double. */
  weeks: MatrixFixture[][];
  /** Average difficulty of each window, to two decimals. */
  now: number;
  later: number;
  /** now - later: positive when the fixtures get easier. */
  swing: number;
  direction: SwingDirection;
  /** The gameweek the easier (or harder) fixtures start; null when steady. */
  turnsAt: number | null;
}

export interface ClubRun extends GameweekSpan {
  club: Club;
  weeks: MatrixFixture[][];
  /** Average difficulty over the run, to two decimals. */
  average: number;
}

export interface FixtureSwings {
  /** The gameweeks covered, from the next deadline; null once the season's last deadline has passed. */
  horizon: GameweekSpan | null;
  /** The two windows compared; null when too few gameweeks are left. */
  windows: { now: GameweekSpan; later: GameweekSpan } | null;
  /** Biggest swing first. */
  improving: ClubSwing[];
  worsening: ClubSwing[];
  steady: ClubSwing[];
  /** Each club's easiest stretch, by when it starts; empty with fewer than MIN_RUN gameweeks left. */
  runs: ClubRun[];
}

type Weeks = readonly (readonly MatrixFixture[])[];

const round2 = (n: number) => Math.round(n * 100) / 100;
const mean = (values: readonly number[]) => values.reduce((sum, v) => sum + v, 0) / values.length;
const matchCount = (weeks: Weeks) => weeks.reduce((n, w) => n + w.length, 0);

/** The difficulties a stretch of gameweeks counts: every match, and BLANK_DIFFICULTY for each blank. */
const difficulties = (weeks: Weeks): number[] =>
  weeks.flatMap((w) => (w.length ? w.map((f) => f.difficulty) : [BLANK_DIFFICULTY]));

/** Average difficulty of a stretch of gameweeks, to two decimals. */
export const stretchDifficulty = (weeks: Weeks): number => round2(mean(difficulties(weeks)));

/**
 * Where the fixtures turn, as an index into `weeks`: the split that best
 * separates a harder part from an easier one (`sign` 1), or the reverse (-1).
 * The gap between the two parts' averages is weighted by their sizes (the usual
 * least-squares split), so one odd match at either end doesn't win. Each part
 * has at least MIN_WINDOW gameweeks. Ties go to the split nearest the boundary
 * between the two windows, then the earlier one.
 */
function turningPoint(weeks: Weeks, boundary: number, sign: 1 | -1): number {
  let best = { index: boundary, score: -Infinity };
  const candidates = Array.from({ length: weeks.length - 2 * MIN_WINDOW + 1 }, (_, i) => i + MIN_WINDOW).sort(
    (a, b) => Math.abs(a - boundary) - Math.abs(b - boundary) || a - b,
  );
  for (const index of candidates) {
    const before = difficulties(weeks.slice(0, index));
    const after = difficulties(weeks.slice(index));
    const weight = Math.sqrt((before.length * after.length) / (before.length + after.length));
    const score = sign * (mean(before) - mean(after)) * weight;
    // The margin keeps floating-point noise from breaking a tie.
    if (score > best.score + 1e-9) best = { index, score };
  }
  return best.index;
}

/**
 * The easiest stretch of at least MIN_RUN consecutive gameweeks: the lowest
 * average, then the most matches (a longer run, or one with a double), then the
 * earliest. Null with too few gameweeks.
 */
export function bestRun(weeks: Weeks): { start: number; length: number; average: number } | null {
  let best: { start: number; length: number; average: number; matches: number } | null = null;
  for (let start = 0; start + MIN_RUN <= weeks.length; start++) {
    for (let length = MIN_RUN; start + length <= weeks.length; length++) {
      const stretch = weeks.slice(start, start + length);
      const average = stretchDifficulty(stretch);
      const matches = matchCount(stretch);
      if (!best || average < best.average || (average === best.average && matches > best.matches)) {
        best = { start, length, average, matches };
      }
    }
  }
  return best && { start: best.start, length: best.length, average: best.average };
}

/**
 * Every club's swing and best run over the next two windows of gameweeks.
 *
 * Equal swings are ordered by the later window: for improving clubs the easier
 * one first, for worsening clubs the harder one; then the club with more matches
 * in it (fewer, for worsening), then by name.
 */
export function buildFixtureSwings(snapshot: Pick<Snapshot, "bootstrap" | "fixtures">): FixtureSwings {
  const { bootstrap, fixtures } = snapshot;
  const next = bootstrap.events.find((e) => e.is_next)?.id;
  if (next === undefined) {
    return { horizon: null, windows: null, improving: [], worsening: [], steady: [], runs: [] };
  }

  const matrix = buildFixtureMatrix(bootstrap, fixtures);
  const length = Math.min(2 * WINDOW_LENGTH, matrix.gameweeks - next + 1);
  const horizon = { from: next, to: next + length - 1 };
  const boundary = Math.floor(length / 2);
  const windows =
    boundary >= MIN_WINDOW
      ? { now: { from: next, to: next + boundary - 1 }, later: { from: next + boundary, to: horizon.to } }
      : null;

  const weeksByTeam = new Map(matrix.rows.map((r) => [r.team, r.weeks.slice(next - 1, horizon.to)]));
  const clubs = buildClubs(bootstrap.teams).map((club) => ({ club, weeks: weeksByTeam.get(club.shortName)! }));

  const swings: ClubSwing[] = !windows
    ? []
    : clubs.map(({ club, weeks }) => {
        const now = stretchDifficulty(weeks.slice(0, boundary));
        const later = stretchDifficulty(weeks.slice(boundary));
        const swing = round2(now - later);
        const direction = swing >= MIN_SWING ? "improving" : swing <= -MIN_SWING ? "worsening" : "steady";
        const turnsAt = direction === "steady" ? null : next + turningPoint(weeks, boundary, swing > 0 ? 1 : -1);
        return { club, weeks, now, later, swing, direction, turnsAt };
      });

  const byName = (a: { club: Club }, b: { club: Club }) => a.club.name.localeCompare(b.club.name, "en-GB");
  const laterMatches = (s: ClubSwing) => matchCount(s.weeks.slice(boundary));
  // `sign` 1 puts the biggest improvement first, -1 the biggest worsening.
  const ordered = (direction: SwingDirection, sign: 1 | -1) =>
    swings
      .filter((s) => s.direction === direction)
      .sort(
        (a, b) =>
          sign * (b.swing - a.swing || a.later - b.later || laterMatches(b) - laterMatches(a)) || byName(a, b),
      );

  const runs = clubs
    .flatMap(({ club, weeks }): ClubRun[] => {
      const run = bestRun(weeks);
      return run
        ? [{ club, weeks, from: next + run.start, to: next + run.start + run.length - 1, average: run.average }]
        : [];
    })
    .sort((a, b) => a.from - b.from || a.average - b.average || b.to - a.to || byName(a, b));

  return {
    horizon,
    windows,
    improving: ordered("improving", 1),
    worsening: ordered("worsening", -1),
    steady: ordered("steady", 1),
    runs,
  };
}
