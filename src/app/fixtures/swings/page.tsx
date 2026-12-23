import type { Metadata } from "next";
import Link from "next/link";
import { PROSE_LINK_CLASS } from "@/components/common/styles";
import { RunsPanel, SwingPanel } from "@/components/features/fixtures/fixture-swings";
import { DifficultyKey } from "@/components/features/home/home-dashboard";
import { EmptyState } from "@/components/features/players-hub/hub-ui";
import { getSnapshot } from "@/lib/data";
import { swingsMetadata } from "@/lib/metadata";
import { PATHS } from "@/lib/site";
import { buildFixtureSwings, MIN_RUN } from "@/lib/stats/fixture-swings";

export const metadata: Metadata = swingsMetadata;

const span = ({ from, to }: { from: number; to: number }) => (from === to ? `GW${from}` : `GW${from}–${to}`);

export default function FixtureSwingsPage() {
  const swings = buildFixtureSwings(getSnapshot());
  const { horizon, windows, runs } = swings;

  return (
    <div className="flex flex-col gap-3 md:gap-4">
      <header>
        <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
          <h1 className="text-[22px] font-bold tracking-[-0.01em] md:text-2xl">Fixture swings</h1>
          <Link href={PATHS.fixtures} className="more">
            Full fixture matrix →
          </Link>
        </div>
        {runs.length > 0 && (
          <p className="mt-1.5 max-w-prose text-sm leading-normal text-subtle">
            {windows && (
              <>
                Each club&apos;s average fixture difficulty in {span(windows.now)} is compared with {span(windows.later)},
                to show whose fixtures are about to turn.{" "}
              </>
            )}
            Difficulty is FPL&apos;s own rating of each match, from 1 (easiest) to 5 (hardest).
          </p>
        )}
        {runs.length > 0 && (
          <p className="mt-2 flex flex-wrap gap-x-3.5 gap-y-1 text-xs text-subtle">
            <DifficultyKey />
            <span>both matches of a double count</span>
            <span>a blank (—) counts as a 5</span>
          </p>
        )}
      </header>

      {!horizon ? (
        <EmptyState title="The season's last deadline has passed.">
          There are no fixtures left to plan for. This page fills in again once FPL publishes next season&apos;s
          fixtures.
        </EmptyState>
      ) : !windows ? (
        <EmptyState title="Too few gameweeks left for a swing.">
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
        </EmptyState>
      ) : (
        <div className="grid gap-3 md:gap-4 xl:grid-cols-2 xl:items-start">
          <SwingPanel direction="improving" swings={swings.improving} windows={windows} />
          <SwingPanel direction="worsening" swings={swings.worsening} windows={windows} />
        </div>
      )}

      {horizon && runs.length > 0 && <RunsPanel runs={runs} horizon={horizon} minRun={MIN_RUN} />}
    </div>
  );
}
