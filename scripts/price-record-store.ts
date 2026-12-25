// Reads the daily price record (src/lib/fpl/price-record.ts) from a checkout
// of the `data` branch. See docs/data-branch.md; the folder is the same one
// the deadline archive is read from (DEADLINE_ARCHIVE_DIR, or
// .data/deadline-archive).

import { existsSync, readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { PRICE_RECORD_FOLDER, PriceRecordError, parsePriceMonth, priceMonthPath, type PriceDay, type PriceMonth } from "../src/lib/fpl/price-record";
import { deadlineArchiveDir } from "./deadline-archive-store";

/** One month's record, or null when there is none. Throws PriceRecordError when the file can't be read or is misfiled. */
export function loadPriceMonth(season: string, month: string, dir?: string): PriceMonth | null {
  const file = priceMonthPath(deadlineArchiveDir(dir), season, month);
  if (!existsSync(file)) return null;
  try {
    const record = parsePriceMonth(JSON.parse(readFileSync(file, "utf8")));
    if (record.season !== season || record.month !== month) throw new PriceRecordError(`it holds ${record.season} ${record.month}`);
    return record;
  } catch (error) {
    throw new PriceRecordError(`${file}: ${error instanceof Error ? error.message : String(error)}`);
  }
}

/** The months of `season` with a record, in order. */
export function listPriceMonths(season: string, dir?: string): string[] {
  const folder = path.join(deadlineArchiveDir(dir), PRICE_RECORD_FOLDER, season);
  if (!existsSync(folder)) return [];
  return readdirSync(folder)
    .map((name) => /^(\d{4}-\d{2})\.json$/.exec(name)?.[1])
    .filter((m): m is string => m !== undefined)
    .sort();
}

/** Every recorded day of `season`, in order. */
export function loadPriceDays(season: string, dir?: string): PriceDay[] {
  return listPriceMonths(season, dir).flatMap((month) => loadPriceMonth(season, month, dir)?.days ?? []);
}

/** The season's last recorded day before `date` ("YYYY-MM-DD"; any day when left out), or null. */
export function lastPriceDay(season: string, before?: string, dir?: string): PriceDay | null {
  for (const month of listPriceMonths(season, dir).reverse()) {
    const day = loadPriceMonth(season, month, dir)?.days.filter((d) => before === undefined || d.date < before).at(-1);
    if (day) return day;
  }
  return null;
}
