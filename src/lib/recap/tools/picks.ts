import { z } from "zod";
import type { ContextPlayer, GameweekContext } from "../context";
import { pickFact, type PickAction, type PickGroup } from "../picks";
import { ToolInputError, defineTool } from "./tool";
import { gameweekOutcome, limitInput, resolvePlayer, topBy } from "./shared";

const input = z.object({
  players: z
    .array(z.string().min(1))
    .max(10)
    .optional()
    .describe('Also give these players, even if nobody picked them: refs or names, e.g. ["p411", "Barnes"].'),
  limit: limitInput(5, 10),
});

/**
 * The players a group picked most for each action, this gameweek's top
 * scorers (so a haul nobody had shows up as zeros) and any player asked for,
 * each with how they did and the group's counts in `picks`, which the checker
 * reads whole (pick-claims.ts).
 */
function groupPicks(context: GameweekContext, group: PickGroup | null | undefined, { players: asked, limit }: z.output<typeof input>) {
  if (!group) throw new ToolInputError(`There is no data on them for gameweek ${context.gameweek}.`);
  const chosen = new Set<ContextPlayer>((asked ?? []).map((query) => resolvePlayer(context, query)));
  const countOf = (p: ContextPlayer, action: PickAction) => group.players.get(p.id)?.[action]?.count ?? 0;
  for (const action of group.actions) {
    const picked = context.players.filter((p) => countOf(p, action) > 0);
    for (const p of topBy(picked, (x) => countOf(x, action), limit, (x) => x.id)) chosen.add(p);
  }
  for (const p of topBy(context.players, (x) => x.gw.points, limit, (x) => x.id)) chosen.add(p);
  return {
    gameweek: context.gameweek,
    players: [...chosen].map((p) => ({ ...gameweekOutcome(context, p), picks: pickFact(group, p.id) })),
  };
}

export const eliteManagers = defineTool({
  name: "elite_managers",
  description:
    "What the tracked managers, a group of well-known FPL managers, did with their real teams this gameweek: for " +
    "each player, how many of them owned and captained the player at the deadline, and bought or sold the player " +
    "before it, with what the player then scored. It lists their most owned, captained, bought and sold players and " +
    "the gameweek's top scorers; ask for any other player by name or ref. In `picks`, `of` is how many managers are " +
    "counted, and names are given only for a small count. Bought and sold are missing when they aren't known (always " +
    "in Gameweek 1), and leave out Free Hit teams.",
  input,
  run: (context, args) => groupPicks(context, context.picks?.managers, args),
});

export const creatorCalls = defineTool({
  name: "creator_calls",
  description:
    "What FPL creators said on their podcasts before this gameweek's deadline: for each player, how many of them " +
    "named the player as captain, as a buy or as a sale, with what the player then scored. It says what they " +
    "planned, not what they did. It lists the players they named most and the gameweek's top scorers; ask for any " +
    "other player by name or ref. In `picks`, `of` is how many creators are counted, and a creator is named only " +
    "for a small count and a call they had settled on.",
  input,
  run: (context, args) => groupPicks(context, context.picks?.creators, args),
});
