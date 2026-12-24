// Start chance and expected minutes from boosted trees (model "rules-2").
//
// Four sets of small decision trees (starts, plays at all, plays 60 minutes,
// expected minutes) on 35 inputs read from a player's earlier club matches
// this season and the crowd's moves. The trees were fitted in Python and are
// stored as a table (minutes-table.json); this file only adds them up, so the
// build needs no machine-learning library. docs/projections.md describes the
// inputs and docs/minutes-model-evidence.md the test that chose this model.
//
// Build-side only: nothing that runs in the browser may import this file,
// because the table would go with it.

import { SINCE_CAP, type Position } from "./constants";
import table from "./minutes-table.json";
import { decayedMean, type CrowdInputs, type MatchRow, type MinutesForecast } from "./minutes";

/** The 35 inputs, in the order the table's trees index them. */
export const TREE_INPUTS = [
  "minutesLast",
  "minutesLast3",
  "minutesLast5",
  "minutesLast10",
  "minutesRecent",
  "minutesLong",
  "startedLast",
  "startShare3",
  "startShare5",
  "startShare10",
  "startRateRecent",
  "startRateLong",
  "playedShare3",
  "playedShare5",
  "playedRateRecent",
  "sixtyShare3",
  "sixtyShare5",
  "sixtyRateRecent",
  "sinceStart",
  "sincePlayed",
  "clubMatches",
  "seasonMinutes",
  "seasonStarts",
  "seasonAppearances",
  "matchesInGame",
  "position",
  "gameweek",
  "fixtures",
  "ownership",
  "netTransfers",
  "netTransfers3",
  "price",
  "priceChange",
  "priceChange3",
  "priceChangeSeason",
] as const;
export type TreeInput = (typeof TREE_INPUTS)[number];
export type TreeInputs = Record<TreeInput, number>;

/** What the forecast is for, beside the player's own record. */
export interface MinutesContext {
  position: Position;
  /** The gameweek forecast. */
  gameweek: number;
  /** His club's matches in it (1, or 2 in a double). */
  fixtures: number;
  /** His price at the deadline, tenths of £1m. */
  price: number;
}

/**
 * One tree, depth first (a node, its left subtree, then its right subtree):
 * `s` holds the input's index at a split and -1 at a leaf; `v` holds the
 * threshold at a split (left when the input is at or below it) and the leaf's
 * value times the table's scale at a leaf.
 */
export type Tree = readonly [s: readonly number[], v: readonly number[]];
export interface TreeModel {
  /** Leaf values are stored as whole numbers: the real value times this. */
  scale: number;
  trees: readonly Tree[];
}
export interface MinutesTable {
  model: string;
  inputs: readonly string[];
  start: TreeModel;
  play: TreeModel;
  sixty: TreeModel;
  minutes: TreeModel;
}

export const MINUTES_TABLE = table as unknown as MinutesTable;

const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));

function lastMean(values: readonly number[], count: number): number {
  const from = Math.max(0, values.length - count);
  if (values.length === from) return 0;
  let sum = 0;
  for (let i = from; i < values.length; i++) sum += values[i];
  return sum / (values.length - from);
}

const sum = (values: readonly number[]) => values.reduce((total, v) => total + v, 0);

function matchesSince(flags: readonly number[]): number {
  const last = flags.lastIndexOf(1);
  return last < 0 ? SINCE_CAP : Math.min(SINCE_CAP, flags.length - 1 - last);
}

/**
 * The 35 inputs for a player's next gameweek, from his club's earlier matches
 * this season (oldest first). A player with no matches yet gets zeros, and
 * the cap for the two "since" counts.
 */
export function treeInputs(rows: readonly MatchRow[], crowd: CrowdInputs, context: MinutesContext): TreeInputs {
  const minutes = rows.map((r) => r.minutes);
  const started = rows.map((r) => (r.started ? 1 : 0));
  const played = rows.map((r) => (r.minutes > 0 ? 1 : 0));
  const sixty = rows.map((r) => (r.minutes >= 60 ? 1 : 0));
  const n = rows.length;
  const priceAt = (back: number) => (n >= back ? rows[n - back].price : null);
  const last = priceAt(1);
  const third = priceAt(3);
  return {
    minutesLast: lastMean(minutes, 1),
    minutesLast3: lastMean(minutes, 3),
    minutesLast5: lastMean(minutes, 5),
    minutesLast10: lastMean(minutes, 10),
    minutesRecent: decayedMean(minutes, 4),
    minutesLong: decayedMean(minutes, 20),
    startedLast: lastMean(started, 1),
    startShare3: lastMean(started, 3),
    startShare5: lastMean(started, 5),
    startShare10: lastMean(started, 10),
    startRateRecent: decayedMean(started, 4),
    startRateLong: decayedMean(started, 20),
    playedShare3: lastMean(played, 3),
    playedShare5: lastMean(played, 5),
    playedRateRecent: decayedMean(played, 4),
    sixtyShare3: lastMean(sixty, 3),
    sixtyShare5: lastMean(sixty, 5),
    sixtyRateRecent: decayedMean(sixty, 4),
    sinceStart: matchesSince(started),
    sincePlayed: matchesSince(played),
    clubMatches: n,
    seasonMinutes: sum(minutes),
    seasonStarts: sum(started),
    seasonAppearances: sum(played),
    matchesInGame: n,
    position: context.position - 1,
    gameweek: context.gameweek,
    fixtures: context.fixtures,
    ownership: crowd.ownership,
    netTransfers: crowd.netTransfers,
    netTransfers3: lastMean(
      rows.map((r) => r.netTransfers ?? 0),
      3,
    ),
    price: context.price / 10,
    priceChange: last === null ? 0 : context.price - last,
    priceChange3: third === null ? 0 : context.price - third,
    priceChangeSeason: n ? context.price - rows[0].price : 0,
  };
}

/** The sum of a model's trees for one row of inputs (in TREE_INPUTS order). */
export function treeSum(model: TreeModel, x: readonly number[]): number {
  let total = 0;
  for (const [s, v] of model.trees) {
    let i = 0;
    while (s[i] >= 0) {
      if (x[s[i]] <= v[i]) {
        i += 1;
      } else {
        // Skip the left subtree: walk on until its leaves outnumber its splits by one.
        let open = 1;
        i += 1;
        while (open > 0) {
          open += s[i] >= 0 ? 1 : -1;
          i += 1;
        }
      }
    }
    total += v[i];
  }
  return total / model.scale;
}

const sigmoid = (x: number) => 1 / (1 + Math.exp(-x));

/** Start chance, chance of playing, chance of 60 minutes and expected minutes, from the 35 inputs. */
export function forecastFromTrees(inputs: TreeInputs, minutesTable: MinutesTable = MINUTES_TABLE): MinutesForecast {
  const x = TREE_INPUTS.map((name) => inputs[name]);
  const play = sigmoid(treeSum(minutesTable.play, x));
  return {
    start: sigmoid(treeSum(minutesTable.start, x)),
    play,
    sixty: Math.min(play, sigmoid(treeSum(minutesTable.sixty, x))),
    minutes: clamp(treeSum(minutesTable.minutes, x), 0, 90),
  };
}
