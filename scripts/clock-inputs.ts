// What the clock and the data jobs check both read from GitHub and the site.

import { CLOCK_WORKFLOW, CLOCK_WORKFLOWS } from "./clock-runner";
import { DEFAULT_HEALTH_URL, healthSchema } from "./freshness";
import type { githubApi } from "./github-api";

/** When the live site's data was fetched. Throws when the site can't say. */
export async function readSiteDataAt(healthUrl = process.env.HEALTH_URL || DEFAULT_HEALTH_URL): Promise<Date> {
  const url = new URL(healthUrl);
  // Keeps a CDN or proxy from answering with an old copy.
  url.searchParams.set("t", String(Date.now()));
  const res = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(15_000) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return new Date(healthSchema.parse(await res.json()).generatedAt);
}

/** Runs of the clock and its workflows requested in the 24 hours before `now`, by anyone. */
export async function countDayDispatches(github: ReturnType<typeof githubApi>, branch: string, now: Date): Promise<number> {
  const since = new Date(now.getTime() - 24 * 3_600_000);
  let total = 0;
  for (const file of [...Object.values(CLOCK_WORKFLOWS), CLOCK_WORKFLOW]) {
    total += await github.countDispatches(file, branch, since).catch((error) => {
      // Not on the default branch yet.
      if (/HTTP 404/.test(String(error))) return 0;
      throw error;
    });
  }
  return total;
}
