// The API as it runs: the handlers on the real FPL API, with one cache and one
// rate limiter per instance. The live feed and the news share a client of
// their own, so a queue of rival look-ups can't hold up the scores: together
// they make at most 5 requests at once.

import { createFplClient } from "../../src/lib/fpl/client";
import { createHandlers } from "./handlers";
import { createLive } from "./live";
import { createNews } from "./news";

/** FPL can ask for a long wait (Retry-After). A visitor won't sit through one, and it would hold a request slot. */
const MAX_WAIT_MS = 2_000;

export const createService = (log?: (message: string) => void) => {
  // One request at a time, and no retries: live.ts and news.ts decide when FPL is asked again.
  const shared = createFplClient({ concurrency: 1, timeoutMs: 8_000, retries: 0 });
  return {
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
    live: createLive({ client: shared, log }),
    news: createNews({ client: shared, log }),
  };
};
