import { getSnapshot } from "@/lib/data";
import { seasonOf } from "@/lib/recap/context";
import { packLiveNames } from "@/lib/stats/live-names";

// Written to out/live/names.json at build time: every player's name, club and
// position, which the live pages fetch once to put names to the live feed's ids.
export const dynamic = "force-static";

export function GET() {
  return Response.json(packLiveNames(getSnapshot().bootstrap, seasonOf(getSnapshot())));
}
