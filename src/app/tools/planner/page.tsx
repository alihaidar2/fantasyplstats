import type { Metadata } from "next";
import Link from "next/link";
import { PROSE_LINK_CLASS } from "@/components/common/styles";
import SquadPlanner from "@/components/features/tools/squad-planner";
import { getSnapshot } from "@/lib/data";
import { pageMetadata } from "@/lib/metadata";
import { nearDeadlines } from "@/lib/stats/saved-squad";
import { TOOLS_PATHS } from "@/lib/stats/tools";

export const metadata: Metadata = pageMetadata({
  title: "FPL squad and transfer planner",
  description:
    "Plan your FPL squad and transfers: 15 players within £100.0m and 3 per club, your XI and captain, the fixtures ahead and the points cost of every hit.",
  path: TOOLS_PATHS.planner,
});

export default function PlannerPage() {
  // Only the snapshot time is passed down: the players and fixtures load
  // from /tools/data.json in the browser, so this page stays small.
  const { generatedAt, bootstrap } = getSnapshot();

  return (
    <>
      {/* The planner draws the page's band itself: the pitch is the band's main thing. */}
      <SquadPlanner version={generatedAt} deadlines={nearDeadlines(bootstrap.events)} />
      <p className="mt-10 max-w-prose text-[15px] leading-normal text-fg2 md:mt-[52px]">
        Build a 15-player squad within FPL&apos;s rules, pick your starting XI and captain, and plan transfers against the
        fixtures ahead. The planner checks the rules and adds up the money and points hits. Its transfer ideas come from
        fixed rules such as injuries, fixtures and form; its best plan is a search for the most expected points. Expected
        points are this site&apos;s own estimates, and any one gameweek can land well above or below them. Your squad is
        saved in this browser
        and in the page link, so you can share it.{" "}
        <Link href={TOOLS_PATHS.compare} className={PROSE_LINK_CLASS}>
          Compare players
        </Link>{" "}
        before you decide.
      </p>
    </>
  );
}
