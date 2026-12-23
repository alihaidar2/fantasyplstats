import type { Metadata } from "next";
import {
  ChipsPanel,
  EliteMovesPanel,
  FixturesPanel,
  HomeHeader,
  KpiTiles,
  PricesPanel,
  RecapPanel,
  TransfersPanel,
} from "@/components/features/home/home-dashboard";
import { JsonLd } from "@/components/common/json-ld";
import { getCreatorCalls, getManagerTeams, getRecaps, getSnapshot } from "@/lib/data";
import { buildHomePage } from "@/lib/home";
import { buildTeamsPage, eliteMoves } from "@/lib/manager-pages";
import { homeMetadata } from "@/lib/metadata";
import { websiteJsonLd } from "@/lib/structured-data";

export const metadata: Metadata = homeMetadata;

// The gameweek at a glance: its header and numbers, the latest AI recap and
// the chips played, then the easiest fixtures, price moves and transfers in.
// The tools are in the top bar's menus (the menu on phones). With no recap published
// yet, the recap panel is left out and the rest stays. With the tracked
// managers' teams fetched, what they bought and sold sits beside the chips.
export default function Home() {
  const { latest, gameweek, thisWeek } = buildHomePage(getSnapshot(), getRecaps());
  const elite = eliteMoves(buildTeamsPage(getSnapshot(), getManagerTeams(), getCreatorCalls()));

  return (
    <div className="flex flex-col gap-3 md:gap-4">
      <JsonLd data={websiteJsonLd()} />
      <HomeHeader gameweek={gameweek} deadline={thisWeek.deadline} />
      {gameweek && <KpiTiles gameweek={gameweek} />}
      {(latest || gameweek || elite) && (
        <div className="flex flex-wrap gap-3 md:gap-4">
          {latest && <RecapPanel latest={latest} />}
          {gameweek && <ChipsPanel gameweek={gameweek} />}
          {elite && <EliteMovesPanel moves={elite} />}
        </div>
      )}
      <div className="flex flex-wrap gap-3 md:gap-4">
        <FixturesPanel data={thisWeek} />
        <PricesPanel data={thisWeek} />
        <TransfersPanel players={thisWeek.mostTransferredIn} data={thisWeek} />
      </div>
    </div>
  );
}
