import type { Metadata } from "next";
import Link from "next/link";
import PlayerCompare from "@/components/features/tools/player-compare";
import { getSnapshot } from "@/lib/data";
import { pageMetadata } from "@/lib/metadata";
import { TOOLS_PATHS } from "@/lib/stats/tools";
import { Band } from "@/components/layout/band";

export const metadata: Metadata = pageMetadata({
  title: "Compare FPL players",
  description:
    "Compare up to four FPL players side by side: price, ownership, points, form, xG, xA, per-90 stats, bonus, defensive contributions and fixtures.",
  path: TOOLS_PATHS.compare,
});

export default function ComparePage() {
  // The player data loads from /tools/data.json in the browser.
  const { generatedAt } = getSnapshot();

  return (
    <div className="flex flex-col gap-3 md:gap-4">
      <Band
        title="Compare players"
        lead={
          <>
            Put two to four players side by side, with the better number in each row highlighted. The page link keeps
            your selection, so you can share it. Ready to choose? <Link href={TOOLS_PATHS.planner}>Plan your squad</Link>.
          </>
        }
      />
      <PlayerCompare version={generatedAt} />
    </div>
  );
}
