import type { Metadata } from "next";
import PlayerCompare from "@/components/features/tools/player-compare";
import { getSnapshot } from "@/lib/data";
import { pageMetadata } from "@/lib/metadata";
import { TOOLS_PATHS } from "@/lib/stats/tools";

export const metadata: Metadata = pageMetadata({
  title: "Compare FPL players",
  description:
    "Compare up to four FPL players side by side: price, ownership, points, form, xG, xA, per-90 stats, bonus, defensive contributions and fixtures.",
  path: TOOLS_PATHS.compare,
});

export default function ComparePage() {
  // The player data loads from /tools/data.json in the browser. The component draws
  // the page's band too, because the players picked go in it.
  const { generatedAt } = getSnapshot();
  return <PlayerCompare version={generatedAt} />;
}
