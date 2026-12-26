// What an iPhone does differently, checked in every browser: the parts of
// Safari that Playwright's build for Linux doesn't copy are played by the test.
// How each one matters, and what no test here can see: smoke/README.md.

import type { Page } from "@playwright/test";
import { PATHS } from "../src/lib/site";
import { addBlockReason, addPlayer, EMPTY_STATE, encodePlannerState, SQUAD_SIZE, startTransfers } from "../src/lib/stats/tools";
import { loadTools } from "./site";
import { expect, smallFields, test } from "./test";

const tools = loadTools();
/** Fifteen players within the rules, the cheapest first. */
const squad = [...tools.players]
  .sort((a, b) => a.price - b.price)
  .reduce((state, p) => (addBlockReason(state, p.id, tools.byId) === null ? addPlayer(state, p.id, tools.byId) : state), EMPTY_STATE);
if (squad.squad.length !== SQUAD_SIZE) throw new Error(`The sample data only fills ${squad.squad.length} squad places`);
const planner = `${PATHS.planner}?${encodePlannerState({ ...startTransfers(squad, tools.byId), bank: 100 }, tools.season)}`;
const starter = tools.byId.get(squad.starters[0])!;
const onPitch = (page: Page) => page.getByRole("region", { name: /^Your squad/ }).getByRole("button", { name: new RegExp(`^${starter.name},`) });

const PHONE = { width: 390, height: 664 };
const SIDEWAYS = { width: 852, height: 393 };

/** Safari on a Mac or iPhone gives a clicked or tapped button no focus, and takes it from whatever had it. */
const buttonsTakeNoFocus = (page: Page) =>
  page.addInitScript(() =>
    document.addEventListener(
      "mousedown",
      (event) => {
        if (!(event.target as Element).closest("button")) return;
        event.preventDefault();
        (document.activeElement as HTMLElement | null)?.blur();
      },
      true,
    ),
  );

test.describe("in Safari, where a click gives a button no focus", () => {
  test.use({ viewport: PHONE });

  test("a button in the planner that stays doesn't move the page", async ({ page }) => {
    await buttonsTakeNoFocus(page);
    await page.goto(planner);
    await onPitch(page).click();
    const captain = page.getByRole("group", { name: `Actions for ${starter.name}` }).getByRole("button", { name: "Captain", exact: true });
    await captain.scrollIntoViewIfNeeded();
    const before = await page.evaluate(() => scrollY);
    await captain.click();
    await expect(onPitch(page)).toHaveAccessibleName(/, captain/);
    // Two frames: the planner looks for lost focus in the first.
    await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
    expect(await page.evaluate(() => document.activeElement?.tagName)).toBe("BODY");
    expect(await page.evaluate(() => scrollY)).toBe(before);
  });
});

test.describe("the planner's fields aren't ones an iPhone zooms in on", () => {
  // The pages as they open are checked in pages.spec.ts.
  for (const [held, viewport] of [["upright", PHONE], ["sideways", SIDEWAYS]] as const) {
    test(`held ${held}`, async ({ page }) => {
      await page.setViewportSize(viewport);
      await page.goto(planner);
      await onPitch(page).click();
      const actions = page.getByRole("group", { name: `Actions for ${starter.name}` });
      expect(await smallFields(page), "the planner").toEqual([]);
      await actions.getByRole("button", { name: /^Your view of/ }).click();
      await expect(page.getByRole("dialog")).toBeVisible();
      expect(await smallFields(page), "a visitor's figures").toEqual([]);
      await page.getByRole("button", { name: "Cancel" }).click();
      await actions.getByRole("button", { name: "Sell" }).click();
      await expect(page.getByLabel("Search players by name")).toBeVisible();
      expect(await smallFields(page), "the planner's player list").toEqual([]);
    });
  }
});

test.describe("on a phone's screen", () => {
  test.use({ viewport: PHONE });

  // Nothing scrolls smoothly, so where things are can be read at once.
  test.beforeEach(({ page }) => page.emulateMedia({ reducedMotion: "reduce" }));

  test("the bars stay put, and cover neither the end of a page nor the link a keyboard is on", async ({ page }) => {
    const top = page.getByRole("banner");
    const tabs = page.getByRole("navigation", { name: "Shortcuts" });
    for (const path of [PATHS.home, PATHS.players, PATHS.planner]) {
      await page.goto(path);
      await page.waitForLoadState("networkidle");
      await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
      const [bar, tabBar] = [(await top.boundingBox())!, (await tabs.boundingBox())!];
      expect(Math.round(bar.y), `${path}: the top bar`).toBe(0);
      expect(tabBar.y + tabBar.height, `${path}: the tab bar is on the screen`).toBeLessThanOrEqual(PHONE.height);
      const end = await page.evaluate(() => [...document.querySelectorAll("footer a, footer p")].reduce((low, el) => Math.max(low, el.getBoundingClientRect().bottom), 0));
      expect(end, `${path}: it has a footer`).toBeGreaterThan(0);
      expect(end, `${path}: the footer's last line clears the tab bar`).toBeLessThanOrEqual(tabBar.y);

      // Backwards from the end, as Shift and Tab would: each link has to come out from under the top bar.
      // Firefox leaves a link that shows in part where it is, so the rule is WCAG's: some of it has to show.
      const hidden = await page.evaluate(async ([from, to]) => {
        const links = [...document.querySelectorAll<HTMLElement>("main a[href], main button")].filter((el) => el.getClientRects().length > 0 && !el.closest("[inert]"));
        const found: string[] = [];
        for (const el of links.reverse().slice(0, 40)) {
          el.focus();
          const covered = () => {
            const { top, bottom } = el.getBoundingClientRect();
            return bottom <= from + 1 || top >= to - 1;
          };
          // WebKit scrolls to it with the next frame, or on a busy machine a few later.
          for (let frame = 0; frame < 2 || (frame < 60 && covered()); frame++) await new Promise(requestAnimationFrame);
          const box = el.getBoundingClientRect();
          if (document.activeElement === el && covered()) found.push(`${el.textContent?.trim().slice(0, 30)} ${Math.round(box.top)}-${Math.round(box.bottom)}`);
        }
        return found;
      }, [bar.y + bar.height, tabBar.y]);
      expect(hidden, `${path}: focused but under a bar`).toEqual([]);
    }
  });

  test("the menu and the search cover the screen, scroll on their own and leave the page where it was", async ({ page }) => {
    await page.goto(PATHS.players);
    await page.evaluate(() => scrollTo(0, 400));
    const at = await page.evaluate(() => scrollY);
    expect(at).toBeGreaterThan(300);
    // Pressed by a script: before its own click, Playwright can scroll the page to a button in a bar that is stuck to the top.
    await page.getByRole("button", { name: "Menu", exact: true }).evaluate((button: HTMLElement) => button.click());
    const menu = page.getByRole("navigation", { name: "Main" });
    // The last link can be brought out from behind the tab bar.
    const last = menu.getByRole("link").last();
    await menu.evaluate((el) => el.scrollTo(0, el.scrollHeight));
    const tabs = (await page.getByRole("navigation", { name: "Shortcuts" }).boundingBox())!;
    const box = (await last.boundingBox())!;
    expect(box.y + box.height).toBeLessThanOrEqual(tabs.y);
    expect(await page.evaluate(() => scrollY)).toBe(at);

    await page.getByRole("button", { name: "Search players, clubs and pages" }).click();
    const dialog = page.getByRole("dialog", { name: "Search the site" });
    await expect(dialog.getByRole("combobox")).toBeFocused();
    const sheet = (await dialog.boundingBox())!;
    expect([sheet.x, sheet.y, sheet.width, sheet.height].map(Math.round)).toEqual([0, 0, PHONE.width, PHONE.height]);
    await dialog.getByRole("button", { name: "Close" }).click();
    await expect(dialog).toBeHidden();
    expect(await page.evaluate(() => scrollY)).toBe(at);
  });
});

test("every page works with storage blocked, as with all cookies refused", async ({ page, problems }) => {
  test.setTimeout(90_000);
  await page.addInitScript(() => {
    for (const store of ["localStorage", "sessionStorage"]) {
      Object.defineProperty(window, store, {
        get() {
          throw new DOMException("The operation is insecure.", "SecurityError");
        },
      });
    }
  });
  for (const path of new Set(Object.values(PATHS))) {
    await page.goto(path);
    // React has the page once its links carry its notes; a crash there would leave none, or an error.
    await page.waitForFunction(() => Object.keys(document.querySelector("header a") ?? {}).some((key) => key.startsWith("__reactProps")));
    await expect.soft(page.getByRole("heading", { level: 1 }), path).toHaveCount(1);
    expect.soft(problems.take(), path).toEqual([]);
  }
});

test("the season's picture is drawn with the site's font and the clubs' shirts", async ({ page }) => {
  await page.addInitScript(() => {
    const seen = ((window as unknown as { drawn: object }).drawn = { fonts: [] as string[], shirts: [] as number[] });
    const { fillText, drawImage } = CanvasRenderingContext2D.prototype;
    CanvasRenderingContext2D.prototype.fillText = function (...args) {
      if (!seen.fonts.includes(this.font)) seen.fonts.push(this.font);
      return fillText.apply(this, args);
    };
    CanvasRenderingContext2D.prototype.drawImage = function (this: CanvasRenderingContext2D, ...args: unknown[]) {
      // Whether the picture put any ink where it was drawn: a browser that can't draw an SVG leaves the canvas as it was.
      const [, x, y, w, h] = args as number[];
      const pixels = () => this.getImageData(x, y, w, h).data.reduce((sum, v) => sum + v, 0);
      const before = pixels();
      Reflect.apply(drawImage, this, args);
      seen.shirts.push(Math.abs(pixels() - before));
    } as typeof drawImage;
  });
  await page.goto(PATHS.season);
  const share = page.getByRole("region", { name: "Share your season as a picture" });
  await share.getByRole("button", { name: "Make the example picture" }).click();
  const picture = share.getByRole("img");
  await expect(picture).toBeVisible();
  expect(await picture.evaluate(async (img: HTMLImageElement) => (await img.decode(), [img.naturalWidth, img.naturalHeight]))).toEqual([1080, 1350]);
  const { fonts, shirts } = await page.evaluate(() => (window as unknown as { drawn: { fonts: string[]; shirts: number[] } }).drawn);
  expect(shirts.length).toBeGreaterThan(0);
  expect(Math.min(...shirts), "a shirt that left no mark").toBeGreaterThan(0);
  expect(fonts.length).toBeGreaterThan(0);
  for (const font of fonts) {
    expect(font).toMatch(/geist/i);
    expect(await page.evaluate((f) => document.fonts.check(f, "Gameweek 1"), font), font).toBe(true);
  }
});

test("copying the planner's link says so when the browser refuses, or has no clipboard", async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(navigator, "clipboard", { value: undefined }));
  await page.goto(planner);
  await page.getByRole("button", { name: "Copy share link" }).click();
  await expect(page.getByText("Copy the address bar to share")).toBeVisible();
});
