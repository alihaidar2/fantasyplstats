import type { Metadata } from "next";
import { NextSteps } from "@/components/common/next-steps";
import FixtureMatrix, { type MatrixClubs } from "@/components/features/fixtures/fixture-matrix";
import { fixturesAnswer } from "@/lib/answers";
import { getSnapshot } from "@/lib/data";
import { buildFixtureMatrix } from "@/lib/fpl";
import { fixturesMetadata } from "@/lib/metadata";
import { PATHS } from "@/lib/site";
import { buildClubs } from "@/lib/stats/teams";

export const metadata: Metadata = fixturesMetadata;

export default function FixturesPage() {
  const { bootstrap, fixtures } = getSnapshot();
  const matrix = buildFixtureMatrix(bootstrap, fixtures);
  const clubs: MatrixClubs = Object.fromEntries(buildClubs(bootstrap.teams).map((c) => [c.shortName, [c.name, c.path]]));

  // The band is drawn by the matrix: its range slider and easiest runs live there.
  return (
    <>
      <FixtureMatrix matrix={matrix} clubs={clubs} answer={fixturesAnswer(matrix, (code) => clubs[code]?.[0] ?? code)} />
      <NextSteps from={PATHS.fixtures} />
    </>
  );
}
