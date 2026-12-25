// Runs the chip planner's two searches (Free Hit and Wildcard) away from the
// page, so nothing freezes and "Cancel" can simply end it. Loaded only when
// the visitor asks for them (use-chip-search.ts). Each answer is posted as
// soon as it is found: the Free Hits, a gameweek at a time, then the Wildcard.

import { solveFreeHit, solveWildcard, type FreeHitValue, type WildcardValue } from "@/lib/stats/chip-search";
import type { SolveInput } from "@/lib/stats/transfer-plan";

export type ChipWorkerReply = { freeHit: FreeHitValue } | { wildcard: WildcardValue } | { done: true } | { error: string };

self.onmessage = (event: MessageEvent<SolveInput>) => {
  const post = (reply: ChipWorkerReply) => self.postMessage(reply);
  try {
    const input = event.data;
    for (let week = 0; week < input.weights.length; week++) post({ freeHit: solveFreeHit(input, week) });
    post({ wildcard: solveWildcard(input) });
    post({ done: true });
  } catch (error) {
    post({ error: error instanceof Error ? error.message : String(error) });
  }
};
