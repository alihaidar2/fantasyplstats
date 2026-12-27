// The Mini-league hub (/tools/rivals/): what the API (api/) answers with, and the
// comparison of a visitor's team with their mini-league rivals, which the page
// works out in the browser. Pure and framework-free, so the API, the page and
// the tests share it.

import { countOwnership, type OwnershipRow } from "../creators/team-stats";

// ─── What the API answers with ──────────────────────────────────────────────

/** Teams compared at most, the visitor's included. */
export const MAX_TEAMS = 20;

export const API_ERRORS = {
  bad_request: "That isn't a team id. It's a number, not your team's name: the steps on this page show where to find it.",
  not_found: "FPL has no team with that id. Check the number and try again.",
  no_team_yet: "This team hasn't played a gameweek yet, so there is nothing to compare.",
  not_in_league: "This team isn't in that league. Look the team up again and pick a league.",
  public_league: "FPL's own leagues (Overall, countries, clubs) have no rivals to compare. Pick a league someone created.",
  no_table: "This league has no table yet. Come back once its first gameweek has been played.",
  no_rivals: "Nobody else in this league has a team to compare yet.",
  rate_limited: "Too many requests in a short time. Wait a minute and try again.",
  fpl_refused: "FPL isn't answering our server's requests at the moment. Nothing is wrong with your team id. Try again later.",
  fpl_updating: "FPL is updating the game, so teams can't be read right now. Try again in a little while.",
  fpl_unavailable: "FPL didn't answer in time or sent something unexpected. Try again in a few minutes.",
  unavailable: "The mini-league service can't be reached right now. The rest of the site works without it. Try again later.",
} as const;

export type ApiErrorCode = keyof typeof API_ERRORS;

export interface LeagueOption {
  id: number;
  name: string;
  /** Teams in the league, when FPL says. */
  size: number | null;
  /** The visitor's place; null before the league has a table. */
  rank: number | null;
}

/** GET /api/entry/{id} */
export interface EntryAnswer {
  id: number;
  team: string;
  manager: string;
  /** The leagues that can be compared, smallest first. */
  leagues: LeagueOption[];
  /** FPL's own leagues left out of the list. */
  publicLeagues: number;
}

/** [player id, multiplier: 0 bench, 1 playing, 2 captain, 3 triple captain]. */
export type RivalPick = [id: number, multiplier: number];

export interface RivalTeam {
  entry: number;
  team: string;
  rank: number;
  total: number;
  chip: string | null;
  /** Points the gameweek's extra transfers cost. Missing from an answer cached before the API sent it. */
  cost?: number;
  /** In FPL's order: the eleven, then the bench in its order. */
  picks: RivalPick[];
  /** The vice-captain. Missing from an answer cached before the API sent it, and then the armband is never passed on. */
  vice?: number;
  /** The automatic substitutions FPL has made, [in, out]: they are in `picks` already. Left out when there are none. */
  subs?: [inId: number, outId: number][];
  /** The eleven and captain named at the deadline, sent only when automatic substitutions or the vice-captain changed what counted. */
  named?: { xi: number[]; captain: number | null };
}

/** GET /api/rivals?entry=..&league=.. */
export interface RivalsAnswer {
  gameweek: number;
  league: { id: number; name: string; size: number | null };
  you: RivalTeam;
  /** The rivals nearest the visitor in the table, in table order. */
  rivals: RivalTeam[];
  /** Rivals who were picked but whose team FPL didn't give. */
  missing: number;
}

/** Whether the league has more teams than were compared: then the rivals are only those nearest the visitor. */
export function leagueTrimmed({ league, rivals, missing }: Pick<RivalsAnswer, "league" | "rivals" | "missing">): boolean {
  const compared = rivals.length + missing + 1;
  return league.size !== null ? league.size > compared : compared >= MAX_TEAMS;
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null;
const isInt = (v: unknown): v is number => Number.isInteger(v);
const isTeam = (v: unknown): v is RivalTeam =>
  isObject(v) &&
  isInt(v.entry) &&
  typeof v.team === "string" &&
  isInt(v.rank) &&
  isInt(v.total) &&
  (v.chip === null || typeof v.chip === "string") &&
  (v.cost === undefined || isInt(v.cost)) &&
  (v.vice === undefined || isInt(v.vice)) &&
  (v.subs === undefined || (Array.isArray(v.subs) && v.subs.every((s) => Array.isArray(s) && isInt(s[0]) && isInt(s[1])))) &&
  Array.isArray(v.picks) &&
  v.picks.every((p) => Array.isArray(p) && isInt(p[0]) && isInt(p[1]));

/** Whether a body is the API's answer, and not a page some host sent in its place. */
export const isEntryAnswer = (v: unknown): v is EntryAnswer =>
  isObject(v) &&
  isInt(v.id) &&
  typeof v.team === "string" &&
  typeof v.manager === "string" &&
  isInt(v.publicLeagues) &&
  Array.isArray(v.leagues) &&
  v.leagues.every((l) => isObject(l) && isInt(l.id) && typeof l.name === "string");

export const isRivalsAnswer = (v: unknown): v is RivalsAnswer =>
  isObject(v) &&
  isInt(v.gameweek) &&
  isInt(v.missing) &&
  isObject(v.league) &&
  typeof v.league.name === "string" &&
  isTeam(v.you) &&
  Array.isArray(v.rivals) &&
  v.rivals.every(isTeam);

/** The error in a body, or "unavailable" when it isn't one of ours. */
export function errorCodeOf(body: unknown): ApiErrorCode {
  const code = isObject(body) ? body.error : undefined;
  return typeof code === "string" && Object.hasOwn(API_ERRORS, code) ? (code as ApiErrorCode) : "unavailable";
}

// ─── Team ids ───────────────────────────────────────────────────────────────

/** A positive whole number of at most ten digits, as text; anything else is null. */
export function parseId(text: string | null | undefined): number | null {
  return text != null && /^[1-9]\d{0,9}$/.test(text) ? Number(text) : null;
}

/** What a visitor typed or pasted: an id, or the address of their team's page on the FPL site. */
export function parseTeamInput(text: string): number | null {
  const clean = text.trim();
  return parseId(/\/entry\/(\d+)(?:\/|$)/.exec(clean)?.[1] ?? clean);
}

// ─── The comparison ─────────────────────────────────────────────────────────

export interface RivalPlayer {
  id: number;
  /** Rivals who own, start and captain the player. */
  owned: number;
  started: number;
  captained: number;
  /** Ownership among the rivals, 0 to 100. */
  share: number;
  /** Effective ownership: the rivals' multipliers added up, as a share of the rivals (a captain counts twice). */
  effective: number;
  /** Whether the visitor owns the player. */
  yours: boolean;
}

export interface CaptainCount {
  id: number;
  rivals: number;
  yours: boolean;
}

export interface RivalLine {
  entry: number;
  team: string;
  rank: number;
  chip: string | null;
  /** Their total minus the visitor's. */
  gap: number;
  captain: number | null;
  /** Players they own that the visitor doesn't, and the other way round. */
  theirs: number[];
  yours: number[];
}

export interface RivalComparison {
  rivals: number;
  /** Rivals own them, the visitor doesn't: most owned first. */
  theyHave: RivalPlayer[];
  /** The visitor owns them and at most a quarter of the rivals do: least owned first. */
  youHave: RivalPlayer[];
  /** Everyone's players, the visitor's included: most owned first. */
  ownership: RivalPlayer[];
  /** Who had the armband, most first; the visitor's captain is in the list even when no rival chose him. */
  captains: CaptainCount[];
  lines: RivalLine[];
}

/** A player of the visitor's counts as a differential up to this share of the rivals. */
export const DIFFERENTIAL_SHARE = 25;

/** The player whose points counted double or more (the vice-captain, when the captain didn't play). */
const armband = (team: RivalTeam) => team.picks.find(([, multiplier]) => multiplier >= 2)?.[0] ?? null;

export function compareRivals({ you, rivals }: Pick<RivalsAnswer, "you" | "rivals">): RivalComparison {
  const base = Math.max(1, rivals.length);
  const mine = new Set(you.picks.map(([id]) => id));
  const multipliers = new Map<number, number>();
  for (const rival of rivals) for (const [id, m] of rival.picks) multipliers.set(id, (multipliers.get(id) ?? 0) + m);

  const counted = countOwnership(rivals.map((r) => ({ picks: r.picks.map(([element, multiplier]) => ({ element, multiplier })) })));
  const nobody = (element: number): OwnershipRow => ({ element, owned: 0, started: 0, captained: 0 });
  const known = new Set(counted.map((r) => r.element));
  const ownership = [...counted, ...[...mine].filter((id) => !known.has(id)).map(nobody)].map(
    (r): RivalPlayer => ({
      id: r.element,
      owned: r.owned,
      started: r.started,
      captained: r.captained,
      share: Math.round((r.owned / base) * 100),
      effective: Math.round(((multipliers.get(r.element) ?? 0) / base) * 100),
      yours: mine.has(r.element),
    }),
  );

  const myCaptain = armband(you);
  return {
    rivals: rivals.length,
    theyHave: ownership.filter((p) => !p.yours),
    youHave: ownership.filter((p) => p.yours && (p.owned / base) * 100 <= DIFFERENTIAL_SHARE).sort((a, b) => a.owned - b.owned || a.id - b.id),
    ownership,
    captains: ownership
      .filter((p) => p.captained > 0 || p.id === myCaptain)
      .map((p) => ({ id: p.id, rivals: p.captained, yours: p.id === myCaptain }))
      .sort((a, b) => b.rivals - a.rivals || a.id - b.id),
    lines: rivals.map((r) => {
      const squad = new Set(r.picks.map(([id]) => id));
      return {
        entry: r.entry,
        team: r.team,
        rank: r.rank,
        chip: r.chip,
        gap: r.total - you.total,
        captain: armband(r),
        theirs: [...squad].filter((id) => !mine.has(id)),
        yours: [...mine].filter((id) => !squad.has(id)),
      };
    }),
  };
}

// ─── Live points ────────────────────────────────────────────────────────────

export interface LiveTeam {
  entry: number;
  team: string;
  /** Place among the teams compared, by this gameweek's points; level teams share it. */
  place: number;
  points: number;
  /** Taken off `points` already. */
  cost: number;
  /** Who has the armband, and what he has scored so far, before it is doubled. */
  captain: { id: number; points: number } | null;
  yours: boolean;
}

/**
 * This gameweek's points so far for the teams compared, most first. `points`
 * is each player's projected points (projectedPoints in live.ts). A team's
 * multipliers are FPL's: they have a captain, a Triple Captain and a Bench
 * Boost in them from the deadline, but automatic substitutions and an armband
 * passed to the vice-captain only once FPL makes them, after the gameweek.
 * The Mini-league hub projects those first (projectTeam in auto-subs.ts) and
 * hands the projected teams to this; the saved squad's card doesn't.
 */
export function liveTeams({ you, rivals }: Pick<RivalsAnswer, "you" | "rivals">, points: ReadonlyMap<number, number>): LiveTeam[] {
  const of = (id: number) => points.get(id) ?? 0;
  const rows = [you, ...rivals].map((t) => {
    const captain = armband(t);
    return {
      entry: t.entry,
      team: t.team,
      points: t.picks.reduce((sum, [id, multiplier]) => sum + of(id) * multiplier, 0) - (t.cost ?? 0),
      cost: t.cost ?? 0,
      captain: captain === null ? null : { id: captain, points: of(captain) },
      yours: t === you,
    };
  });
  return rows
    .map((r) => ({ ...r, place: 1 + rows.filter((other) => other.points > r.points).length }))
    .sort((a, b) => a.place - b.place || Number(b.yours) - Number(a.yours) || a.entry - b.entry);
}

export interface EliteGap {
  id: number;
  /** Shares of the tracked managers and of the rivals who own the player, 0 to 100. */
  elite: number;
  rivals: number;
  yours: boolean;
}

/** Gaps smaller than this many percentage points aren't worth a row. */
export const MIN_ELITE_GAP = 20;

/** Where the rivals and the tracked elite managers differ most, biggest gap first. */
export function eliteGaps(
  comparison: Pick<RivalComparison, "ownership">,
  elite: { managers: number; owned: ReadonlyMap<number, number> },
  length = 10,
): EliteGap[] {
  const byId = new Map(comparison.ownership.map((p) => [p.id, p]));
  const size = (g: EliteGap) => Math.abs(g.elite - g.rivals);
  return [...new Set([...elite.owned.keys(), ...byId.keys()])]
    .map((id): EliteGap => ({
      id,
      elite: Math.round(((elite.owned.get(id) ?? 0) / Math.max(1, elite.managers)) * 100),
      rivals: byId.get(id)?.share ?? 0,
      yours: byId.get(id)?.yours ?? false,
    }))
    .filter((g) => size(g) >= MIN_ELITE_GAP)
    .sort((a, b) => size(b) - size(a) || a.id - b.id)
    .slice(0, length);
}
