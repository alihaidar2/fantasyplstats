// Runs the transfer solver away from the page, so nothing freezes while it
// searches and "Cancel" can simply end it. Only loaded when the visitor asks
// for a plan (use-best-plan.ts).

import type { SolvedPlans, SolveInput } from "@/lib/stats/transfer-plan";
import { solvePlans } from "@/lib/stats/transfer-solver";

export type WorkerReply = { plans: SolvedPlans } | { error: string };

self.onmessage = (event: MessageEvent<SolveInput>) => {
  let reply: WorkerReply;
  try {
    reply = { plans: solvePlans(event.data) };
  } catch (error) {
    reply = { error: error instanceof Error ? error.message : String(error) };
  }
  self.postMessage(reply);
};
