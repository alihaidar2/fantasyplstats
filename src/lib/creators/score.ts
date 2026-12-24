// Grading creators' calls from FPL's points once gameweeks settle (PLAN.md
// step 7c). Pure: the caller supplies the points and which gameweeks are
// settled, so nothing here reads a snapshot or a file.
//
// What is graded:
// - The captain: their points that gameweek (not doubled), and the gap to the
//   consensus captain, the one most creators named that week. The consensus is
//   what a manager would have picked by following the crowd, so the gap says
//   whether going against it paid. It is never chosen with hindsight.
// - The transfers: the points of the players bought minus the players sold,
//   over the next 1, 3 and 6 gameweeks. A horizon is graded only once every
//   gameweek in it is settled.
//
// What isn't: a Wildcard or Free Hit (the moves aren't like-for-like, and a
// Free Hit is undone a week later), and a call that names more players one way
// than the other (part of the move is missing). Hits aren't known, so they
// aren't charged.
//
// With around ten creators and a few gameweeks, every number here is a small
// sample: records carry their counts so the page can say so.

import type { CreatorCall, CreatorCallsFile, PlayerRef } from "./calls";
import { tallyPlayers } from "./consensus";

export const HORIZONS = [1, 3, 6] as const;
export type Horizon = (typeof HORIZONS)[number];

export interface ScoreInputs {
  /** A player's points in a gameweek (0 for a blank; both matches of a double), or null for a player we have no history for. */
  points: (playerId: number, gameweek: number) => number | null;
  /** Gameweeks whose points are final. */
  settled: ReadonlySet<number>;
}

/** Why a call's transfers weren't graded. */
export type TransfersSkipped = "none" | "chip" | "uneven";

export interface CaptainScore {
  player: PlayerRef;
  points: number;
  /** The most-named captain that week, when at least two creators named one. */
  consensus: (PlayerRef & { points: number }) | null;
  /** points - consensus.points; 0 when they are the consensus captain; null without a consensus. */
  delta: number | null;
}

export interface TransferScore {
  /** How many players were swapped. */
  moves: number;
  /** Points bought minus points sold over each horizon; null until it is settled. */
  gains: Record<Horizon, number | null>;
}

export interface CallScore {
  creatorId: string;
  season: string;
  gameweek: number;
  status: CreatorCall["status"];
  /** Null until the gameweek is settled, or when no captain was named. */
  captain: CaptainScore | null;
  /** Null when not graded: see `skipped`, or the gameweek isn't settled. */
  transfers: TransferScore | null;
  skipped: TransfersSkipped | null;
}

/**
 * The captain most creators named, or null when fewer than two named one.
 * Ties go to the lower player id: arbitrary, but fixed before the gameweek.
 */
export function consensusCaptain(calls: readonly CreatorCall[]): PlayerRef | null {
  const named = calls.filter((c) => c.captain);
  if (named.length < 2) return null;
  const [top] = tallyPlayers(named, (c) => [c.captain!]).sort((a, b) => b.count - a.count || a.id - b.id);
  return top ? { id: top.id, name: top.name } : null;
}

function sumPoints(players: readonly Pick<PlayerRef, "id">[], gameweeks: readonly number[], inputs: ScoreInputs): number | null {
  let total = 0;
  for (const p of players) {
    for (const gw of gameweeks) {
      const points = inputs.points(p.id, gw);
      if (points === null) return null;
      total += points;
    }
  }
  return total;
}

/** Why a set of moves isn't graded; null when it is. The one rule for creators' calls and for real teams' transfers. */
export function movesSkipped(move: { chip: string | null; in: readonly unknown[]; out: readonly unknown[] }): TransfersSkipped | null {
  if (move.chip === "wildcard" || move.chip === "freehit") return "chip";
  if (move.in.length === 0 && move.out.length === 0) return "none";
  if (move.in.length !== move.out.length) return "uneven";
  return null;
}

/**
 * The points of the players bought minus the players sold over each horizon
 * from `gameweek`, the first the moves counted in. A horizon is graded only
 * once every gameweek in it is settled. Null when even the first can't be:
 * the gameweek isn't settled, or a player has no history.
 */
export function gradeMoves(
  gameweek: number,
  bought: readonly Pick<PlayerRef, "id">[],
  sold: readonly Pick<PlayerRef, "id">[],
  inputs: ScoreInputs,
): TransferScore | null {
  const gains = {} as Record<Horizon, number | null>;
  for (const horizon of HORIZONS) {
    const gameweeks = Array.from({ length: horizon }, (_, i) => gameweek + i);
    const inPoints = gameweeks.every((gw) => inputs.settled.has(gw)) ? sumPoints(bought, gameweeks, inputs) : null;
    const outPoints = inPoints === null ? null : sumPoints(sold, gameweeks, inputs);
    gains[horizon] = inPoints === null || outPoints === null ? null : inPoints - outPoints;
  }
  // An unknown player leaves even the first horizon ungraded: no score at all.
  return gains[1] === null ? null : { moves: bought.length, gains };
}

/** Grades one gameweek's calls. Nothing is graded before the gameweek settles. */
export function scoreFile(file: CreatorCallsFile, inputs: ScoreInputs): CallScore[] {
  const settled = inputs.settled.has(file.gameweek);
  const consensus = settled ? consensusCaptain(file.calls) : null;
  const consensusPoints = consensus ? inputs.points(consensus.id, file.gameweek) : null;

  return file.calls.map((call): CallScore => {
    const base = { creatorId: call.creatorId, season: file.season, gameweek: file.gameweek, status: call.status };
    const skipped = movesSkipped({ chip: call.chip, in: call.transfersIn, out: call.transfersOut });
    if (!settled) return { ...base, captain: null, transfers: null, skipped };

    const captainPoints = call.captain ? inputs.points(call.captain.id, file.gameweek) : null;
    const captain: CaptainScore | null =
      call.captain && captainPoints !== null
        ? {
            player: call.captain,
            points: captainPoints,
            consensus: consensus && consensusPoints !== null ? { ...consensus, points: consensusPoints } : null,
            delta: consensus && consensusPoints !== null ? captainPoints - consensusPoints : null,
          }
        : null;

    const transfers = skipped ? null : gradeMoves(file.gameweek, call.transfersIn, call.transfersOut, inputs);
    return { ...base, captain, transfers, skipped };
  });
}

export interface Tally {
  /** How many calls the numbers are from. */
  n: number;
  total: number;
  /** total / n, or null when n is 0. */
  mean: number | null;
}

export interface CreatorRecord {
  creatorId: string;
  /** Gameweeks with anything graded. */
  gameweeks: number;
  /** Their captains' points (not doubled). */
  captain: Tally;
  /** Their captain against the consensus captain, over the weeks there was one. */
  captainDelta: Tally & { beat: number; matched: number; lost: number };
  /** Points gained by their transfers over each horizon. */
  transfers: Record<Horizon, Tally>;
}

const tally = (values: readonly number[]): Tally => {
  const total = values.reduce((sum, v) => sum + v, 0);
  return { n: values.length, total, mean: values.length ? total / values.length : null };
};

/**
 * Each creator's running record over the graded calls, in the order creators
 * first appear. By default only final teams count: early thoughts aren't the
 * team they played. There is deliberately no overall ranking: captaincy and
 * transfers are different skills, and the samples are small.
 */
export function buildRecords(scores: readonly CallScore[], options: { finalOnly?: boolean } = {}): CreatorRecord[] {
  const { finalOnly = true } = options;
  const byCreator = new Map<string, CallScore[]>();
  for (const score of scores) {
    if (finalOnly && score.status !== "final") continue;
    if (!score.captain && !score.transfers) continue;
    byCreator.set(score.creatorId, [...(byCreator.get(score.creatorId) ?? []), score]);
  }
  return [...byCreator].map(([creatorId, own]): CreatorRecord => {
    const deltas = own.flatMap((s) => (s.captain?.delta != null ? [s.captain.delta] : []));
    const transfers = {} as Record<Horizon, Tally>;
    for (const horizon of HORIZONS) {
      transfers[horizon] = tally(own.flatMap((s) => (s.transfers?.gains[horizon] != null ? [s.transfers.gains[horizon]!] : [])));
    }
    return {
      creatorId,
      gameweeks: new Set(own.map((s) => `${s.season}/${s.gameweek}`)).size,
      captain: tally(own.flatMap((s) => (s.captain ? [s.captain.points] : []))),
      captainDelta: {
        ...tally(deltas),
        beat: deltas.filter((d) => d > 0).length,
        matched: deltas.filter((d) => d === 0).length,
        lost: deltas.filter((d) => d < 0).length,
      },
      transfers,
    };
  });
}
