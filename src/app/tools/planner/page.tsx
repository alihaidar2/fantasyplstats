import type { Metadata } from "next";
import Link from "next/link";
import { NextSteps } from "@/components/common/next-steps";
import { PROSE_LINK_CLASS } from "@/components/common/styles";
import SquadPlanner from "@/components/features/tools/squad-planner";
import { getSnapshot } from "@/lib/data";
import { pageMetadata } from "@/lib/metadata";
import { nearDeadlines } from "@/lib/stats/saved-squad";
import { TOOLS_PATHS } from "@/lib/stats/tools";

export const metadata: Metadata = pageMetadata({
  title: "FPL transfer planner: plan your squad and transfers",
  description:
    "Plan your FPL transfers on your own squad: the money left, the points each hit costs, your XI and captain and the fixtures ahead, by FPL's rules.",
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
      <section aria-labelledby="about-planner" className="mt-10 md:mt-[52px]">
        <h2 id="about-planner" className="sec-title">
          What the planner does
        </h2>
        <div className="mt-3 flex max-w-prose flex-col gap-3 text-base leading-normal text-fg2">
          <p>
            It is for anyone working out the next transfer in Fantasy Premier League. Load your team with your FPL team id, or build
            one, then sell and buy. The planner keeps FPL&apos;s rules for you: 15 players within £100.0m, three from one club at
            most, and 4 points for every transfer past your free ones.
          </p>
          <p>
            What you get back is your squad after the move, with the money left, the points it costs and the fixtures ahead. The
            squad is saved in this browser and in the page&apos;s link, so you can share it.
          </p>
          <p>
            It can suggest moves too. The transfer ideas come from fixed rules such as injuries, fixtures and form. The best plan is
            a search for the most expected points, which are this site&apos;s own estimates: any one gameweek can land well above or
            below them. In tests its plans did better than making no transfers, and not as well as the ones good managers made
            themselves.{" "}
            <Link href={TOOLS_PATHS.compare} className={PROSE_LINK_CLASS}>
              Compare players
            </Link>{" "}
            before you decide.
          </p>
        </div>
      </section>
      <NextSteps from={TOOLS_PATHS.planner} />
    </>
  );
}
