// What a gameweek's captured creators agree on: who they're buying, selling
// and captaining, counted across calls.

import type { CreatorCall } from "./calls";

export interface PlayerCount {
  id: number;
  name: string;
  /** How many creators named this player. */
  count: number;
}

export interface Consensus {
  bought: PlayerCount[];
  sold: PlayerCount[];
  captains: PlayerCount[];
  /** Creators who stated a captain: the base for the captaincy split. */
  captainCalls: number;
}

/** Players by how many calls name them, most first, ties by name. */
export function tallyPlayers(
  calls: readonly CreatorCall[],
  pick: (call: CreatorCall) => readonly { id: number; name: string }[],
): PlayerCount[] {
  const counts = new Map<number, PlayerCount>();
  for (const call of calls) {
    // A creator counts once per player, even if a call names them twice.
    for (const p of new Map(pick(call).map((x) => [x.id, x])).values()) {
      const entry = counts.get(p.id) ?? { id: p.id, name: p.name, count: 0 };
      entry.count += 1;
      counts.set(p.id, entry);
    }
  }
  return [...counts.values()].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
}

export function consensusOf(calls: readonly CreatorCall[]): Consensus {
  return {
    bought: tallyPlayers(calls, (c) => c.transfersIn),
    sold: tallyPlayers(calls, (c) => c.transfersOut),
    captains: tallyPlayers(calls, (c) => (c.captain ? [c.captain] : [])),
    captainCalls: calls.filter((c) => c.captain).length,
  };
}
