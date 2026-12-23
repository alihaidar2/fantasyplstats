import type { Metadata } from "next";
import Link from "next/link";
import FixtureMatrix from "@/components/features/fixtures/fixture-matrix";
import { getSnapshot } from "@/lib/data";
import { buildFixtureMatrix } from "@/lib/fpl";
import { fixturesMetadata } from "@/lib/metadata";
import { PATHS } from "@/lib/site";
import { Band } from "@/components/layout/band";

export const metadata: Metadata = fixturesMetadata;

export default function FixturesPage() {
  const { bootstrap, fixtures } = getSnapshot();
  const matrix = buildFixtureMatrix(bootstrap, fixtures);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <Band
        title="Fixture difficulty matrix"
        lead={
          <>
            Planning a chip? See which clubs play twice or not at all in the{" "}
            <Link href={PATHS.schedule}>double and blank gameweek planner</Link>, or each club&apos;s form in the{" "}
            <Link href={PATHS.teams}>league table</Link>.
          </>
        }
      />
      <FixtureMatrix matrix={matrix} />
    </div>
  );
}
