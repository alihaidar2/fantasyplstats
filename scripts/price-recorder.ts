// The work behind `npm run record:prices` (scripts/record-prices.ts), with
// the FPL client, the clock and the branch passed in so the tests can run it
// against recorded data. See docs/data-branch.md.

import { mkdirSync, renameSync, writeFileSync } from "node:fs";
import path from "node:path";
import {
  buildPriceDay,
  priceDayAt,
  priceMonthPath,
  priceReadBlocked,
  seasonOfEvents,
  serializePriceMonth,
  withPriceDay,
  type FplPriceClient,
  type PriceBootstrap,
  type PriceDay,
} from "../src/lib/fpl";
import { commitToDataBranch, syncDataBranch, type DataBranchOptions } from "./data-branch";
import { lastPriceDay, listPriceMonths, loadPriceMonth } from "./price-record-store";

export interface PriceWrite {
  day: PriceDay;
  season: string;
  /** Relative to the branch. */
  file: string;
  /** The month's file with the day in it; null when what is there stays. */
  text: string | null;
}

/** The month's file with this read in it, on the branch as `dir` has it. Writes unless `dryRun`. */
export function writePriceDay(dir: string, bootstrap: PriceBootstrap, readAt: Date, dryRun = false): PriceWrite {
  const season = seasonOfEvents(bootstrap.events)!;
  const date = priceDayAt(readAt);
  const day = buildPriceDay(bootstrap, readAt, date ? lastPriceDay(season, date, dir) : null);
  const month = day.date.slice(0, 7);
  const next = withPriceDay(loadPriceMonth(season, month, dir), day, season, bootstrap);
  const file = priceMonthPath(dir, season, month);
  const text = next && serializePriceMonth(next);
  if (text && !dryRun) {
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(`${file}.tmp`, text);
    renameSync(`${file}.tmp`, file);
  }
  return { day, season, file: path.relative(dir, file), text };
}

export interface PriceRunArgs {
  client: FplPriceClient;
  clock: () => Date;
  branch: DataBranchOptions;
  dryRun?: boolean;
  /** Read FPL even when the day is recorded. A fuller read replaces it; anything else changes nothing. */
  force?: boolean;
}

export interface PriceRunResult {
  status: "recorded" | "skipped";
  reason: string;
  write?: PriceWrite;
  commit?: string;
}

/** The season folders a day can be in: a season runs from July to June. */
function seasonsOf(date: string): string[] {
  const year = Number(date.slice(0, 4));
  return [year - 1, year].map((y) => `${y}-${String((y + 1) % 100).padStart(2, "0")}`);
}

/**
 * One run: records today's prices unless they are already kept. Safe to run
 * any number of times: once the day is recorded it doesn't even ask FPL, and
 * when it does, one request is all it makes, however often the push is retried.
 */
export async function recordPrices(args: PriceRunArgs): Promise<PriceRunResult> {
  const { client, clock, branch, dryRun = false, force = false } = args;
  const today = priceDayAt(clock());
  if (!today) return { status: "skipped", reason: "It is before 03:00 UK: the night's price changes may not be in yet." };

  syncDataBranch(branch);
  if (!force) {
    const kept = seasonsOf(today).some(
      (season) =>
        listPriceMonths(season, branch.dir).includes(today.slice(0, 7)) &&
        loadPriceMonth(season, today.slice(0, 7), branch.dir)!.days.some((d) => d.date === today),
    );
    if (kept) return { status: "skipped", reason: `${today}'s prices are already recorded.` };
  }

  const bootstrap = await client.getPriceBootstrap();
  const readAt = clock();
  const blocked = priceReadBlocked(bootstrap.events, readAt);
  if (blocked) return { status: "skipped", reason: blocked };

  if (dryRun) {
    const write = writePriceDay(branch.dir, bootstrap, readAt, true);
    return { status: write.text ? "recorded" : "skipped", reason: write.text ? "" : `${write.day.date}'s record is as full as this read.`, write };
  }
  let write: PriceWrite | undefined;
  const commit = await commitToDataBranch(branch, (dir) => {
    write = writePriceDay(dir, bootstrap, readAt);
    return write.text && `Prices ${write.day.date}: ${write.day.since ? `${write.day.changes.length} change${write.day.changes.length === 1 ? "" : "s"} since ${write.day.since}` : "first record"}`;
  });
  if (!commit) return { status: "skipped", reason: `${write!.day.date} is already recorded, as fully as this read.`, write };
  return { status: "recorded", reason: "", write, commit };
}
