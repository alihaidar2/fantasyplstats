import { getSnapshot } from "@/lib/data";
import { buildSeasonData } from "@/lib/season-pages";

// Written to out/tools/season/data.json at build time: every player's points
// in each gameweek so far, with the game's average score and most-captained
// player. "Your season" reads it in the browser once a team id is entered.
export const dynamic = "force-static";

export function GET() {
  return Response.json(buildSeasonData(getSnapshot()));
}
