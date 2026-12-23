import type { Metadata } from "next";
import { Band } from "@/components/layout/band";
import RivalAnalysis from "@/components/features/tools/rival-analysis";
import { getSnapshot } from "@/lib/data";
import { pageMetadata } from "@/lib/metadata";
import { TOOLS_PATHS } from "@/lib/stats/tools";

export const metadata: Metadata = pageMetadata({
  title: "FPL mini-league rival analysis",
  description:
    "Enter your FPL team id and pick a mini-league: who your rivals own that you don't, your differentials, ownership in the league and the captain split.",
  path: TOOLS_PATHS.rivals,
});

export default function RivalsPage() {
  // Player names load from /tools/data.json in the browser; teams come from the site's own API (api/).
  const { generatedAt } = getSnapshot();

  return (
    <div className="flex flex-col gap-3 md:gap-4">
      <Band
        title="Rival analysis"
        lead="See who your mini-league rivals own that you don't, where you've gone your own way, and who had the armband. Teams are as they stood at the last deadline: FPL keeps everyone's next moves private until the next one."
      />
      <RivalAnalysis version={generatedAt} />
    </div>
  );
}
