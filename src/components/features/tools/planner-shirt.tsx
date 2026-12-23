import { POS_CLASS } from "@/components/common/pos";
import { Shirt } from "@/components/common/shirt";
import type { PositionId } from "@/lib/stats/tools";
import { cn } from "@/lib/utils";

/** The shared classes that set a position's colours (`pos-*` in globals.css). */
export const POSITION_CLASS = POS_CLASS;

const TILES = {
  /** A dense row: the player list. */
  sm: "shirt-tile-sm",
  /** A list row: the squad's fixtures, a transfer. */
  md: "size-[38px] rounded-xl [--shirt:26px]",
  /** The selected player, a transfer idea. */
  lg: "size-[52px] rounded-2xl [--shirt:36px]",
} as const;

/**
 * A club's shirt in the planner and the comparison: the one place the tools
 * draw a shirt (the shared sprite, through <Shirt>). Off the pitch a shirt
 * sits on a tile in its player's position tint; on the pitch (no `tile`) it
 * stands alone, and `className` sizes it.
 */
export function PlannerShirt({
  team,
  position,
  tile,
  size = 56,
  className,
}: Readonly<{
  /** The club's FPL short name ("ARS"). */
  team: string;
  position?: PositionId;
  tile?: keyof typeof TILES;
  /** The shirt's width in px when it has no tile. */
  size?: number;
  className?: string;
}>) {
  if (!tile) {
    return (
      <span className={cn("block drop-shadow-[0_4px_3px_rgb(0_0_0/0.25)]", className)}>
        <Shirt club={team} size={size} />
      </span>
    );
  }
  return (
    <span className={cn("shirt-tile", TILES[tile], position && POSITION_CLASS[position], className)}>
      <Shirt club={team} />
    </span>
  );
}
