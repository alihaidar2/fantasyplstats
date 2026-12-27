import type { Metadata } from "next";
import { ZoneScript } from "@/components/common/local-time";
import {
  AbsencesBlock,
  BriefingHeader,
  BriefingNav,
  EliteBlock,
  ExpertsBlock,
  FixturesBlock,
  PricesBlock,
  RecapBlock,
  SeasonOver,
} from "@/components/features/briefing/briefing";
import { DeadlineReminders } from "@/components/features/briefing/deadline-reminders";
import { buildBriefing } from "@/lib/briefing";
import { getCreatorCalls, getManagerTeams, getRecaps, getSnapshot } from "@/lib/data";
import { nextDeadline, playerKits } from "@/lib/home";
import { briefingMetadata } from "@/lib/metadata";
import { seasonOf } from "@/lib/recap/context";
import { REMINDERS_ID } from "@/lib/site";

export function generateMetadata(): Metadata {
  return briefingMetadata(nextDeadline(getSnapshot().bootstrap.events)?.gameweek ?? null);
}

// Everything to check before the next deadline on one page: a few lines from
// each of the pages it links to. The band carries the gameweek, its deadline
// and the countdown; a row of links under it jumps to each section. Sections
// without data are left out, except that missing creator calls are said to be
// missing.
export default function BriefingPage() {
  const snapshot = getSnapshot();
  const briefing = buildBriefing(snapshot, {
    recaps: getRecaps(),
    creatorCalls: getCreatorCalls(),
    managerTeams: getManagerTeams(),
  });
  const { deadline, experts, elite, fixtures, absences, prices, recap } = briefing;
  const kits = playerKits(snapshot.bootstrap);
  const built = { season: seasonOf(snapshot), at: snapshot.generatedAt };
  const sections = [
    deadline && { id: "experts", label: "Experts" },
    elite && { id: "elite", label: "Elite" },
    fixtures && deadline && { id: "fixtures", label: "Fixtures" },
    absences && { id: "absences", label: "Injuries and bans" },
    prices && { id: "prices", label: "Prices" },
    recap && { id: "last-gameweek", label: recap.isLastGameweek ? "Last gameweek" : "Latest recap" },
    { id: REMINDERS_ID, label: "Reminders" },
  ].filter((s): s is { id: string; label: string } => Boolean(s));

  return (
    <>
      {deadline && <ZoneScript deadlines={[deadline.time]} />}
      <BriefingHeader deadline={deadline} firstMatch={fixtures?.matches[0]} />
      <BriefingNav sections={sections} />
      {deadline ? (
        <ExpertsBlock experts={experts} gameweek={deadline.gameweek} linked={briefing.hasCreatorCalls} kits={kits} />
      ) : (
        <SeasonOver />
      )}
      {elite && <EliteBlock elite={elite} kits={kits} />}
      {fixtures && deadline && <FixturesBlock fixtures={fixtures} gameweek={deadline.gameweek} />}
      {absences && <AbsencesBlock absences={absences} built={built} />}
      {prices && <PricesBlock prices={prices} built={built} />}
      {recap && <RecapBlock latest={recap} />}
      <DeadlineReminders />
    </>
  );
}
