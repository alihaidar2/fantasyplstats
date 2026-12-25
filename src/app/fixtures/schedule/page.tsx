import type { Metadata } from "next";
import Link from "next/link";
import { NextSteps } from "@/components/common/next-steps";
import { Card, Message, md } from "@/components/features/matches/md";
import { NextUp, PlannerGrid, PlannerWeeks } from "@/components/features/matches/schedule-view";
import { getSnapshot } from "@/lib/data";
import { PATHS } from "@/lib/site";
import { buildSchedulePlanner, scheduleMetadata, seasonLabel } from "@/lib/stats/matches";
import { Band } from "@/components/layout/band";

export const metadata: Metadata = scheduleMetadata(seasonLabel(getSnapshot()));

export default function SchedulePage() {
  const planner = buildSchedulePlanner(getSnapshot());
  const { gameweeks, postponed, hasDoublesOrBlanks } = planner;
  const nextUp = hasDoublesOrBlanks && gameweeks.length > 0 ? <NextUp planner={planner} /> : null;

  return (
    <div className={md.stack}>
      <Band
        title="Double and blank gameweek planner"
        lead={
          <>
            In a double gameweek a club plays twice, so its players can score twice; in a blank it doesn&apos;t play at
            all. This page lists both for every gameweek still to come, from FPL&apos;s current fixture list.
          </>
        }
        actions={
          <Link href={PATHS.fixtures} className="btn">
            Fixture difficulty matrix
          </Link>
        }
        aside={nextUp}
      />

      {gameweeks.length === 0 ? (
        <Message title="Every gameweek has started.">
          There are no gameweeks left to plan for this season. The planner fills in again once FPL publishes next
          season&apos;s fixtures.
        </Message>
      ) : !hasDoublesOrBlanks ? (
        <Message title="No double or blank gameweeks yet.">
          In FPL&apos;s current fixture list every club plays exactly once in{" "}
          {gameweeks.length === 1 ? "the one gameweek" : `each of the ${gameweeks.length} gameweeks`} still to come (GW{gameweeks[0]}
          {gameweeks.length > 1 ? `–${gameweeks.at(-1)}` : ""}). Doubles and blanks usually appear when cup ties move
          league matches; they&apos;ll show up here as soon as FPL reschedules a fixture.
        </Message>
      ) : (
        <>
          <PlannerGrid planner={planner} />
          <PlannerWeeks planner={planner} />
        </>
      )}

      {postponed.length > 0 && (
        <Card
          id="postponed"
          title="Postponed, not yet rescheduled"
          note="These matches have no gameweek yet. When FPL moves one into a gameweek, both clubs usually get a double."
        >
          <ul className="grid gap-1 text-base font-[650]">
            {postponed.map((f) => (
              <li key={f.id}>
                {f.home.name} v {f.away.name}
              </li>
            ))}
          </ul>
        </Card>
      )}
      <NextSteps from={PATHS.schedule} />
    </div>
  );
}
