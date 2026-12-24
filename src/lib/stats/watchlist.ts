// The watchlist: the players a visitor has starred, kept in their browser and
// nowhere else. Pure: the storage itself is in
// src/components/features/watchlist/watch-store.ts.
//
// A player is kept by FPL's `code`, which is his for good, with the season his
// starting price and fitness are from: prices start again every August, so a
// change is only ever worked out within one season (see startSeason).

import { AVAILABILITY_LABELS, type Availability, type AvailabilityStatus } from "../fpl/transforms";

const VERSION = 1;

/** What a star button knows about its player, and what is kept as his starting point. */
export interface WatchablePlayer {
  code: number;
  name: string;
  /** In tenths of a million (55 = £5.5m). */
  price: number;
  status: AvailabilityStatus | null;
  /** FPL's chance of playing the next round, 0 to 100; null when it gives none. */
  chance: number | null;
}

export interface Watched extends WatchablePlayer {
  /** "2026-27": the season the price and the fitness are from. */
  season: string;
  /** The day he was added, "2026-12-24". */
  added: string;
}

type Row = [code: number, name: string, season: string, added: string, price: number, status: AvailabilityStatus | null, chance: number | null];

const isStatus = (s: unknown): s is AvailabilityStatus => typeof s === "string" && Object.hasOwn(AVAILABILITY_LABELS, s);
const isCount = (n: unknown): n is number => Number.isInteger(n) && (n as number) >= 0;

export function encodeWatchlist(list: readonly Watched[]): string {
  return JSON.stringify({ v: VERSION, players: list.map((w): Row => [w.code, w.name, w.season, w.added, w.price, w.status, w.chance]) });
}

/** The saved list; anything that isn't one reads as empty, and a row that makes no sense is left out. */
export function decodeWatchlist(raw: string | null): Watched[] {
  let saved: { v?: unknown; players?: unknown } | null;
  try {
    saved = JSON.parse(raw ?? "null");
  } catch {
    return [];
  }
  if (saved?.v !== VERSION || !Array.isArray(saved.players)) return [];
  const list = new Map<number, Watched>();
  for (const row of saved.players) {
    if (!Array.isArray(row)) continue;
    const [code, name, season, added, price, status, chance] = row as unknown[];
    if (!isCount(code) || code === 0 || list.has(code) || typeof name !== "string" || !isCount(price)) continue;
    if (typeof season !== "string" || !/^\d{4}-\d{2}$/.test(season)) continue;
    if (typeof added !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(added) || Number.isNaN(Date.parse(added))) continue;
    list.set(code, { code, name, season, added, price, status: isStatus(status) ? status : null, chance: isCount(chance) ? chance : null });
  }
  return [...list.values()];
}

/** The list with a player added at the end, or (already there) as it was. */
export const withPlayer = (list: readonly Watched[], player: Watched): Watched[] =>
  list.some((w) => w.code === player.code) ? [...list] : [...list, player];

export const withoutPlayer = (list: readonly Watched[], code: number): Watched[] => list.filter((w) => w.code !== code);

/** A player as he is now, from the tools' data. */
export const watchable = (p: { code: number; name: string; price: number; availability: Availability | null }): WatchablePlayer => ({
  code: p.code,
  name: p.name,
  price: p.price,
  status: p.availability?.status ?? null,
  chance: p.availability?.chance ?? null,
});

/**
 * Players added in an earlier season, started again from this season's figures
 * as of `today`: last season's price says nothing about this one's. Those who
 * have left the game keep what they had. Null when there is nothing to change.
 */
export function startSeason(list: readonly Watched[], season: string, now: ReadonlyMap<number, WatchablePlayer>, today: string): Watched[] | null {
  let changed = false;
  const next = list.map((w) => {
    const player = now.get(w.code);
    if (!player || w.season >= season) return w;
    changed = true;
    return { ...player, season, added: today };
  });
  return changed ? next : null;
}

/** "Available", "Injured", "Doubtful, 75% chance of playing". */
export function fitnessText({ status, chance }: Pick<WatchablePlayer, "status" | "chance">): string {
  if (!status) return "Available";
  return chance ? `${AVAILABILITY_LABELS[status]}, ${chance}% chance of playing` : AVAILABILITY_LABELS[status];
}

export interface WatchChanges {
  /** Tenths of a million since he was added: 1 is a £0.1m rise. */
  price: number;
  /** His fitness then and now, when FPL's word on it is different. */
  fitness: { from: string; to: string } | null;
}

/** What has changed since a player was added; nothing across seasons. */
export function watchChanges(then: Watched, now: WatchablePlayer, season: string): WatchChanges {
  if (then.season !== season) return { price: 0, fitness: null };
  const from = fitnessText(then);
  const to = fitnessText(now);
  return { price: now.price - then.price, fitness: from === to ? null : { from, to } };
}

export const hasChanged = (c: WatchChanges): boolean => c.price !== 0 || c.fitness !== null;
