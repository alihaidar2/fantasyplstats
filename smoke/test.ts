// Playwright's `test`, with the site served and watched: every test fails on a
// console error, a page error, a failed request to the site, or a request to
// another host (the browser must never call FPL).

import { expect, test as base } from "@playwright/test";
import { serveSite } from "./site";

export { expect };

/** Club badges come from the Premier League's site: tests get a placeholder, so they need no network. */
const BADGES = "https://resources.premierleague.com/";
const PLACEHOLDER = '<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"/>';

export interface Problems {
  /** What has gone wrong since the last call. */
  take(): string[];
  /** A URL that is meant to be missing. */
  allowMissing(path: string): void;
}

export const test = base.extend<{ problems: Problems }, { siteUrl: string }>({
  siteUrl: [
    async ({}, provide) => {
      const { server, url } = await serveSite();
      await provide(url);
      server.closeAllConnections();
      server.close();
    },
    { scope: "worker" },
  ],

  baseURL: async ({ siteUrl }, provide) => provide(siteUrl),

  problems: [
    async ({ context, siteUrl }, provide) => {
      let found: string[] = [];
      const missing = new Set<string>();
      const ours = (url: string) => url.startsWith(`${siteUrl}/`);

      await context.route(
        (url) => /^https?:$/.test(url.protocol) && !ours(url.href),
        (route) => {
          const url = route.request().url();
          if (url.startsWith(BADGES)) return route.fulfill({ contentType: "image/svg+xml", body: PLACEHOLDER });
          found.push(`request to another host: ${url}`);
          return route.abort();
        },
      );
      context.on("console", (message) => {
        const from = message.location().url;
        if (message.type() === "error" && !missing.has(from)) found.push(`console error: ${message.text()} (${from})`);
      });
      context.on("weberror", (error) => found.push(`page error: ${error.error().message}`));
      context.on("response", (response) => {
        const url = response.url();
        if (ours(url) && response.status() >= 400 && !missing.has(url)) found.push(`HTTP ${response.status()}: ${url}`);
      });
      context.on("requestfailed", (request) => {
        const reason = request.failure()?.errorText;
        // Leaving a page cancels what it was still loading.
        if (ours(request.url()) && reason !== "net::ERR_ABORTED") found.push(`request failed: ${request.url()} (${reason})`);
      });

      const problems: Problems = {
        take: () => {
          const taken = found;
          found = [];
          return taken;
        },
        allowMissing: (path) => missing.add(siteUrl + path),
      };
      await provide(problems);
      expect(problems.take(), "console errors and failed requests").toEqual([]);
    },
    { auto: true },
  ],
});
