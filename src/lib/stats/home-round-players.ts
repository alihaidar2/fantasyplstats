// The players in the top of the home page while a gameweek is on: the best
// scores so far, what the most-captained player has, and everyone's points for
// a saved squad. Read off the live page's own figures (buildLivePage), so the
// two pages can't disagree. Apart from home-round.ts because the browser
// fetches it only once there is a feed to show.

import { playerPath } from "../site";
import type { LiveNames, LivePage } from "./live";
import type { RoundPlayer } from "./home-round";

/** How many top scorers the band shows. */
export const ROUND_SCORERS = 3;

export interface RoundScorer {
  id: number;
  name: string;
  path: string;
  /** "NEW" */
  team: string;
  clubName: string;
  /** "MID", or null for a position FPL adds later. */
  position: string | null;
  /** With provisional bonus. */
  points: number;
  /** "2 goals, 1 assist"; "" with nothing to name. */
  detail: string;
}

export interface RoundPlayers {
  gameweek: number;
  /** Best first; empty until three players have points. */
  scorers: RoundScorer[];
  captain: RoundPlayer | null;
  /** Everyone who has played and his points, in turn: [id, points, id, points, ...]. */
  points: number[];
}

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

/** `captain` is the most-captained player's id, when FPL has said for this gameweek. */
export function roundPlayers(page: LivePage, names: LiveNames, captain: number | null): RoundPlayers {
  const clubs = new Map(names.teams.map((t) => [t.short_name, t.name]));
  const scored = page.players.slice(0, ROUND_SCORERS).filter((p) => p.projected > 0);
  const known = captain === null ? undefined : names.elements.find((e) => e.id === captain);
  return {
    gameweek: page.gameweek,
    scorers:
      scored.length < ROUND_SCORERS
        ? []
        : scored.map((p) => ({
            id: p.id,
            name: p.name,
            path: playerPath(p),
            team: p.team,
            clubName: clubs.get(p.team) ?? "",
            position: ["GKP", "DEF", "MID", "FWD"].includes(p.position) ? p.position : null,
            points: p.projected,
            detail: [
              p.goals > 0 && plural(p.goals, "goal"),
              p.assists > 0 && plural(p.assists, "assist"),
              // FPL gives forwards nothing for one.
              p.cleanSheets > 0 && p.position !== "FWD" && (p.cleanSheets === 1 ? "clean sheet" : `${p.cleanSheets} clean sheets`),
              p.bonus > 0 && `${p.bonus} bonus`,
            ]
              .filter(Boolean)
              .slice(0, 2)
              .join(", "),
          })),
    captain: known
      ? {
          name: known.web_name.trim() || `${known.first_name} ${known.second_name}`.trim(),
          path: playerPath(known),
          points: page.players.find((p) => p.id === captain)?.projected ?? null,
        }
      : null,
    points: page.players.flatMap((p) => [p.id, p.projected]),
  };
}
