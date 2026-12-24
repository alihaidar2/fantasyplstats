// Who is who, for pages that update during a match: /live/names.json, every
// player's name, club and position, written by the build. The live feed itself
// has only ids, which keeps what is fetched every minute small; this file is
// fetched once. No zod and no React: it is in the page's JavaScript.

import type { LiveNames } from "./live";

export const LIVE_NAMES_PATH = "/live/names.json";

export interface LiveNamesFile {
  /** "2026-27": FPL gives the ids to other players every season. */
  season: string;
  /** [id, short name, full name ("" when it is the same), club, position, code] */
  players: [number, string, string, number, number, number][];
  /** [id, code, name, short name] */
  teams: [number, number, string, string][];
  /** [id, "GKP"] */
  positions: [number, string][];
}

/** The names, and the season their ids are good for. */
export type SeasonNames = LiveNames & { season: string };

export function packLiveNames({ elements, teams, element_types }: LiveNames, season: string): LiveNamesFile {
  return {
    season,
    players: elements.map((e) => {
      const full = `${e.first_name} ${e.second_name}`.trim();
      const name = e.web_name.trim() || full;
      return [e.id, name, full === name ? "" : full, e.team, e.element_type, e.code];
    }),
    teams: teams.map((t) => [t.id, t.code, t.name, t.short_name]),
    positions: element_types.map((p) => [p.id, p.singular_name_short]),
  };
}

export function unpackLiveNames(file: LiveNamesFile): SeasonNames {
  return {
    season: file.season,
    elements: file.players.map(([id, name, full, team, position, code]) => ({
      id,
      code,
      web_name: name,
      // One field holds the whole name: the pages only ever join the two.
      first_name: full || name,
      second_name: "",
      team,
      element_type: position,
    })),
    teams: file.teams.map(([id, code, name, short_name]) => ({ id, code, name, short_name })),
    element_types: file.positions.map(([id, singular_name_short]) => ({ id, singular_name_short })),
  };
}
