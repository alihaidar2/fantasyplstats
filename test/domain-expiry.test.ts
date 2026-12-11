import { describe, expect, it } from "vitest";
import { DOMAIN_ISSUE_TITLE, decideDomainAlert, findDomainIssue, parseExpiry } from "../scripts/domain-expiry";

const now = new Date("2026-12-10T00:00:00.000Z");
const inDays = (n: number) => new Date(now.getTime() + n * 24 * 60 * 60 * 1000);
const issue = { number: 12, body: "", createdAt: "2026-12-01T00:00:00Z" };

describe("parseExpiry", () => {
  it("reads the expiration event from an RDAP response", () => {
    const body = {
      events: [
        { eventAction: "registration", eventDate: "2025-12-06T10:00:00Z" },
        { eventAction: "expiration", eventDate: "2026-12-06T10:00:00Z" },
      ],
    };
    expect(parseExpiry(body)?.toISOString()).toBe("2026-12-06T10:00:00.000Z");
  });

  it("returns null when there is no expiration or the body is malformed", () => {
    expect(parseExpiry({ events: [] })).toBeNull();
    expect(parseExpiry({ events: [{ eventAction: "expiration", eventDate: "soon" }] })).toBeNull();
    expect(parseExpiry({ nope: true })).toBeNull();
    expect(parseExpiry(null)).toBeNull();
  });
});

describe("decideDomainAlert", () => {
  it("opens an issue when the domain expires within 30 days", () => {
    const action = decideDomainAlert(inDays(20), now, null);
    expect(action).toMatchObject({ kind: "open", title: DOMAIN_ISSUE_TITLE });
    if (action.kind !== "open") throw new Error("expected open");
    expect(action.body).toContain("20 days left");
    expect(action.body).toContain("auto-renew");
  });

  it("opens an issue for a domain that has already expired", () => {
    expect(decideDomainAlert(inDays(-4), now, null).kind).toBe("open");
  });

  it("edits the open issue, without a comment, while it is still close", () => {
    const action = decideDomainAlert(inDays(19), now, issue);
    expect(action).toMatchObject({ kind: "update", issue: 12 });
  });

  it("does nothing when the expiry is far away and no issue is open", () => {
    expect(decideDomainAlert(inDays(200), now, null)).toEqual({ kind: "none" });
  });

  it("closes the issue when the expiry moves past 30 days", () => {
    expect(decideDomainAlert(inDays(365), now, issue)).toMatchObject({ kind: "close", issue: 12 });
  });

  it("changes nothing when the lookup failed", () => {
    expect(decideDomainAlert(null, now, issue)).toEqual({ kind: "none" });
    expect(decideDomainAlert(null, now, null)).toEqual({ kind: "none" });
  });
});

describe("findDomainIssue", () => {
  it("finds only the domain issue", () => {
    expect(findDomainIssue([{ number: 1, title: "Site data is stale" }, { number: 2, title: DOMAIN_ISSUE_TITLE }])).toMatchObject({ number: 2 });
  });
});
