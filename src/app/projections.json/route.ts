import { getSnapshot } from "@/lib/data";
import { buildProjectionsPage } from "@/lib/projection-pages";
import { buildProjectionsFile } from "@/lib/stats/projections";

// Written to out/projections.json at build time: every player's start chance,
// expected minutes and expected points for the next gameweek, and the weighted
// three-gameweek figure (docs/projections.md). The site's own pages don't load
// it (the planner's copy is in /tools/data.json); it is there for anyone who
// wants the numbers.
export const dynamic = "force-static";

export function GET() {
  const snapshot = getSnapshot();
  return Response.json(buildProjectionsFile(buildProjectionsPage(snapshot).projections, snapshot.generatedAt));
}
