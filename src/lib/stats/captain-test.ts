// What the captain page's test found (docs/captain-picker.md, "The result"):
// points a gameweek of captaining the squad's highest expected points, minus
// another choice of captain, with 95% intervals. Copied from evals/captain/
// (a unit test holds them together); never edit them by hand.

import type { Interval } from "./projections/metrics";

const interval = (value: number, low: number, high: number): Interval => ({ value, low, high });

export const CAPTAIN_TEST = {
  /** The tracked managers' real squads. */
  real: {
    season: "2026/27",
    from: 5,
    to: 16,
    managers: 28,
    squads: 336,
    gameweeks: 12,
    owned: interval(-0.97, -2.33, 0.24),
    attacker: interval(-0.96, -2.33, 0.25),
    crowd: interval(-0.96, -2.33, 0.25),
    manager: interval(-1.08, -2.58, 0.27),
    /** How often it named someone other than the most-owned player. */
    differ: 0.21,
  },
  /** Squads drawn at random by ownership, with the published minutes model, which was fitted on these seasons. */
  drawn: {
    seasons: "2023/24 to 2025/26",
    squads: 20_400,
    gameweeks: 102,
    owned: interval(0.56, 0.2, 0.89),
    attacker: interval(0.46, 0.1, 0.81),
  },
  /**
   * Whether the page may name a pick: only when every interval above, and those of the run with the
   * linear minutes model, are wholly above zero. The rule was written before the test was run.
   */
  mayRecommend: false,
} as const;
