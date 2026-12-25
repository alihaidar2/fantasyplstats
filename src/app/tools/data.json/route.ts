import { getEliteStandings, getSnapshot } from "@/lib/data";
import { nextProjections } from "@/lib/projection-pages";
import { buildToolsData } from "@/lib/stats/tools-data";

// Written to out/tools/data.json at build time: the compact player and fixture
// data the squad planner and player comparison load in the browser, with the
// tracked managers' ownership when the build has their teams, and the
// expected-points model's figures when a gameweek is next.
export const dynamic = "force-static";

export function GET() {
  const elite = getEliteStandings();
  const snapshot = getSnapshot();
  return Response.json(
    buildToolsData(
      snapshot,
      elite && {
        gameweek: elite.gameweek,
        managers: elite.managers,
        owned: [...elite.byPlayer].map(([id, standing]) => [id, standing.owned]),
      },
      nextProjections(snapshot),
    ),
  );
}
