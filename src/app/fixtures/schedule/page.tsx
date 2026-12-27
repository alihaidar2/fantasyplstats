import type { Metadata } from "next";
import Link from "next/link";
import { NextSteps } from "@/components/common/next-steps";
import { Card, Message, md } from "@/components/features/matches/md";
import { Deadlines, NextUp, PlannerGrid, PlannerWeeks } from "@/components/features/matches/schedule-view";
import { doublesAnswer } from "@/lib/answers";
import { getSnapshot } from "@/lib/data";
import { DEADLINES_ID, PATHS } from "@/lib/site";
import { buildSchedulePlanner, scheduleMetadata, seasonLabel } from "@/lib/stats/matches";
import { Band } from "@/components/layout/band";

export const metadata: Metadata = scheduleMetadata(seasonLabel(getSnapshot()));

export default function SchedulePage() {
  const planner = buildSchedulePlanner(getSnapshot());
  const { gameweeks, postponed, hasDoublesOrBlanks } = planner;
  const answer = doublesAnswer(planner);
  const nextUp = hasDoublesOrBlanks && gameweeks.length > 0 ? <NextUp planner={planner} /> : null;

  return (
    <div className={md.stack}>
      <Band
        title="Double and blank gameweeks"
        lead={
          <>
            {answer && <>{answer} </>}In a double gameweek a club plays twice, so its players can score twice; in a blank it
            doesn&apos;t play at all.
          </>
        }
        actions={
          <>
            <Link href={PATHS.fixtures} className="btn">
              Fixture difficulty
            </Link>
            {gameweeks.length > 0 && (
              <a href={`#${DEADLINES_ID}`} className="btn">
                Every deadline
              </a>
            )}
          </>
        }
        aside={nextUp}
      />

      {gameweeks.length === 0 ? (
        <Message title="Every gameweek has started.">
          There are no gameweeks left to plan for this season. This page fills in again once FPL publishes next
          season&apos;s fixtures.
        </Message>
      ) : !hasDoublesOrBlanks ? (
        <Message title="When will there be some?">
          Doubles and blanks usually appear when cup ties move league matches. They&apos;ll show up here once FPL puts a match in another
          gameweek; until then this page doesn&apos;t guess.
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
      {gameweeks.length > 0 && <Deadlines planner={planner} />}
      <NextSteps from={PATHS.schedule} />
    </div>
  );
}
