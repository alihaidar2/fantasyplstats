// The rotation planner's page state: its choices, how they are kept in the
// address, and what they select. Runs in the browser and at build time, so it
// imports types and rotation.ts only.

import type { Availability } from "../fpl/transforms";
import { figuresOf, rankRotations, type Rotation, type RotationFixture, type RotationMeasure } from "./rotation";

/**
 * One regular: `[code, name, club index, position (1 goalkeeper, 2 defender),
 * price in tenths, start chance in percent, expected points in tenths for each
 * projected gameweek, FPL's news or 0]`.
 */
export type RotationPlayerRow = [
  code: number,
  name: string,
  club: number,
  position: 1 | 2,
  price: number,
  start: number | null,
  points: number[],
  availability: Availability | 0,
];

export interface RotationData {
  season: string | null;
  /** The next gameweek, the first in `weeks`; null once the season's last deadline has passed. */
  next: number | null;
  /** By name. Everything else refers to a club by its place here. */
  clubs: [short: string, name: string, path: string][];
  /** One string per club (packWeeks). */
  weeks: string[];
  /** Whether the matches carry clean sheet chances. */
  cleanSheets: boolean;
  /** The gameweeks the players' expected points are for. */
  projected: number[];
  players: RotationPlayerRow[];
  /** Matches with no gameweek yet, as club places. */
  unscheduled: [home: number, away: number][];
}

/** "3h227" is a home match against club 3, difficulty 2, 27% clean sheet; "+" joins a double, "," separates gameweeks, a blank is empty. */
export const packWeeks = (weeks: readonly (readonly RotationFixture[])[], codes: readonly string[]): string =>
  weeks
    .map((w) => w.map((f) => `${codes.indexOf(f.opponent)}${f.home ? "h" : "a"}${f.difficulty}${f.cleanSheet ?? ""}`).join("+"))
    .join(",");

export const unpackWeeks = (text: string, codes: readonly string[]): RotationFixture[][] =>
  text.split(",").map((week) =>
    week === ""
      ? []
      : week.split("+").map((cell) => {
          const [, opponent, side, difficulty, chance] = /^(\d+)([ha])(\d)(\d*)$/.exec(cell)!;
          return { opponent: codes[Number(opponent)], home: side === "h", difficulty: Number(difficulty), cleanSheet: chance === "" ? null : Number(chance) };
        }),
  );

export type RotationPosition = 1 | 2;

export interface RotationState {
  from: number;
  to: number;
  position: RotationPosition;
  /** Highest price, tenths; null for any. */
  max: number | null;
  by: RotationMeasure;
  size: 2 | 3;
  /** The club he already has a player from, and that player's code when he named one. */
  own: { club: number; code: number | null } | null;
  /** The pair whose fixtures are open, as club codes joined by "-"; null opens the first, "" none. */
  open: string | null;
}

export const DEFAULT_LENGTH = 6;
export const PRICE_CAPS = [45, 50, 55, 60] as const;
/** Cheap, as the test in docs/rotation.md took it. */
export const defaultCap = (position: RotationPosition) => (position === 1 ? 50 : 45);

const lastGameweek = (data: RotationData) => data.next! + data.weeks[0].split(",").length - 1;

export function defaultState(data: RotationData): RotationState {
  const from = data.next ?? 1;
  return {
    from,
    to: data.next === null ? from : Math.min(from + DEFAULT_LENGTH - 1, lastGameweek(data)),
    position: 1,
    max: defaultCap(1),
    by: data.cleanSheets ? "cs" : "fdr",
    size: 2,
    own: null,
    open: null,
  };
}

export { lastGameweek };

/** The choices that differ from the page's own, as a query string; "" when none do. The season comes with them. */
export function encodeRotation(state: RotationState, data: RotationData): string {
  const usual = defaultState(data);
  const params = new URLSearchParams();
  if (state.from !== usual.from || state.to !== usual.to) params.set("gw", `${state.from}-${state.to}`);
  if (state.position !== usual.position) params.set("pos", "def");
  if (state.max !== defaultCap(state.position)) params.set("max", state.max === null ? "any" : String(state.max));
  if (state.by !== usual.by) params.set("by", state.by);
  if (state.size !== usual.size) params.set("clubs", String(state.size));
  if (state.own) params.set("own", state.own.code === null ? data.clubs[state.own.club][0] : String(state.own.code));
  if (state.open) params.set("pair", state.open);
  const search = params.toString();
  return search && data.season ? `${search}&s=${data.season}` : search;
}

/**
 * Reads the address. Anything unknown is ignored. Gameweeks already gone are
 * cut off; a link from another season keeps only its position, price, measure
 * and size, because its gameweeks and clubs meant something else (`stale`).
 */
export function decodeRotation(search: string, data: RotationData): { state: RotationState; stale: boolean } {
  const params = new URLSearchParams(search);
  const state = defaultState(data);
  if (data.next === null) return { state, stale: false };
  if (params.get("pos") === "def") state.position = 2;
  state.max = defaultCap(state.position);
  const max = params.get("max");
  if (max === "any") state.max = null;
  else if (PRICE_CAPS.some((c) => String(c) === max)) state.max = Number(max);
  const by = params.get("by");
  if (by === "fdr" || (by === "cs" && data.cleanSheets)) state.by = by;
  if (params.get("clubs") === "3") state.size = 3;

  const season = params.get("s");
  if (season !== null && season !== data.season) return { state, stale: ["gw", "own", "pair"].some((k) => params.has(k)) };

  const range = /^(\d{1,2})-(\d{1,2})$/.exec(params.get("gw") ?? "");
  if (range) {
    const from = Math.max(Number(range[1]), data.next);
    const to = Math.min(Number(range[2]), lastGameweek(data));
    if (from <= to) Object.assign(state, { from, to });
  }
  const own = params.get("own");
  const club = data.clubs.findIndex(([short]) => short === own);
  const player = data.players.find((p) => String(p[0]) === own && p[3] === state.position);
  if (player) state.own = { club: player[2], code: player[0] };
  else if (club >= 0) state.own = { club, code: null };
  const pair = params.get("pair");
  if (pair && pair.split("-").every((short) => data.clubs.some((c) => c[0] === short))) state.open = pair;
  return { state, stale: false };
}

/** Out of the next gameweek: nobody to start. A doubt stays. */
export const isOut = (p: RotationPlayerRow) => p[7] !== 0 && p[7].status !== "doubtful" && !(p[7].chance !== null && p[7].chance > 0);

export interface RotationView {
  gameweeks: number[];
  /** Each club's chosen gameweeks. */
  weeks: RotationFixture[][][];
  /** Clubs with a regular to use at the price; every club when no player is a regular yet. */
  among: number[];
  /** Whether the players could be narrowed at all (false early in a season). */
  hasPlayers: boolean;
  rotations: Rotation[];
  key: (r: Rotation) => string;
  /** The regulars to use from a club, best expected points first; his own player is always among them. */
  playersOf: (club: number) => RotationPlayerRow[];
}

/** Everything a set of choices selects. Fast enough to run on every change: 1,140 threes at most. */
export function buildRotationView(data: RotationData, unpacked: readonly RotationFixture[][][], state: RotationState): RotationView {
  const start = state.from - data.next!;
  const weeks = unpacked.map((w) => w.slice(start, start + state.to - state.from + 1));
  const inPosition = data.players.filter((p) => p[3] === state.position);
  const affordable = inPosition.filter((p) => !isOut(p) && (state.max === null || p[4] <= state.max));
  const hasPlayers = inPosition.length > 0;
  const among = data.clubs.map((_, i) => i).filter((i) => !hasPlayers || affordable.some((p) => p[2] === i));
  return {
    gameweeks: Array.from({ length: state.to - state.from + 1 }, (_, i) => state.from + i),
    weeks,
    among,
    hasPlayers,
    // A club with no match in the whole stretch has nothing to rotate.
    rotations: rankRotations(weeks, { by: state.by, size: state.size, among: among.filter((c) => figuresOf(weeks[c], state.by).matches > 0), fixed: state.own?.club ?? null }),
    key: (r) => r.clubs.map((c) => data.clubs[c][0]).join("-"),
    playersOf: (club) => {
      const own = state.own?.club === club ? inPosition.filter((p) => p[0] === state.own!.code) : [];
      return own.length ? own : affordable.filter((p) => p[2] === club);
    },
  };
}
