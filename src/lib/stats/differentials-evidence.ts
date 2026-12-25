// The test of the Differentials page: whether low-owned players with high
// expected points scored as well as popular players of the same price.
// Copied from evals/differentials/results.json (test/differentials.test.ts
// checks that they agree), model rules-2; the method is in docs/differentials.md. Change a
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
    points: [[4.5337, 4.2414, 4.8411], [4.3272, 3.9377, 4.7472], [0.2065, -0.3041, 0.682]],
    returns: [[0.3889, 0.3571, 0.4205], [0.3927, 0.3552, 0.4311], [-0.0038, -0.0504, 0.0451]],
    hauls: [[0.125, 0.101, 0.1512], [0.1193, 0.0911, 0.1486], [0.0057, -0.0307, 0.04]],
    blanks: [[0.4415, 0.4068, 0.4769], [0.5169, 0.4755, 0.5585], [-0.0754, -0.1239, -0.0272]],
    spread: [[3.9677, 3.6792, 4.2856], [4.3516, 3.8325, 4.9701], [-0.3838, -1.0547, 0.2183]],
  },
  /** The difference in points a gameweek at the other two limits. */
  at5: [0.0799, -0.3716, 0.5115],
  at15: [0.3672, -0.0712, 0.8272],
  /** The share who didn't play at all: [low-owned, popular, difference]. */
  didNotPlay: [[0.0397, 0.0274, 0.0531], [0.0777, 0.0596, 0.0975], [-0.038, -0.0605, -0.0162]],
  /** Against the popular player with the most expected points, and against popular players who had started their last three matches. */
  againstBestPopular: [-0.0774, -0.6306, 0.4267],
  againstRegulars: [-0.0596, -0.6252, 0.4736],
  /** What the model had expected the difference to be. */
  expectedDifference: [0.5957, 0.4994, 0.7004],
  /** Points minus expected points, for each side and the difference (added after the first run). */
  beyondExpected: [[-0.0005, -0.2586, 0.2619], [0.3887, 0.0302, 0.7621], [-0.3892, -0.8624, 0.0571]],
  /** The ten highest by expected points against the ten highest by form, all owned by 10% or fewer. */
  byExpectedPoints: [4.6146, 4.3385, 4.9123],
  byForm: [3.7446, 3.5115, 3.9869],
  expectedPointsMinusForm: [0.87, 0.6269, 1.1262],
} as const satisfies Record<string, number | Range | readonly [Range, Range, Range] | Record<string, readonly [Range, Range, Range]>>;
