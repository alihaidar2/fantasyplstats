// A player's name, club and page, looked up by FPL id. Its own module, with
// types as its only imports from the data layer, so the pages that update in
// the browser can use it without the recap code and the zod schemas.

import type { Bootstrap } from "./fpl";
import { playerPath } from "./site";

/** What a lookup needs of `bootstrap`: the whole of it, or the live pages' small directory. */
export interface PlayerNames {
  elements: readonly Pick<Bootstrap["elements"][number], "id" | "code" | "web_name" | "first_name" | "second_name" | "team">[];
  teams: readonly Pick<Bootstrap["teams"][number], "id" | "short_name">[];
}

export interface PlayerRef {
  id: number;
  /** FPL's short name ("Haaland"). */
  name: string;
  /** The club's short name ("MCI"). */
  team: string;
  path: string;
}

/** Looks players up by id and names them as the site does. */
export function playerRefs(bootstrap: PlayerNames) {
  const elements = new Map(bootstrap.elements.map((e) => [e.id, e]));
  const teams = new Map(bootstrap.teams.map((t) => [t.id, t.short_name]));
  const ref = (e: PlayerNames["elements"][number]): PlayerRef => ({
    id: e.id,
    name: e.web_name.trim() || `${e.first_name} ${e.second_name}`.trim(),
    team: teams.get(e.team) ?? "—",
    path: playerPath(e),
  });
  return (id: number | null | undefined): PlayerRef | null => {
    const element = id == null ? undefined : elements.get(id);
    return element ? ref(element) : null;
  };
}
