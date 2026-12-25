// The players table's rows, and a page's list of prices, with FPL's flags and
// prices as they are now (/api/news) where they differ from the build's.

import type { PlayerRow } from "../fpl/transforms";
import { newPrice, newsChange, type NewsChange, type NewsData } from "./news-feed";

export interface NewRow {
  row: PlayerRow;
  /** His flag, when it has changed. */
  change: NewsChange | null;
  /** What he cost when the page was built, in tenths, when that has changed. */
  was: number | null;
}

export interface TableNews {
  /** Every row in the order given: the same objects where nothing is new. */
  rows: readonly PlayerRow[];
  /** The players FPL has something new on, by id. */
  fresh: ReadonlyMap<number, NewRow>;
  flags: number;
  prices: number;
}

/** £m to the tenth, as FPL counts. */
const moved = (millions: number, tenths: number) => (Math.round(millions * 10) + tenths) / 10;

/**
 * `deadline` is the first after the build. Once it has passed, "this
 * gameweek" is another one: what a price has moved in it isn't known, so that
 * column keeps the build's figure.
 */
export function rowsNow(rows: readonly PlayerRow[], data: NewsData | null, deadline: string | null): TableNews {
  const fresh = new Map<number, NewRow>();
  if (!data) return { rows, fresh, flags: 0, prices: 0 };
  const sameWeek = deadline === null || data.fetchedAt < Date.parse(deadline);
  let flags = 0;
  let prices = 0;
  const next = rows.map((old) => {
    const was = Math.round(old.price * 10);
    const change = newsChange(old.availability, data, old.id);
    const price = newPrice(was, data, old.id);
    if (!change && !price) return old;
    if (change) flags++;
    if (price) prices++;
    const by = price ? price - was : 0;
    const row = {
      ...old,
      ...(change && { availability: change.now }),
      ...(price && {
        price: price / 10,
        priceChangeStart: moved(old.priceChangeStart, by),
        ...(sameWeek && { priceChangeEvent: moved(old.priceChangeEvent, by) }),
      }),
    };
    fresh.set(old.id, { row, change, was: price ? was : null });
    return row;
  });
  return { rows: fresh.size > 0 ? next : rows, fresh, flags, prices };
}

const PRICE_COLUMNS: readonly string[] = ["price", "priceChangeEvent", "priceChangeStart"];

/**
 * Whether a list made from `used` would be another with `latest`: it is sorted
 * or filtered by price, and a price differs. Both are the same players in the
 * same order.
 */
export const isOldOrder = (used: TableNews, latest: TableNews, sortedBy: string | undefined, byPrice: boolean) =>
  used.rows !== latest.rows &&
  (byPrice || PRICE_COLUMNS.includes(sortedBy ?? "")) &&
  latest.rows.some((row, i) => row.price !== used.rows[i].price);

/** The build's prices as the feed has them: tenths, at the place of the player's id. */
export function builtPrices(elements: readonly { id: number; now_cost: number }[]): number[] {
  const prices: number[] = Array(Math.max(0, ...elements.map((e) => e.id)) + 1).fill(0);
  for (const e of elements) prices[e.id] = e.now_cost;
  return prices;
}

/** Every price that has changed since a page was built with `built` (tenths, by id; 0 for nobody): biggest rise first, biggest fall last. */
export function pricesSince(built: readonly number[], data: NewsData): { id: number; was: number; now: number }[] {
  return built
    .flatMap((was, id) => {
      const now = was ? newPrice(was, data, id) : null;
      return now ? [{ id, was, now }] : [];
    })
    .sort((a, b) => b.now - b.was - (a.now - a.was) || b.now - a.now || a.id - b.id);
}

/** "12 injury or ban updates (ringed) and 34 prices (▲▼)"; "" with neither. */
export function newsCounts({ flags, prices }: Pick<TableNews, "flags" | "prices">): string {
  return [
    flags > 0 && `${flags} injury or ban update${flags === 1 ? "" : "s"} (ringed)`,
    prices > 0 && `${prices} price${prices === 1 ? "" : "s"} (▲▼)`,
  ]
    .filter(Boolean)
    .join(" and ");
}
