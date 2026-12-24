// Runs the catch-up plan's searches away from the page. Only loaded when the
// visitor asks for a plan (use-catch-up.ts).

import type { CatchUpSolved, CatchUpTask } from "@/lib/stats/catch-up";
import { solveCatchUp } from "@/lib/stats/catch-up-solve";

export type CatchUpReply = { solved: CatchUpSolved } | { error: string };

self.onmessage = (event: MessageEvent<CatchUpTask>) => {
  let reply: CatchUpReply;
  try {
    reply = { solved: solveCatchUp(event.data) };
  } catch (error) {
    reply = { error: error instanceof Error ? error.message : String(error) };
  }
  self.postMessage(reply);
};
