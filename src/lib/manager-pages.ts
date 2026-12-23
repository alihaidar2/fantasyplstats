// The Elite teams page's view model: what the tracked managers really own,
// captain and changed this gameweek, beside overall ownership, and whether the
// creators among them did what they said. Pure; relative imports, not `@/`,
// so the Vitest tests can import it.

import { signed, type PageCount, type PagePlayer } from "./creator-pages";
import type { CreatorCallsFile } from "./creators/calls";
import { MANAGERS } from "./creators/managers";
import { firstMovers, ownershipHistory, ownershipMovers, RANK_TREND_WEEKS, saidAndDid, seasonStats, teamStats, type OwnershipMover, type TransferCount } from "./creators/team-stats";
import type { ManagerTeams } from "./creators/teams";
import type { Snapshot } from "./fpl";
import { seasonOf } from "./recap/context";
import { formatSeason } from "./recaps";
import { managerPath, playerPath } from "./site";
import { pickMaxWeightSquad, pickStartingXI, SQUAD_SIZE } from "./stats/players-hub/template";
import type { EliteOwnership } from "./stats/squad-vs-elite";

export interface OwnedPlayer extends PagePlayer {
  club: string;
  position: string;
  /** Managers who own the player, and that as a share of them, 0 to 100. */
  count: number;
  elite: number;
  /** FPL's overall ownership, 0 to 100 (one decimal). */
  overall: number;
  /** elite - overall, as "+42" or "−12" (whole points), and its sign. */
  gap: string;
  gapSign: -1 | 0 | 1;
  started: number;
  captained: number;
}

export interface ManagerLine {
  id: string;
  /** Their page on this site. */
  path: string;
  name: string;
  /** Their team on the FPL site for this gameweek. */
  url: string;
  points: number;
  /** Points taken for extra transfers (0 for none). */
  hit: number;
  /** "12,140", or null before FPL ranks them. */
  rank: string | null;
  chip: string | null;
  captain: PagePlayer | null;
  in: PagePlayer[];
  out: PagePlayer[];
}

export interface SaidDidLine {
  /** The manager's id (managers.ts). */
  id: string;
  creator: string;
  status: "final" | "provisional";
  /** "Did what they said", "Changed plans", ... */
  verdict: string;
  asSaid: boolean;
  made: string | null;
  notMade: string | null;
  unannounced: string | null;
  captain: string | null;
}

export interface SeasonLine {
  id: string;
  path: string;
  name: string;
  url: string;
  rank: string | null;
  total: number;
  /** Points a gameweek above the game's average: "+12.4". */
  perWeek: string;
  perWeekSign: -1 | 0 | 1;
  /** "14 of 16": gameweeks above the average. */
  weeksAbove: string;
  /** "GW9, 104". */
  best: string | null;
  hits: number;
  /** "TC3, WC6" (chip code and gameweek), or null. */
  chips: string | null;
  /** Places climbed over the last few gameweeks: "+42,000" or "−8,000"; null without both ranks. */
  rankGain: string | null;
  rankGainSign: -1 | 0 | 1;
  /** "9 seasons, 3 top-10k, best 1,200", or null for a first season. */
  record: string | null;
}

export interface TemplatePlayer extends PagePlayer {
  club: string;
  /** Managers who own the player. */
  count: number;
  captain: boolean;
}

/** The valid 15 these managers own most, with its most-owned XI. */
export interface EliteTemplate {
  /** The XI by line, goalkeeper first. */
  lines: { label: string; players: TemplatePlayer[] }[];
  bench: TemplatePlayer[];
  /** "3-5-2". */
  formation: string;
  /** "£99.8m": the 15 at today's prices. */
  cost: string;
}

/** A player more or fewer of the managers own than a few gameweeks ago. */
export interface OwnershipShift extends PagePlayer {
  club: string;
  /** Managers with the player then and now. */
  before: number;
  after: number;
  /** For a riser: the managers who have held them longest, and since when. Null for a faller. */
  first: { gameweek: number; managers: { name: string; path: string }[]; /** How many more moved that same gameweek. */ more: number } | null;
}

export interface OwnershipShifts {
  /** The gameweeks compared, and the managers counted at both ends. */
  from: number;
  to: number;
  managers: number;
  rising: OwnershipShift[];
  falling: OwnershipShift[];
}

/**
 * Ownership by gameweek, compact enough to ship to a chart. A Free Hit counts
 * as the squad it is handed back for, as in the shifts.
 */
export interface OwnershipTrend {
  /** Oldest first; one that nobody has a team for is left out. */
  gameweeks: number[];
  /** Managers counted in each of those gameweeks. */
  managers: number[];
  /** [element, managers with the player in each gameweek], for players at least two of them held at once; most owned now first. */
  players: (readonly [element: number, counts: number[]])[];
}

export interface TeamsPage {
  seasonLabel: string;
  gameweek: number;
  /** When the teams were fetched. */
  updated: string;
  managers: number;
  /** Players at least two of them own, most owned first. */
  owned: OwnedPlayer[];
  /** Owned far more by these managers than overall, and far less (widely owned players few of them have). */
  backed: OwnedPlayer[];
  avoided: OwnedPlayer[];
  /** Who they've moved to and from over the last few gameweeks; null when nothing changed or there is nothing to compare. */
  shifts: OwnershipShifts | null;
  ownershipTrend: OwnershipTrend;
  captains: PageCount[];
  bought: PageCount[];
  sold: PageCount[];
  /** Managers whose moves are counted (Free Hit teams aren't). */
  movers: number;
  lines: ManagerLine[];
  saidDid: SaidDidLine[];
  /** Null when their players can't fill a valid squad. */
  template: EliteTemplate | null;
  /** Each manager's season so far, best rank first; empty without their histories. */
  season: SeasonLine[];
  /** How many gameweeks the rank trend covers. */
  trendWeeks: number;
  /** Every owned player as tuples, for the browser's "your squad" comparison. */
  ownership: EliteOwnership;
}

const POSITIONS: Record<number, string> = { 1: "GKP", 2: "DEF", 3: "MID", 4: "FWD" };
const CHIPS: Record<string, string> = { wildcard: "Wildcard", freehit: "Free Hit", bboost: "Bench Boost", "3xc": "Triple Captain" };
/** Short codes for the season table, where a manager may have played four: "WC6" is a Wildcard in Gameweek 6. */
const CHIP_CODES: Record<string, string> = { wildcard: "WC", freehit: "FH", bboost: "BB", "3xc": "TC" };
const RANK = new Intl.NumberFormat("en-GB");

/** How many players the "backed" and "avoided" lists and the transfer lists hold. */
export const TEAMS_LIST_LENGTH = 6;
/** How many first movers are named for a riser. */
export const FIRST_MOVERS_NAMED = 3;
/** A widely owned player counts as avoided only above this overall ownership. */
export const AVOIDED_MIN_OVERALL = 15;

/**
 * The page's data, or null when there is nothing to show: no file, a file from
 * another season, or no manager with a team.
 */
export function buildTeamsPage(
  snapshot: Pick<Snapshot, "bootstrap" | "generatedAt">,
  teams: ManagerTeams | null,
  calls: readonly CreatorCallsFile[] = [],
): TeamsPage | null {
  if (!teams || teams.season !== seasonOf(snapshot)) return null;
  const stats = teamStats(teams);
  if (stats.managers === 0) return null;

  const elements = new Map(snapshot.bootstrap.elements.map((e) => [e.id, e]));
  const clubs = new Map(snapshot.bootstrap.teams.map((t) => [t.id, t.short_name]));
  const names = new Map(MANAGERS.map((m) => [m.id, m.name]));
  const player = (id: number): PagePlayer => {
    const e = elements.get(id);
    return e ? { name: e.web_name, path: playerPath(id) } : { name: `Player ${id}`, path: null };
  };
  const share = (count: number, base: number) => (base > 0 ? Math.round((count / base) * 100) : 0);

  const ownedById = new Map(stats.ownership.map((o) => [o.element, o]));
  const ownedPlayer = (id: number): OwnedPlayer => {
    const e = elements.get(id);
    const o = ownedById.get(id);
    const elite = share(o?.owned ?? 0, stats.managers);
    const overall = e ? Number(e.selected_by_percent) || 0 : 0;
    const gap = Math.round(elite - overall);
    return {
      ...player(id),
      club: e ? (clubs.get(e.team) ?? "") : "",
      position: e ? (POSITIONS[e.element_type] ?? "") : "",
      count: o?.owned ?? 0,
      elite,
      overall,
      gap: signed(gap),
      gapSign: Math.sign(gap) as -1 | 0 | 1,
      started: o?.started ?? 0,
      captained: o?.captained ?? 0,
    };
  };

  const everyone = stats.ownership.map((o) => ownedPlayer(o.element));
  const gapOf = (p: OwnedPlayer) => p.elite - p.overall;
  const backed = [...everyone].filter((p) => p.count >= 2 && gapOf(p) > 0).sort((a, b) => gapOf(b) - gapOf(a) || a.name.localeCompare(b.name));
  // Widely owned players few of these managers have: they may own none, so start from FPL's list.
  const avoided = snapshot.bootstrap.elements
    .filter((e) => (Number(e.selected_by_percent) || 0) >= AVOIDED_MIN_OVERALL)
    .map((e) => ownedPlayer(e.id))
    .filter((p) => gapOf(p) < 0)
    .sort((a, b) => gapOf(a) - gapOf(b) || a.name.localeCompare(b.name));

  const counts = (rows: readonly TransferCount[], base: number): PageCount[] =>
    rows.slice(0, TEAMS_LIST_LENGTH).map((r) => ({ ...player(r.element), count: r.count, percent: share(r.count, base) }));

  const movers = ownershipMovers(teams);
  const shift = (m: OwnershipMover, rising: boolean): OwnershipShift => {
    const e = elements.get(m.element);
    const owners = rising ? firstMovers(teams, m.element).flatMap(({ id, since }) => (since === null ? [] : [{ id, since }])) : [];
    // Since they last brought them in: someone who had them in August and only bought them back now didn't move first.
    const gameweek = Math.min(...owners.map((o) => o.since));
    const first = owners.filter((o) => o.since === gameweek);
    return {
      ...player(m.element),
      club: e ? (clubs.get(e.team) ?? "") : "",
      before: m.before,
      after: m.after,
      first: first.length
        ? {
            gameweek,
            managers: first.slice(0, FIRST_MOVERS_NAMED).map((o) => ({ name: names.get(o.id) ?? o.id, path: managerPath(o.id) })),
            more: Math.max(0, first.length - FIRST_MOVERS_NAMED),
          }
        : null,
    };
  };
  const shifts: OwnershipShifts | null =
    movers && movers.rising.length + movers.falling.length > 0
      ? {
          from: movers.from,
          to: movers.to,
          managers: movers.managers,
          rising: movers.rising.slice(0, TEAMS_LIST_LENGTH).map((m) => shift(m, true)),
          falling: movers.falling.slice(0, TEAMS_LIST_LENGTH).map((m) => shift(m, false)),
        }
      : null;

  const history = ownershipHistory(teams);
  const everHeld = [...new Set(history.flatMap((w) => [...w.held].filter(([, count]) => count >= 2).map(([element]) => element)))];
  const ownershipTrend: OwnershipTrend = {
    gameweeks: history.map((w) => w.gameweek),
    managers: history.map((w) => w.holders),
    players: everHeld
      .map((element) => [element, history.map((w) => w.held.get(element) ?? 0)] as const)
      .sort(([a, x], [b, y]) => y[y.length - 1] - x[x.length - 1] || a - b),
  };

  const order = new Map(MANAGERS.map((m, i) => [m.id, i]));
  const rows = [...stats.rows].sort((a, b) => (a.overallRank ?? Infinity) - (b.overallRank ?? Infinity) || (order.get(a.id) ?? 99) - (order.get(b.id) ?? 99));

  const file = calls.find((f) => f.season === teams.season && f.gameweek === teams.gameweek);
  const list = (ids: readonly number[]) => (ids.length ? ids.map((id) => player(id).name).join(", ") : null);
  const moves = (m: { in: number[]; out: number[] }) => {
    const parts = [m.out.length ? `out ${list(m.out)}` : null, m.in.length ? `in ${list(m.in)}` : null].filter(Boolean);
    return parts.length ? parts.join("; ") : null;
  };
  const saidDid = (file?.calls ?? []).flatMap((call): SaidDidLine[] => {
    const manager = MANAGERS.find((m) => m.creatorId === call.creatorId);
    const row = manager && stats.rows.find((r) => r.id === manager.id);
    const result = row ? saidAndDid(call, row) : null;
    if (!result) return [];
    const strayed = result.notMade.in.length + result.notMade.out.length + result.unannounced.in.length + result.unannounced.out.length;
    return [
      {
        id: manager!.id,
        creator: manager!.name,
        status: call.status,
        asSaid: result.asSaid,
        verdict: result.asSaid ? "Did what they said" : strayed ? "Changed plans" : "Changed captain",
        made: moves(result.made),
        notMade: moves(result.notMade),
        unannounced: moves(result.unannounced),
        captain: result.captain
          ? result.captain.same
            ? `${player(result.captain.said).name}, as said`
            : `said ${player(result.captain.said).name}, went ${result.captain.did ? player(result.captain.did).name : "without one"}`
          : null,
      },
    ];
  });

  // The template: the valid squad with the most combined ownership among these managers.
  // Starts, then points, settle ties, so each weight is ownership first.
  const candidates = stats.ownership
    .flatMap((o) => {
      const element = elements.get(o.element);
      return element && element.status !== "u" && element.element_type >= 1 && element.element_type <= 4 ? [{ element, o }] : [];
    })
    .sort((a, b) => b.o.owned - a.o.owned || b.o.started - a.o.started || b.element.total_points - a.element.total_points || a.element.id - b.element.id);
  const scale = (SQUAD_SIZE + 1) * (candidates.length + 1);
  const picked = pickMaxWeightSquad(candidates.map((c, rank) => ({ element: c.element, weight: c.o.owned * scale + (candidates.length - rank) })));
  let template: EliteTemplate | null = null;
  if (picked) {
    const rank = new Map(candidates.map((c, i) => [c.element.id, i]));
    const squad = [...picked].sort((a, b) => rank.get(a.id)! - rank.get(b.id)!);
    const { starting, bench } = pickStartingXI(squad);
    const topCaptain = [...stats.ownership].sort((a, b) => b.captained - a.captained || a.element - b.element)[0];
    const captainId = topCaptain && topCaptain.captained > 0 ? topCaptain.element : null;
    const toPlayer = (e: (typeof squad)[number]): TemplatePlayer => ({
      ...player(e.id),
      club: clubs.get(e.team) ?? "",
      count: ownedById.get(e.id)?.owned ?? 0,
      captain: e.id === captainId,
    });
    const lines = [1, 2, 3, 4].map((type) => ({
      label: ["Goalkeeper", "Defenders", "Midfielders", "Forwards"][type - 1],
      players: starting.filter((e) => e.element_type === type).map(toPlayer),
    }));
    template = {
      lines,
      bench: bench.map(toPlayer),
      formation: lines.slice(1).map((l) => l.players.length).join("-"),
      cost: `£${(squad.reduce((sum, e) => sum + e.now_cost, 0) / 10).toFixed(1)}m`,
    };
  }

  const averages = new Map(
    snapshot.bootstrap.events.filter((e) => e.finished && e.average_entry_score > 0).map((e) => [e.id, e.average_entry_score]),
  );
  const season = seasonStats(teams, averages).map((r): SeasonLine => {
    const compared = [...averages.keys()].filter((gw) => gw <= r.played).length;
    return {
      id: r.id,
      path: managerPath(r.id),
      name: names.get(r.id) ?? r.id,
      url: `https://fantasy.premierleague.com/entry/${r.entryId}/history`,
      rank: r.overallRank === null ? null : RANK.format(r.overallRank),
      total: r.totalPoints,
      perWeek: signed(r.aboveAveragePerWeek),
      perWeekSign: Math.sign(Math.round(r.aboveAveragePerWeek * 10)) as -1 | 0 | 1,
      weeksAbove: `${r.weeksAbove} of ${compared}`,
      best: r.best ? `GW${r.best.gameweek}, ${r.best.points}` : null,
      hits: r.hits,
      chips: r.chips.length ? r.chips.map((c) => `${CHIP_CODES[c.name] ?? c.name}${c.gameweek}`).join(", ") : null,
      rankGain: r.rankGain === null ? null : `${r.rankGain > 0 ? "+" : r.rankGain < 0 ? "−" : ""}${RANK.format(Math.abs(r.rankGain))}`,
      rankGainSign: r.rankGain === null ? 0 : (Math.sign(r.rankGain) as -1 | 0 | 1),
      record: r.past.seasons
        ? [
            `${r.past.seasons} ${r.past.seasons === 1 ? "season" : "seasons"}`,
            `${r.past.top10k} top-10k`,
            r.past.bestRank !== null ? `best ${RANK.format(r.past.bestRank)}` : null,
          ]
            .filter(Boolean)
            .join(", ")
        : null,
    };
  });

  return {
    seasonLabel: formatSeason(teams.season),
    gameweek: teams.gameweek,
    template,
    season,
    trendWeeks: RANK_TREND_WEEKS,
    updated: teams.generatedAt,
    managers: stats.managers,
    owned: everyone.filter((p) => p.count >= 2),
    backed: backed.slice(0, TEAMS_LIST_LENGTH),
    avoided: avoided.slice(0, TEAMS_LIST_LENGTH),
    shifts,
    ownershipTrend,
    captains: stats.ownership
      .filter((o) => o.captained > 0)
      .sort((a, b) => b.captained - a.captained || a.element - b.element)
      .slice(0, TEAMS_LIST_LENGTH)
      .map((o) => ({ ...player(o.element), count: o.captained, percent: share(o.captained, stats.managers) })),
    bought: counts(stats.bought, stats.movers),
    sold: counts(stats.sold, stats.movers),
    movers: stats.movers,
    lines: rows.map((r) => ({
      id: r.id,
      path: managerPath(r.id),
      name: names.get(r.id) ?? r.id,
      url: `https://fantasy.premierleague.com/entry/${r.entryId}/event/${teams.gameweek}`,
      points: r.points,
      hit: r.transferCost,
      rank: r.overallRank === null ? null : RANK.format(r.overallRank),
      chip: r.chip ? (CHIPS[r.chip] ?? r.chip) : null,
      captain: r.captain === null ? null : player(r.captain),
      in: r.moves.in.map(player),
      out: r.moves.out.map(player),
    })),
    saidDid,
    ownership: { gameweek: teams.gameweek, managers: stats.managers, owned: stats.ownership.map((o) => [o.element, o.owned, o.captained] as const) },
  };
}

/** How one player stands among the tracked managers, for their page. */
export interface EliteStanding {
  owned: number;
  captained: number;
  managers: number;
  gameweek: number;
}

/**
 * Every owned player's standing among the tracked managers, by player id, or
 * null when there is nothing to show (as buildTeamsPage). Players nobody owns
 * aren't in the map: read a miss as 0 of `managers`.
 */
export function eliteStandings(
  snapshot: Pick<Snapshot, "bootstrap" | "generatedAt">,
  teams: ManagerTeams | null,
): { managers: number; gameweek: number; byPlayer: Map<number, EliteStanding> } | null {
  if (!teams || teams.season !== seasonOf(snapshot)) return null;
  const stats = teamStats(teams);
  if (stats.managers === 0) return null;
  const { managers, gameweek } = stats;
  return {
    managers,
    gameweek,
    byPlayer: new Map(stats.ownership.map((o) => [o.element, { owned: o.owned, captained: o.captained, managers, gameweek }])),
  };
}

/** The home page's panel: what the tracked managers bought and sold this gameweek. */
export interface EliteMoves {
  gameweek: number;
  managers: number;
  bought: PageCount[];
  sold: PageCount[];
}

/** How many players each side of the home panel lists. */
export const HOME_ELITE_LENGTH = 3;

export function eliteMoves(page: TeamsPage | null): EliteMoves | null {
  if (!page || (page.bought.length === 0 && page.sold.length === 0)) return null;
  return {
    gameweek: page.gameweek,
    managers: page.movers,
    bought: page.bought.slice(0, HOME_ELITE_LENGTH),
    sold: page.sold.slice(0, HOME_ELITE_LENGTH),
  };
}

// ─── One manager's page ─────────────────────────────────────────────────────

export interface SquadPlayer extends PagePlayer {
  club: string;
  captain: boolean;
  vice: boolean;
  /** How many of the tracked managers own the player. */
  count: number;
}

export interface ManagerWeekLine {
  gameweek: number;
  /** Points after any hit. */
  points: number;
  /** Against the game's average that week: "+12"; null without an average. */
  diff: string | null;
  diffSign: -1 | 0 | 1;
  rank: string | null;
  /** "WC", "FH", "BB", "TC", or null. */
  chip: string | null;
  hit: number;
}

export interface ManagerPage {
  id: string;
  name: string;
  seasonLabel: string;
  gameweek: number;
  managers: number;
  /** This gameweek: rank, points, chip, captain and moves. */
  line: ManagerLine;
  /** Their XI by line (goalkeeper first) and bench, in their own order. */
  squad: { label: string; players: SquadPlayer[] }[];
  bench: SquadPlayer[];
  /** "4-4-2". */
  formation: string;
  season: SeasonLine | null;
  /** Newest first. */
  weeks: ManagerWeekLine[];
  /** Earlier seasons, newest first: "2025/26" and "9,100". */
  past: { season: string; rank: string | null }[];
  saidDid: SaidDidLine | null;
}

/** The ids of the managers who have a page: those with a team in the file. Empty without one. */
export function managerPageIds(snapshot: Pick<Snapshot, "bootstrap" | "generatedAt">, teams: ManagerTeams | null): string[] {
  return buildTeamsPage(snapshot, teams)?.lines.map((l) => l.id) ?? [];
}

/** The route's one param when no manager has a page: a static export refuses a dynamic route with none. It renders the not-found page. */
export const MANAGER_PLACEHOLDER_ID = "none";

export function buildManagerPage(
  snapshot: Pick<Snapshot, "bootstrap" | "generatedAt">,
  teams: ManagerTeams | null,
  calls: readonly CreatorCallsFile[],
  id: string,
): ManagerPage | null {
  const page = buildTeamsPage(snapshot, teams, calls);
  const manager = teams?.managers.find((m) => m.id === id);
  const line = page?.lines.find((l) => l.id === id);
  const team = manager?.gameweeks[teams!.gameweek];
  if (!page || !manager || !line || !team) return null;

  const elements = new Map(snapshot.bootstrap.elements.map((e) => [e.id, e]));
  const clubs = new Map(snapshot.bootstrap.teams.map((t) => [t.id, t.short_name]));
  const owned = new Map(page.ownership.owned.map(([element, count]) => [element, count]));
  const picks = [...team.picks].sort((a, b) => a.position - b.position);
  const toPlayer = (pick: (typeof picks)[number]): SquadPlayer => {
    const e = elements.get(pick.element);
    return {
      name: e?.web_name ?? `Player ${pick.element}`,
      path: e ? playerPath(pick.element) : null,
      club: e ? (clubs.get(e.team) ?? "") : "",
      captain: pick.captain,
      vice: pick.vice,
      count: owned.get(pick.element) ?? 0,
    };
  };
  // Bench Boost plays all 15: positions 12 to 15 are still the bench as they set it.
  const starters = picks.filter((p) => p.position <= 11);
  const typeOf = (pick: (typeof picks)[number]) => elements.get(pick.element)?.element_type ?? 0;
  const squad = [1, 2, 3, 4].map((type) => ({
    label: ["Goalkeeper", "Defenders", "Midfielders", "Forwards"][type - 1],
    players: starters.filter((p) => typeOf(p) === type).map(toPlayer),
  }));

  const averages = new Map(
    snapshot.bootstrap.events.filter((e) => e.finished && e.average_entry_score > 0).map((e) => [e.id, e.average_entry_score]),
  );
  const weeks = [...manager.season].reverse().map((w): ManagerWeekLine => {
    const net = w.points - w.transferCost;
    const average = averages.get(w.gameweek);
    return {
      gameweek: w.gameweek,
      points: net,
      diff: average === undefined ? null : signed(net - average),
      diffSign: average === undefined ? 0 : (Math.sign(net - average) as -1 | 0 | 1),
      rank: w.overallRank === null ? null : RANK.format(w.overallRank),
      chip: w.chip ? (CHIP_CODES[w.chip] ?? w.chip) : null,
      hit: w.transferCost,
    };
  });

  return {
    id,
    name: line.name,
    seasonLabel: page.seasonLabel,
    gameweek: page.gameweek,
    managers: page.managers,
    line,
    squad,
    bench: picks.filter((p) => p.position > 11).map(toPlayer),
    formation: squad.slice(1).map((l) => l.players.length).join("-"),
    season: page.season.find((s) => s.id === id) ?? null,
    weeks,
    past: [...manager.past].reverse().map((p) => ({ season: p.season, rank: p.rank === null ? null : RANK.format(p.rank) })),
    saidDid: page.saidDid.find((s) => s.id === id) ?? null,
  };
}
