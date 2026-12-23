// The last week's price changes by night, from the daily price record
// (docs/data-branch.md): what FPL itself doesn't show, since it only gives
// the change since the last deadline. Only changes already made.

import { dayBefore, type PriceDay } from "../../fpl/price-record";
import { byOwnership, hubPlayers, toMillions, type HubBootstrap, type HubPlayer } from "./common";

export const PRICE_LOG_DAYS = 7;

export interface PriceLogRow extends HubPlayer {
  /** £m before and after. */
  from: number;
  to: number;
  change: number;
}

export interface PriceLogNight {
  /** The UK day the changes were in place by. */
  date: string;
  /** The first day they can have happened on: `date` itself unless days weren't recorded. */
  firstDate: string;
  /** Rises first, then falls, the more-owned player first. */
  rows: PriceLogRow[];
}

/**
 * The nights of the week up to the last recorded day, newest first. Empty
 * while there is nothing to compare: the season's first record has no
 * changes to show. A player FPL no longer lists is left out.
 */
export function buildPriceLog(days: readonly PriceDay[], bootstrap: HubBootstrap, limit = PRICE_LOG_DAYS): PriceLogNight[] {
  const last = days.at(-1);
  if (!last) return [];
  const from = dayBefore(last.date, limit - 1);
  const toPlayer = hubPlayers(bootstrap);
  const elements = [...bootstrap.elements].sort(byOwnership);
  return days
    .filter((d) => d.date >= from && d.since !== null)
    .map((d) => {
      const changes = new Map(d.changes.map((c) => [c.id, c]));
      const rows = elements.flatMap((e): PriceLogRow[] => {
        const c = changes.get(e.id);
        return c ? [{ ...toPlayer(e), from: toMillions(c.from), to: toMillions(c.to), change: toMillions(c.to - c.from) }] : [];
      });
      return { date: d.date, firstDate: dayBefore(d.since!, -1), rows: [...rows.filter((r) => r.change > 0), ...rows.filter((r) => r.change < 0)] };
    })
    .reverse();
}
