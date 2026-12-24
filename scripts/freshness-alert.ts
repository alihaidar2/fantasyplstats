// Decides how the freshness workflow alerts through a GitHub issue, so the
// owner is notified when a problem starts and when it ends, not on every
// hourly run:
//   - the check fails and no issue is open: open one (one notification);
//   - it keeps failing: edit the issue body with the latest status (editing
//     notifies nobody) and add no comment, except when the reason changes
//     (new information) or, at most once every 24 h, a "still failing" reminder;
//   - it passes: comment "Recovered" and close the issue (or "Closing", when the
//     data is old only because the season is over).
// Kept apart from check-freshness.ts (which makes the GitHub API calls) so
// tests can import it without side effects.
//
// An issue, rather than GitHub's failed-run email, is the alert because those
// emails go to whoever last changed or re-enabled the workflow, and the daily
// keep-alive re-enables it. The check itself exits 0 when the site is stale.
//
// The issue body carries a hidden state marker (when the problem started, the
// current reason, when the last notification went out), because the check has
// no other storage between runs.

import type { FreshnessResult } from "./freshness";

export const STALE_ISSUE_TITLE = "Site data is stale";
export const REMINDER_INTERVAL_MS = 24 * 60 * 60 * 1000;
/** After a rebuild was requested, wait this long before treating stale data as a problem. */
export const REBUILD_GRACE_MS = 90 * 60 * 1000;
/** A rebuild requested longer ago than this is not the one we are waiting on; ask again. */
export const REBUILD_WINDOW_MS = 6 * 60 * 60 * 1000;

const STATE_MARKER = /<!-- freshness-state: (\{.*?\}) -->/;

export interface IssueSummary {
  number: number;
  title: string;
  body?: string | null;
  created_at?: string;
  /** Set when the "issue" is a pull request (the issues API lists both). */
  pull_request?: unknown;
}

export interface AlertIssue {
  number: number;
  body: string;
  createdAt: string;
}

export interface AlertState {
  /** ISO time the problem was first seen. */
  since: string;
  /** What kind of failure it is (see failureReason). */
  reason: string;
  /** ISO time of the last notification (the opening, a reason change or a reminder). */
  notifiedAt: string;
}

export type AlertAction =
  | { kind: "none" }
  | { kind: "open"; title: string; body: string }
  /** Edit the body; also add `comment` (a notification) only when it is set. */
  | { kind: "update"; issue: number; body: string; comment?: string }
  | { kind: "close"; issue: number; body: string };

/** The open alert issue among a list of open issues, if any (the oldest if several). */
export function findAlertIssue(
  openIssues: readonly IssueSummary[],
  title: string = STALE_ISSUE_TITLE,
): AlertIssue | null {
  const matches = openIssues
    .filter((i) => !i.pull_request && i.title.trim() === title)
    .sort((a, b) => a.number - b.number);
  const first = matches[0];
  if (!first) return null;
  return { number: first.number, body: first.body ?? "", createdAt: first.created_at ?? "" };
}

/**
 * A short key for why the check failed. Stale data, an invalid body and a
 * clock problem each count as one reason however the numbers change; an
 * unreachable site is keyed by its error, so 404 and a DNS failure differ.
 */
export function failureReason(message: string): string {
  if (message.startsWith("Could not fetch")) {
    return `unreachable: ${message.slice(message.indexOf(": ") + 2)}`;
  }
  if (message.includes("rebuild could not be requested")) return "stale: rebuild not requested";
  if (message.startsWith("Site data is stale")) return "stale";
  if (message.startsWith("health.json is invalid")) return "invalid";
  if (message.includes("in the future")) return "future";
  return message;
}

export function parseAlertState(body: string): AlertState | null {
  const match = STATE_MARKER.exec(body);
  if (!match?.[1]) return null;
  try {
    const raw = JSON.parse(match[1]) as Partial<AlertState>;
    if (typeof raw.since === "string" && typeof raw.reason === "string" && typeof raw.notifiedAt === "string") {
      return { since: raw.since, reason: raw.reason, notifiedAt: raw.notifiedAt };
    }
  } catch {
    // fall through
  }
  return null;
}

function formatDuration(ms: number): string {
  const minutes = Math.max(0, Math.round(ms / 60_000));
  if (minutes < 60) return `${minutes} min`;
  const hours = minutes / 60;
  if (hours < 48) return `${hours.toFixed(1)} h`;
  return `${(hours / 24).toFixed(1)} days`;
}

/** Plain-English next steps for each kind of failure. */
export function adviceFor(reason: string): string {
  if (reason === "stale") {
    return "A rebuild was requested automatically and the data is still stale. Check the recent runs of the deploy workflow (Azure Static Web Apps CI/CD) for failures, such as the FPL API being down or the deploy token expiring.";
  }
  if (reason === "stale: rebuild not requested") {
    return "The automatic rebuild could not be requested. Run the deploy workflow by hand from master, and check that the freshness workflow has permission to start workflows.";
  }
  if (reason.startsWith("unreachable")) {
    return "The site is unreachable, which a rebuild cannot fix. Check that the domain has not expired, the DNS records, and the Azure Static Web App.";
  }
  if (reason === "invalid") {
    return "The site answered, but health.json has an unexpected shape. Check the latest deploy and the health.json route.";
  }
  if (reason === "future") {
    return "health.json is dated in the future. Check the build runner's clock and the latest deploy.";
  }
  return "Check the freshness workflow run and the site.";
}

/** What to do about stale data before alerting. */
export type RebuildPlan = "dispatch" | "wait" | "alert";

/**
 * Stale data first gets a rebuild, because a late or dropped scheduled deploy
 * is the usual cause. Anything else (an unreachable site, a bad body) can't be
 * fixed by rebuilding, so it alerts at once. After a rebuild was requested,
 * the check waits 90 minutes, then alerts if the data is still stale. A rebuild
 * is never requested while the alert is already open, nor within 6 hours of
 * the last one.
 */
export function planRebuild(
  reason: string,
  alertOpen: boolean,
  /** The first rebuild requested in the last REBUILD_WINDOW_MS, by anyone. */
  firstDispatchAt: string | null,
  now: Date,
): RebuildPlan {
  if (reason !== "stale" || alertOpen) return "alert";
  if (firstDispatchAt === null) return "dispatch";
  const age = now.getTime() - Date.parse(firstDispatchAt);
  if (!Number.isFinite(age) || age >= REBUILD_WINDOW_MS) return "dispatch";
  return age < REBUILD_GRACE_MS ? "wait" : "alert";
}

/**
 * What one alert issue is about, so that other checks (data-jobs.ts) open,
 * edit and close theirs by the same rules. Each has its own title, which is
 * how its open issue is found.
 */
export interface AlertSpec {
  title: string;
  /** The body's first line. */
  intro: string;
  /** What kind of failure a message is: a comment is added when it changes. */
  reasonOf: (message: string) => string;
  adviceFor: (reason: string) => string;
  /** How the issue behaves, for whoever reads it. */
  footer: string;
  /** Whether to comment once a day while it lasts. Off for what can't be put right. */
  remind: boolean;
}

export const FRESHNESS_ALERT: AlertSpec = {
  title: STALE_ISSUE_TITLE,
  intro: "The freshness check is failing:",
  reasonOf: failureReason,
  adviceFor,
  footer:
    "This issue is edited on each hourly check, which sends no notification. " +
    "The check adds a comment only if the reason changes or, at most once a day, " +
    "as a reminder that it is still failing, and it comments and closes this issue when the site's data is fresh again.",
  remind: true,
};

/** What decideAlert needs of a check's result: FreshnessResult, or a data job's. */
export type AlertResult = Pick<FreshnessResult, "ok" | "message" | "offSeason">;

function issueBody(state: AlertState, message: string, now: Date, runUrl: string, spec: AlertSpec): string {
  const failingFor = formatDuration(now.getTime() - Date.parse(state.since));
  return (
    `${spec.intro}\n\n> ${message}\n\n` +
    `- Failing since: ${state.since} (${failingFor})\n` +
    `- Last checked: ${now.toISOString()}\n` +
    `- Latest run: ${runUrl}\n\n` +
    `What to do: ${spec.adviceFor(state.reason)}\n\n` +
    `${spec.footer}\n\n` +
    `<!-- freshness-state: ${JSON.stringify(state)} -->`
  );
}

export function decideAlert(
  result: AlertResult,
  openIssue: AlertIssue | null,
  runUrl: string,
  now: Date = new Date(),
  spec: AlertSpec = FRESHNESS_ALERT,
): AlertAction {
  if (result.ok) {
    if (openIssue === null) return { kind: "none" };
    return {
      kind: "close",
      issue: openIssue.number,
      body: `${result.offSeason ? "Closing" : "Recovered"}: ${result.message}\n\nRun: ${runUrl}`,
    };
  }

  const reason = spec.reasonOf(result.message);
  const nowIso = now.toISOString();

  if (openIssue === null) {
    const state: AlertState = { since: nowIso, reason, notifiedAt: nowIso };
    return {
      kind: "open",
      title: spec.title,
      body: issueBody(state, result.message, now, runUrl, spec),
    };
  }

  // An issue from before the marker existed: count from when it was opened.
  const previous: AlertState = parseAlertState(openIssue.body) ?? {
    since: openIssue.createdAt || nowIso,
    reason,
    notifiedAt: openIssue.createdAt || nowIso,
  };

  let comment: string | undefined;
  let notifiedAt = previous.notifiedAt;
  if (previous.reason !== reason) {
    comment = `The reason changed:\n\n> ${result.message}\n\nRun: ${runUrl}`;
  } else if (spec.remind && now.getTime() - Date.parse(previous.notifiedAt) >= REMINDER_INTERVAL_MS) {
    const failingFor = formatDuration(now.getTime() - Date.parse(previous.since));
    comment = `Still failing after ${failingFor}:\n\n> ${result.message}\n\nRun: ${runUrl}`;
  }
  if (comment) notifiedAt = nowIso;

  const state: AlertState = { since: previous.since, reason, notifiedAt };
  return {
    kind: "update",
    issue: openIssue.number,
    body: issueBody(state, result.message, now, runUrl, spec),
    ...(comment ? { comment } : {}),
  };
}
