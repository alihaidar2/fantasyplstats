// FPL's injury flag as a factor on a player's forecast. A file of its own so
// that the squad planner can use the same rule in the browser without the rest
// of the model.

/**
 * How much of FPL's flag applies `ahead` gameweeks on (0 = the next one).
 * FPL's "chance of playing" is about the next gameweek only. A player who has
 * left his club or the league (status "u") stays out. For anyone else the
 * doubt is halved with each further gameweek: an untested rule of thumb, as
 * no history of flags exists to measure it on (docs/projections.md).
 */
export function availabilityFactor(player: { chance?: number | null; status?: string | null }, ahead: number): number {
  const chance = player.chance == null ? 1 : Math.min(1, Math.max(0, player.chance / 100));
  if (ahead <= 0 || player.status === "u") return chance;
  return 1 - (1 - chance) * 0.5 ** ahead;
}
