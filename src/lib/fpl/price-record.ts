// The daily price record: every player's price after each night's price
// changes, with what FPL showed about the next one.
//
// FPL moves prices overnight and only ever shows today's price and the change
// since the season or gameweek began, so the day a price moved, and what the
// transfers looked like at the time, are gone unless they are kept. This file
// defines the copy: one file per season and month, one entry per UK day,
// written by scripts/record-prices.ts and kept on the `data` branch
// (docs/data-branch.md).
//
// The tables are rows of values with the column names beside them, by the
// deadline archive's own helper (`table` in deadline-archive.ts), so the same
// rule holds: a reader finds columns by name, and one added later reads as
// null in older files.
//
// Framework-free and without file access, like the rest of this folder.

import { z } from "zod";
import {
  DeadlineArchiveError,
  archiveBootstrapSchema,
  archiveElementSchema,
  nextDeadline,
  seasonOfEvents,
  table,
} from "./deadline-archive";
import { ukDateKey, ukOffsetMinutes } from "./schedule";
import type { FplEvent } from "./schemas";

export const PRICE_RECORD_VERSION = 1;
export const PRICE_RECORD_FOLDER = "prices";

// ─── What is read from FPL ──────────────────────────────────────────────────

/** The deadline archive's players, plus the one price flag it doesn't read. `unknown`, so whatever FPL makes of it can't fail a read. */
export const priceBootstrapSchema = archiveBootstrapSchema.extend({
  elements: z.array(archiveElementSchema.extend({ price_change_calibrating: z.unknown().optional() })).min(1),
});
export type PriceBootstrap = z.infer<typeof priceBootstrapSchema>;

// ─── The record ─────────────────────────────────────────────────────────────

const int = z.number().int();
const nNum = z.number().nullable();

// Rules for these lists (docs/data-branch.md): add new columns at the end and
// make them nullable; never reuse a name for another meaning; never remove one
// without raising PRICE_RECORD_VERSION.

/** Every player in bootstrap-static that day. Prices are FPL's integers (tenths of £1m). */
const PLAYERS = table({
  id: int.positive(),
  price: int.positive(),
  /** Percent of managers who own him. */
  owned: z.number(),
  /** Transfers since the last deadline: they count towards the day's `gameweek`. */
  transfersIn: int,
  transfersOut: int,
  /** FPL's undocumented price gauge, as sent: `price_change_percent`, `price_change_hourly_rate` and `price_change_projections` in `offset` order, each `[projected_percent, likelihood]`. */
  percent: nNum,
  hourlyRate: nNum,
  projections: z.array(z.tuple([z.number(), z.number()])).nullable(),
});

/** The players whose price differs from the record named in `since`. */
const CHANGES = table({
  id: int.positive(),
  /** FPL's `code`: the same player across seasons. */
  code: int.nullable(),
  from: int.positive(),
  to: int.positive(),
});

export const PRICE_PLAYER_FIELDS = PLAYERS.fields;
export const PRICE_CHANGE_FIELDS = CHANGES.fields;
export type PricePlayer = Parameters<typeof PLAYERS.encode>[0][number];
export type PriceChange = Parameters<typeof CHANGES.encode>[0][number];

export interface PriceDay {
  /** The UK day whose overnight changes these prices include. */
  date: string;
  /** When FPL was read. */
  at: string;
  /** The gameweek the transfers count towards (FPL's next one); null once there is none. */
  gameweek: number | null;
  /**
   * The recorded day `changes` is measured from: normally the day before.
   * Earlier when days were missed (the changes then happened on any night
   * since). Null for the season's first record, which has nothing to compare.
   */
  since: string | null;
  totalManagers: number | null;
  changes: PriceChange[];
  /** Players with a `price_change_locked_until`, and those FPL marks as `price_change_calibrating`. */
  locked: [id: number, until: string][];
  calibrating: number[];
  players: PricePlayer[];
}

export interface PriceMonth {
  version: typeof PRICE_RECORD_VERSION;
  /** "2026-27". Player ids are only good within a season. */
  season: string;
  /** "2026-12" */
  month: string;
  /** Each player's `code`, once per file instead of on every row. */
  codes: Map<number, number>;
  /** In date order, one per day at most. */
  days: PriceDay[];
}

export class PriceRecordError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PriceRecordError";
  }
}

const isoTime = z.iso.datetime({ offset: true });
const isoDate = z.iso.date();
const rows = z.array(z.array(z.unknown()));
const fields = z.array(z.string().min(1)).min(1);

const storedSchema = z.object({
  version: z.literal(PRICE_RECORD_VERSION),
  season: z.string().regex(/^\d{4}-\d{2}$/),
  month: z.string().regex(/^\d{4}-\d{2}$/),
  codes: z.array(z.tuple([int, int])),
  changeFields: fields,
  playerFields: fields,
  days: z.array(
    z.object({
      date: isoDate,
      at: isoTime,
      gameweek: int.nullable(),
      since: isoDate.nullable(),
      totalManagers: int.nullable(),
      changes: rows,
      locked: z.array(z.tuple([int, z.string()])),
      calibrating: z.array(int),
      players: rows,
    }),
  ),
});

/** `<dir>/prices/2026-27/2026-12.json`, where `dir` is a checkout of the data branch. */
export function priceMonthPath(dir: string, season: string, month: string): string {
  return `${dir}/${PRICE_RECORD_FOLDER}/${season}/${month}.json`;
}

/** The file's text: a few lines a day, so adding a day leaves every earlier line as it was. */
export function serializePriceMonth(month: PriceMonth): string {
  const json = (value: unknown) => JSON.stringify(value);
  const days = month.days.map((d) =>
    [
      `{"date":${json(d.date)},"at":${json(d.at)},"gameweek":${json(d.gameweek)},"since":${json(d.since)},"totalManagers":${json(d.totalManagers)},`,
      `"changes":${json(CHANGES.encode(d.changes))},`,
      `"locked":${json(d.locked)},"calibrating":${json(d.calibrating)},`,
      `"players":${json(PLAYERS.encode(d.players))}}`,
    ].join("\n"),
  );
  return [
    "{",
    `"version":${month.version},"season":${json(month.season)},"month":${json(month.month)},`,
    `"codes":${json([...month.codes].sort((a, b) => a[0] - b[0]))},`,
    `"changeFields":${json(CHANGES.fields)},`,
    `"playerFields":${json(PLAYERS.fields)},`,
    `"days":[\n${days.join(",\n")}\n]`,
    "}",
    "",
  ].join("\n");
}

/** Reads a month from parsed JSON. Throws PriceRecordError when it isn't one. */
export function parsePriceMonth(json: unknown): PriceMonth {
  const parsed = storedSchema.safeParse(json);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    throw new PriceRecordError(`Not a price record: ${issue.path.join(".") || "(root)"}: ${issue.message}`);
  }
  const file = parsed.data;
  try {
    const days = file.days.map((d, i): PriceDay => {
      if (!d.date.startsWith(file.month)) throw new PriceRecordError(`${d.date} is filed under ${file.month}.`);
      if (i > 0 && d.date <= file.days[i - 1].date) throw new PriceRecordError(`${d.date} comes after ${file.days[i - 1].date}.`);
      return {
        ...d,
        changes: CHANGES.decode(file.changeFields, d.changes, `${d.date} changes`),
        players: PLAYERS.decode(file.playerFields, d.players, `${d.date} players`),
      };
    });
    return { version: file.version, season: file.season, month: file.month, codes: new Map(file.codes), days };
  } catch (error) {
    if (error instanceof DeadlineArchiveError) throw new PriceRecordError(error.message);
    throw error;
  }
}

// ─── When to record ─────────────────────────────────────────────────────────

/**
 * The UK hour from which the night's changes are taken to be in. They are
 * said to land at about 01:30 UK, and FPL's own projections point to midnight
 * (docs/data-branch.md), so 03:00 leaves room for either. It is also clear of
 * the clock changes, which move or repeat the hour from 01:00 to 02:00: 03:00
 * comes once on every day of the year, after 01:30 however it is counted.
 */
export const PRICE_READ_FROM_UK_HOUR = 3;

/** No record is written this close before a deadline: the deadline archive is making its last capture on the same branch. */
export const PRICE_DEADLINE_GAP_MINUTES = 10;

/** Minutes since midnight by the UK's clocks. */
export function ukMinutesOfDay(now: Date): number {
  const local = new Date(now.getTime() + ukOffsetMinutes(now) * 60_000);
  return local.getUTCHours() * 60 + local.getUTCMinutes();
}

/** The UK day a read made now belongs to, or null between midnight and 03:00, when it can't be told which side of the change it is. */
export function priceDayAt(now: Date): string | null {
  return ukMinutesOfDay(now) >= PRICE_READ_FROM_UK_HOUR * 60 ? ukDateKey(now) : null;
}

/** The day before a "YYYY-MM-DD". */
export function dayBefore(date: string, days = 1): string {
  return new Date(Date.parse(`${date}T00:00:00Z`) - days * 86_400_000).toISOString().slice(0, 10);
}

type PriceEvent = Pick<FplEvent, "id" | "deadline_time" | "is_next" | "is_current" | "finished">;

/** Whether prices are being recorded: from a week before the first deadline until the last gameweek is finished. */
export function priceSeasonOpen(events: readonly PriceEvent[], now: Date): boolean {
  const first = events.find((e) => e.id === 1)?.deadline_time;
  if (!first || now.getTime() < Date.parse(first) - 7 * 86_400_000) return false;
  return !events.every((e) => e.finished);
}

/** Why this read mustn't be recorded, or null when it may be. */
export function priceReadBlocked(events: readonly PriceEvent[], now: Date): string | null {
  if (!seasonOfEvents(events)) return "Can't tell which season this is: gameweek 1 has no deadline.";
  if (!priceSeasonOpen(events, now)) return "The season is over or hasn't started: prices aren't moving.";
  const next = nextDeadline(events);
  const left = next ? (next.deadline.getTime() - now.getTime()) / 60_000 : Infinity;
  if (left > 0 && left <= PRICE_DEADLINE_GAP_MINUTES) {
    return `Gameweek ${next!.gameweek}'s deadline is ${Math.ceil(left)} minutes away: the deadline archive has the branch to itself until then.`;
  }
  return null;
}

// ─── Building a day ─────────────────────────────────────────────────────────

const toNumber = (value: string | null | undefined): number | null => (value == null ? null : Number(value));

/** One day's entry from a read of FPL. `previous` is the season's last recorded day before it. */
export function buildPriceDay(bootstrap: PriceBootstrap, now: Date, previous: PriceDay | null): PriceDay {
  const date = priceDayAt(now);
  if (!date) throw new PriceRecordError(`${now.toISOString()} is before 03:00 UK: the night's changes may not be in yet.`);
  if (previous && previous.date >= date) throw new PriceRecordError(`${previous.date} isn't before ${date}.`);
  const elements = [...bootstrap.elements].sort((a, b) => a.id - b.id);
  // FPL never loses many players in a night, so a short list is a bad read.
  if (previous && elements.length < previous.players.length * 0.9) {
    throw new PriceRecordError(`FPL sent ${elements.length} players; ${previous.date} had ${previous.players.length}. Not recording what looks like a partial answer.`);
  }
  const before = new Map(previous?.players.map((p) => [p.id, p.price]));
  return {
    date,
    at: now.toISOString(),
    gameweek: bootstrap.events.find((e) => e.is_next)?.id ?? null,
    since: previous?.date ?? null,
    totalManagers: bootstrap.total_players ?? null,
    changes: elements.flatMap((e) => {
      const from = before.get(e.id);
      return from === undefined || from === e.now_cost ? [] : [{ id: e.id, code: e.code ?? null, from, to: e.now_cost }];
    }),
    locked: elements.flatMap((e): [number, string][] => (e.price_change_locked_until ? [[e.id, e.price_change_locked_until]] : [])),
    calibrating: elements.filter((e) => e.price_change_calibrating === true).map((e) => e.id),
    players: elements.map((e) => ({
      id: e.id,
      price: e.now_cost,
      owned: Number(e.selected_by_percent),
      transfersIn: e.transfers_in_event,
      transfersOut: e.transfers_out_event,
      percent: toNumber(e.price_change_percent),
      hourlyRate: e.price_change_hourly_rate ?? null,
      projections: e.price_change_projections
        ? [...e.price_change_projections].sort((a, b) => a.offset - b.offset).map((p): [number, number] => [Number(p.projected_percent), p.likelihood])
        : null,
    })),
  };
}

const filled = (p: PricePlayer) => PLAYERS.fields.filter((field) => p[field] !== null);
const figures = (day: PriceDay) => day.players.reduce((n, p) => n + filled(p).length, 0);

/** Whether `next` may replace `kept` for the same day: only when it has every figure `kept` has, and more. */
export function isFullerDay(next: PriceDay, kept: PriceDay): boolean {
  const players = new Map(next.players.map((p) => [p.id, p]));
  const losesNothing = kept.players.every((k) => {
    const n = players.get(k.id);
    return n !== undefined && filled(k).every((field) => n[field] !== null);
  });
  return losesNothing && figures(next) > figures(kept);
}

/**
 * The month with `day` in it. A day already there is only replaced by a
 * fuller one; `null` means the month is right as it is.
 */
export function withPriceDay(month: PriceMonth | null, day: PriceDay, season: string, bootstrap: PriceBootstrap): PriceMonth | null {
  const key = day.date.slice(0, 7);
  if (month && (month.season !== season || month.month !== key)) {
    throw new PriceRecordError(`${day.date} of ${season} doesn't belong in ${month.season} ${month.month}.`);
  }
  const kept = month?.days.find((d) => d.date === day.date);
  if (kept && !isFullerDay(day, kept)) return null;
  const codes = new Map(month?.codes);
  for (const e of bootstrap.elements) if (e.code != null) codes.set(e.id, e.code);
  const days = [...(month?.days ?? []).filter((d) => d.date !== day.date), day].sort((a, b) => a.date.localeCompare(b.date));
  return { version: PRICE_RECORD_VERSION, season, month: key, codes, days };
}
