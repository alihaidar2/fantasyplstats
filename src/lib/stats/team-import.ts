// Importing a team into the squad planner by its FPL team id: what the API
// (GET /api/team/{id}) answers with, and how that answer becomes a planner
// state. Pure and framework-free, so the API, the planner and the tests share
// it.
//
// FPL only shows a team as it was at a gameweek's deadline. Selling prices and
// free transfers are not in any public answer, so neither is here: the planner
// prices the squad at today's prices and leaves its free transfers setting
// alone, and the page says so.

import type { Entry, EntryPicks } from "../fpl/entry";
import { API_ERRORS, type ApiErrorCode } from "./rivals";
import type { FieldedTeam } from "./saved-squad";
import { POSITION_RULES, SQUAD_SIZE, positionCounts, type PlannerState, type PlayerLookup } from "./tools";

/** GET /api/team/{id} */
export interface TeamAnswer {
  id: number;
  team: string;
  /** "2026-27", from the day the team was entered; null when FPL doesn't say. */
  season: string | null;
  /** The newest gameweek the team has played in. */
  gameweek: number;
  /** The gameweek whose deadline squad this is: the one before, after a Free Hit. */
  squadGameweek: number;
  /** Whether `gameweek` was a Free Hit, so FPL has gone back to the squad before it. */
  freeHit: boolean;
  /** The chip played in `gameweek`, as FPL names it. */
  chip: string | null;
  /** The 15 players in the manager's order: the first 11 start, the rest are the bench in order. */
  picks: number[];
  captain: number | null;
  vice: number | null;
  /** Money in the bank at that deadline, in tenths. */
  bank: number;
  /** Squad value plus bank at that deadline, at the manager's own selling prices, in tenths. */
  value: number;
  /** Transfers made for `squadGameweek`, and the points they cost. */
  transfers: number;
  cost: number;
  /**
   * Every chip the team has played this season, `[chip as FPL names it, gameweek]`, from its history.
   * Left out when that request failed, and by an older API: the chip planner then asks the visitor.
   */
  chips?: [name: string, gameweek: number][];
}

const FREE_HIT = "freehit";

/** Whether a gameweek's picks were a Free Hit, after which FPL restores the squad before it. */
export const isFreeHit = (picks: Pick<EntryPicks, "active_chip">) => picks.active_chip === FREE_HIT;

/** "2026-27" from the day a team was entered. FPL opens a season in July, and a team's id lasts one season. */
export function seasonOfJoined(joined: string | null | undefined): string | null {
  const at = joined ? new Date(joined) : null;
  if (!at || Number.isNaN(at.getTime())) return null;
  const start = at.getUTCMonth() >= 6 ? at.getUTCFullYear() : at.getUTCFullYear() - 1;
  return `${start}-${String((start + 1) % 100).padStart(2, "0")}`;
}

/**
 * The team as the manager set it at the deadline. FPL's picks have its
 * automatic substitutions applied, so each is swapped back.
 */
export function deadlineOrder(picks: EntryPicks): EntryPicks["picks"] {
  const order = [...picks.picks].sort((a, b) => a.position - b.position).map((p) => p.element);
  for (const sub of picks.automatic_subs ?? []) {
    const a = order.indexOf(sub.element_in);
    const b = order.indexOf(sub.element_out);
    if (a >= 0 && b >= 0) [order[a], order[b]] = [order[b], order[a]];
  }
  const byId = new Map(picks.picks.map((p) => [p.element, p]));
  return order.map((id, i) => ({ ...byId.get(id)!, position: i + 1 }));
}

/**
 * The API's answer. `latest` is the picks of the team's newest gameweek; when
 * that was a Free Hit, `before` is the gameweek before it, whose squad FPL
 * has gone back to.
 */
export function teamAnswer(entry: Pick<Entry, "id" | "name" | "joined_time">, gameweek: number, latest: EntryPicks, before?: EntryPicks): TeamAnswer {
  const freeHit = isFreeHit(latest) && before !== undefined;
  const squad = freeHit ? before : latest;
  const picks = deadlineOrder(squad);
  return {
    id: entry.id,
    team: entry.name,
    season: seasonOfJoined(entry.joined_time),
    gameweek,
    squadGameweek: freeHit ? gameweek - 1 : gameweek,
    freeHit,
    chip: latest.active_chip,
    picks: picks.map((p) => p.element),
    captain: picks.find((p) => p.is_captain)?.element ?? null,
    vice: picks.find((p) => p.is_vice_captain)?.element ?? null,
    bank: squad.entry_history.bank,
    value: squad.entry_history.value,
    transfers: squad.entry_history.event_transfers,
    cost: squad.entry_history.event_transfers_cost,
  };
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null;
const isInt = (v: unknown): v is number => Number.isInteger(v);
const isIdOrNull = (v: unknown) => v === null || (isInt(v) && v > 0);

/** Whether a body is the API's answer, and not a page some host sent in its place. */
export const isTeamAnswer = (v: unknown): v is TeamAnswer =>
  isObject(v) &&
  isInt(v.id) &&
  typeof v.team === "string" &&
  (v.season === null || typeof v.season === "string") &&
  isInt(v.gameweek) &&
  isInt(v.squadGameweek) &&
  typeof v.freeHit === "boolean" &&
  (v.chip === null || typeof v.chip === "string") &&
  Array.isArray(v.picks) &&
  v.picks.every((p) => isInt(p) && p > 0) &&
  isIdOrNull(v.captain) &&
  isIdOrNull(v.vice) &&
  isInt(v.bank) &&
  isInt(v.value) &&
  isInt(v.transfers) &&
  isInt(v.cost) &&
  (v.chips === undefined || (Array.isArray(v.chips) && v.chips.every((c) => Array.isArray(c) && typeof c[0] === "string" && isInt(c[1]))));

// ─── Into the planner ───────────────────────────────────────────────────────

export type ImportProblem =
  /** The team is from another season than this build's data: its player ids name other players. */
  | { kind: "season"; season: string }
  /** Players in the team that this build's data doesn't have (signed since it was built). */
  | { kind: "unknown_players"; count: number }
  /** Not a whole, legal squad of 15: nothing safe to load. */
  | { kind: "not_a_squad" };

export type ImportResult = { ok: true; state: PlannerState } | { ok: false; problem: ImportProblem };

const STARTERS = 11;

/**
 * The planner state for an imported team, or why it can't be loaded. Checks
 * the whole answer first: nothing is loaded in part. The planner's own free
 * transfers setting is kept, because FPL doesn't publish a team's.
 */
export function planFromTeam(answer: TeamAnswer, players: PlayerLookup, season: string, current: Pick<PlannerState, "freeTransfers">): ImportResult {
  if (answer.season !== null && answer.season !== season) return { ok: false, problem: { kind: "season", season: answer.season } };
  const unknown = answer.picks.filter((id) => !players.has(id)).length;
  if (unknown > 0) return { ok: false, problem: { kind: "unknown_players", count: unknown } };

  const squad = answer.picks;
  const starters = squad.slice(0, STARTERS);
  const counts = positionCounts(squad, players);
  const inXi = (id: number | null) => id === null || starters.includes(id);
  const whole =
    squad.length === SQUAD_SIZE &&
    new Set(squad).size === SQUAD_SIZE &&
    POSITION_RULES.every((rule) => counts[rule.id] === rule.squad) &&
    answer.bank >= 0 &&
    answer.captain !== answer.vice &&
    inXi(answer.captain) &&
    inXi(answer.vice);
  if (!whole) return { ok: false, problem: { kind: "not_a_squad" } };

  return {
    ok: true,
    state: {
      mode: "transfers",
      squad: [...squad],
      transfers: [],
      starters,
      captain: answer.captain,
      vice: answer.vice,
      bank: answer.bank,
      freeTransfers: current.freeTransfers,
      chip: "none",
    },
  };
}

/** The team as FPL showed it, for the browser to keep with the squad: the live page counts its points from this (saved-squad.ts). */
export const fieldedTeam = (answer: TeamAnswer): FieldedTeam & { picks: number[] } => ({
  gameweek: answer.gameweek,
  freeHit: answer.freeHit,
  chip: answer.chip,
  cost: answer.cost,
  picks: [...answer.picks],
  captain: answer.captain,
});

// ─── What the page says ─────────────────────────────────────────────────────

/** The API's error texts, reworded where rival analysis's wording doesn't fit an import. */
export const IMPORT_ERRORS: Record<ApiErrorCode, string> = {
  ...API_ERRORS,
  no_team_yet: "This team hasn't played a gameweek yet, so FPL has no squad to show. Pick your players by hand for now.",
  unavailable: "The team import can't be reached right now. The planner works without it: pick your players by hand, or try again later.",
};

export function problemText(problem: ImportProblem, season: string): string {
  const slash = (s: string) => s.replace("-", "/");
  switch (problem.kind) {
    case "season":
      return `That team is from the ${slash(problem.season)} season and this page has the ${slash(season)} season's players, so it wasn't loaded: FPL gives ids to new teams and players every season.`;
    case "unknown_players":
      return `${problem.count === 1 ? "One player in that team isn't" : `${problem.count} players in that team aren't`} in this page's data yet (the site's player list is a little behind FPL's), so nothing was loaded. Try again later, or pick your players by hand.`;
    case "not_a_squad":
      return "FPL's answer for that team isn't a full squad of 15, so nothing was loaded. Try again later, or pick your players by hand.";
  }
}

/** The lines shown once a team is loaded. The first is the promise the page must keep plain. */
export function importedLines(answer: Pick<TeamAnswer, "gameweek" | "squadGameweek" | "freeHit">): string[] {
  return [
    `Your team as it was at the Gameweek ${answer.squadGameweek} deadline. Transfers made since then aren't public: add them yourself.`,
    ...(answer.freeHit
      ? [`You played your Free Hit in Gameweek ${answer.gameweek}, and FPL has since gone back to the squad you had before it, so that is the one loaded.`]
      : []),
    "Prices are today's, not your selling prices, which FPL keeps private: the budget can be a little out.",
    "Free transfers aren't public either, so that setting is as you left it. Set it yourself.",
  ];
}
