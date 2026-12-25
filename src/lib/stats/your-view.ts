// "Your view": a visitor's own start chance or expected points for a player,
// in place of the site's, in the squad planner only. Pure logic: what a changed
// start chance does to expected points, the players' figures with the visitor's
// put in, and reading what was saved. Nothing here changes a published figure:
// `applyViews` returns a copy of the data. Written up in docs/projections.md.

import { availabilityFactor, banEnds } from "./projections/availability";
import type { PositionId, ToolPlayer, ToolsData } from "./tools";

/** What a visitor thinks of one player. At least one of the two figures is set. */
export interface PlayerView {
  /** Chance of starting, 0 to 1. */
  start?: number;
  /** Expected points in the next gameweek, used as given. */
  points?: number;
  /** For every gameweek with expected points, not the next one alone. */
  all: boolean;
}

/** By FPL's `code` for the player, which stays his all season and after (his id is another player's next season). */
export type Views = ReadonlyMap<number, PlayerView>;

export const NO_VIEWS: Views = new Map();

/** The most expected points a visitor can give a player for one gameweek. */
export const MAX_POINTS = 30;

// ─── From a start chance to expected points ─────────────────────────────────

/**
 * Expected points in one match for a player certain to start, by position: the average over every player
 * and the next three gameweeks on 23 December 2026, with a typical starter's minutes, his own rates and
 * his own fixtures. For players whose own figure says little about what they would do as a starter.
 */
export const TYPICAL_STARTER: Readonly<Record<PositionId, number>> = { 1: 3.3, 2: 3.3, 3: 3.7, 4: 4.3 };

/** What a player expects in a match he doesn't start, as a share of what he expects in one he does. */
const SUBSTITUTE_SHARE = 0.15;

/** From this start chance on, a player's own figure is enough to say what he would do as a certain starter. */
const OWN_FIGURE_FROM = 0.5;

export interface RescaleContext {
  /** What is left of the player's chance after FPL's flag (availabilityFactor): 1 with no flag, 0 when ruled out. */
  availability?: number;
  /** Expected points in the gameweek for a typical certain starter in his place (TYPICAL_STARTER × matches). */
  typical: number;
}

/**
 * Expected points in a gameweek when the start chance goes from `from` (the site's) to `to`, 0 to 1.
 *
 * Down, or up to where he would be without FPL's flag, is the model's own rule for a doubt: every part of
 * the forecast is multiplied by the same factor, so the points are too. That is exact.
 *
 * Further up is an approximation. The model would need his rates and minutes, which the planner's data
 * doesn't have, so the points move in a straight line from the site's figure to what he would expect if he
 * were certain to start. That end is his own figure per start, leaning on a typical starter of his position
 * the less he starts now.
 */
export function rescalePoints(points: number, from: number, to: number, { availability = 1, typical }: RescaleContext): number {
  const target = Math.min(1, Math.max(0, to));
  if (target === 0) return 0;
  // Ruled out, or never starts: the site's figure has nothing to scale from.
  if (from <= 0 || availability <= 0) return target * typical;
  const fit = Math.min(1, from / availability);
  if (target <= fit) return points * (target / from);
  const atFit = points * (fit / from);
  const weight = Math.min(1, fit / OWN_FIGURE_FROM);
  const perStart = atFit / (fit + SUBSTITUTE_SHARE * (1 - fit));
  const certain = Math.max(atFit, weight * perStart + (1 - weight) * typical);
  return atFit + ((target - fit) / (1 - fit)) * (certain - atFit);
}

// ─── A player's gameweeks ───────────────────────────────────────────────────

/** One gameweek's expected points: the site's, and with the visitor's view. */
export interface ViewWeek {
  gameweek: number;
  /** His club's matches: 0 in a blank, 2 in a double. */
  matches: number;
  site: number;
  yours: number;
}

type ViewPlayer = Pick<ToolPlayer, "code" | "position" | "teamId" | "availability" | "startChance" | "xp" | "xpWeeks" | "xpFurther">;
type ViewData = Pick<ToolsData, "gameweeks" | "teams" | "projections">;

const round2 = (n: number) => Math.round(n * 100) / 100;

/** Under this, a player's figure is too small to read a proportion from. */
const SMALL_POINTS = 0.5;

/**
 * Whether a visitor can have a view of him: the data must have expected points gameweek by gameweek and
 * his code (older files don't), and his club a match in the next one.
 */
export const canHaveView = (player: ViewPlayer, data: ViewData): boolean =>
  !!data.projections?.weights && player.code !== undefined && player.xpWeeks !== undefined && player.startChance !== undefined && matchesIn(player, data, 0) > 0;

/** The gameweek `week` places on from the deadline: those of the three-gameweek figure, then the further ones. */
const gameweekAt = (data: ViewData, week: number): number | undefined =>
  [...(data.projections?.gameweeks ?? []), ...(data.projections?.further?.gameweeks ?? [])][week];

const matchesIn = (player: ViewPlayer, data: ViewData, week: number): number => {
  const at = data.gameweeks.indexOf(gameweekAt(data, week) ?? -1);
  return at < 0 ? 0 : (data.teams.get(player.teamId)?.fixtures[at]?.length ?? 0);
};

/**
 * Every gameweek with expected points, with the site's figure (`player` and `data` as published) and the
 * visitor's.
 *
 * - Expected points he gave are used as given. In the later gameweeks, if they are included, the site's
 *   figures change in the same proportion, so an easy fixture still counts for more than a hard one. FPL's
 *   flag is taken out first: the visitor's figure already says what he makes of it.
 * - Otherwise his start chance is applied to each gameweek (rescalePoints), against the site's own for it.
 */
export function viewWeeks(player: ViewPlayer, data: ViewData, view: PlayerView | undefined, further = false): ViewWeek[] {
  // With `further`, the gameweeks of the planner's longer look as well, by the same rules.
  const site = [...(player.xpWeeks ?? []), ...(further ? (player.xpFurther ?? []) : [])];
  const flag = { chance: player.availability?.chance, status: player.availability?.status === "unavailable" ? "u" : null };
  // A ban with a date isn't a doubt: the site has him at 0 until it ends and in full from there.
  const banned = player.availability?.status === "suspended" && banEnds(player.availability.news, 0) !== null;
  const weeks = site.map((points, w) => {
    const matches = matchesIn(player, data, w);
    const availability = banned && w > 0 ? Number(points > 0) : availabilityFactor(flag, w);
    return { points, matches, availability, fit: availability > 0 ? points / availability : 0 };
  });
  // The most he is expected to score in a match when fit: a regular who is out now does better than a typical starter.
  // (Over the three-gameweek figure's gameweeks only, so the further ones change nothing in them.)
  const best = Math.max(0, ...weeks.slice(0, player.xpWeeks?.length ?? 0).map((w) => (w.matches > 0 ? w.fit / w.matches : 0)));
  const now = weeks[0]?.availability ?? 0;
  const fitStart = now > 0 ? Math.min(1, (player.startChance ?? 0) / now) : 0;

  const yours = (w: number): number => {
    const { points, matches, availability, fit } = weeks[w];
    if (!view || matches === 0 || (w > 0 && !view.all)) return points;
    if (view.points !== undefined) {
      if (w === 0) return view.points;
      const first = weeks[0];
      return first.fit >= SMALL_POINTS && availability > 0
        ? fit * (view.points / first.fit)
        : (view.points / Math.max(1, first.matches)) * matches;
    }
    if (view.start === undefined) return points;
    const from = w === 0 ? (player.startChance ?? 0) : fitStart * availability;
    const typical = fitStart > 0 ? TYPICAL_STARTER[player.position] : Math.max(TYPICAL_STARTER[player.position], best);
    return rescalePoints(points, from, view.start, { availability, typical: typical * matches });
  };
  return weeks.map(({ points, matches }, w) => ({
    gameweek: gameweekAt(data, w) ?? 0,
    matches,
    site: points,
    yours: round2(yours(w)),
  }));
}

/** The planner's data with the visitor's figures in place of the site's; each player he has a view of says so in `own`. */
export function applyViews(data: ToolsData, views: Views): ToolsData {
  const weights = data.projections?.weights;
  if (!weights || views.size === 0) return data;
  let changed = false;
  const players = data.players.map((p): ToolPlayer => {
    const view = p.code === undefined ? undefined : views.get(p.code);
    if (!view || !canHaveView(p, data)) return p;
    changed = true;
    const every = viewWeeks(p, data, view, true);
    const weeks = every.slice(0, weights.length);
    const site = { xp: p.xp ?? 0, xp3: p.xp3 ?? 0, startChance: p.startChance ?? 0 };
    return {
      ...p,
      xp: weeks[0].yours,
      xp3: round2(site.xp3 + weeks.reduce((sum, w, i) => sum + weights[i] * (w.yours - w.site), 0)),
      xpWeeks: weeks.map((w) => w.yours),
      ...(p.xpFurther ? { xpFurther: every.slice(weights.length).map((w) => w.yours) } : {}),
      startChance: view.start ?? p.startChance ?? 0,
      own: { site, start: view.start !== undefined, points: view.points !== undefined, all: view.all },
    };
  });
  return changed ? { ...data, players, byId: new Map(players.map((p) => [p.id, p])) } : data;
}

/** `views` with one player's view set, or taken out when it is null or says nothing. */
export function withView(views: Views, code: number, view: PlayerView | null): Views {
  const next = new Map(views);
  if (view === null || (view.start === undefined && view.points === undefined)) next.delete(code);
  else next.set(code, view);
  return next;
}

// ─── Saving ─────────────────────────────────────────────────────────────────

const SAVED_VERSION = 1;

/**
 * What is kept in the browser. A view is about one deadline, so the season and the gameweek are saved with
 * it and anything from another season or gameweek is not read back.
 */
interface SavedViews {
  v: typeof SAVED_VERSION;
  season: string;
  gameweek: number;
  players: [code: number, view: { start?: number; points?: number; all?: true }][];
}

export function encodeViews(views: Views, season: string, gameweek: number): string {
  const saved: SavedViews = {
    v: SAVED_VERSION,
    season,
    gameweek,
    players: [...views].map(([code, { start, points, all }]) => [
      code,
      { ...(start !== undefined ? { start } : {}), ...(points !== undefined ? { points } : {}), ...(all ? { all } : {}) },
    ]),
  };
  return JSON.stringify(saved);
}

const within = (n: unknown, max: number): number | undefined =>
  typeof n === "number" && Number.isFinite(n) && n >= 0 && n <= max ? n : undefined;

/** The saved views for this season and gameweek. Anything else, or anything unreadable, is no views. */
export function decodeViews(text: string | null, season: string, gameweek: number): Views {
  if (!text) return NO_VIEWS;
  let saved: Partial<SavedViews> | null;
  try {
    saved = JSON.parse(text) as Partial<SavedViews> | null;
  } catch {
    return NO_VIEWS;
  }
  if (saved?.v !== SAVED_VERSION || saved.season !== season || saved.gameweek !== gameweek || !Array.isArray(saved.players)) {
    return NO_VIEWS;
  }
  let views = NO_VIEWS;
  for (const row of saved.players as unknown[]) {
    if (!Array.isArray(row) || !Number.isInteger(row[0]) || typeof row[1] !== "object" || row[1] === null) continue;
    const { start, points, all } = row[1] as Record<string, unknown>;
    views = withView(views, row[0], { start: within(start, 1), points: within(points, MAX_POINTS), all: all === true });
  }
  return views;
}
