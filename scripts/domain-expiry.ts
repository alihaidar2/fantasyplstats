// Decides whether to warn that the site's domain is about to expire. The
// domain once expired unnoticed and took the site down for four days, so a
// daily check opens a "Domain expires soon" issue 30 days ahead. Pure logic
// only; check-domain.ts does the network calls.

import { z } from "zod";
import { findAlertIssue, type AlertIssue, type IssueSummary } from "./freshness-alert";

export const DOMAIN_ISSUE_TITLE = "Domain expires soon";
export const DOMAIN_WARN_DAYS = 30;
export const DEFAULT_RDAP_URL = "https://rdap.verisign.com/com/v1/domain/fantasyplstats.com";
export const DEFAULT_DOMAIN = "fantasyplstats.com";

const DAY_MS = 24 * 60 * 60 * 1000;

const rdapSchema = z.object({
  events: z.array(z.object({ eventAction: z.string(), eventDate: z.string() })),
});

/** The expiration date in an RDAP domain response, or null if it has none. */
export function parseExpiry(body: unknown): Date | null {
  const parsed = rdapSchema.safeParse(body);
  if (!parsed.success) return null;
  const event = parsed.data.events.find((e) => e.eventAction === "expiration");
  if (!event) return null;
  const time = Date.parse(event.eventDate);
  return Number.isFinite(time) ? new Date(time) : null;
}

export function findDomainIssue(openIssues: readonly IssueSummary[]): AlertIssue | null {
  return findAlertIssue(openIssues, DOMAIN_ISSUE_TITLE);
}

export type DomainAction =
  | { kind: "none" }
  | { kind: "open"; title: string; body: string }
  | { kind: "update"; issue: number; body: string }
  | { kind: "close"; issue: number; body: string };

export function daysLeft(expiry: Date, now: Date): number {
  return Math.floor((expiry.getTime() - now.getTime()) / DAY_MS);
}

function body(domain: string, expiry: Date, now: Date): string {
  const days = daysLeft(expiry, now);
  const when = days < 0 ? `expired ${-days} days ago` : `${days} days left`;
  return (
    `${domain} expires on ${expiry.toISOString().slice(0, 10)} (${when}).\n\n` +
    `Renew it with the registrar and turn on auto-renew, or the site goes down when it lapses.\n\n` +
    `Last checked: ${now.toISOString()}. This issue is edited daily, which sends no notification, ` +
    `and closes itself once the expiry is more than ${DOMAIN_WARN_DAYS} days away.`
  );
}

/** `expiry` is null when the lookup failed or had no date: then nothing changes. */
export function decideDomainAlert(
  expiry: Date | null,
  now: Date,
  openIssue: AlertIssue | null,
  domain: string = DEFAULT_DOMAIN,
): DomainAction {
  if (expiry === null) return { kind: "none" };
  const soon = daysLeft(expiry, now) <= DOMAIN_WARN_DAYS;
  if (soon) {
    return openIssue === null
      ? { kind: "open", title: DOMAIN_ISSUE_TITLE, body: body(domain, expiry, now) }
      : { kind: "update", issue: openIssue.number, body: body(domain, expiry, now) };
  }
  if (openIssue === null) return { kind: "none" };
  return {
    kind: "close",
    issue: openIssue.number,
    body: `${domain} now expires on ${expiry.toISOString().slice(0, 10)}, more than ${DOMAIN_WARN_DAYS} days away. Closing.`,
  };
}
