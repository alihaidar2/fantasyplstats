// How many rows the players table shows, and its price filter's choices. No
// imports, so Vitest and the server page can both load it.

export const PAGE_SIZES = [10, 25, 50, 100] as const;
export type PageSize = (typeof PAGE_SIZES)[number];

/** What the static HTML shows, and a visitor who has never chosen. */
export const DEFAULT_PAGE_SIZE: PageSize = 25;

/** Where the visitor's choice is kept (localStorage). */
export const PAGE_SIZE_KEY = "players-table-rows";

/** A saved choice, or the default when nothing usable is saved. */
export function parsePageSize(saved: string | null): PageSize {
  return PAGE_SIZES.find((size) => String(size) === saved) ?? DEFAULT_PAGE_SIZE;
}

/**
 * Runs before the table paints: puts a saved choice other than the default on
 * <html> as data-rows, and players-table.module.css hides the rows over ten or
 * keeps the room for fifty or a hundred. The table takes the attribute off
 * once it has drawn that many rows, so nothing jumps while the page loads.
 */
export const PAGE_SIZE_SCRIPT = `try{var r=localStorage.getItem(${JSON.stringify(PAGE_SIZE_KEY)});if(${JSON.stringify(
  PAGE_SIZES.filter((size) => size !== DEFAULT_PAGE_SIZE).map(String),
)}.includes(r))document.documentElement.dataset.rows=r}catch(e){}`;

/**
 * The price filter's choices, in £m: every half million from the first that
 * leaves some players in to the last that leaves some out, then every million
 * from £10m, where there are few players.
 */
export function priceCaps(prices: readonly number[]): number[] {
  if (prices.length === 0) return [];
  // Tenths, as FPL counts, so 4.6 / 0.5 doesn't round the wrong way.
  const tenths = prices.map((price) => Math.round(price * 10));
  const highest = Math.max(...tenths);
  const caps: number[] = [];
  for (let cap = Math.ceil(Math.min(...tenths) / 5) * 5; cap < highest; cap += cap < 100 ? 5 : 10) caps.push(cap / 10);
  return caps;
}
