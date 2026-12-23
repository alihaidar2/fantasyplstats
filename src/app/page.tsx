import type { Metadata } from "next";
import {
  ChipsPanel,
  EliteMovesPanel,
  FixturesPanel,
  HomeHeader,
  KpiTiles,
  PricesPanel,
  RecapPanel,
  SECTION,
  SectionHead,
  ToolsPanel,
  TransfersPanel,
} from "@/components/features/home/home-dashboard";
import { JsonLd } from "@/components/common/json-ld";
import { getCreatorCalls, getManagerTeams, getRecaps, getSnapshot } from "@/lib/data";
import { buildHomePage, playerKits } from "@/lib/home";
import { buildTeamsPage, eliteMoves } from "@/lib/manager-pages";
import { homeMetadata } from "@/lib/metadata";
import { websiteJsonLd } from "@/lib/structured-data";
import { cn } from "@/lib/utils";

export const metadata: Metadata = homeMetadata;

// The gameweek at a glance. The band says where the gameweek is, with its top
// scorers and the countdown to the next deadline; the figure strip overlaps
// it. Then the latest AI recap as "The story of the week", the most
// transferred-in players, the easiest fixtures and price moves, the chips
// played beside the elite managers' moves, and the tools. With no recap
// published yet the story is left out and the rest stays; the elite moves
// need the tracked managers' teams; before the season starts the page opens
// on the next deadline.
export default function Home() {
  const snapshot = getSnapshot();
  const { latest, gameweek, thisWeek } = buildHomePage(snapshot, getRecaps());
  const elite = eliteMoves(buildTeamsPage(snapshot, getManagerTeams(), getCreatorCalls()));
  const { deadline } = thisWeek;

  return (
    <>
      <JsonLd data={websiteJsonLd()} />
      <HomeHeader gameweek={gameweek} deadline={deadline} />
      {gameweek && <KpiTiles gameweek={gameweek} />}
      {latest && <RecapPanel latest={latest} />}
      <TransfersPanel players={thisWeek.mostTransferredIn} data={thisWeek} />
      <section aria-labelledby="plan" className={SECTION}>
        <SectionHead
          id="plan"
          title={deadline ? `Plan for Gameweek ${deadline.gameweek}` : "Fixtures and prices"}
          note="Who has a kind run, and whose price just moved"
        />
        <div className="grid gap-3 md:gap-[18px]">
          <FixturesPanel data={thisWeek} />
          <PricesPanel data={thisWeek} />
        </div>
      </section>
      {(gameweek || elite) && (
        <section aria-labelledby="managers" className={SECTION}>
          <SectionHead id="managers" title="How managers played it" note={gameweek ? `Gameweek ${gameweek.gameweek}` : undefined} />
          <div className={cn("grid gap-3 md:gap-[18px]", gameweek && elite && "lg:grid-cols-2")}>
            {gameweek && <ChipsPanel gameweek={gameweek} wide={!elite} />}
            {elite && <EliteMovesPanel moves={elite} kits={playerKits(snapshot.bootstrap)} />}
          </div>
        </section>
      )}
      <ToolsPanel deadline={deadline} />
    </>
  );
}
