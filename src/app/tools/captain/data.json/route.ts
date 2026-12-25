import { buildCaptainFile } from "@/lib/captain-pages";
import { getCreatorCalls, getManagerTeams, getSnapshot } from "@/lib/data";

// Written to out/tools/captain/data.json at build time: what the captain
// comparison shows that isn't in /tools/data.json (goals conceded, penalties,
// latest matches, the tracked managers' and the creators' captains).
export const dynamic = "force-static";

export function GET() {
  return Response.json(buildCaptainFile(getSnapshot(), getManagerTeams(), getCreatorCalls()));
}
