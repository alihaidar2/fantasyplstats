// The test of the Differentials page: whether low-owned players with high
// expected points scored as well as popular players of the same price.
// Copied from evals/differentials/results.json (test/differentials.test.ts
// checks that they agree); the method is in docs/differentials.md. Change a
// figure only with a new run.

/** A figure with its 95% interval, from resampling whole gameweeks. */
export type Range = readonly [value: number, low: number, high: number];

export const DIFFERENTIALS_TEST = {
  /** 2023/24 to 2025/26 in full, and 2026/27 up to this gameweek. */
  gameweeks: 130,
  throughGameweek: 16,
  /** The highest expected points taken each gameweek, and the ownership over which a player counts as popular. */
  picks: 10,
  popularOver: 15,
  priceGap: 0.5,
  /** Players owned by 10% or fewer against popular ones: [low-owned, popular, difference]. */
  rows: {
    points: [[4.3822, 4.0955, 4.689], [4.4375, 4.071, 4.8437], [-0.0553, -0.5541, 0.3982]],
    returns: [[0.3802, 0.35, 0.4113], [0.4025, 0.3662, 0.4407], [-0.0223, -0.0662, 0.0236]],
    hauls: [[0.1168, 0.0928, 0.1426], [0.1238, 0.0964, 0.1519], [-0.007, -0.0433, 0.0275]],
    blanks: [[0.4611, 0.4241, 0.4985], [0.5045, 0.4661, 0.5428], [-0.0434, -0.0903, 0.0033]],
    spread: [[3.9296, 3.6249, 4.258], [4.3691, 3.8704, 4.9816], [-0.4395, -1.1321, 0.1675]],
  },
  /** The difference in points a gameweek at the other two limits. */
  at5: [0.0199, -0.435, 0.4638],
  at15: [0.3264, -0.0986, 0.7622],
  /** Against the popular player with the most expected points, and against popular players who had started their last three matches. */
  againstBestPopular: [-0.3832, -0.9005, 0.1137],
  againstRegulars: [-0.2479, -0.7917, 0.2626],
  /** What the model had expected the difference to be. */
  expectedDifference: [0.5056, 0.3959, 0.6257],
  /** Points minus expected points, for each side and the difference (added after the first run). */
  beyondExpected: [[-0.1994, -0.4579, 0.0583], [0.3615, 0.0058, 0.7266], [-0.5609, -1.0372, -0.117]],
  /** The ten highest by expected points against the ten highest by form, all owned by 10% or fewer. */
  byExpectedPoints: [4.5131, 4.2384, 4.8054],
  byForm: [3.7446, 3.5115, 3.9869],
  expectedPointsMinusForm: [0.7685, 0.5269, 1.0131],
} as const satisfies Record<string, number | Range | readonly [Range, Range, Range] | Record<string, readonly [Range, Range, Range]>>;
