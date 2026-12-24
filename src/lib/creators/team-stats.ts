// What the tracked managers' real teams say, worked out from the teams file
// (teams.ts). Pure: player ids only, no names.

import type { CreatorCall } from "./calls";
import type { ManagerGameweek, ManagerPick, ManagerTeams } from "./teams";

export interface OwnershipRow {
  element: number;
  /** Managers with the player in their 15. */
  owned: number;
  /** Managers with the player in their starting XI. */
  started: number;
  /** Managers who captained the player. */
  captained: number;
}

export interface ManagerMoves {
  /** Players in this week's 15 who weren't in the team it is compared with. */
  in: number[];
  out: number[];
  /** The gameweek compared with: the week before, or the one before a Free Hit. Null when there is none. */
  against: number | null;
}

export interface ManagerRow {
  id: string;
  entryId: number;
  chip: string | null;
  /** The gameweek's points after any transfer cost. */
  points: number;
  transferCost: number;
  totalPoints: number;
  overallRank: number | null;
  captain: number | null;
  vice: number | null;
  moves: ManagerMoves;
}

export interface TransferCount {
  element: number;
  count: number;
}

export interface TeamStats {
  gameweek: number;
  /** Managers with a team this gameweek. */
  managers: number;
  rows: ManagerRow[];
  /** Every player anyone owns, most owned first. */
  ownership: OwnershipRow[];
  /** What they bought and sold this week, most first. Free Hit teams are left out: they're undone next week. */
  bought: TransferCount[];
  sold: TransferCount[];
  /** Managers whose moves are counted in bought and sold. */
  movers: number;
}

const squad = (gw: ManagerGameweek) => new Set(gw.picks.map((p) => p.element));

type Gameweeks = Readonly<Record<string, ManagerGameweek>>;

/**
 * The gameweek whose squad a manager really held in this one: this one, or the
 * last before it that wasn't a Free Hit, since a Free Hit team is handed back
 * a week later. Null when a team on the way is missing: an older squad would
 * be a guess.
 */
export function standingGameweek(gameweeks: Gameweeks, gameweek: number): number | null {
  for (let gw = gameweek; gw >= 1; gw--) {
    const team = gameweeks[gw];
    if (!team) return null;
    if (team.chip !== "freehit") return gw;
  }
  return null;
}

/** The squad a manager really held in a gameweek (see standingGameweek), or null when it isn't known. */
export function standingSquad(gameweeks: Gameweeks, gameweek: number): Set<number> | null {
  const gw = standingGameweek(gameweeks, gameweek);
  return gw === null ? null : squad(gameweeks[gw]);
}

/** The team this week's is compared with: last week's, or the last one before it that wasn't a Free Hit. */
export function comparisonGameweek(gameweeks: Gameweeks, gameweek: number): number | null {
  return standingGameweek(gameweeks, gameweek - 1);
}

export function movesOf(gameweeks: Gameweeks, gameweek: number): ManagerMoves {
  const now = gameweeks[gameweek];
  const against = comparisonGameweek(gameweeks, gameweek);
  if (!now || against === null) return { in: [], out: [], against: null };
  const before = squad(gameweeks[against]);
  const current = squad(now);
  return {
    in: [...current].filter((e) => !before.has(e)).sort((a, b) => a - b),
    out: [...before].filter((e) => !current.has(e)).sort((a, b) => a - b),
    against,
  };
}

const byCount = <T extends { element: number }>(count: (row: T) => number) => (a: T, b: T) =>
  count(b) - count(a) || a.element - b.element;

function tally(lists: readonly (readonly number[])[]): TransferCount[] {
  const counts = new Map<number, number>();
  for (const list of lists) for (const element of list) counts.set(element, (counts.get(element) ?? 0) + 1);
  return [...counts].map(([element, count]) => ({ element, count })).sort(byCount((r) => r.count));
}

/** What counting a team needs: who was picked, and with what multiplier. */
export interface FieldedTeam {
  picks: readonly Pick<ManagerPick, "element" | "multiplier">[];
}

/** Adds one fielded team to the counts. */
function countTeam(rows: Map<number, OwnershipRow>, team: FieldedTeam): void {
  for (const pick of team.picks) {
    const row = rows.get(pick.element) ?? { element: pick.element, owned: 0, started: 0, captained: 0 };
    row.owned += 1;
    if (pick.multiplier > 0) row.started += 1;
    // The armband moves to the vice when the captain doesn't play: the multiplier says who really had it.
    if (pick.multiplier >= 2) row.captained += 1;
    rows.set(pick.element, row);
  }
}

const byOwnership = (a: OwnershipRow, b: OwnershipRow) =>
  b.owned - a.owned || b.started - a.started || b.captained - a.captained || a.element - b.element;

/** Ownership across any set of teams (a mini-league's, say), most owned first. */
export function countOwnership(teams: readonly FieldedTeam[]): OwnershipRow[] {
  const rows = new Map<number, OwnershipRow>();
  for (const team of teams) countTeam(rows, team);
  return [...rows.values()].sort(byOwnership);
}

export function teamStats(teams: ManagerTeams): TeamStats {
  const { gameweek } = teams;
  const rows: ManagerRow[] = [];
  const ownership = new Map<number, OwnershipRow>();

  for (const manager of teams.managers) {
    const team = manager.gameweeks[gameweek];
    if (!team) continue;
    countTeam(ownership, team);
    rows.push({
      id: manager.id,
      entryId: manager.entryId,
      chip: team.chip,
      points: team.points - team.transferCost,
      transferCost: team.transferCost,
      totalPoints: team.totalPoints,
      overallRank: team.overallRank,
      captain: team.picks.find((p) => p.captain)?.element ?? null,
      vice: team.picks.find((p) => p.vice)?.element ?? null,
      moves: movesOf(manager.gameweeks, gameweek),
    });
  }

  const movers = rows.filter((r) => r.chip !== "freehit" && r.moves.against !== null);
  return {
    gameweek,
    managers: rows.length,
    rows,
    ownership: [...ownership.values()].sort(byOwnership),
    bought: tally(movers.map((r) => r.moves.in)),
    sold: tally(movers.map((r) => r.moves.out)),
    movers: movers.length,
  };
}

// ─── Ownership over the season ──────────────────────────────────────────────

export interface OwnershipWeek {
  gameweek: number;
  /** Managers with a team that week. */
  managers: number;
  /** The teams as fielded, Free Hits included, most owned first. */
  rows: OwnershipRow[];
  /** Managers whose standing squad is known: `managers`, less any Free Hit with no known squad under it. */
  holders: number;
  /** How many of those hold each player, a Free Hit counting as the squad it is handed back for. */
  held: ReadonlyMap<number, number>;
}

/**
 * Every gameweek anyone has a team for, oldest first. `rows` is what was
 * fielded that week (who started, who had the armband); `held` is what the
 * managers own from week to week, which is the one to follow over time.
 */
export function ownershipHistory(teams: ManagerTeams): OwnershipWeek[] {
  const weeks: OwnershipWeek[] = [];
  for (let gameweek = 1; gameweek <= teams.gameweek; gameweek++) {
    const rows = new Map<number, OwnershipRow>();
    const held = new Map<number, number>();
    let managers = 0;
    let holders = 0;
    for (const manager of teams.managers) {
      const team = manager.gameweeks[gameweek];
      if (!team) continue;
      managers += 1;
      countTeam(rows, team);
      const standing = standingSquad(manager.gameweeks, gameweek);
      if (!standing) continue;
      holders += 1;
      for (const element of standing) held.set(element, (held.get(element) ?? 0) + 1);
    }
    if (managers > 0) weeks.push({ gameweek, managers, rows: [...rows.values()].sort(byOwnership), holders, held });
  }
  return weeks;
}

export interface OwnershipMover {
  element: number;
  /** Managers with the player at each end. */
  before: number;
  after: number;
}

export interface OwnershipMovers {
  /** The gameweeks compared. */
  from: number;
  to: number;
  /** Managers counted: those whose squad is known at both ends. */
  managers: number;
  /** Biggest change first. */
  rising: OwnershipMover[];
  falling: OwnershipMover[];
}

/** How far back the movers look. */
export const MOVERS_WEEKS = 4;

/**
 * The players whose ownership among the managers changed most between the
 * newest gameweek and `weeks` earlier (Gameweek 1 when the season is younger
 * than that). Null when there is nothing to compare.
 *
 * A Free Hit team lasts one week, so counting it would show a dozen players
 * leaving and coming back that nobody sold. A manager on a Free Hit at either
 * end counts with the squad they held before it. Only managers known at both
 * ends count, so someone joining late doesn't look like a rise.
 */
export function ownershipMovers(teams: ManagerTeams, weeks: number = MOVERS_WEEKS): OwnershipMovers | null {
  const to = teams.gameweek;
  const from = Math.max(1, to - weeks);
  if (from >= to) return null;
  const counts = new Map<number, OwnershipMover>();
  const add = (elements: Set<number>, end: "before" | "after") => {
    for (const element of elements) {
      const row = counts.get(element) ?? { element, before: 0, after: 0 };
      row[end] += 1;
      counts.set(element, row);
    }
  };
  let managers = 0;
  for (const manager of teams.managers) {
    // A manager with no team this week isn't counted, as in teamStats.
    const before = standingSquad(manager.gameweeks, from);
    const after = standingSquad(manager.gameweeks, to);
    if (!before || !after) continue;
    managers += 1;
    add(before, "before");
    add(after, "after");
  }
  if (managers === 0) return null;
  const change = (m: OwnershipMover) => m.after - m.before;
  const rows = [...counts.values()];
  return {
    from,
    to,
    managers,
    rising: rows.filter((m) => change(m) > 0).sort((a, b) => change(b) - change(a) || b.after - a.after || a.element - b.element),
    falling: rows.filter((m) => change(m) < 0).sort((a, b) => change(a) - change(b) || b.before - a.before || a.element - b.element),
  };
}

export interface FirstMover {
  /** The manager's id. */
  id: string;
  /** The gameweek they first had the player. */
  first: number;
  /** The gameweek they last brought the player in, if they still own them: later than `first` if they sold and bought back. Null when they've since sold. */
  since: number | null;
}

/**
 * Every manager who has held a player this season and when they first did,
 * earliest first (equal weeks in the file's order). A Free Hit doesn't count as
 * buying or selling. A week with no known squad is skipped over, so a player
 * held on both sides of it was held throughout.
 *
 * It answers for any player, but means most for one that many of them now own:
 * check ownershipMovers or teamStats first.
 */
export function firstMovers(teams: ManagerTeams, element: number): FirstMover[] {
  return teams.managers
    .flatMap((manager): FirstMover[] => {
      let first: number | null = null;
      let since: number | null = null;
      for (let gw = 1; gw <= teams.gameweek; gw++) {
        const held = standingSquad(manager.gameweeks, gw);
        if (!held) continue;
        if (!held.has(element)) since = null;
        else {
          first ??= gw;
          since ??= gw;
        }
      }
      return first === null ? [] : [{ id: manager.id, first, since }];
    })
    .sort((a, b) => a.first - b.first);
}

export interface SaidAndDid {
  creatorId: string;
  status: CreatorCall["status"];
  /** Moves they named that they made, and named but didn't make. */
  made: { in: number[]; out: number[] };
  notMade: { in: number[]; out: number[] };
  /** Moves they made without naming them. */
  unannounced: { in: number[]; out: number[] };
  /** Null when they named no captain. */
  captain: { said: number; did: number | null; same: boolean } | null;
  /** They did everything they named, and nothing else. */
  asSaid: boolean;
}

/**
 * Sets a creator's call beside the team they actually fielded. A Wildcard or
 * Free Hit changes the whole squad, so nothing they named can be "unannounced"
 * or "not made" in a useful sense: those weeks return null.
 */
export function saidAndDid(call: CreatorCall, row: ManagerRow): SaidAndDid | null {
  if (row.moves.against === null || row.chip === "wildcard" || row.chip === "freehit") return null;
  if (call.chip === "wildcard" || call.chip === "freehit") return null;
  const saidIn = call.transfersIn.map((p) => p.id);
  const saidOut = call.transfersOut.map((p) => p.id);
  const didIn = new Set(row.moves.in);
  const didOut = new Set(row.moves.out);
  const split = (said: number[], did: Set<number>) => ({
    made: said.filter((e) => did.has(e)),
    notMade: said.filter((e) => !did.has(e)),
    unannounced: [...did].filter((e) => !said.includes(e)),
  });
  const ins = split(saidIn, didIn);
  const outs = split(saidOut, didOut);
  const captain = call.captain ? { said: call.captain.id, did: row.captain, same: call.captain.id === row.captain } : null;
  return {
    creatorId: call.creatorId,
    status: call.status,
    made: { in: ins.made, out: outs.made },
    notMade: { in: ins.notMade, out: outs.notMade },
    unannounced: { in: ins.unannounced, out: outs.unannounced },
    captain,
    asSaid:
      ins.notMade.length + outs.notMade.length + ins.unannounced.length + outs.unannounced.length === 0 && (captain?.same ?? true),
  };
}

// ─── The season so far ──────────────────────────────────────────────────────

export interface SeasonRow {
  id: string;
  entryId: number;
  /** Gameweeks played. */
  played: number;
  totalPoints: number;
  overallRank: number | null;
  /** Their gameweek points (after hits) minus the game's average, summed and per gameweek. */
  aboveAverage: number;
  aboveAveragePerWeek: number;
  /** Gameweeks they beat the game's average. */
  weeksAbove: number;
  /** Their best gameweek, after hits. */
  best: { gameweek: number; points: number } | null;
  /** Points spent on extra transfers. */
  hits: number;
  benchPoints: number;
  chips: { name: string; gameweek: number }[];
  /** Overall rank `RANK_TREND_WEEKS` gameweeks ago minus rank now: positive is a climb. Null without both ranks. */
  rankGain: number | null;
  /** Earlier seasons played, top-10k finishes among them, and the best finish. */
  past: { seasons: number; top10k: number; bestRank: number | null };
}

/** How far back the rank trend looks. */
export const RANK_TREND_WEEKS = 4;

/**
 * Each manager's season from their history, best overall rank first. `averages`
 * is the game's average score by gameweek (FPL's `average_entry_score`);
 * a gameweek without one is left out of the comparison with the average.
 */
export function seasonStats(teams: ManagerTeams, averages: ReadonlyMap<number, number>): SeasonRow[] {
  return teams.managers
    .filter((m) => m.season.length > 0)
    .map((m): SeasonRow => {
      const weeks = m.season;
      const last = weeks[weeks.length - 1];
      const net = (w: (typeof weeks)[number]) => w.points - w.transferCost;
      const compared = weeks.filter((w) => averages.has(w.gameweek));
      const above = compared.reduce((sum, w) => sum + net(w) - averages.get(w.gameweek)!, 0);
      const best = weeks.reduce<(typeof weeks)[number] | null>((b, w) => (b === null || net(w) > net(b) ? w : b), null);
      const before = weeks.find((w) => w.gameweek === last.gameweek - RANK_TREND_WEEKS);
      const ranks = m.past.flatMap((p) => (p.rank === null ? [] : [p.rank]));
      return {
        id: m.id,
        entryId: m.entryId,
        played: weeks.length,
        totalPoints: last.totalPoints,
        overallRank: last.overallRank,
        aboveAverage: above,
        aboveAveragePerWeek: compared.length ? above / compared.length : 0,
        weeksAbove: compared.filter((w) => net(w) > averages.get(w.gameweek)!).length,
        best: best ? { gameweek: best.gameweek, points: net(best) } : null,
        hits: weeks.reduce((sum, w) => sum + w.transferCost, 0),
        benchPoints: weeks.reduce((sum, w) => sum + w.benchPoints, 0),
        chips: weeks.flatMap((w) => (w.chip ? [{ name: w.chip, gameweek: w.gameweek }] : [])),
        rankGain: before?.overallRank != null && last.overallRank != null ? before.overallRank - last.overallRank : null,
        past: { seasons: m.past.length, top10k: ranks.filter((r) => r <= 10_000).length, bestRank: ranks.length ? Math.min(...ranks) : null },
      };
    })
    .sort((a, b) => (a.overallRank ?? Infinity) - (b.overallRank ?? Infinity) || b.totalPoints - a.totalPoints || a.id.localeCompare(b.id));
}
