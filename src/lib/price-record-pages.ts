// Reads the daily price record for the pages, from the build's checkout of
// the `data` branch when it has one. Relative imports, not `@/`, so the
// Vitest tests can import it.

import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { PRICE_RECORD_FOLDER, parsePriceMonth, priceMonthPath, type PriceDay } from "./fpl";

/**
 * The season's recorded days from its last two months (enough for a week
 * across a month's end), oldest first. An empty list when there is no record.
 * A file that can't be read is skipped with a warning rather than failing the
 * build: a workflow writes them, and a bad one mustn't take the site down.
 */
export function loadRecentPriceDays(dir: string, season: string | null, warn: (line: string) => void = console.warn): PriceDay[] {
  if (!season) return [];
  const folder = path.join(dir, PRICE_RECORD_FOLDER, season);
  if (!existsSync(folder)) return [];
  const months = readdirSync(folder)
    .map((name) => /^(\d{4}-\d{2})\.json$/.exec(name)?.[1])
    .filter((m): m is string => m !== undefined)
    .sort()
    .slice(-2);
  return months.flatMap((month) => {
    const file = priceMonthPath(dir, season, month);
    try {
      const record = parsePriceMonth(JSON.parse(readFileSync(file, "utf8")));
      if (record.season !== season || record.month !== month) throw new Error(`it holds ${record.season} ${record.month}`);
      return record.days;
    } catch (error) {
      warn(`Skipping the price record ${file}: ${error instanceof Error ? error.message : String(error)}`);
      return [];
    }
  });
}
