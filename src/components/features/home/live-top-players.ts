// The live top's players from a feed. Its own chunk, fetched only while there
// is something to follow (live-top.tsx).

import { roundPlayers, type RoundPlayers } from "@/lib/stats/home-round-players";
import { buildLivePage } from "@/lib/stats/live";
import type { LiveData } from "@/lib/stats/live-feed";
import type { SeasonNames } from "@/lib/stats/live-names";

export function playersOf(data: LiveData, names: SeasonNames, captain: number | null): RoundPlayers | null {
  const page = buildLivePage({ bootstrap: names, ...data });
  return page && roundPlayers(page, names, captain);
}
