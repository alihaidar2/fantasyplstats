// The planner's data with FPL's flags and prices as they are now (/api/news),
// where they differ from the build's. Expected points are the build's and
// can't be worked out again in the browser, so a player whose availability has
// changed is marked (`fresh`) and the page says his are from before it.

import { changeWords, newPrice, newsChange, type NewsData } from "./news-feed";
import { formatTenths, type ToolPlayer, type ToolsData } from "./tools";

/** The same object when nothing has changed. */
export function applyNews(data: ToolsData, news: NewsData | null): ToolsData {
  if (!news) return data;
  let changed = false;
  const players = data.players.map((p): ToolPlayer => {
    const change = newsChange(p.availability, news, p.id);
    const price = newPrice(p.price, news, p.id);
    if (!change && !price) return p;
    changed = true;
    return {
      ...p,
      ...(change && { availability: change.now }),
      ...(price && { price }),
      fresh: { flag: change !== null, oldPrice: price ? p.price : null },
    };
  });
  return changed ? { ...data, players, byId: new Map(players.map((p) => [p.id, p])) } : data;
}

/** "Now doubtful, 50%: Knock. Now £8.6m, was £8.5m"; "" when nothing about him is new. */
export function freshWords({ fresh, availability, price }: Pick<ToolPlayer, "fresh" | "availability" | "price">): string {
  return [
    fresh?.flag && changeWords({ now: availability }),
    fresh && fresh.oldPrice !== null && `Now ${formatTenths(price)}, was ${formatTenths(fresh.oldPrice)}`,
  ]
    .filter(Boolean)
    .join(". ");
}

/** One line for a squad, short enough for a phone: what is new, or whose news it is. "" with none. */
export function squadNews(squad: readonly ToolPlayer[]): string {
  const fresh = squad.filter((p) => p.fresh);
  if (fresh.length === 0) return "";
  // Flags before prices: they are what a team is changed for.
  const names = [...fresh].sort((a, b) => Number(b.fresh!.flag) - Number(a.fresh!.flag)).map((p) => p.name);
  if (names.length === 1) return `New from FPL on ${names[0]}: tap him to see it.`;
  if (names.length === 2) return `New from FPL on ${names[0]} and ${names[1]}.`;
  return `New from FPL on ${names[0]} and ${names.length - 1} more of your squad.`;
}
