import { sectionOf } from "../src/lib/nav";
import { creatorPath, gameweekPath, managerPath, matchPath, PATHS, playerPath, recapPath } from "../src/lib/site";
import { club, creatorId, gameweek, managerId, matchId, player, recap, season } from "./site";
import { expect, test } from "./test";

// Every fixed page and one of each repeated kind, on a phone's screen. One
// test per section of the site; each page is its own step, and one broken page
// doesn't stop the others in its section from being checked.

const PAGES: string[] = [
  ...Object.values(PATHS),
  playerPath(player),
  matchPath(season, matchId),
  gameweekPath(season, gameweek),
  club.path,
  recapPath(recap.season, recap.gameweek),
  managerPath(managerId),
  creatorPath(creatorId),
];

const sections = new Map<string, string[]>();
for (const path of PAGES) {
  const section = sectionOf(path) ?? "home and briefing";
  sections.set(section, [...(sections.get(section) ?? []), path]);
}

test.use({ viewport: { width: 390, height: 844 } });

for (const [section, paths] of sections) {
  test(`${section} pages load cleanly and fit a phone`, async ({ page, problems }) => {
    for (const path of paths) {
      await test.step(path, async () => {
        const response = await page.goto(path);
        expect.soft(response?.status(), `${path}: status`).toBe(200);

        // Down the page a screen at a time, so links that prefetch when seen do.
        await page.evaluate(async () => {
          for (let y = 0; y < document.documentElement.scrollHeight; y += window.innerHeight) {
            window.scrollTo(0, y);
            await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
          }
        });
        await page.waitForLoadState("networkidle");

        await expect.soft(page.locator("h1"), `${path}: exactly one h1`).toHaveCount(1);
        const width = await page.evaluate(() => document.documentElement.scrollWidth);
        expect.soft(width, `${path}: no sideways scroll at 390 px`).toBeLessThanOrEqual(390);
        expect.soft(problems.take(), `${path}: console errors and failed requests`).toEqual([]);

        // The design's floor: nothing a visitor reads is set under 12 px.
        const small = await page.evaluate(() => {
          const found = new Set<string>();
          const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
          for (let node = walker.nextNode(); node; node = walker.nextNode()) {
            const element = node.parentElement;
            const text = node.nodeValue?.trim();
            if (!element || !text || element.closest("script, style, noscript")) continue;
            const range = document.createRange();
            range.selectNodeContents(node);
            const box = range.getBoundingClientRect();
            const size = parseFloat(getComputedStyle(element).fontSize);
            // A box of 1 px or less is hidden text for screen readers (sr-only).
            if (box.width > 1 && box.height > 1 && size < 11.99) found.add(`${size}px "${text.slice(0, 24)}"`);
          }
          return [...found];
        });
        expect.soft(small, `${path}: text under 12 px`).toEqual([]);

        // Shirts take their size from the stylesheet (--shirt): one that lost it would be drawn at the browser's 300 px.
        const shirts = await page.evaluate(() =>
          [...document.querySelectorAll('svg:has(> use[href^="/shirts.svg"])')]
            .map((svg) => svg.getBoundingClientRect())
            .filter((box) => box.width > 0)
            .filter((box) => box.width < 14 || box.width > 200 || Math.abs(box.height / box.width - 46 / 48) > 0.06)
            .map((box) => `${Math.round(box.width)}x${Math.round(box.height)}`),
        );
        expect.soft(shirts, `${path}: shirts with an odd size`).toEqual([]);
      });
    }
  });
}
