// The chip planner's figures that come from recorded data, not from the page's
// own sums: how its values did when tested, and what each chip has usually
// been worth to good managers. Every number here was worked out offline and is
// written up, with how to work it out again, in docs/chip-planner.md. Change
// one only with a new run, and update that page.

import type { ChipName } from "../creators/chips";

/** A mean with its 95% interval from resampling gameweeks (one gameweek's teams rise and fall together). */
export interface Measured {
  value: number;
  low: number;
  high: number;
}

export interface ValueTest {
  /** Squad-weeks valued, over this many gameweeks. */
  n: number;
  gameweeks: number;
  /** The page's figure, on average, and what the same players then scored. */
  expected: Measured;
  happened: Measured;
  /** Half of the results were within this many points of the figure. */
  typicalMiss: number;
  /** Eight results in ten were between the figure plus `low` and the figure plus `high`. */
  low: number;
  high: number;
}

/**
 * The test of the page's values: `npx tsx scripts/eval-chip-planner.ts`, the tracked managers' real
 * squads before each deadline, valued from what was known then (docs/chip-planner.md).
 */
export const CHIP_VALUE_TEST: {
  season: string;
  from: number;
  to: number;
  managers: number;
  chips: Readonly<Record<ChipName, ValueTest>>;
} = {
  season: "2026/27",
  from: 5,
  to: 16,
  managers: 28,
  chips: {
    bboost: { n: 0, gameweeks: 0, expected: { value: 0, low: 0, high: 0 }, happened: { value: 0, low: 0, high: 0 }, typicalMiss: 0, low: 0, high: 0 },
    "3xc": { n: 0, gameweeks: 0, expected: { value: 0, low: 0, high: 0 }, happened: { value: 0, low: 0, high: 0 }, typicalMiss: 0, low: 0, high: 0 },
    freehit: { n: 0, gameweeks: 0, expected: { value: 0, low: 0, high: 0 }, happened: { value: 0, low: 0, high: 0 }, typicalMiss: 0, low: 0, high: 0 },
    wildcard: { n: 0, gameweeks: 0, expected: { value: 0, low: 0, high: 0 }, happened: { value: 0, low: 0, high: 0 }, typicalMiss: 0, low: 0, high: 0 },
  },
};

export interface ChipBenchmark {
  chip: ChipName;
  /** What was measured, in words for the page. */
  measure: string;
  /** Who it was measured on, and how many plays of the chip. */
  group: string;
  n: number;
  /** The plays' mean, with its interval by gameweek. */
  result: Measured;
  /** The same measure in the same teams' other gameweeks, where there is one. */
  usual: { label: string; value: number } | null;
  /** The gameweeks most of the plays were in: a benchmark from two or three gameweeks says most about those gameweeks. */
  mostly: string;
}

/**
 * What each chip was worth when played, in the first set of 2026/27 (Gameweeks 1 to 16), from FPL's
 * public histories of the first 2,500 teams registered that season, read on 23 December 2026. Those
 * managers registered within a minute or so of the game opening: keener than most, so not typical.
 * "Proven" are the 148 of them with three or more top-10,000 finishes (docs/top-managers.md), whose
 * teams were read for every gameweek, so their benches and captains can be added up.
 */
export const CHIP_BENCHMARKS: {
  season: string;
  from: number;
  to: number;
  read: string;
  rows: readonly ChipBenchmark[];
} = {
  season: "2026/27",
  from: 1,
  to: 16,
  read: "23 December 2026",
  rows: [
    {
      chip: "bboost",
      measure: "Points the four substitutes scored",
      group: "Proven managers",
      n: 143,
      result: { value: 14.8, low: 13.8, high: 18.9 },
      usual: { label: "their bench in other gameweeks", value: 10.5 },
      mostly: "102 of the 143 in Gameweek 1",
    },
    {
      chip: "3xc",
      measure: "Points the tripled player scored, counted once more",
      group: "Proven managers",
      n: 144,
      result: { value: 9.0, low: 6.3, high: 13.0 },
      usual: { label: "their captain in other gameweeks", value: 7.3 },
      mostly: "Gameweeks 3, 4, 7 and 16",
    },
    {
      chip: "freehit",
      measure: "The gameweek's points against managers who played no chip that week, less the manager's usual margin over them",
      group: "The first 2,500 registered",
      n: 1680,
      result: { value: 4.9, low: -3.8, high: 10.4 },
      usual: null,
      mostly: "Gameweeks 3, 14 and 15",
    },
    {
      chip: "wildcard",
      measure: "Three gameweeks from the Wildcard, against managers who played no chip, less the manager's usual margin over them",
      group: "The first 2,500 registered",
      n: 1614,
      result: { value: 1.1, low: -3.4, high: 5.5 },
      usual: null,
      mostly: "Gameweeks 3, 4 and 6",
    },
  ],
};
