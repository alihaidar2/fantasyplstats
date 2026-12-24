"use client";

import type { AvailabilityStatus } from "@/lib/fpl/transforms";
import type { WatchablePlayer } from "@/lib/stats/watchlist";
import { cn } from "@/lib/utils";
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
      className={cn("watch", className)}
      aria-pressed={useIsWatched(player.code)}
      aria-label={`Watch ${player.name}`}
      onClick={onToggle ?? (() => toggleWatched(player, season))}
    >
      <Star />
    </button>
  );
}

/** The player page's button. Its player comes as a short list, because there are about 700 of these pages. */
export function WatchPlayerButton({
  p: [code, name, price, status, chance = null],
  season,
}: Readonly<{ p: readonly [code: number, name: string, price: number, status?: AvailabilityStatus, chance?: number | null]; season: string }>) {
  return (
    <button type="button" className="btn watch-btn" aria-pressed={useIsWatched(code)} onClick={() => toggleWatched({ code, name, price, status: status ?? null, chance }, season)}>
      <Star />
      <span>Watch</span>
    </button>
  );
}
