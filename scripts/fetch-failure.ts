// Why the last FPL data fetch failed. scripts/fetch-fpl.ts writes it when it
// fails, the deploy workflow keeps it in the Actions cache, and the freshness
// check reads it to tell FPL being down between seasons, or updating the game,
// from a real problem.

import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { z } from "zod";
import { FplRequestError } from "../src/lib/fpl";

/** Both workflows name this path in their cache steps. */
export const FETCH_FAILURE_FILE = ".data/fetch-failure.json";

const MAX_MESSAGE_LENGTH = 200;

export const fetchFailureSchema = z.object({
  /** When the fetch failed (ISO 8601). */
  at: z.iso.datetime(),
  /**
   * - `updating`: FPL answered that the game is being updated.
   * - `unavailable`: FPL couldn't be reached, or kept answering 429 or 5xx.
   * - `error`: anything else, such as a 4xx or data that fails validation. A
   *   new season whose data this site can't read lands here, so it alerts.
   */
  kind: z.enum(["updating", "unavailable", "error"]),
  message: z.string(),
});

export type FetchFailure = z.infer<typeof fetchFailureSchema>;

export function describeFetchFailure(error: unknown, now: Date): FetchFailure {
  const kind = !(error instanceof FplRequestError)
    ? "error"
    : error.updating
      ? "updating"
      : error.retryable
        ? "unavailable"
        : "error";
  const text = error instanceof Error ? error.message : String(error);
  // The first line only: a validation error lists every problem below it.
  return { at: now.toISOString(), kind, message: text.split("\n")[0].slice(0, MAX_MESSAGE_LENGTH) };
}

export function recordFetchFailure(error: unknown, now: Date, file: string = FETCH_FAILURE_FILE): void {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify(describeFetchFailure(error, now)));
}

export function clearFetchFailure(file: string = FETCH_FAILURE_FILE): void {
  rmSync(file, { force: true });
}

/** The recorded failure, or null when there is none or it can't be read, in which case old data alerts as usual. */
export function readFetchFailure(file: string = FETCH_FAILURE_FILE): FetchFailure | null {
  try {
    return fetchFailureSchema.parse(JSON.parse(readFileSync(file, "utf8")));
  } catch {
    return null;
  }
}
