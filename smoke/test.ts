// Playwright's `test`, with the site served and watched: every test fails on a
// console error, a page error, a failed request to the site, or a request to
// another host (the browser must never call FPL, and the site has no images
// from anywhere else: clubs are drawn as shirts from its own /shirts.svg).

import { expect, test as base, type BrowserContext, type Page } from "@playwright/test";
import { serveSite } from "./site";

export { expect };

export interface Problems {
  /** What has gone wrong since the last call. */
  take(): string[];
  /** A URL that is meant to be missing. */
  allowMissing(path: string): void;
}

/** How Chromium, WebKit and Firefox say that a request was cancelled. */
const CANCELLED = new Set(["net::ERR_ABORTED", "Load request cancelled", "NS_BINDING_ABORTED"]);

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
          found.push(`request to another host: ${url}`);
          return route.abort();
        },
      );
      // The test server has no API. Unless a test answers for it (live.spec.ts, news.spec.ts), it says what the
      // real one does when FPL is down, with a status the browser doesn't log as an error.
      await context.route(/\/api\/(live|news)$/, (route) => route.fulfill({ json: { error: "fpl_unavailable" } }));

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
        if (ours(request.url()) && !CANCELLED.has(reason ?? "")) found.push(`request failed: ${request.url()} (${reason})`);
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

/** Lets the page use the clipboard. Only Chromium asks for it first: Playwright has no such permission in the others. */
export const allowClipboard = async (context: BrowserContext) => {
  if (context.browser()?.browserType().name() === "chromium") await context.grantPermissions(["clipboard-read", "clipboard-write"]);
};

/** The text on the clipboard, pasted by keyboard: only Chromium lets a script read it without asking the visitor. */
export async function pastedText(page: Page): Promise<string> {
  await page.evaluate(() => {
    const box = document.createElement("textarea");
    box.id = "pasted";
    document.body.append(box);
    box.focus();
  });
  await page.keyboard.press("ControlOrMeta+v");
  const box = page.locator("#pasted");
  await expect(box).not.toHaveValue("");
  const text = await box.inputValue();
  await box.evaluate((el) => el.remove());
  return text;
}

/** The fields on the page with text under 16 px: iOS zooms the page in when one is tapped, and leaves it so. */
export const smallFields = (page: Page): Promise<string[]> =>
  page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>("input:not([type=checkbox], [type=radio], [type=range]), select:not([aria-hidden]), textarea")]
      .map((field) => ({ size: parseFloat(getComputedStyle(field).fontSize), name: field.getAttribute("aria-label") ?? field.closest("label")?.textContent ?? field.id }))
      .filter(({ size }) => size < 16)
      .map(({ size, name }) => `${size}px ${name}`),
  );
