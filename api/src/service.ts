// The API as it runs: the handlers on the real FPL API, with one cache and one
// rate limiter per instance. The live feed has a client of its own, so a queue
// of rival look-ups can't hold up the scores: together they make at most 5
// requests at once.

import { createFplClient } from "../../src/lib/fpl/client";
import { createHandlers } from "./handlers";
import { createLive } from "./live";

/** FPL can ask for a long wait (Retry-After). A visitor won't sit through one, and it would hold a request slot. */
const MAX_WAIT_MS = 2_000;

export const createService = (log?: (message: string) => void) => ({
  ...createHandlers({
    client: createFplClient({
      concurrency: 4,
      timeoutMs: 8_000,
      retries: 1,
      backoffMs: 500,
      sleep: (ms) => new Promise((resolve) => setTimeout(resolve, Math.min(ms, MAX_WAIT_MS))),
    }),
    log,
  }),
  // No retries: live.ts decides when FPL is asked again.
  live: createLive({ client: createFplClient({ concurrency: 1, timeoutMs: 8_000, retries: 0 }), log }),
});
