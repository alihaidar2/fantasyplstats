// Builds the site-wide search's file, /search.json, from the snapshot, the
// tracked managers' teams and the creators' calls (see search.ts for what is
// in it). Build time only.

import { creatorPageIds } from "./creator-pages";
import type { CreatorCallsFile } from "./creators/calls";
import { managerById } from "./creators/managers";
import { creatorById } from "./creators/sources";
import type { ManagerTeams } from "./creators/teams";
import type { Snapshot } from "./fpl";
import { managerPageIds } from "./manager-pages";
import { seasonOf } from "./recap/context";
import { packSearchIndex, type SearchIndex } from "./search";
import { buildClubs } from "./stats/teams";

export function buildSearchIndex(snapshot: Snapshot, teams: ManagerTeams | null, calls: readonly CreatorCallsFile[]): SearchIndex {
  const { bootstrap } = snapshot;
  const clubs = new Map(bootstrap.teams.map((t) => [t.id, t.short_name]));
  return packSearchIndex({
    season: seasonOf(snapshot),
    clubs: buildClubs(bootstrap.teams).map((c) => [c.shortName, c.name, c.slug]),
    players: bootstrap.elements.map((e) => {
      const fullName = `${e.first_name} ${e.second_name}`.trim();
      return {
        name: e.web_name.trim() || fullName,
        fullName: fullName || e.web_name.trim(),
        club: clubs.get(e.team) ?? "",
        pos: e.element_type,
        price: e.now_cost,
        code: e.code,
        owned: Number(e.selected_by_percent),
      };
    }),
    // Only people with a page: everything the search finds must open.
    managers: managerPageIds(snapshot, teams).map((id) => [id, managerById(id)?.name ?? id]),
    creators: creatorPageIds(calls).map((id) => [id, creatorById(id)?.name ?? id]),
  });
}
