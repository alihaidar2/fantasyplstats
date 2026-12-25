// The captain comparison (/tools/captain/) without the page: the file of
// facts the build writes for it, and a visitor's squad turned into candidates
// with everything known about each. Expected points and start chances are the
// site's own, read from the tools' data; nothing here works out a new one, and
// nothing names a pick (captain-test.ts says why).
//
// Bundled into client code: no Next.js, React, `@/` imports or Node APIs.

import type { MatrixFixture } from "../fpl/transforms";
import { lineupOf } from "./chip-planner";
import type { ToolPlayer, ToolsData } from "./tools";

/** Where the build writes the facts the page fetches beside /tools/data.json. */
export const CAPTAIN_DATA_PATH = "/tools/captain/data.json";

/** Each player's latest matches, at most this many. */
export const CAPTAIN_MATCHES = 5;
/** Players set side by side: two or three. */
export const MAX_COMPARED = 3;

// ─── The file ───────────────────────────────────────────────────────────────

/** [gameweek, minutes, points, xG] of one match he played a minute in. */
export type MatchTuple = [gameweek: number, minutes: number, points: number, xg: number];

/** [player id, his place in FPL's penalty order (0 for none), his club's matches covered, then those he played in, newest first]. */
export type CaptainPlayerTuple = [id: number, penalties: number, covered: number, ...matches: MatchTuple[]];

/** [matches, goals conceded, matches with none conceded]. */
export type VenueTuple = [played: number, conceded: number, cleanSheets: number];

export interface CaptainClub {
  home: VenueTuple;
  away: VenueTuple;
  /** Expected goals conceded in all of them; null when FPL's figures don't add up (teamXgc). */
  xgc: number | null;
}

export interface CreatorCaptain {
  name: string;
  /** The creator's page. */
  path: string;
  episode: string;
  url: string;
  final: boolean;
  /** The captain they named, or null when the episode didn't name one. */
  captain: number | null;
}

export interface CaptainFile {
  season: string;
  /** The gameweek the choice is for; null once the season's last deadline has passed. */
  gameweek: number | null;
  /** By the club's short name. */
  clubs: Record<string, CaptainClub>;
  players: CaptainPlayerTuple[];
  /** The tracked managers' captains at the last deadline; null without their teams. */
  elite: { gameweek: number; managers: number; captained: [id: number, count: number][] } | null;
  /** The creators' calls for `gameweek`; null when none are published yet. */
  creators: CreatorCaptain[] | null;
  /** The game's most-captained player in the latest gameweek FPL has said one for. */
  crowd: { gameweek: number; id: number } | null;
}

export function isCaptainFile(value: unknown): value is CaptainFile {
  const file = value as Partial<CaptainFile> | null;
  return (
    typeof file === "object" &&
    file !== null &&
    typeof file.season === "string" &&
    typeof file.clubs === "object" &&
    file.clubs !== null &&
    Array.isArray(file.players) &&
    file.players.every((p) => Array.isArray(p) && typeof p[0] === "number") &&
    (file.creators === null || Array.isArray(file.creators)) &&
    (file.elite === null || Array.isArray(file.elite?.captained))
  );
}

// ─── The candidates ─────────────────────────────────────────────────────────

export interface CandidateMatch extends MatrixFixture {
  /** What the opponent has conceded where this match is played, and everywhere; null before it has played. */
  there: VenueTuple | null;
  all: VenueTuple | null;
  /** The opponent's expected goals conceded a match. */
  xgc: number | null;
}

export interface Candidate {
  player: ToolPlayer;
  /** In the XI with the most expected points his squad holds. */
  starter: boolean;
  /** His matches in the gameweek: none in a blank, two in a double. */
  matches: CandidateMatch[];
  /** His place in FPL's penalty order, or null. */
  penalties: number | null;
  /** How many of his club's latest matches `played` is from; null when the file doesn't have him. */
  covered: number | null;
  /** The ones he played in, newest first. */
  played: MatchTuple[];
  /** Tracked managers who own him, and who captained him at the last deadline; null without their teams. */
  owned: number | null;
  captained: number | null;
  creators: CreatorCaptain[];
}

const plus = (a: VenueTuple, b: VenueTuple): VenueTuple => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];

/** What a player's opponent has conceded, for one match. */
function matchFacts(fixture: MatrixFixture, clubs: CaptainFile["clubs"]): CandidateMatch {
  const club = clubs[fixture.opponent];
  // He is at home, so they are away.
  const there = club && (fixture.home ? club.away : club.home);
  const all = club ? plus(club.home, club.away) : null;
  return {
    ...fixture,
    there: there && there[0] > 0 ? there : null,
    all: all && all[0] > 0 ? all : null,
    xgc: club && club.xgc !== null && all && all[0] > 0 ? club.xgc / all[0] : null,
  };
}

/**
 * The squad as captain candidates: the likely starters first, then the rest, each part by expected
 * points (by ownership while the site has none). The order is the figure's, not advice.
 */
export function captainCandidates(squad: readonly ToolPlayer[], data: ToolsData, file: CaptainFile): Candidate[] {
  const figure = (p: ToolPlayer) => (data.projections ? (p.xp ?? 0) : p.selected);
  const starters = new Set(
    squad.length > 0 ? lineupOf(squad.map((p) => ({ id: p.id, position: p.position, teamId: p.teamId, price: p.price, points: [figure(p)], buyable: true })), 0).starters : [],
  );
  const facts = new Map(file.players.map((p) => [p[0], p]));
  const captained = new Map(file.elite?.captained);
  // Calls for another gameweek (a newer build's file, say) say nothing about this one.
  const calls = file.gameweek !== null && file.gameweek === data.gameweeks[0] ? (file.creators ?? []) : [];
  return squad
    .map((player): Candidate => {
      const [, penalties, covered, ...played] = facts.get(player.id) ?? [player.id, 0, undefined];
      return {
        player,
        starter: starters.has(player.id),
        matches: (data.teams.get(player.teamId)?.fixtures[0] ?? []).map((f) => matchFacts(f, file.clubs)),
        penalties: penalties || null,
        covered: covered ?? null,
        played,
        owned: data.elite ? (data.elite.owned.get(player.id) ?? 0) : null,
        captained: file.elite ? (captained.get(player.id) ?? 0) : null,
        creators: calls.filter((c) => c.captain === player.id),
      };
    })
    .sort((a, b) => Number(b.starter) - Number(a.starter) || figure(b.player) - figure(a.player) || b.player.selected - a.player.selected || a.player.id - b.player.id);
}

/** Who is set side by side before the visitor chooses: the first two, and the captain already in the plan. */
export function firstCompared(candidates: readonly Candidate[], captain: number | null): number[] {
  const first = candidates.slice(0, 2).map((c) => c.player.id);
  return captain !== null && !first.includes(captain) && candidates.some((c) => c.player.id === captain) ? [...first, captain] : first;
}

/** Totals over the matches shown. */
export const matchTotals = (played: readonly MatchTuple[]) =>
  played.reduce((sum, [, minutes, points, xg]) => ({ minutes: sum.minutes + minutes, points: sum.points + points, xg: sum.xg + xg }), { minutes: 0, points: 0, xg: 0 });
