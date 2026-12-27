import type { Page } from "@playwright/test";
import { PATHS } from "../src/lib/site";
import { loadTools, recap } from "./site";
import { expect, test } from "./test";

// What the home page (and the deadline on two others) fits to the visitor: the deadline in their own time, and the
// tools before the recap when no squad is saved. Both are worked out in the browser, so each is checked before the
// page's scripts run and after: nothing may move in between.

/** The sample data's next deadline is Saturday 12 September 2026, 12:30 UTC: 13:30 in the UK. */
const UK_LABEL = /Sat 12 Sept?, 13:30 UK time/;

/** Opens a page with its scripts held back. The answer lets them go. */
async function openHeld(page: Page, path: string): Promise<() => void> {
  let release = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  await page.route(/\/_next\/.*\.js(\?|$)/, async (route) => {
    await held;
    await route.continue();
  });
  // Two days before the deadline. On a later date the live scores would ask for news of old matches, and say so.
  await page.clock.setFixedTime("2026-09-10T10:00:00Z");
  await page.goto(path, { waitUntil: "commit" });
  await expect(page.getByRole("contentinfo")).toBeAttached();
  await page.waitForFunction(() => [...document.fonts].some((font) => font.status === "loaded"));
  return release;
}

/** Where every heading, link and table row on the page is, by what it says. */
const places = (page: Page) =>
  page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>("main :is(h1, h2, h3, a, tr)")]
      .filter((el) => el.checkVisibility())
      .map((el) => {
        const { x, y, width } = el.getBoundingClientRect();
        return `${(el instanceof HTMLTableRowElement ? el.cells[0] : el).textContent} ${[x, y + scrollY, width].map(Math.round)}`;
      })
      .sort(),
  );

const zones = [
  { timezoneId: "America/Toronto", locale: "en-US", says: /^Sat 12 Sept?, 8:30 am your time$/ },
  { timezoneId: "Asia/Kolkata", locale: "en-IN", says: /^Sat 12 Sept?, 6:00 pm your time$/ },
  { timezoneId: "Pacific/Auckland", locale: "en-GB", says: /^Sun 13 Sept?, 00:30 your time$/ },
];

for (const { timezoneId, locale, says } of zones) {
  test.describe(`in ${timezoneId}`, () => {
    test.use({ timezoneId, locale });

    for (const [name, path] of [["home page", PATHS.home], ["Deadline briefing", PATHS.briefing], ["list of deadlines", PATHS.schedule]] as const) {
      test(`the ${name} adds the deadline in the visitor's own time, and nothing moves`, async ({ page }) => {
        await page.setViewportSize({ width: 320, height: 800 });
        const start = await openHeld(page, path);
        const local = page.getByRole("main").getByText(says);
        await expect(local).toHaveCount(0);
        const before = await places(page);
        start();
        await expect(local.first()).toBeVisible();
        await expect(local).toHaveCount(1);
        expect(await places(page)).toEqual(before);
      });
    }
  });
}

test.describe("on UK time", () => {
  test.use({ timezoneId: "Europe/Lisbon", locale: "pt-PT" });

  test("the deadline is said once", async ({ page }) => {
    for (const path of [PATHS.home, PATHS.briefing, PATHS.schedule]) {
      await page.goto(path);
      await expect(page.getByRole("banner").getByRole("link", { name: /^Deadline briefing, next deadline: GW\d+ Sat 13:30 UK time$/ })).toBeVisible();
      // The home page's countdown says that the page is running; the others have nothing that does.
      if (path === PATHS.home) await expect(page.getByRole("main").getByText(/ to go$|^Deadline passed$/).first()).toBeVisible();
      else await page.waitForLoadState("networkidle");
      await expect(page.getByText("your time")).toHaveCount(0);
      expect(await page.evaluate(() => document.documentElement.dataset.zone)).toBeUndefined();
    }
  });
});

test("the static page has UK time alone", async ({ request }) => {
  const html = await (await request.get(PATHS.home)).text();
  expect(html).toMatch(UK_LABEL);
  expect(html).not.toContain("your time");
});

// ─── The home page's order ──────────────────────────────────────────────────

const TOOLS = "Get your team ready";
/** The sample's gameweek isn't settled, so the recap below it says which one it is of. */
const RECAP = `The story of Gameweek ${recap.gameweek}`;

/** The sections' titles, down the screen and in the document. */
const order = (page: Page) =>
  page.evaluate((names) => {
    const titles = [...document.querySelectorAll<HTMLElement>("main h2")].filter((h) => names.includes(h.textContent));
    const text = (list: HTMLElement[]) => list.map((h) => h.textContent);
    return { document: text(titles), screen: text(titles.toSorted((a, b) => a.getBoundingClientRect().y - b.getBoundingClientRect().y)) };
  }, [TOOLS, RECAP]);

const tools = loadTools();
const fifteen = `squad=${tools.players.slice(0, 15).map((p) => p.id).join(".")}`;
const saved = {
  "no squad": null,
  "a full squad": { season: tools.season, search: fifteen },
  "part of a squad": { season: tools.season, search: "squad=1.2" },
  "last season's squad": { season: "2025-26", search: fifteen },
};

for (const [name, plan] of Object.entries(saved)) {
  const wanted = plan ? [RECAP, TOOLS] : [TOOLS, RECAP];

  test(`with ${name} saved, the tools come ${plan ? "after" : "before"} the recap for the eye and the keyboard`, async ({ page, browserName }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    if (plan) await page.addInitScript((text) => localStorage.setItem("fplstats-planner", text), JSON.stringify(plan));
    const start = await openHeld(page, PATHS.home);
    expect((await order(page)).screen).toEqual(wanted);
    const before = await places(page);
    start();
    await expect(page.getByRole("main").getByText(/ to go$|^Deadline passed$/).first()).toBeVisible();
    await expect.poll(() => order(page)).toEqual({ document: wanted, screen: wanted });
    expect(await places(page)).toEqual(before);

    // Safari's Tab key passes links by, unless it is told not to.
    if (browserName === "webkit") return;
    const link = (section: string) => page.getByRole("region", { name: section }).getByRole("link");
    await link(plan ? "How managers played it" : TOOLS).last().focus();
    await page.keyboard.press("Tab");
    await expect(link(plan ? TOOLS : RECAP).first()).toBeFocused();
  });
}

test("the tools are on the home page once", async ({ page }) => {
  await page.goto(PATHS.home);
  await expect(page.getByText(TOOLS, { exact: true })).toHaveCount(1);
  await expect(page.getByRole("link", { name: "Open the planner", exact: true })).toHaveCount(1);
});
