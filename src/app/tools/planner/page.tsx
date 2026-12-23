import type { Metadata } from "next";
import Link from "next/link";
import SquadPlanner from "@/components/features/tools/squad-planner";
import { getSnapshot } from "@/lib/data";
import { pageMetadata } from "@/lib/metadata";
import { TOOLS_PATHS } from "@/lib/stats/tools";
import { Band } from "@/components/layout/band";

export const metadata: Metadata = pageMetadata({
  title: "FPL squad and transfer planner",
  description:
    "Plan your FPL squad and transfers: 15 players within £100.0m and 3 per club, your XI and captain, the fixtures ahead and the points cost of every hit.",
  path: TOOLS_PATHS.planner,
});

export default function PlannerPage() {
  // Only the snapshot time is passed down: the players and fixtures load
  // from /tools/data.json in the browser, so this page stays small.
  const { generatedAt } = getSnapshot();

  return (
    <div className="flex flex-col gap-3 md:gap-4">
      <Band
        title="Squad and transfer planner"
        lead={
          <>
            Build a 15-player squad within FPL&apos;s rules, pick your starting XI and captain, and plan transfers
            against the fixtures ahead. It checks the rules, adds up the money and points hits, and suggests transfers
            by clear rules such as injuries, fixtures and form; it doesn&apos;t predict points. Your squad is saved in
            this browser and in the page link, so you can share it.{" "}
            <Link href={TOOLS_PATHS.compare}>Compare players</Link> before you decide.
          </>
        }
      />
      <SquadPlanner version={generatedAt} />
    </div>
  );
}
