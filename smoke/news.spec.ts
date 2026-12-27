// The pages that keep up with FPL's news since the build, with an answer from
// /api/news made from the data they were built from, some of it changed. No
// request leaves the machine.

import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { Page } from "@playwright/test";
import type { Snapshot } from "../src/lib/fpl/snapshot-schema";
import { PATHS, playerPath } from "../src/lib/site";
import { packNewsFeed, type NewsFeed } from "../src/lib/stats/news-feed";
import { EMPTY_STATE, encodeAddLink, encodePlannerState } from "../src/lib/stats/tools";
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

/** The page is hours old, whenever it was built: its clock says so. It starts with a minute, so "6 minutes ago" stays true while a test runs. */
const NOW = Math.floor(Date.parse(generatedAt) / MINUTE) * MINUTE + 5 * 60 * MINUTE;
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

/** Everyone costs £0.1m more. */
const DEARER = news(Object.fromEntries(bootstrap.elements.map((e) => [e.id, { now_cost: e.now_cost + 1 }])));
/** A price filter with players right under it. */
const CAP = 5;
const out: NewsEdit = { status: "i", chance_of_playing_next_round: 0, news: "Hamstring injury - Expected back 2 Jan", news_added: "2026-09-11T10:30:06.365141Z" };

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
      await expect(latest).toContainText("Injury news updated 6 minutes ago. 2 changes, marked Now, since");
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

for (const width of [1280, 320]) {
  test.describe(`at ${width} px`, () => {
    test.use({ viewport: { width, height: 900 } });

    test("the players table marks what is new, keeps its order, and offers the new one", async ({ page }) => {
      const api = await serveNews(page, DEARER);
      await page.goto(PATHS.players);
      const names = () => page.getByRole("rowheader").getByRole("link").allTextContents();
      await page.getByRole("combobox", { name: "Filter by price" }).selectOption(String(CAP));
      await page.getByRole("button", { name: "Next" }).click();
      await page.getByRole("button", { name: "Previous" }).click();
      await page.evaluate(() => document.fonts.ready);
      await expect(page.getByText(/^Stats from .* Newer injuries and prices are marked here/)).toBeVisible();
      const [before, order] = [await places(page), await names()];
      api.answer();
      await expect(page.getByText(/^Stats from .*updated 6 minutes ago\./)).toContainText(`This order is from before ${byOwned.length} new prices`);
      expect(await names()).toEqual(order);
      expect(await places(page)).toEqual(before);
      // Everyone costs more, so some of those under the cap have gone over it.
      const count = page.getByRole("main").getByRole("status");
      const under = await count.textContent();
      await page.getByRole("button", { name: "Use the new prices" }).click();
      await expect(count).not.toHaveText(under!);
      await expect(page.getByRole("button", { name: "Use the new prices" })).toHaveCount(0);
      await expect(page.getByText(/^Stats from .*updated 6 minutes ago, new since/)).toBeFocused();
      expect(api.asked()).toBe(1);
    });

    test("the players table shows a new flag and price in a player's row, searched for or not", async ({ page }) => {
      const api = await serveNews(page, CHANGED);
      api.answer();
      await page.goto(PATHS.players);
      await expect(page.getByText(/^Stats from .*new since: 2 injury or ban updates \(ringed\) and 1 price \(▲▼\)\.$/)).toBeVisible();
      await page.getByRole("searchbox", { name: "Search players by name" }).fill(well.web_name);
      const row = page.getByRole("row").filter({ has: page.getByRole("link", { name: well.web_name, exact: true }) });
      await expect(row.getByRole("img", { name: "Now doubtful, 50%: Knock" })).toBeVisible();
      await expect(row.getByText(`£${((well.now_cost + 1) / 10).toFixed(1)}m`).filter({ visible: true })).toHaveCount(1);
      // The flag and the arrow leave his name whole.
      expect(await row.getByRole("link", { name: well.web_name, exact: true }).evaluate((a) => a.scrollWidth - a.clientWidth)).toBeLessThanOrEqual(0);
      // Starred now, he is watched from the price on the page.
      await row.getByRole("button", { name: `Watch ${well.web_name}` }).click();
      expect(await page.evaluate(() => Object.entries(localStorage).find(([k]) => k.endsWith("watchlist"))![1])).toContain(`${well.now_cost + 1},"doubtful",50`);
      await page.getByRole("searchbox", { name: "Search players by name" }).fill(hurt.web_name);
      await expect(page.getByRole("img", { name: "Now available" })).toBeVisible();
    });

    test("the prices page says what has changed, in its lists and in one of its own", async ({ page }) => {
      const api = await serveNews(page, CHANGED);
      await page.goto(PATHS.prices);
      await page.evaluate(() => document.fonts.ready);
      const line = page.getByRole("region", { name: "Price changes since this page was built" });
      await expect(line).toContainText("Any price FPL has changed since shows here");
      const before = await places(page);
      api.answer();
      await expect(line).toContainText(/Prices updated 6 minutes ago\. New since .*: 1 up, marked/);
      expect(await places(page)).toEqual(before);
      await line.getByRole("button", { name: "Show the new ones" }).click();
      const item = line.getByRole("listitem");
      await expect(item).toHaveCount(1);
      await expect(item).toContainText(well.web_name);
      await expect(item).toContainText(`was £${(well.now_cost / 10).toFixed(1)}m`);
      await line.getByRole("button", { name: "Hide the new ones" }).click();
      expect(await places(page)).toEqual(before);
    });

    test("the prices page's lists take new prices in place", async ({ page }) => {
      const api = await serveNews(page, DEARER);
      await page.goto(PATHS.prices);
      await page.evaluate(() => document.fonts.ready);
      const row = page.getByRole("table", { name: "Biggest price risers this season" }).getByRole("row").nth(1);
      const start = Number(/Start £([\d.]+)m|£([\d.]+)m/.exec((await row.innerText()).replace(/\n/g, " "))!.slice(1).find(Boolean));
      const before = await places(page);
      api.answer();
      await expect(row).toContainText(", was £");
      const text = await row.innerText();
      const [now, moved] = [Number(/▲\s*£([\d.]+)m/.exec(text)![1]), Number(/\+£([\d.]+)m/.exec(text)![1])];
      expect(now - moved).toBeCloseTo(start);
      expect(await places(page)).toEqual(before);
    });

    test("the home page takes new prices, and says the expected points are from before a flag", async ({ page }) => {
      const expected = page.getByRole("region", { name: "Highest expected points" });
      // Read from the file, not from a first visit: a slow one can still ask while this test is counting.
      const [, top] = /id="expected"[\s\S]*?<li[\s\S]*?href="\/players\/(\d+)\/"/.exec(readFileSync(join(OUT, "index.html"), "utf8"))!;
      const best = bootstrap.elements.find((e) => e.code === Number(top))!;
      const api = await serveNews(page, news({ ...Object.fromEntries(bootstrap.elements.map((e) => [e.id, { now_cost: e.now_cost + 1 }])), [best.id]: { ...out, now_cost: best.now_cost + 1 } }));
      await page.goto(PATHS.home);
      await page.evaluate(() => document.fonts.ready);
      await expect(expected).toContainText(/Estimates from \d+ \w+, \d\d:\d\d\.$|Estimates from \d+ \w+, \d\d:\d\d\.(?! Injury)/);
      // Nothing answers /api/live here: on a small phone the scores' line is one line longer once it says so.
      await expect(page.getByText("Live updates aren't getting through")).toBeVisible();
      const before = await places(page);
      api.answer();
      await expect(expected).toContainText(/Estimates from \d+ \w+, \d\d:\d\d\. Injury news updated 6 minutes ago\./);
      await expect(page.getByRole("region", { name: "Price changes" })).toContainText(/List from .*\. Prices updated 6 minutes ago\./);
      const his = expected.getByRole("listitem").filter({ hasText: best.web_name });
      await expect(his).toContainText("Now injured: Hamstring injury");
      await expect(his).toContainText("before the news");
      await expect(expected.getByText("before the news")).toHaveCount(1);
      await expect(page.getByRole("region", { name: "Price changes" })).toContainText("was £");
      expect(await places(page)).toEqual(before);
      expect(api.asked()).toBe(1);
    });

    test("the watchlist has the news in it, and late news moves no card", async ({ page }) => {
      const quiet = byOwned.find((e) => e.id !== well.id && e.id !== hurt.id)!;
      const watched = [quiet, well].map((e) => [e.code, e.web_name, season, "2026-08-20", e.now_cost, null, null]);
      await page.addInitScript((text) => localStorage.setItem("fplstats-watchlist", text), JSON.stringify({ v: 1, players: watched.reverse() }));
      const api = await serveNews(page, CHANGED);
      await page.goto(PATHS.watchlist);
      await page.clock.runFor(1_000);
      await expect(page.getByText("Nothing has changed since you added them.")).toBeVisible();
      await page.evaluate(() => document.fonts.ready);
      const before = await places(page);
      api.answer();
      const card = page.getByRole("listitem").filter({ has: page.getByRole("heading", { name: well.web_name }) });
      await expect(card).toContainText("Now doubtful, 50%: Knock, was available");
      await expect(card).toContainText("+£0.1m in price");
      await expect(card).toContainText("before the news");
      await expect(page.getByText("1 changed since you added them.")).toBeVisible();
      await expect(page.getByText(/^Form, transfers and estimates from .*\. Prices and injuries updated [67] minutes ago\.$/).first()).toBeVisible();
      expect(await places(page)).toEqual(before);
    });
  });
}

test("a new flag in a saved squad is on the home page's card, with its points said to be from before it", async ({ page }) => {
  const ids = [1, 2, 3, 4].flatMap((position, i) => byOwned.filter((e) => e.element_type === position && e.id !== hurt.id && e.id !== well.id).slice(0, [2, 5, 5, 3][i]).map((e) => e.id));
  const at = ids.findIndex((id) => bootstrap.elements.find((e) => e.id === id)!.element_type === well.element_type);
  ids[at] = well.id;
  const search = encodePlannerState({ ...EMPTY_STATE, squad: ids, starters: [0, 2, 3, 4, 7, 8, 9, 10, 12, 13, 14].map((i) => ids[i]) }, season);
  await page.addInitScript((text) => localStorage.setItem("fplstats-planner", text), JSON.stringify({ season, search }));
  const api = await serveNews(page, CHANGED);
  api.answer();
  // A slow page: its scripts come one after another, and the card's own, which uses the news too, after the answer.
  let scripts = 0;
  await page.route("**/_next/static/chunks/*.js", async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 40 * (scripts++ % 8)));
    return route.fallback();
  });
  await page.route("**/tools/data.json*", async (route) => {
    await expect(page.getByRole("region", { name: "Highest expected points" })).toContainText("Injury news updated");
    return route.fallback();
  });
  await page.goto(PATHS.home);
  const card = page.getByRole("region", { name: /^Your squad for Gameweek/ });
  await expect(card).toContainText(`${well.web_name} (now doubt)`);
  await expect(card).toContainText(/with figures from \d+ \w+, \d\d:\d\d\./);
  await expect(card).toContainText(`From before the news on ${well.web_name}`);
  await expect(card).toContainText(/Injuries and prices updated [67] minutes ago, with news on/);
  expect(api.asked()).toBe(1);
});

test("the pages with lists keep their own figures without usable news", async ({ page }) => {
  let feed: unknown = { ...DEARER, season: "2031-32" };
  await page.clock.install({ time: NOW });
  await page.route("**/api/news", (route) => route.fulfill({ json: feed }));
  for (const next of [feed, { ...DEARER, fetchedAt: Date.parse(generatedAt) - MINUTE }, { error: "fpl_unavailable" }]) {
    feed = next;
    for (const path of [PATHS.players, PATHS.prices, PATHS.home]) {
      const answered = page.waitForResponse("**/api/news");
      await page.goto(path);
      await answered;
      await expect(page.getByText(/^(Stats|Prices|Estimates) from/).first()).toBeVisible();
      await expect(page.getByRole("main").getByText(/updated \d+ minutes ago/)).toHaveCount(0);
      await expect(page.getByText(/, was £/)).toHaveCount(0);
    }
  }
});

test("moving between the pages asks once", async ({ page }) => {
  const api = await serveNews(page, CHANGED);
  api.answer();
  await page.goto(PATHS.players);
  await expect(page.getByText(/^Stats from .*updated 6 minutes ago/)).toBeVisible();
  await page.getByRole("navigation", { name: "Player tools" }).getByRole("link", { name: "Price changes" }).click();
  await expect(page.getByRole("region", { name: "Price changes since this page was built" })).toContainText(/Prices updated [67] minutes ago/);
  expect(api.asked()).toBe(1);
});

test("a page with nothing to update doesn't ask", async ({ page }) => {
  const api = await serveNews(page, CHANGED);
  api.answer();
  for (const path of [PATHS.fixtures, PATHS.value, PATHS.teams]) {
    await page.goto(path);
    // The search is a link until the page's scripts run, which is when a page asks. (The network can take a minute to go quiet.)
    await expect(page.getByRole("banner").getByRole("button", { name: "Search", exact: true })).toBeVisible();
    expect(api.asked(), path).toBe(0);
  }
  // The same wait on a page that does ask finds its request.
  await page.goto(PATHS.prices);
  await expect.poll(api.asked).toBe(1);
});

test("new flags leave the players' names whole on a small phone", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  const api = await serveNews(page, news(Object.fromEntries(bootstrap.elements.map((e) => [e.id, { ...out, now_cost: e.now_cost + 1 }]))));
  await page.goto(PATHS.players);
  api.answer();
  const names = page.getByRole("table").locator("tbody th a");
  await expect(page.getByRole("table").getByRole("img", { name: /^Now injured/ }).first()).toBeVisible();
  expect(await names.evaluateAll((all) => all.filter((a) => a.scrollWidth > a.clientWidth).map((a) => a.textContent))).toEqual([]);
  await page.screenshot({ path: "/tmp/h360.png" });
});
