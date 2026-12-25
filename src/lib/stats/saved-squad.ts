// A visitor's saved squad on the rest of the site: what the home page's "Your
// squad" card says about it, and what it has scored on the live page. Runs in
// the browser on data the build ships. Pure and framework-free.

import { liveTeams, type LiveTeam, type RivalPick, type RivalTeam } from "./rivals";
import {
  cancelTransfer,
  expectedTotal,
  LOW_START_CHANCE,
  overLimitFor,
  resultingSquad,
  SQUAD_SIZE,
  transferSummary,
  type Chip,
  type ExpectedTotal,
  type PlannerState,
  type PlayerLookup,
  type ToolsData,
} from "./tools";

// ─── How old it is ──────────────────────────────────────────────────────────

export interface GameweekDeadline {
  gameweek: number;
  time: string;
}

/** The current gameweek's deadline and the next one's: the next can pass before the site is built again. */
export function nearDeadlines(events: readonly { id: number; deadline_time: string | null; is_current: boolean; is_next: boolean }[]): GameweekDeadline[] {
  return events.flatMap((e) => ((e.is_current || e.is_next) && e.deadline_time ? [{ gameweek: e.id, time: e.deadline_time }] : []));
}

/** The latest deadline that has passed since the squad was saved, or null: its transfers may be missing from the squad. */
export function deadlineSince(savedAt: string | undefined, deadlines: readonly GameweekDeadline[], now: number): GameweekDeadline | null {
  if (savedAt === undefined) return null;
  const at = Date.parse(savedAt);
  const passed = deadlines.filter((d) => Date.parse(d.time) <= now && Date.parse(d.time) > at);
  return passed.sort((a, b) => b.gameweek - a.gameweek)[0] ?? null;
}

/**
 * A saved plan as it stands once a deadline has passed since (deadlineSince): its chip was for that
 * gameweek only, and after a Free Hit FPL gives back the squad from before its transfers.
 */
export function planAfterDeadline(plan: PlannerState, passed: GameweekDeadline | null): PlannerState {
  if (passed === null || plan.chip === "none") return plan;
  const kept = plan.chip === "freehit" ? plan.transfers.reduce((state, t) => cancelTransfer(state, t.out), plan) : plan;
  return { ...kept, chip: "none" };
}

// ─── The home page's card ───────────────────────────────────────────────────

export interface SquadReport {
  /** The gameweek it is about; null when none is left. */
  gameweek: number | null;
  /** The XI's expected points, as the planner adds them up; null when there are none. */
  expected: ExpectedTotal | null;
  /** Points the planned transfers cost, which `expected` doesn't take off. */
  hit: number;
  planned: number;
  /** Players FPL marks as doubtful or out, in the squad's order. */
  flagged: number[];
  /** Starters with a chance of starting under LOW_START_CHANCE. */
  lowStart: number[];
  /** One yellow card from a ban; null when the data doesn't say. */
  nearBan: number[] | null;
  /** Price changes since each player was first saved, in tenths, biggest first; null when those prices weren't kept. */
  prices: { id: number; change: number }[] | null;
  blank: number[];
  double: number[];
  /** What the next transfers have to do when the squad has more than three from a club; null for any other. */
  overLimit: string | null;
  /** Players whose figures are the visitor's own ("Your view"). */
  own: number;
}

/** Null when the squad isn't 15 players this season's data knows. */
export function squadReport(plan: PlannerState, data: ToolsData, savedPrices: readonly (readonly [id: number, price: number])[] | undefined): SquadReport | null {
  const squad = resultingSquad(plan);
  if (squad.length !== SQUAD_SIZE) return null;
  const players = squad.map((id) => data.byId.get(id)!);
  const ids = (keep: (p: (typeof players)[number]) => boolean) => players.filter(keep).map((p) => p.id);
  const matches = (teamId: number) => data.teams.get(teamId)?.fixtures[0]?.length;
  const summary = transferSummary(plan, data.byId);
  const expected = expectedTotal(plan, data.byId);
  const was = new Map(savedPrices);
  return {
    gameweek: data.gameweeks[0] ?? null,
    expected,
    hit: summary.hitCost,
    planned: summary.made,
    flagged: ids((p) => p.availability !== null),
    lowStart: expected?.doubts ?? [],
    nearBan: data.oneBooking ? ids((p) => data.oneBooking!.has(p.id)) : null,
    prices:
      was.size === 0
        ? null
        : players
            .map((p) => ({ id: p.id, change: p.price - (was.get(p.id) ?? p.price) }))
            .filter((p) => p.change !== 0)
            .sort((a, b) => Math.abs(b.change) - Math.abs(a.change) || b.change - a.change),
    blank: ids((p) => matches(p.teamId) === 0),
    double: ids((p) => (matches(p.teamId) ?? 0) > 1),
    overLimit: overLimitFor(plan, data, true),
    own: players.filter((p) => p.own).length,
  };
}

/** "under 60%": the start chance the card points out. */
export const LOW_START_LABEL = `under ${Math.round(LOW_START_CHANCE * 100)}%`;

// ─── The live page ──────────────────────────────────────────────────────────

/** FPL's names for the chips the planner knows. */
const FPL_CHIP: Record<Chip, string | null> = { none: null, wildcard: "wildcard", freehit: "freehit", triple: "3xc", bench: "bboost" };

/** A played chip in words, by FPL's name for it. */
export const LIVE_CHIPS: Readonly<Record<string, string>> = { wildcard: "Wildcard", freehit: "Free Hit", "3xc": "Triple Captain", bboost: "Bench Boost" };

/** The imported team, as the browser keeps it (planner-storage.ts). */
export interface FieldedTeam {
  gameweek: number;
  freeHit: boolean;
  chip: string | null;
  cost: number;
  picks: readonly number[];
  captain: number | null;
}

/**
 * Which squad the gameweek's points are counted for:
 * - imported: the team FPL showed for this very gameweek, chip and hit included.
 * - planned: the squad as saved before the gameweek's deadline, planned transfers, chip and hit included.
 * - later: saved after that deadline, so transfers and a chip planned since are for a later gameweek and left out.
 * - undated: saved before the date was kept, taken as it is.
 */
export type SquadBasis = "imported" | "planned" | "later" | "undated";

export interface GameweekSquad {
  basis: SquadBasis;
  /** In the form rival analysis counts, with FPL's multipliers. */
  team: RivalTeam;
}

function teamOf(ids: readonly number[], starters: ReadonlySet<number>, captain: number | null, chip: string | null, cost: number): RivalTeam {
  const multiplier = (id: number) => (id === captain && starters.has(id) ? (chip === "3xc" ? 3 : 2) : starters.has(id) || chip === "bboost" ? 1 : 0);
  return { entry: 0, team: "Your squad", rank: 0, total: 0, chip, cost, picks: ids.map((id): RivalPick => [id, multiplier(id)]) };
}

/**
 * The squad to count for `gameweek`, or "free-hit" when the saved squad is
 * known not to be the one that played: FPL hands back the squad from before a
 * Free Hit, and that is the one an import loads.
 */
export function squadInGameweek(
  plan: PlannerState,
  saved: { at?: string; team?: FieldedTeam },
  gameweek: number,
  deadline: string | undefined,
  players: PlayerLookup,
): GameweekSquad | "free-hit" {
  const { team } = saved;
  if (team?.gameweek === gameweek) {
    if (team.freeHit) return "free-hit";
    return { basis: "imported", team: teamOf(team.picks, new Set(team.picks.slice(0, 11)), team.captain, team.chip, team.cost) };
  }
  const later = saved.at !== undefined && deadline !== undefined && Date.parse(saved.at) >= Date.parse(deadline);
  if (later) {
    // A player planned in stands where the player he replaces stood.
    const outFor = new Map(plan.transfers.flatMap((t) => (t.in === null ? [] : [[t.in, t.out] as const])));
    const starters = new Set(plan.starters.map((id) => outFor.get(id) ?? id));
    // The armband too: given to a player planned in, it was on the one he replaces.
    const captain = plan.captain === null ? null : (outFor.get(plan.captain) ?? plan.captain);
    return { basis: "later", team: teamOf(plan.squad, starters, captain, null, 0) };
  }
  return {
    basis: saved.at === undefined ? "undated" : "planned",
    team: teamOf(resultingSquad(plan), new Set(plan.starters), plan.captain, FPL_CHIP[plan.chip], transferSummary(plan, players).hitCost),
  };
}

export interface SquadScore extends LiveTeam {
  /** Players whose points count, and how many of them have played. */
  counted: number;
  played: number;
  captainTimes: number;
  /** The bench's points, when they don't count. */
  bench: number;
}

/** The squad's points so far, by rival analysis's own rule (liveTeams). `points` has the players who have played. */
export function squadScore(team: RivalTeam, points: ReadonlyMap<number, number>): SquadScore {
  const [row] = liveTeams({ you: team, rivals: [] }, points);
  const counted = team.picks.filter(([, m]) => m > 0);
  return {
    ...row,
    counted: counted.length,
    played: counted.filter(([id]) => points.has(id)).length,
    captainTimes: team.picks.find(([, m]) => m >= 2)?.[1] ?? 1,
    bench: team.picks.reduce((sum, [id, m]) => sum + (m === 0 ? (points.get(id) ?? 0) : 0), 0),
  };
}
