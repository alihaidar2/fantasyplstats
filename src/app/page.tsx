import type { Metadata } from "next";
import {
  ChipsPanel,
  FixturesPanel,
  HomeHeader,
  KpiTiles,
  PricesPanel,
  RecapPanel,
  TransfersPanel,
} from "@/components/features/home/home-dashboard";
import { getRecaps, getSnapshot } from "@/lib/data";
import { buildHomePage } from "@/lib/home";
import { homeMetadata } from "@/lib/metadata";

export const metadata: Metadata = homeMetadata;

// The gameweek at a glance: its header and numbers, the latest AI recap and
// the chips played, then the easiest fixtures, price moves and transfers in.
// The tools are in the sidebar (the menu on phones). With no recap published
// yet, the recap panel is left out and the rest stays.
export default function Home() {
  const { latest, gameweek, thisWeek } = buildHomePage(getSnapshot(), getRecaps());

  return (
    <div className="flex w-full max-w-[1400px] flex-col gap-3 p-4 md:gap-4 md:px-6 md:pt-5 md:pb-10">
      <HomeHeader gameweek={gameweek} deadline={thisWeek.deadline} />
      {gameweek && <KpiTiles gameweek={gameweek} />}
      {(latest || gameweek) && (
        <div className="flex flex-wrap gap-3 md:gap-4">
          {latest && <RecapPanel latest={latest} />}
          {gameweek && <ChipsPanel gameweek={gameweek} />}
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
