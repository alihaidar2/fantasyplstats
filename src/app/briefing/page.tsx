import type { Metadata } from "next";
import {
  AbsencesBlock,
  BriefingHeader,
  EliteBlock,
  ExpertsBlock,
  FixturesBlock,
  RecapBlock,
  SeasonOver,
} from "@/components/features/briefing/briefing";
import { PricesPanel } from "@/components/features/home/home-dashboard";
import { buildBriefing } from "@/lib/briefing";
import { getCreatorCalls, getManagerTeams, getRecaps, getSnapshot } from "@/lib/data";
import { nextDeadline } from "@/lib/home";
import { briefingMetadata } from "@/lib/metadata";

export function generateMetadata(): Metadata {
  return briefingMetadata(nextDeadline(getSnapshot().bootstrap.events)?.gameweek ?? null);
}

// Everything to check before the next deadline on one page: a few lines from
// each of the pages it links to. Blocks without data are left out, except that
// missing creator calls are said to be missing.
export default function BriefingPage() {
  const briefing = buildBriefing(getSnapshot(), {
    recaps: getRecaps(),
    creatorCalls: getCreatorCalls(),
    managerTeams: getManagerTeams(),
  });
  const { deadline, experts, elite, fixtures, absences, prices, recap } = briefing;

  return (
    <div className="flex flex-col gap-3 md:gap-4">
      <BriefingHeader deadline={deadline} />
      {deadline ? (
        <ExpertsBlock experts={experts} gameweek={deadline.gameweek} linked={briefing.hasCreatorCalls} />
      ) : (
        <SeasonOver />
      )}
      {elite && <EliteBlock elite={elite} />}
      {fixtures && deadline && <FixturesBlock fixtures={fixtures} gameweek={deadline.gameweek} />}
      {(absences || prices) && (
        <div className="flex flex-wrap gap-3 md:gap-4">
          {absences && <AbsencesBlock absences={absences} />}
          {prices && <PricesPanel data={prices} />}
        </div>
      )}
      {recap && <RecapBlock latest={recap} />}
    </div>
  );
}
