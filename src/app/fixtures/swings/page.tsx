import type { Metadata } from "next";
import Link from "next/link";
import { NextSteps } from "@/components/common/next-steps";
import { PROSE_LINK_CLASS } from "@/components/common/styles";
import { BiggestSwings, RunsPanel, SwingPanel } from "@/components/features/fixtures/fixture-swings";
import { FxKey, Message, md } from "@/components/features/matches/md";
import { getSnapshot } from "@/lib/data";
import { swingsMetadata } from "@/lib/metadata";
import { PATHS } from "@/lib/site";
import { buildFixtureSwings, MIN_RUN } from "@/lib/stats/fixture-swings";
import { Band } from "@/components/layout/band";

export const metadata: Metadata = swingsMetadata;

const span = ({ from, to }: { from: number; to: number }) => (from === to ? `GW${from}` : `GW${from}–${to}`);

export default function FixtureSwingsPage() {
  const swings = buildFixtureSwings(getSnapshot());
  const { horizon, windows, runs } = swings;

  return (
    <div className={md.stack}>
      <Band
        title="Fixture swings"
        lead={
          runs.length > 0 && (
            <>
              {windows && (
                <>
                  Each club&apos;s average fixture difficulty in {span(windows.now)} is compared with {span(windows.later)},
                  to show whose fixtures are about to turn.{" "}
                </>
              )}
              Difficulty is FPL&apos;s own rating of each match, from 1 (easiest) to 5 (hardest).
            </>
          )
        }
        actions={
          <>
            <Link href={PATHS.fixtures} className="btn">
              Full fixture matrix
            </Link>
            <Link href={PATHS.rotation} className="btn">
              Rotation planner
            </Link>
          </>
        }
        aside={windows ? <BiggestSwings swings={swings} windows={windows} /> : undefined}
      />
      {runs.length > 0 && (
        <FxKey>
          <span>both matches of a double count</span>
          <span>a blank (—) counts as a 5</span>
        </FxKey>
      )}

      {!horizon ? (
        <Message title="The season's last deadline has passed.">
          There are no fixtures left to plan for. This page fills in again once FPL publishes next season&apos;s
          fixtures.
        </Message>
      ) : !windows ? (
        <Message title="Too few gameweeks left for a swing.">
          Only {span(horizon)} {horizon.from === horizon.to ? "is" : "are"} still to come, too short to compare one run
          of fixtures with the next.{" "}
          {runs.length === 0 && (
            <>
              See the{" "}
              <Link href={PATHS.fixtures} className={PROSE_LINK_CLASS}>
                fixture matrix
              </Link>{" "}
              for each club&apos;s last matches.
            </>
          )}
        </Message>
      ) : (
        <div className="grid gap-3.5 md:gap-[18px] xl:grid-cols-2 xl:items-start">
          <SwingPanel direction="improving" swings={swings.improving} windows={windows} />
          <SwingPanel direction="worsening" swings={swings.worsening} windows={windows} />
        </div>
      )}

      {horizon && runs.length > 0 && <RunsPanel runs={runs} horizon={horizon} minRun={MIN_RUN} />}
      <NextSteps from={PATHS.swings} />
    </div>
  );
}
