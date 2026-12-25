import type { Metadata } from "next";
import { seasonTeamScript } from "@/components/features/tools/rivals-storage";
import YourSeason from "@/components/features/tools/your-season";
import { getManagerTeams, getSnapshot } from "@/lib/data";
import { pageMetadata } from "@/lib/metadata";
import { buildSeasonPage } from "@/lib/season-pages";
import { TOOLS_PATHS } from "@/lib/stats/tools";

export const metadata: Metadata = pageMetadata({
  title: "FPL season review: where your points were won and lost",
  description:
    "Enter your FPL team id and see your season so far: your captains against the game's most-captained player, what your transfers brought, your bench, hits and chips, and each gameweek against the average.",
  path: TOOLS_PATHS.season,
});

export default function SeasonPage() {
  const page = buildSeasonPage(getSnapshot(), getManagerTeams());
  // The band, with the team id form in it, is the client component's. A team's season comes from the site's own API (api/).
  return (
    <>
      <script dangerouslySetInnerHTML={{ __html: seasonTeamScript(page.season) }} />
      <YourSeason {...page} />
    </>
  );
}
