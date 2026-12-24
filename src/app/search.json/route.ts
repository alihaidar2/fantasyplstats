import { getCreatorCalls, getManagerTeams, getSnapshot } from "@/lib/data";
import { buildSearchIndex } from "@/lib/search-index";

// Written to out/search.json at build time: the names the site-wide search
// looks through (src/lib/search.ts). The browser fetches it when the search is
// first opened, never before.
export const dynamic = "force-static";

export function GET() {
  return Response.json(buildSearchIndex(getSnapshot(), getManagerTeams(), getCreatorCalls()));
}
