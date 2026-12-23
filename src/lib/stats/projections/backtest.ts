// The backtest's headline numbers, quoted on the scorecard page and in
// docs/projections.md. They are measurements of the model family over 130
// past gameweeks (2023/24 to 2025/26 in full and 2026/27 gameweeks 1 to 16),
// not promises: copy them from the backtest's results when it is run again,
// and never edit them by hand.
//
// One difference to keep in mind: the backtest's model saw every player's and
// club's matches back to 2022/23, while the site's sees this season only.
// `npm run projections:eval` measures the site's own version.

import type { Interval } from "./metrics";

const interval = (value: number, low: number, high: number): Interval => ({ value, low, high });

export const BACKTEST = {
  gameweeks: 130,
  seasons: "2023/24, 2024/25, 2025/26 and the first 16 gameweeks of 2026/27",
  /** Player-gameweeks scored: owned by 1% of managers or more, or a start in the club's last three matches. */
  playerGameweeks: 42_350,
  /** The rules model with the portable minutes model and crowd inputs: the one ported here. */
  model: {
    spearman: interval(0.528, 0.514, 0.541),
    mae: interval(1.87, 1.85, 1.9),
    rmse: interval(2.74, 2.7, 2.78),
    /** Share of the variation in points explained (R squared). */
    explained: interval(0.182, 0.169, 0.195),
    topFifteen: interval(4.6, 4.2, 4.9),
    xiPoints: interval(55.8, 53.0, 58.9),
  },
  /** Form: an average of recent points in which a match four matches older counts half as much. */
  form: {
    spearman: interval(0.412, 0.398, 0.425),
    mae: interval(2.0, 1.98, 2.03),
    rmse: interval(2.9, 2.86, 2.94),
    explained: interval(0.085, 0.068, 0.101),
    topFifteen: interval(3.7, 3.4, 4.1),
    xiPoints: interval(47.7, 45.2, 50.2),
  },
  /** The most-owned valid XI each gameweek. */
  templateXi: interval(48.6, 46.0, 51.2),
  /** The model's best XI minus the template's, points a gameweek. */
  xiVersusTemplate: interval(7.2, 4.6, 9.9),
  /** The model minus form. */
  spearmanVersusForm: interval(0.116, 0.104, 0.129),
  /** A model told the real minutes in advance: how much better lineups alone would make it. */
  knownMinutes: { spearman: 0.775, explained: 0.354 },
  /** The same rules model scored on seasons simulated from its own probabilities: about the most this data allows. */
  ceiling: { spearman: 0.52, explained: 0.21 },
  /** Start chance, Brier score (lower is better), over 97,391 player-matches. */
  starts: { model: 0.081, lastThree: 0.105, baseRate: 0.207 },
  /** Captaining the model's pick among the 20 most-owned players, against simply captaining the most-owned: no reliable difference. */
  captaincy: "no reliable difference from captaining the most-owned player",
} as const;
