// Every fixed number in the expected-points model, with where it came from.
//
// "The backtest" is the walk-forward study of 130 gameweeks (2023/24, 2024/25
// and 2025/26 in full, 2026/27 gameweeks 1 to 16) summarised in
// docs/projections.md. Nothing here was tuned on the site's own results: the
// half-lives and prior weights were fixed before the backtest was run, and the
// fitted numbers (the minutes coefficients, the priors and the two calibration
// ratios) are copied from its output.
//
// Framework-free, like the rest of src/lib/stats/.

/** FPL positions (`element_type`): 1 GK, 2 DEF, 3 MID, 4 FWD. */
export type Position = 1 | 2 | 3 | 4;

/**
 * Changes whenever a constant or a rule below does, so an archived projection
 * says which model made it. "rules-1": the linear minutes model (MINUTES_MODEL
 * below). "rules-2", from 24 December 2026: start chance and minutes from the
 * boosted trees in minutes-trees.ts; everything else unchanged.
 */
export const PROJECTION_MODEL = "rules-2";

/**
 * The season the constants below were last checked for: FPL's scoring rules
 * against its own rules page, and the fitted numbers as docs/projections.md
 * describes. In any other season the site shows no expected points and says
 * it is waiting. Change it every summer, once that is done (docs/new-season.md).
 */
export const PROJECTIONS_SEASON = "2026-27";

/**
 * The first gameweek the site projects. Before it, fewer than 30 matches have
 * finished, so no club has a rating and most players have no record: the
 * figures would be the averages for their position and price.
 */
export const FIRST_PROJECTED_GAMEWEEK = 4;

// ─── FPL's scoring rules (2026/27) ──────────────────────────────────────────

/**
 * Points for a goal, by position. Wrong for goalkeepers: FPL gives 10
 * (src/lib/stats/scoring-rules.ts). It moves no projection by more than 0.015
 * points, and correcting it needs a new PROJECTION_MODEL, so do it with the
 * next one.
 */
export const GOAL_POINTS: Readonly<Record<Position, number>> = { 1: 6, 2: 6, 3: 5, 4: 4 };
export const ASSIST_POINTS = 3;
/** Points for a clean sheet (60 minutes or more played), by position. */
export const CLEAN_SHEET_POINTS: Readonly<Record<Position, number>> = { 1: 4, 2: 4, 3: 1, 4: 0 };
/** Goalkeepers and defenders lose a point for every this many goals conceded while on the pitch. */
export const GOALS_CONCEDED_PER_POINT = 2;
/** Goalkeepers gain a point for every this many saves. */
export const SAVES_PER_POINT = 3;
/**
 * Defensive contributions needed in a match for the 2 points FPL has awarded
 * since 2025/26: 10 clearances, blocks, interceptions and tackles for a
 * defender, 12 (recoveries included) for a midfielder or forward. Goalkeepers
 * can't earn them.
 */
export const DEFENSIVE_CONTRIBUTION_THRESHOLD: Readonly<Record<Position, number>> = { 1: Infinity, 2: 10, 3: 12, 4: 12 };
export const DEFENSIVE_CONTRIBUTION_POINTS = 2;
/** Red cards per 90 minutes, a flat rate for every player (the backtest's constant), at 3 points each. */
export const RED_CARDS_PER_90 = 0.004;
export const RED_CARD_POINTS = 3;

// ─── Start chance and expected minutes ──────────────────────────────────────

/** The 13 inputs of the minutes model, in the order of the coefficient lists. */
export const MINUTES_INPUTS = [
  "startedLast",
  "startShare3",
  "startRateRecent",
  "startRateLong",
  "minutesLast",
  "minutesRecent",
  "playedShare3",
  "sixtyShare3",
  "sinceStart",
  "sincePlayed",
  "logOwnership",
  "netTransfers",
  "priceChange",
] as const;
export type MinutesInput = (typeof MINUTES_INPUTS)[number];

export interface LinearModel {
  intercept: number;
  weights: Readonly<Record<MinutesInput, number>>;
}

const linear = (intercept: number, w: readonly number[]): LinearModel => ({
  intercept,
  weights: Object.fromEntries(MINUTES_INPUTS.map((name, i) => [name, w[i]])) as Record<MinutesInput, number>,
});

/**
 * The earlier minutes model ("rules-1"), kept so the two can be compared
 * (`npm run projections:eval -- --linear`); the published forecast comes from
 * the trees in minutes-trees.ts. Three logistic regressions (starts, plays at
 * all, plays 60 minutes or more) and one ridge regression (expected minutes)
 * on the same 13 inputs.
 *
 * Source: the backtest's `results.json`, `portable_minutes_model_coefficients`
 * (`start_lgc`, `play_lgc`, `p60_lgc`, `emin_lgc`): its last refit, on every
 * player-match of 2022/23 to 2025/26 and 2026/27 gameweeks 1 to 12
 * (scikit-learn LogisticRegression with C = 1 and Ridge with alpha = 1).
 * docs/projections.md says how to fit them again.
 */
export const MINUTES_MODEL: Readonly<Record<"start" | "play" | "sixty" | "minutes", LinearModel>> = {
  start: linear(-2.5529120682572986, [
    -1.380047459597587, 0.03287980604398058, 0.08892802096493943, 0.4422609624825995, 3.4397781837134236,
    1.3348122405672882, 0.34900571377398104, 0.3889167127655181, -0.38843038246403216, -1.4701479801425266,
    0.34990479409303027, 0.793113328071947, -0.039445960450284846,
  ]),
  play: linear(-1.4434442578662745, [
    -1.327533141654634, -1.0198753048364362, 0.11098386788641501, 0.42825478118216936, 2.9667697430945115,
    0.4354785442811936, 1.898046396959927, 0.39681496970938174, -0.07686099065214332, -1.9921067164135466,
    0.451043632668324, 1.1639684915432023, -0.17792902126629428,
  ]),
  sixty: linear(-2.5545788986827245, [
    -1.4039823494669463, 0.09311908888833544, -0.40904686831999654, 0.508422752475878, 3.3140280181792248,
    1.7798520016269441, 0.12149152333280593, 0.4193720431914246, -0.43643209536553457, -1.5383295771195922,
    0.29975288779697906, 0.5989593826851916, -0.020291437169466162,
  ]),
  minutes: linear(3.1289042256916204, [
    -21.98288298658156, -0.8702941530872085, -7.4003602411878875, 4.883042213045378, 58.393736994709535,
    28.20703553105611, 7.504914022356856, 7.161477273228339, -1.2296802060976961, -1.1495059491106367,
    2.6408313329117554, 5.715319523212049, -0.6746511629886821,
  ]),
};

/** Half-lives, in club matches, of the "recent" and "long-run" averages (fixed before the backtest). */
export const HALF_LIFE_RECENT = 4;
export const HALF_LIFE_LONG = 20;
/** "Matches since he last started" stops counting here, and is this for a player who never has. */
export const SINCE_CAP = 20;
/**
 * The snapshot's match rows have minutes but not whether the player started,
 * so a start is read as playing this many minutes or more. Where the truth is
 * known (three seasons), that agrees on 96.6% of appearances.
 */
export const START_MINUTES = 46;

// ─── Team strength ──────────────────────────────────────────────────────────

/** How fast an old result fades in the team model: its weight halves every this many days. */
export const TEAM_HALF_LIFE_DAYS = 270;
/** The pull of each club's attack and defence rating towards average (a ridge penalty). */
export const TEAM_RIDGE = 4;
/** A match's attacking output is this much expected goals and the rest goals scored. */
export const TEAM_XG_WEIGHT = 0.7;
/** With fewer finished matches than this, every fixture gets the league's usual home and away goals. */
export const TEAM_MIN_MATCHES = 30;
export const DEFAULT_HOME_GOALS = 1.5;
export const DEFAULT_AWAY_GOALS = 1.2;
/**
 * Clean sheets happen a little less often than a Poisson model of goals says:
 * the chance is this times exp(-expected goals against), kept between 1% and
 * 90%. Source: the backtest's running ratio of clean sheets kept to clean
 * sheets predicted, as it stood before 2026/27 (0.9638 after 1,520 matches;
 * it was 0.977 after gameweek 16).
 */
export const CLEAN_SHEET_FACTOR = 0.964;
export const CLEAN_SHEET_MIN = 0.01;
export const CLEAN_SHEET_MAX = 0.9;

// ─── Player rates ───────────────────────────────────────────────────────────

/** A player's "goal output" in a match is this much expected goals and the rest goals scored; the same for assists. */
export const GOAL_XG_WEIGHT = 0.85;
export const ASSIST_XA_WEIGHT = 0.8;
/** How much prior is mixed into a player's share of his team's goals: this many team expected goals (about 3 to 4 matches). */
export const SHARE_PRIOR_WEIGHT = 5;
/** How much prior is mixed into the per-minute rates, in minutes played. */
export const BONUS_PRIOR_MINUTES = 900;
export const YELLOW_PRIOR_MINUTES = 900;
export const SAVES_PRIOR_MINUTES = 450;
export const DEFENSIVE_PRIOR_MINUTES = 360;
/**
 * FPL awards more assists than expected assists imply (it counts rebounds,
 * won penalties and deflections). Source: the backtest's running ratio of
 * assists to assist output, as it stood before 2026/27 (1.2823; it moved
 * between 1.281 and 1.285 through gameweek 16).
 */
export const ASSIST_FACTOR = 1.282;
/** A goalkeeper's save rate is scaled by the opponent's expected goals over this, the usual number. */
export const SAVES_BASELINE_GOALS = 1.35;

/** The rates a player is pulled towards, per unit of the thing each is a rate of. */
export interface RatePriors {
  /** Share of the team's expected goals while he is on the pitch that becomes his goal output. */
  goalShare: number;
  assistShare: number;
  /** Per minute played. */
  bonus: number;
  yellow: number;
  saves: number;
  /** Matches reaching the defensive-contribution threshold, per minute played. */
  defensive: number;
}

/** Price bands (upper edges, £m): up to 4.4, 4.5 to 4.9, 5.0 to 5.4, 5.5 to 6.4, 6.5 to 7.9, 8.0 to 9.9, 10.0 and over. */
export const PRICE_BAND_EDGES = [4.4, 4.9, 5.4, 6.4, 7.9, 9.9] as const;

const prior = (goalShare: number, assistShare: number, bonus: number, yellow: number, saves: number, defensive: number): RatePriors => ({
  goalShare,
  assistShare,
  bonus,
  yellow,
  saves,
  defensive,
});

/**
 * Average rates by position and price band, over every player-match of
 * 2022/23 to 2025/26 (defensive contributions: 2025/26 only, the one season
 * that had them). Source: the backtest's panel, summed the way its
 * `expanding_prior` does. A band nobody has played in (`null`) falls back to
 * the position's average below.
 */
export const BAND_PRIORS: Readonly<Record<Position, readonly (RatePriors | null)[]>> = {
  1: [
    prior(0.0, 0.00147, 0.0028, 0.00063, 0.03714, 0),
    prior(0.00016, 0.00164, 0.00304, 0.00087, 0.03453, 0),
    prior(0.00013, 0.00295, 0.00275, 0.00089, 0.03121, 0),
    prior(0.00003, 0.00121, 0.00297, 0.00092, 0.02629, 0),
    null,
    null,
    null,
  ],
  2: [
    prior(0.03395, 0.03622, 0.00188, 0.00215, 0, 0.00297),
    prior(0.03613, 0.04062, 0.00223, 0.00203, 0, 0.00271),
    prior(0.03715, 0.0392, 0.00292, 0.00199, 0, 0.00331),
    prior(0.03776, 0.04611, 0.00364, 0.00167, 0, 0.00243),
    prior(0.03516, 0.09, 0.00583, 0.00167, 0, 0.00395),
    // No defender cost £8.0m or more in 2025/26, so this band has no defensive rate of its own.
    prior(0.05221, 0.10157, 0.00828, 0.00345, 0, 0.00288),
    null,
  ],
  3: [
    prior(0.06996, 0.06562, 0.00126, 0.00251, 0, 0.00108),
    prior(0.07708, 0.06936, 0.00206, 0.00276, 0, 0.00256),
    prior(0.08916, 0.08384, 0.00238, 0.00237, 0, 0.00252),
    prior(0.12162, 0.09975, 0.0039, 0.00198, 0, 0.00151),
    prior(0.15807, 0.11045, 0.00474, 0.00165, 0, 0.00086),
    prior(0.17168, 0.13945, 0.00643, 0.0014, 0, 0.00092),
    prior(0.22823, 0.15289, 0.00891, 0.00108, 0, 0.00079),
  ],
  4: [
    prior(0.26065, 0.12518, 0.00459, 0.00229, 0, 0.00114),
    prior(0.25212, 0.0602, 0.00525, 0.00222, 0, 0),
    prior(0.30949, 0.06426, 0.00611, 0.00198, 0, 0.00008),
    prior(0.28092, 0.05866, 0.00599, 0.00191, 0, 0),
    prior(0.27116, 0.06568, 0.0071, 0.00175, 0, 0.00031),
    prior(0.30095, 0.0714, 0.0077, 0.00135, 0, 0),
    prior(0.40387, 0.05656, 0.01235, 0.00115, 0, 0),
  ],
};

/** The same averages for a whole position. */
export const POSITION_PRIORS: Readonly<Record<Position, RatePriors>> = {
  1: prior(0.0001, 0.00188, 0.00291, 0.00082, 0.03354, 0),
  2: prior(0.03566, 0.04066, 0.00236, 0.00204, 0, 0.00288),
  3: prior(0.1115, 0.09231, 0.00324, 0.00222, 0, 0.00184),
  4: prior(0.28803, 0.06365, 0.00674, 0.00181, 0, 0.00012),
};

/** The priors for a player of `position` costing `price` tenths of £1m. */
export function ratePriors(position: Position, price: number): RatePriors {
  const pounds = price / 10;
  let band = PRICE_BAND_EDGES.findIndex((edge) => pounds <= edge);
  if (band < 0) band = PRICE_BAND_EDGES.length;
  return BAND_PRIORS[position][band] ?? POSITION_PRIORS[position];
}

// ─── Looking further ahead ──────────────────────────────────────────────────

/** The furthest gameweek ahead the site projects. Accuracy falls with every gameweek; see HORIZON_WEIGHTS. */
export const HORIZON = 3;
/**
 * How much each of the next three gameweeks counts in the three-gameweek
 * figure. A projection made two or three gameweeks early is worth less than
 * one for the next gameweek: in this season's walk-forward test
 * (`npm run projections:eval`, gameweeks 5 to 16) the same projection ranked
 * players at a correlation of 0.47 one gameweek out, 0.41 two out and 0.37
 * three out. The weights are those ratios (0.87 and 0.79), rounded.
 */
export const HORIZON_WEIGHTS = [1, 0.85, 0.8] as const;

/**
 * The furthest gameweek ahead the squad planner's Best plan may look. Gameweeks four to six are in no
 * published figure: /projections.json, the three-gameweek figure and the graded record stop at HORIZON.
 */
export const LONG_HORIZON = 6;
/**
 * How much each of the next six gameweeks counts in a plan that looks that far. The first three are
 * HORIZON_WEIGHTS, unchanged. The fourth to sixth follow the same rule, the rank correlation of the
 * same projection read that early over the next gameweek's, rounded to 0.05: 0.72, 0.68 and 0.63 over
 * 2023/24 to 2025/26 (87 to 93 deadlines), and 0.70, 0.71 and 0.68 over gameweeks 5 to 16 of 2026/27
 * (7 to 9 deadlines). The points a point expected that early turned out to be worth fell the same way
 * (0.77, 0.72, 0.69 and 0.75, 0.74, 0.69). docs/projections.md, "Six gameweeks", has the table.
 */
export const LONG_HORIZON_WEIGHTS = [1, 0.85, 0.8, 0.7, 0.7, 0.65] as const;
