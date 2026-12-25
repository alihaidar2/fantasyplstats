"use client";

import { useNews } from "@/components/features/news/use-news";
import type { PlayerNow } from "@/components/features/players/player-news";
import { newPrice, newsChange } from "@/lib/stats/news-feed";
import { watchable, type WatchablePlayer } from "@/lib/stats/watchlist";
import { toggleWatched, useIsWatched } from "./watch-store";

/** Outlined, or filled inside a pressed button (`.star` in globals.css). */
function Star() {
  return (
    <svg className="star" viewBox="0 0 24 24" aria-hidden>
      <path d="m12 3 2.8 5.7 6.2.9-4.5 4.4 1 6.2-5.5-2.9-5.5 2.9 1-6.2L3 9.6l6.2-.9z" />
    </svg>
  );
}

/**
 * The star that adds a player to the watchlist or takes him off it: a toggle
 * whose name never changes ("Watch Saka"), with aria-pressed for its state.
 * The saved state only fills the star in, so nothing moves when it loads.
 */
export function WatchButton({
  player,
  season,
  onToggle,
  className,
}: Readonly<{ player: WatchablePlayer; season: string; /** Instead of the plain toggle (the watchlist page offers a way back). */ onToggle?: () => void; className?: string }>) {
  return (
    <button
      type="button"
      className={className ? `watch ${className}` : "watch"}
      aria-pressed={useIsWatched(player.code)}
      aria-label={`Watch ${player.name}`}
      onClick={onToggle ?? (() => toggleWatched(player, season))}
    >
      <Star />
    </button>
  );
}

/** The player page's button. He is watched from the price and the flag his page shows, FPL's news since the build included. */
export function WatchPlayerButton({ code, name, now }: Readonly<{ code: number; name: string; now: PlayerNow }>) {
  const news = useNews(now.season, now.at);
  const watch = () => {
    const flag = now.flag ? { status: now.flag[0], chance: now.flag[1], news: now.flag[2] } : null;
    const change = news && newsChange(flag, news.data, now.id);
    const price = (news && newPrice(now.price, news.data, now.id)) || now.price;
    toggleWatched(watchable({ code, name, price, availability: change ? change.now : flag }), now.season);
  };
  return (
    <button type="button" className="btn watch-btn" aria-pressed={useIsWatched(code)} onClick={watch}>
      <Star />
      <span>Watch</span>
    </button>
  );
}
