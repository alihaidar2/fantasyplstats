// The API as it runs: the handlers on the real FPL API, with one client (so
// one limit on requests at once), one cache and one rate limiter per instance.

import { createFplClient } from "../../src/lib/fpl/client";
import { createHandlers } from "./handlers";

/** FPL can ask for a long wait (Retry-After). A visitor won't sit through one, and it would hold a request slot. */
const MAX_WAIT_MS = 2_000;

export const createService = (log?: (message: string) => void) =>
  createHandlers({
    client: createFplClient({
      concurrency: 5,
      timeoutMs: 8_000,
      retries: 1,
      backoffMs: 500,
      sleep: (ms) => new Promise((resolve) => setTimeout(resolve, Math.min(ms, MAX_WAIT_MS))),
    }),
    log,
  });
