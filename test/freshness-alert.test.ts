import { describe, expect, it } from "vitest";
import {
  STALE_ISSUE_TITLE,
  decideAlert,
  failureReason,
  findAlertIssue,
  parseAlertState,
  planRebuild,
  adviceFor,
  type AlertIssue,
  type AlertState,
} from "../scripts/freshness-alert";

const runUrl = "https://github.com/owner/repo/actions/runs/123";
const fresh = { ok: true, message: "Site data is fresh: generated 2026-11-22T10:00:00Z (2.0 h ago, limit 6 h)" };
const stale = { ok: false, message: "Site data is stale: generated 2026-11-22T02:00:00Z (10.0 h ago, limit 6 h)" };

const HOUR = 60 * 60 * 1000;
const now = new Date("2026-11-22T10:00:00.000Z");
const notFound = { ok: false, message: "Could not fetch https://fantasyplstats.com/health.json: HTTP 404 Not Found" };
const now0: AlertState = { since: now.toISOString(), reason: "stale", notifiedAt: now.toISOString() };

/** An open alert issue whose body carries the given state (default: opened at `now` for staleness). */
function openIssue(state: AlertState = now0): AlertIssue {
  return { number: 7, body: `text\n\n<!-- freshness-state: ${JSON.stringify(state)} -->`, createdAt: state.since };
}

describe("decideAlert", () => {
  it("does nothing when the check passes and no issue is open", () => {
    expect(decideAlert(fresh, null, runUrl, now)).toEqual({ kind: "none" });
  });

  it("opens an issue with the message and run link when the check fails", () => {
    const action = decideAlert(stale, null, runUrl, now);
    expect(action).toMatchObject({ kind: "open", title: STALE_ISSUE_TITLE });
    if (action.kind !== "open") throw new Error("expected open");
    expect(action.body).toContain(stale.message);
    expect(action.body).toContain(runUrl);
  });

  it("puts a state marker in the opening body", () => {
    const action = decideAlert(stale, null, runUrl, now);
    if (action.kind !== "open") throw new Error("expected open");
    expect(parseAlertState(action.body)).toEqual({ since: now.toISOString(), reason: "stale", notifiedAt: now.toISOString() });
  });

  it("only edits the body, with no comment, while the same reason continues", () => {
    const later = new Date(now.getTime() + 3 * HOUR);
    const action = decideAlert(stale, openIssue(), runUrl, later);
    expect(action).toMatchObject({ kind: "update", issue: 7 });
    if (action.kind !== "update") throw new Error("expected update");
    expect(action.comment).toBeUndefined();
    expect(action.body).toContain("Last checked: " + later.toISOString());
    expect(action.body).toContain("(3.0 h)");
    expect(parseAlertState(action.body)).toEqual({ since: now.toISOString(), reason: "stale", notifiedAt: now.toISOString() });
  });

  it("counts different numbers in the stale message as the same reason", () => {
    const other = { ok: false, message: "Site data is stale: generated 2026-11-22T01:00:00Z (20.0 h ago, limit 6 h)" };
    const action = decideAlert(other, openIssue(), runUrl, new Date(now.getTime() + HOUR));
    if (action.kind !== "update") throw new Error("expected update");
    expect(action.comment).toBeUndefined();
  });

  it("adds one comment when the reason changes, and records it", () => {
    const later = new Date(now.getTime() + 2 * HOUR);
    const action = decideAlert(notFound, openIssue(), runUrl, later);
    if (action.kind !== "update") throw new Error("expected update");
    expect(action.comment).toContain("The reason changed");
    expect(action.comment).toContain(notFound.message);
    expect(parseAlertState(action.body)).toEqual({
      since: now.toISOString(),
      reason: "unreachable: HTTP 404 Not Found",
      notifiedAt: later.toISOString(),
    });
  });

  it("treats a different unreachable error as a new reason", () => {
    const dns = { ok: false, message: "Could not fetch https://fantasyplstats.com/health.json: fetch failed (getaddrinfo ENOTFOUND fantasyplstats.com)" };
    const issue = openIssue({ ...now0, reason: failureReason(notFound.message) });
    const action = decideAlert(dns, issue, runUrl, new Date(now.getTime() + HOUR));
    if (action.kind !== "update") throw new Error("expected update");
    expect(action.comment).toBeDefined();
  });

  it("reminds once after 24 h, then stays quiet until another 24 h pass", () => {
    const at25 = new Date(now.getTime() + 25 * HOUR);
    const reminder = decideAlert(stale, openIssue(), runUrl, at25);
    if (reminder.kind !== "update") throw new Error("expected update");
    expect(reminder.comment).toContain("Still failing after 25.0 h");
    expect(parseAlertState(reminder.body)?.notifiedAt).toBe(at25.toISOString());

    const next = decideAlert(stale, { number: 7, body: reminder.body, createdAt: now.toISOString() }, runUrl, new Date(at25.getTime() + 5 * HOUR));
    if (next.kind !== "update") throw new Error("expected update");
    expect(next.comment).toBeUndefined();

    const dayLater = decideAlert(stale, { number: 7, body: reminder.body, createdAt: now.toISOString() }, runUrl, new Date(at25.getTime() + 24 * HOUR));
    if (dayLater.kind !== "update") throw new Error("expected update");
    expect(dayLater.comment).toContain("Still failing");
  });

  it("handles an old issue without a marker, counting from when it was opened", () => {
    const old = { number: 7, body: "old body", createdAt: new Date(now.getTime() - 2 * HOUR).toISOString() };
    const action = decideAlert(stale, old, runUrl, now);
    if (action.kind !== "update") throw new Error("expected update");
    expect(action.comment).toBeUndefined();
    expect(action.body).toContain("(2.0 h)");
  });

  it("comments that it recovered and closes the open issue when the check passes", () => {
    const action = decideAlert(fresh, openIssue(), runUrl, now);
    expect(action).toMatchObject({ kind: "close", issue: 7 });
    if (action.kind !== "close") throw new Error("expected close");
    expect(action.body).toMatch(/^Recovered/);
    expect(action.body).toContain(fresh.message);
    expect(action.body).toContain(runUrl);
  });
});

describe("findAlertIssue", () => {
  it("finds the open issue with the alert title", () => {
    expect(
      findAlertIssue([
        { number: 3, title: "Something else" },
        { number: 5, title: STALE_ISSUE_TITLE },
      ]),
    ).toMatchObject({ number: 5 });
  });

  it("returns null when there is none", () => {
    expect(findAlertIssue([])).toBeNull();
    expect(findAlertIssue([{ number: 3, title: "Site data is stale?" }])).toBeNull();
  });

  it("ignores pull requests with the same title", () => {
    expect(findAlertIssue([{ number: 4, title: STALE_ISSUE_TITLE, pull_request: {} }])).toBeNull();
  });

  it("picks the oldest if several are open", () => {
    expect(
      findAlertIssue([
        { number: 9, title: STALE_ISSUE_TITLE },
        { number: 6, title: STALE_ISSUE_TITLE },
      ]),
    ).toMatchObject({ number: 6 });
  });
});

describe("planRebuild", () => {
  const ago = (ms: number) => new Date(now.getTime() - ms).toISOString();

  it("requests a rebuild for stale data when none was requested", () => {
    expect(planRebuild("stale", false, null, now)).toBe("dispatch");
  });

  it("waits for 90 minutes after a rebuild was requested", () => {
    expect(planRebuild("stale", false, ago(30 * 60_000), now)).toBe("wait");
    expect(planRebuild("stale", false, ago(89 * 60_000), now)).toBe("wait");
  });

  it("alerts when the data is still stale 90 minutes after a rebuild", () => {
    expect(planRebuild("stale", false, ago(90 * 60_000), now)).toBe("alert");
    expect(planRebuild("stale", false, ago(5 * HOUR), now)).toBe("alert");
  });

  it("asks again when the last rebuild was long ago", () => {
    expect(planRebuild("stale", false, ago(7 * HOUR), now)).toBe("dispatch");
  });

  it("never rebuilds while the alert is open", () => {
    expect(planRebuild("stale", true, null, now)).toBe("alert");
  });

  it("never rebuilds for an unreachable site or a bad body", () => {
    expect(planRebuild(failureReason(notFound.message), false, null, now)).toBe("alert");
    expect(planRebuild("invalid", false, null, now)).toBe("alert");
  });
});

describe("alert wording", () => {
  it("tells the owner what to check for each reason", () => {
    expect(adviceFor("stale")).toContain("deploy workflow");
    expect(adviceFor(failureReason(notFound.message))).toMatch(/domain has not expired/);
    expect(adviceFor("stale: rebuild not requested")).toContain("by hand");
  });

  it("keys a failed rebuild request as its own reason, so it comments on the change", () => {
    const failed = { ok: false, message: `${stale.message}; the rebuild could not be requested: HTTP 403` };
    expect(failureReason(failed.message)).toBe("stale: rebuild not requested");
    const action = decideAlert(failed, openIssue(), runUrl, new Date(now.getTime() + HOUR));
    if (action.kind !== "update") throw new Error("expected update");
    expect(action.comment).toContain("The reason changed");
  });

  it("includes the advice in the issue body", () => {
    const action = decideAlert(notFound, null, runUrl, now);
    if (action.kind !== "open") throw new Error("expected open");
    expect(action.body).toContain("What to do:");
    expect(action.body).toContain("HTTP 404");
  });
});
