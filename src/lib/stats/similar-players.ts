// Who else a visitor might buy for the same money: the end of a player's page,
// so that it leads somewhere. Framework-free, like the rest of src/lib/stats/.

import type { Snapshot } from "../fpl";

type Element = Snapshot["bootstrap"]["elements"][number];

/** How far a price may be from his, in tenths of a million. */
const PRICE_GAP = 5;

/**
 * The top scorers in his position within £0.5m of his price, best first.
 * Players who can't be picked (left the club) are left out; injured ones stay,
 * since their own pages say so. Equal points go to the cheaper, then the lower id.
 */
export function similarPlayers(elements: readonly Element[], playerId: number, count = 4): Element[] {
  const him = elements.find((e) => e.id === playerId);
  if (!him) return [];
  return elements
    .filter((e) => e.id !== him.id && e.code > 0 && e.element_type === him.element_type && e.status !== "u" && Math.abs(e.now_cost - him.now_cost) <= PRICE_GAP)
    .sort((a, b) => b.total_points - a.total_points || a.now_cost - b.now_cost || a.id - b.id)
    .slice(0, count);
}
