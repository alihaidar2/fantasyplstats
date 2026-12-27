import type { Page } from "@playwright/test";
import { PATHS, playerPath } from "../src/lib/site";
import { SAVED_ITEMS } from "../src/lib/browser-storage";
import { player } from "./site";
import { expect, test } from "./test";

// The site on a phone's home screen, where there is no browser bar. No browser
// here can be told that it is an installed site, so the stylesheets' question
// about it ("display-mode: standalone") is answered on their way to the page.
// What only a phone can show is in smoke/README.md.

async function install(page: Page) {
  await page.route("**/*.css", async (route) => {
    const response = await route.fetch();
    await route.fulfill({ response, body: (await response.text()).replace(/\(display-mode:\s*standalone\)/g, "(min-width: 0)") });
  });
}

const back = (page: Page) => page.getByRole("button", { name: "Back", exact: true });

test.describe("installed on a phone", () => {
  test.use({ viewport: { width: 320, height: 640 } });
  test.beforeEach(({ page }) => install(page));

  test("every page but the home page has a way back that fits the bar", async ({ page }) => {
    await page.goto(PATHS.home);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(back(page)).toHaveCount(0);
    await page.getByRole("navigation", { name: "Shortcuts" }).getByRole("link", { name: "Players" }).click();
    await expect(page).toHaveURL(new RegExp(`${PATHS.players}$`));
    await expect(back(page)).toBeVisible();
    const controls = page.getByRole("banner").locator("div > :is(a, button):visible");
    for (const width of [320, 375, 390, 430, 480, 640, 768]) {
      await page.setViewportSize({ width, height: 640 });
      const boxes = await controls.evaluateAll((els) => els.map((el) => el.getBoundingClientRect()).map((b) => [b.left, b.right]));
      expect(boxes.length).toBeGreaterThanOrEqual(5);
      for (const [i, [left, right]] of boxes.entries()) {
        expect(left, `${width} px`).toBeGreaterThanOrEqual(i ? boxes[i - 1][1] : 0);
        expect(right, `${width} px`).toBeLessThanOrEqual(width);
      }
    }
    await back(page).click();
    await expect(page).toHaveURL(new RegExp(`^[^?#]*//[^/]+${PATHS.home}$`));
  });

  test("a page opened from a link goes back to the home page", async ({ page }) => {
    // Its own tab, with nothing before it.
    const opened = page.context().waitForEvent("page");
    await page.goto(PATHS.home);
    await page.evaluate((path) => void window.open(path, "_blank", "noopener"), playerPath(player));
    const tab = await opened;
    await install(tab);
    await tab.reload();
    await back(tab).click();
    await expect(tab).toHaveURL(new RegExp(`//[^/]+${PATHS.home}$`));
  });

  test("the tab bar floats clear of the home bar, and of the page's last line", async ({ page }) => {
    await page.goto(PATHS.privacy);
    await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
    const tabs = (await page.getByRole("navigation", { name: "Shortcuts" }).boundingBox())!;
    // The home bar takes the last 13 points of an iPhone's screen.
    expect(640 - (tabs.y + tabs.height)).toBeGreaterThanOrEqual(24);
    const end = await page.evaluate(() => Math.max(...[...document.querySelectorAll("footer p")].map((el) => el.getBoundingClientRect().bottom)));
    expect(end).toBeLessThanOrEqual(tabs.y);
  });

  test("the menu can load the page again, and nothing offers to install it twice", async ({ page }) => {
    await page.goto(PATHS.points);
    await expect(page.getByText("Add FPL Stats to your phone")).toBeHidden();
    await expect(page.getByRole("link", { name: "RSS feed" })).toBeHidden();
    await page.getByRole("button", { name: "Menu", exact: true }).click();
    const loaded = page.waitForEvent("load");
    await page.getByRole("button", { name: "Reload this page" }).click();
    await loaded;
    await expect(page).toHaveURL(new RegExp(`${PATHS.points}$`));
  });
});

test.describe("in a browser", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test("the installed site's buttons stay away, and the footer says how to install it", async ({ page }) => {
    await page.goto(PATHS.players);
    await expect(back(page)).toBeHidden();
    await page.getByRole("button", { name: "Menu", exact: true }).click();
    await expect(page.getByRole("button", { name: "Reload this page" })).toBeHidden();
    await page.keyboard.press("Escape");
    const steps = page.getByText("Add to Home Screen", { exact: false });
    await expect(steps.first()).toBeHidden();
    await page.getByText("Add FPL Stats to your phone").click();
    await expect(steps.first()).toBeVisible();
    await page.getByRole("link", { name: "Privacy", exact: true }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Privacy" })).toBeVisible();
  });

  test("the manifest and its icons are served as what they are", async ({ page }) => {
    await page.goto(PATHS.home);
    const href = (await page.locator('link[rel="manifest"]').getAttribute("href"))!;
    const manifest = await page.request.get(href);
    expect(manifest.headers()["content-type"]).toContain("application/manifest+json");
    const apple = (await page.locator('link[rel="apple-touch-icon"]').getAttribute("href"))!;
    for (const src of [apple, ...(await manifest.json()).icons.map((i: { src: string }) => i.src)]) {
      const image = await page.request.get(src);
      expect(image.status(), src).toBe(200);
      expect(image.headers()["content-type"], src).toBe("image/png");
    }
  });

  test("the privacy page clears what the site saved, and only when it is sure", async ({ page }) => {
    await page.goto(PATHS.privacy);
    const keys = SAVED_ITEMS.map((i) => i.key);
    await page.evaluate((all) => all.forEach((key) => localStorage.setItem(key, "x")), [...keys, "not-ours"]);
    const saved = () => page.evaluate(() => Object.keys(localStorage));
    await page.getByRole("button", { name: "Clear everything saved here" }).click();
    await page.getByRole("button", { name: "Keep it" }).click();
    expect(await saved()).toHaveLength(keys.length + 1);
    await page.getByRole("button", { name: "Clear everything saved here" }).click();
    await expect(page.getByRole("button", { name: "Clear it" })).toBeFocused();
    await page.getByRole("button", { name: "Clear it" }).click();
    await expect(page.getByRole("status").filter({ hasText: "gone from this browser" })).toBeVisible();
    expect(await saved()).toEqual(["not-ours"]);
    await expect(page.getByRole("button", { name: "Clear everything saved here" })).toBeFocused();
  });
});
