// The example the rival analysis shows before a team id is entered: real
// players, chosen from FPL's ownership figures, in a made-up mini-league. It is
// built with the page, so the example names players people own this week.

import type { Bootstrap } from "./fpl/schemas";
import { buildTemplateTeam, hubPlayers } from "./stats/players-hub";

/** How many made-up rivals the example has. */
export const EXAMPLE_RIVALS = 6;

export interface ExamplePlayer {
  id: number;
  code: number;
  name: string;
  team: string;
  position: 1 | 2 | 3 | 4;
  /** How many of the made-up rivals own him, or captained him. */
  count: number;
}

export interface RivalExample {
  /** Popular players the visitor "doesn't have". */
  theyHave: ExamplePlayer[];
  /** Players few managers own, that the visitor "has". */
  youHave: ExamplePlayer[];
  /** The most-captained player first, who is the visitor's captain too. */
  captains: ExamplePlayer[];
}

/** Null when there are too few owned players to make one (before a season starts). */
export function buildRivalExample(bootstrap: Pick<Bootstrap, "events" | "elements" | "teams" | "element_types">): RivalExample | null {
  const template = buildTemplateTeam(bootstrap);
  if (!template) return null;
  const toPlayer = hubPlayers(bootstrap);
  const xi = template.lines.flatMap((line) => line.players).sort((a, b) => b.ownership - a.ownership || a.id - b.id);
  const captain = xi.find((p) => p.id === template.captain?.id) ?? xi[0];
  const others = xi.filter((p) => p.id !== captain.id);
  const inTemplate = new Set([...xi, ...template.bench].map((p) => p.id));
  // Under one manager in ten has them, and they have the points to show for it.
  const rare = bootstrap.elements
    .filter((e) => e.status === "a" && !inTemplate.has(e.id) && Number(e.selected_by_percent) > 0 && Number(e.selected_by_percent) < 10)
    .sort((a, b) => b.total_points - a.total_points || a.id - b.id)
    .slice(0, 3)
    .map(toPlayer);
  if (others.length < 4 || rare.length < 3) return null;

  const example = (p: ReturnType<typeof toPlayer>, count: number): ExamplePlayer => ({
    id: p.id,
    code: p.code,
    name: p.name,
    team: p.team,
    position: p.positionId as ExamplePlayer["position"],
    count,
  });
  return {
    theyHave: [others[1], others[2], others[3]].map((p, i) => example(p, EXAMPLE_RIVALS - 1 - i)),
    youHave: rare.map((p, i) => example(p, i === 2 ? 0 : 1)),
    captains: [example(captain, 4), example(others[0], 2)],
  };
}
