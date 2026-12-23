// Checks the live site's data against the limit and reports. A stale or
// unreachable site is not a failed run (that would email the owner every
// hour): the result goes to a "Site data is stale" issue instead, which is
// opened when a problem starts, edited quietly while it continues, and
// commented on and closed when it ends. Stale data first triggers a rebuild
// (the deploy workflow, dispatched on master) and alerts only if it is still
// stale 90 minutes later; an unreachable site alerts at once, because a rebuild
// can't fix it. See freshness-alert.ts. Two kinds of old data don't alert,
// going by why the deploy workflow's last data fetch failed: FPL being down
// between seasons, and FPL updating the game (for a few hours). See freshness.ts. The exit code
// is non-zero only when the check itself breaks, such as the GitHub API call
// that manages the issue failing.
// Run: npx tsx scripts/check-freshness.ts
//
// Env: HEALTH_URL (default https://fantasyplstats.com/health.json),
// MAX_AGE_HOURS (default 6), FETCH_FAILURE_FILE (default
// .data/fetch-failure.json, restored from the deploy workflow's cache), GITHUB_STEP_SUMMARY (receives the result).
// Issue alerts run only when GITHUB_TOKEN and GITHUB_REPOSITORY are set (the
// workflow sets them); DEPLOY_WORKFLOW and DEPLOY_REF name the workflow file and
// branch to rebuild; GITHUB_API_URL, GITHUB_SERVER_URL and GITHUB_RUN_ID
// come from Actions.

import { appendFileSync } from "node:fs";
import {
  DEFAULT_HEALTH_URL,
  UPDATING_LIMIT_HOURS,
  checkFreshness,
  parseMaxAgeHours,
  type FreshnessResult,
} from "./freshness";
import { readFetchFailure } from "./fetch-failure";
import {
  decideAlert,
  failureReason,
  findAlertIssue,
  planRebuild,
  type AlertAction,
} from "./freshness-alert";
import { githubApi } from "./github-api";

const TIMEOUT_MS = 15_000;
const ATTEMPTS = 2;
const RETRY_DELAY_MS = 5_000;

async function fetchHealth(url: string): Promise<unknown> {
  // A unique query string and no-store keep a CDN or proxy from answering
  // with an old copy.
  const target = new URL(url);
  target.searchParams.set("t", Date.now().toString());
  const res = await fetch(target, {
    cache: "no-store",
    headers: { accept: "application/json", "cache-control": "no-cache" },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status} ${res.statusText}`);
  const text = await res.text();
  try {
    return JSON.parse(text);
  } catch {
    throw new Error(`response is not JSON: ${text.slice(0, 120)}`);
  }
}

async function run(url: string): Promise<FreshnessResult> {
  let maxAgeHours: number;
  try {
    maxAgeHours = parseMaxAgeHours(process.env.MAX_AGE_HOURS);
  } catch (err) {
    return { ok: false, message: (err as Error).message };
  }

  // One retry, so a single network blip doesn't open an issue.
  let lastError: unknown;
  for (let attempt = 1; attempt <= ATTEMPTS; attempt++) {
    try {
      const body = await fetchHealth(url);
      return checkFreshness(body, new Date(), maxAgeHours, readFetchFailure(process.env.FETCH_FAILURE_FILE));
    } catch (err) {
      lastError = err;
      if (attempt < ATTEMPTS) await new Promise((r) => setTimeout(r, RETRY_DELAY_MS));
    }
  }
  // Node's fetch reports network errors as "fetch failed" with the detail in `cause`.
  const cause = lastError instanceof Error && lastError.cause instanceof Error ? ` (${lastError.cause.message})` : "";
  const reason = lastError instanceof Error ? lastError.message + cause : String(lastError);
  return { ok: false, message: `Could not fetch ${url}: ${reason}` };
}

const DEFAULT_DEPLOY_WORKFLOW = "azure-static-web-apps-green-plant-0bd68360f.yml";

interface AlertOutcome {
  action: AlertAction | null;
  /** What happened about a rebuild, for the run summary. */
  rebuildNote: string;
}

async function applyAlert(result: FreshnessResult): Promise<AlertOutcome> {
  const { GITHUB_TOKEN: token, GITHUB_REPOSITORY: repo } = process.env;
  if (!token || !repo) return { action: null, rebuildNote: "" };

  const server = process.env.GITHUB_SERVER_URL || "https://github.com";
  const runUrl = `${server}/${repo}/actions/runs/${process.env.GITHUB_RUN_ID ?? ""}`;
  const github = githubApi(repo, token);
  const now = new Date();
  const openIssue = findAlertIssue(await github.listOpen());

  if (result.paused && openIssue === null) {
    console.log("FPL is updating the game: waiting before alerting.");
    return { action: { kind: "none" }, rebuildNote: `FPL is updating the game; no alert until the data is ${UPDATING_LIMIT_HOURS} hours old.` };
  }

  let outcome = result;
  let rebuildNote = "";
  if (!result.ok) {
    const workflow = process.env.DEPLOY_WORKFLOW || DEFAULT_DEPLOY_WORKFLOW;
    const plan = planRebuild(
      failureReason(result.message),
      openIssue !== null,
      await github.latestDispatchRun(workflow),
      now,
    );
    if (plan === "dispatch") {
      try {
        await github.dispatch(workflow, process.env.DEPLOY_REF || "master");
        console.log(`Stale data: requested a rebuild (${workflow}).`);
        return { action: { kind: "none" }, rebuildNote: "Requested a rebuild; no alert yet." };
      } catch (err) {
        outcome = {
          ok: false,
          message: `${result.message}; the rebuild could not be requested: ${(err as Error).message}`,
        };
        rebuildNote = "The rebuild could not be requested.";
      }
    } else if (plan === "wait") {
      console.log("Stale data: a rebuild was requested recently, waiting before alerting.");
      return { action: { kind: "none" }, rebuildNote: "Waiting for the requested rebuild; no alert yet." };
    }
  }

  const action = decideAlert(outcome, openIssue, runUrl, now);
  switch (action.kind) {
    case "none":
      break;
    case "open":
      console.log(`Opened ${(await github.open(action.title, action.body)).html_url}`);
      break;
    case "update":
      console.log(`Updated ${(await github.edit(action.issue, action.body)).html_url}`);
      if (action.comment) await github.comment(action.issue, action.comment);
      break;
    case "close":
      await github.comment(action.issue, action.body);
      console.log(`Closed ${(await github.close(action.issue)).html_url}`);
      break;
  }
  return { action, rebuildNote };
}

async function main() {
  const url = process.env.HEALTH_URL || DEFAULT_HEALTH_URL;
  const result = await run(url);

  if (result.ok) console.log(result.message);
  else console.warn(`::warning title=Site freshness::${result.message}`);

  // Only a broken alert path fails the run, so it shows in the Actions tab.
  let alertFailed = false;
  let alertNote = "";
  try {
    const { action, rebuildNote } = await applyAlert(result);
    if (action && action.kind !== "none") alertNote = `\n\nAlert issue: ${action.kind}`;
    if (rebuildNote) alertNote += `\n\n${rebuildNote}`;
  } catch (err) {
    alertFailed = true;
    alertNote = `\n\nCould not update the alert issue: ${(err as Error).message}`;
    console.error(`::error title=Freshness alert::${(err as Error).message}`);
  }

  if (process.env.GITHUB_STEP_SUMMARY) {
    appendFileSync(
      process.env.GITHUB_STEP_SUMMARY,
      `### Site freshness\n\n${result.ok ? "✅" : "⚠️"} ${result.message}\n\nChecked ${url}${alertNote}\n`,
    );
  }
  process.exit(alertFailed ? 1 : 0);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
