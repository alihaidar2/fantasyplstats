// The pages that keep up with FPL's news since the build, with an answer from
// /api/news made from the data they were built from, some of it changed. No
// request leaves the machine.

import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { Page } from "@playwright/test";
import type { Snapshot } from "../src/lib/fpl/snapshot-schema";
import { PATHS, playerPath } from "../src/lib/site";
import { packNewsFeed, type NewsFeed } from "../src/lib/stats/news-feed";
import { encodeAddLink } from "../src/lib/stats/tools";
import { fit, knock, sampleNews, type NewsEdit } from "../test/news-sample";
import { OUT, season } from "./site";
import { expect, test } from "./test";

const MINUTE = 60_000;
const snapshotFile = join(OUT, "..", ".data", "snapshot.json");
const { bootstrap, generatedAt } = JSON.parse(existsSync(snapshotFile) ? readFileSync(snapshotFile, "utf8") : "{}") as Snapshot;
const byOwned = [...bootstrap.elements].sort((a, b) => Number(b.selected_by_percent) - Number(a.selected_by_percent) || a.id - b.id);
/** The most-owned player with no flag, and the most-owned with one. */
const well = byOwned.find((e) => e.status === "a" && e.chance_of_playing_next_round === null)!;
const hurt = byOwned.find((e) => e.status === "i" || e.status === "d")!;

/** The page is hours old, whenever it was built: its clock says so. */
const NOW = Date.parse(generatedAt) + 5 * 60 * MINUTE;
const news = (edits: Record<number, NewsEdit>, change: Partial<NewsFeed> = {}): NewsFeed => ({
  ...packNewsFeed(sampleNews(edits, bootstrap), season, NOW - 6 * MINUTE),
  sentAt: NOW,
  ...change,
});
const CHANGED = news({ [well.id]: { ...knock, now_cost: well.now_cost + 1 }, [hurt.id]: fit });

async function serveNews(page: Page, feed: NewsFeed) {
  let asked = 0;
  let answer = () => {};
  const held = new Promise<void>((resolve) => (answer = resolve));
  await page.clock.install({ time: NOW });
  await page.route("**/api/news", async (route) => {
    asked++;
    await held;
    return route.fulfill({ json: feed });
  });
  return { asked: () => asked, answer };
}

/** Where every heading on the page is, to tell whether anything moved. */
const places = (page: Page) => page.getByRole("main").evaluate((main) => [...main.querySelectorAll("h1, h2, h3, table")].map((e) => Math.round(e.getBoundingClientRect().top + scrollY)));

for (const width of [1280, 390]) {
  test.describe(`at ${width} px`, () => {
    test.use({ viewport: { width, height: 900 } });

    test("a player's page shows news since it was built, in place", async ({ page }) => {
      const api = await serveNews(page, CHANGED);
      await page.goto(playerPath(well));
      await expect(page.getByText(/^No injury or suspension news from FPL as of/)).toBeVisible();
      await page.evaluate(() => document.fonts.ready);
      const before = await places(page);
      api.answer();
      await expect(page.getByText("Now doubtful, 50%: Knock. Updated 6 minutes ago")).toBeVisible();
      await expect(page.getByText(`was £${(well.now_cost / 10).toFixed(1)}m`)).toBeVisible();
      await expect(page.getByText("Worked out before FPL's latest news on him.")).toBeVisible();
      expect(await places(page)).toEqual(before);
      expect(api.asked()).toBe(1);
    });

    test("a flag that has gone is said to have gone", async ({ page }) => {
      const api = await serveNews(page, CHANGED);
      await page.goto(playerPath(hurt));
      api.answer();
      await expect(page.getByText("Now available. Updated 6 minutes ago")).toBeVisible();
    });

    test("the availability page puts what is new first and moves nothing", async ({ page }) => {
      const api = await serveNews(page, CHANGED);
      await page.goto(PATHS.availability);
      const latest = page.getByRole("region", { name: "Latest news" });
      await expect(latest.getByRole("listitem")).toHaveCount(4);
      await page.evaluate(() => document.fonts.ready);
      const before = await places(page);
      api.answer();
      await expect(latest).toContainText("Updated 6 minutes ago. 2 changes, marked Now, since");
      await expect(latest.getByRole("listitem").filter({ hasText: well.web_name })).toContainText("Now doubtful, 50%: Knock");
      await expect(latest.getByRole("listitem")).toHaveCount(4);
      await expect(page.getByRole("table").getByRole("row").filter({ hasText: hurt.web_name }).first()).toContainText("Now available");
      expect(await places(page)).toEqual(before);
    });

    test("the briefing's most-owned absences take the news in", async ({ page }) => {
      const api = await serveNews(page, CHANGED);
      await page.goto(PATHS.briefing);
      const absences = page.getByRole("region", { name: "Who might not play" });
      const rows = await absences.getByRole("listitem").count();
      await page.evaluate(() => document.fonts.ready);
      const before = await places(page);
      api.answer();
      await expect(absences.getByRole("listitem").filter({ hasText: well.web_name })).toContainText("Now doubtful, 50%: Knock");
      await expect(absences.getByRole("listitem").filter({ hasText: hurt.web_name })).toContainText("Now available");
      await expect(absences.getByRole("listitem")).toHaveCount(rows);
      expect(await places(page)).toEqual(before);
    });
  });
}

test("the planner takes new flags and prices, and says the expected points are from before them", async ({ page }) => {
  const api = await serveNews(page, CHANGED);
  api.answer();
  await page.goto(`${PATHS.planner}?${encodeAddLink(well.id, season)}`);
  await expect(page.getByText(`New from FPL on ${well.web_name}: tap him to see it.`)).toBeVisible();
  await page.getByRole("button", { name: new RegExp(`^${well.web_name},.*Doubtful`) }).click();
  const bar = page.getByRole("group", { name: `Actions for ${well.web_name}` });
  await expect(bar).toContainText(`Now doubtful, 50%: Knock. Now £${((well.now_cost + 1) / 10).toFixed(1)}m, was £${(well.now_cost / 10).toFixed(1)}m.`);
  // The page's clock runs, so a slow load can be a minute on.
  await expect(bar).toContainText(/Updated [67] minutes ago\./);
  await expect(bar).toContainText("His expected points are from before this news.");
});

test("a page keeps its own figures when the news is from another season, older than it, or missing", async ({ page }) => {
  let feed: unknown = { ...CHANGED, season: "2031-32" };
  await page.clock.install({ time: NOW });
  await page.route("**/api/news", (route) => route.fulfill({ json: feed }));
  const line = page.getByText(/^No injury or suspension news from FPL as of/);
  for (const next of [feed, { ...CHANGED, fetchedAt: Date.parse(generatedAt) - MINUTE }, { error: "fpl_unavailable" }]) {
    feed = next;
    const answered = page.waitForResponse("**/api/news");
    await page.goto(playerPath(well));
    await answered;
    await expect(line).toBeVisible();
    await expect(page.getByText(/^Now doubtful/)).toHaveCount(0);
  }
});

test("a page with nothing to update doesn't ask", async ({ page }) => {
  const api = await serveNews(page, CHANGED);
  api.answer();
  for (const path of [PATHS.home, PATHS.fixtures, PATHS.players]) {
    await page.goto(path);
    await page.waitForLoadState("networkidle");
  }
  expect(api.asked()).toBe(0);
});
