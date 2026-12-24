// Runs the league simulator away from the page, so a phone doesn't freeze for
// the fraction of a second it takes. Loaded only when a league is on screen
// (use-league-sim.ts).

import { simulateLeague, type SimInput, type SimResult } from "@/lib/stats/league-sim/engine";

export type SimReply = { result: SimResult } | { error: string };

self.onmessage = (event: MessageEvent<SimInput>) => {
  let reply: SimReply;
  try {
    reply = { result: simulateLeague(event.data) };
  } catch (error) {
    reply = { error: error instanceof Error ? error.message : String(error) };
  }
  self.postMessage(reply);
};
