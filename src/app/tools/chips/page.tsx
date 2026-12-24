import type { Metadata } from "next";
import Link from "next/link";
import { ChipContext } from "@/components/features/tools/chip-context";
import ChipPlanner from "@/components/features/tools/chip-planner";
import { Band } from "@/components/layout/band";
import { buildChipCalendar, buildChipRecords, deadlineLabels, exampleSquad } from "@/lib/chip-pages";
import { getManagerTeams, getSnapshot } from "@/lib/data";
import { pageMetadata } from "@/lib/metadata";
import { PATHS } from "@/lib/site";
import { TOOLS_PATHS } from "@/lib/stats/tools";

export const metadata: Metadata = pageMetadata({
  title: "FPL chip planner: Wildcard, Free Hit, Bench Boost and Triple Captain",
  description:
    "What each FPL chip is worth to your own squad over the next three gameweeks in expected points, which chips you have left and when they run out, and the double and blank gameweeks FPL has announced.",
  path: TOOLS_PATHS.chips,
});

export default function ChipsPage() {
  // The players and their expected points load from /tools/data.json in the browser; the page itself carries
  // only the rest of the season's fixtures, an example squad and the tracked managers' record.
  const snapshot = getSnapshot();
  const teams = getManagerTeams();
  const calendar = buildChipCalendar(snapshot);
  const records = buildChipRecords(snapshot, teams);

  return (
    <div className="flex flex-col gap-10 [--stack-gap:40px] md:gap-[52px] md:[--stack-gap:52px]">
      <Band
        title="Chip planner"
        lead="What your Wildcard, Free Hit, Bench Boost and Triple Captain are worth to your own squad in the gameweeks the site can estimate, and what is known about the gameweeks after. It shows the figures and how unsure they are. When to play a chip is your call."
        actions={
          <>
            <Link href={TOOLS_PATHS.planner} className="btn btn-brand">
              Squad planner
            </Link>
            <Link href={PATHS.schedule} className="btn">
              Doubles and blanks
            </Link>
          </>
        }
      />
      <ChipPlanner version={snapshot.generatedAt} calendar={calendar} deadlines={deadlineLabels(calendar)} example={exampleSquad(snapshot)} />
      <ChipContext records={records} managers={records[0]?.chips[0]?.managers ?? 0} />
    </div>
  );
}
