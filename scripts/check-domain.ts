// Warns when the site's domain is close to expiring: opens, edits or closes a
// "Domain expires soon" issue. Run daily by the freshness workflow.
// Run: npx tsx scripts/check-domain.ts
//
// Env: RDAP_URL (default the Verisign .com record for fantasyplstats.com),
// DOMAIN (name used in the issue text), GITHUB_TOKEN and GITHUB_REPOSITORY.
// If RDAP can't be read it logs a warning and changes nothing.

import { appendFileSync } from "node:fs";
import {
  DEFAULT_DOMAIN,
  DEFAULT_RDAP_URL,
  daysLeft,
  decideDomainAlert,
  findDomainIssue,
  parseExpiry,
} from "./domain-expiry";
import { githubApi } from "./github-api";

async function lookupExpiry(url: string): Promise<Date | null> {
  const res = await fetch(url, {
    headers: { accept: "application/rdap+json, application/json" },
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status} ${res.statusText}`);
  return parseExpiry(await res.json());
}

async function main() {
  const url = process.env.RDAP_URL || DEFAULT_RDAP_URL;
  const domain = process.env.DOMAIN || DEFAULT_DOMAIN;
  const now = new Date();

  let expiry: Date | null = null;
  try {
    expiry = await lookupExpiry(url);
    if (!expiry) console.warn(`::warning title=Domain expiry::No expiration date in ${url}`);
  } catch (err) {
    console.warn(`::warning title=Domain expiry::Could not read ${url}: ${(err as Error).message}`);
  }

  const { GITHUB_TOKEN: token, GITHUB_REPOSITORY: repo } = process.env;
  let note = expiry ? `${domain} expires ${expiry.toISOString().slice(0, 10)} (${daysLeft(expiry, now)} days)` : "Expiry unknown";
  if (token && repo) {
    const github = githubApi(repo, token);
    const action = decideDomainAlert(expiry, now, findDomainIssue(await github.listOpen()), domain);
    switch (action.kind) {
      case "open":
        console.log(`Opened ${(await github.open(action.title, action.body)).html_url}`);
        break;
      case "update":
        console.log(`Updated ${(await github.edit(action.issue, action.body)).html_url}`);
        break;
      case "close":
        await github.edit(action.issue, action.body);
        console.log(`Closed ${(await github.close(action.issue)).html_url}`);
        break;
      case "none":
        break;
    }
    if (action.kind !== "none") note += `. Alert issue: ${action.kind}`;
  }
  console.log(note);
  if (process.env.GITHUB_STEP_SUMMARY) {
    appendFileSync(process.env.GITHUB_STEP_SUMMARY, `### Domain expiry\n\n${note}\n`);
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
