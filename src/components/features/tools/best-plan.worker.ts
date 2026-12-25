// Runs the transfer solver away from the page, so nothing freezes while it
// searches and "Cancel" can simply end it. Only loaded when the visitor asks
// for a plan (use-best-plan.ts).
//
// One to three gameweeks without a Wildcard: the exact search, as before. More
// gameweeks, or a Wildcard: the longer search (transfer-long.ts), which isn't
// proven best, with the plans it is shown beside: the exact plan over three
// gameweeks, and the plan over the same gameweeks without the Wildcard.

import { EXACT_GAMEWEEKS, needsLongSearch, type PlanInput } from "@/lib/stats/best-plan";
import { solveLongPlans } from "@/lib/stats/transfer-long";
import type { SolvedPlans, TransferPlan } from "@/lib/stats/transfer-plan";
import { solvePlans } from "@/lib/stats/transfer-solver";

export interface PlanAnswer {
  plans: SolvedPlans;
  /** Whether `plans` are proven best (the exact search) or the longer search's. */
  exact: boolean;
  /** For a plan over more than three gameweeks: the exact best plan over the first three, with the same options and no Wildcard. */
  shorter?: TransferPlan;
  /** For a plan with a Wildcard: the plans over the same gameweeks without it. */
  without?: SolvedPlans;
}

export type WorkerReply = PlanAnswer | { error: string };

function answer(input: PlanInput): PlanAnswer {
  if (!needsLongSearch(input)) return { plans: solvePlans(input), exact: true };
  const plain: PlanInput = { ...input, wildcard: null };
  const long = input.weights.length > EXACT_GAMEWEEKS;
  return {
    plans: solveLongPlans(input),
    exact: false,
    ...(long ? { shorter: solvePlans({ ...plain, weights: plain.weights.slice(0, EXACT_GAMEWEEKS) }, 0).best } : {}),
    ...(input.wildcard != null ? { without: long ? solveLongPlans(plain, 0) : solvePlans(plain, 0) } : {}),
  };
}

self.onmessage = (event: MessageEvent<PlanInput>) => {
  let reply: WorkerReply;
  try {
    reply = answer(event.data);
  } catch (error) {
    reply = { error: error instanceof Error ? error.message : String(error) };
  }
  self.postMessage(reply);
};
