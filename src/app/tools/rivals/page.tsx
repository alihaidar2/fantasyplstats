import type { Metadata } from "next";
import RivalAnalysis from "@/components/features/tools/rival-analysis";
import { getSnapshot } from "@/lib/data";
import { pageMetadata } from "@/lib/metadata";
import { settledGameweeks } from "@/lib/fpl";
import { playerExpected } from "@/lib/projection-pages";
import { seasonOf } from "@/lib/recap/context";
import { buildRivalExample } from "@/lib/rival-example";
import { TOOLS_PATHS } from "@/lib/stats/tools";

export const metadata: Metadata = pageMetadata({
  title: "FPL mini-league hub: rivals, title race and chips",
  description:
    "Your FPL mini-league in one place: the title race, a head to head with any rival, chips left, points on the bench, and who your rivals own that you don't.",
  path: TOOLS_PATHS.rivals,
});

export default function RivalsPage() {
  // Player names load from /tools/data.json in the browser; teams come from the site's own API (api/).
  const snapshot = getSnapshot();

  // The band, with the team id form in it, is the client component's: the form drives everything under it.
  return (
    <RivalAnalysis
      version={snapshot.generatedAt}
      season={seasonOf(snapshot)}
      settled={settledGameweeks(snapshot.bootstrap.events).at(-1) ?? 0}
      example={buildRivalExample(snapshot.bootstrap, playerExpected(snapshot), snapshot.fixtures)}
    />
  );
}
