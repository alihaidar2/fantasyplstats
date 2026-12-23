import type { Metadata } from "next";
import RivalAnalysis from "@/components/features/tools/rival-analysis";
import { getSnapshot } from "@/lib/data";
import { pageMetadata } from "@/lib/metadata";
import { seasonOf } from "@/lib/recap/context";
import { buildRivalExample } from "@/lib/rival-example";
import { TOOLS_PATHS } from "@/lib/stats/tools";

export const metadata: Metadata = pageMetadata({
  title: "FPL mini-league rival analysis",
  description:
    "Enter your FPL team id and pick a mini-league: who your rivals own that you don't, your differentials, ownership in the league and the captain split.",
  path: TOOLS_PATHS.rivals,
});

export default function RivalsPage() {
  // Player names load from /tools/data.json in the browser; teams come from the site's own API (api/).
  const snapshot = getSnapshot();

  // The band, with the team id form in it, is the client component's: the form drives everything under it.
  return <RivalAnalysis version={snapshot.generatedAt} season={seasonOf(snapshot)} example={buildRivalExample(snapshot.bootstrap)} />;
}
