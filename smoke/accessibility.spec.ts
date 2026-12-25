// Every kind of page, and the states that a visitor opens on it, checked with
// axe-core: light on a phone and dark on a desktop here, so both themes and
// both layouts are covered. A11Y_ALL=1 runs all four combinations.

import type { Page } from "@playwright/test";
import { creatorPath, gameweekPath, managerPath, matchPath, PATHS, playerPath, recapPath } from "../src/lib/site";
import { addBlockReason, addPlayer, EMPTY_STATE, encodePlannerState, startTransfers } from "../src/lib/stats/tools";
import { axe } from "./axe";
import { club, creatorId, gameweek, loadTools, managerId, matchId, player, recap, season } from "./site";
import { expect, test } from "./test";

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

const tools = loadTools();
let full = EMPTY_STATE;
for (const p of [...tools.players].sort((a, b) => a.price - b.price)) {
  if (addBlockReason(full, p.id, tools.byId) === null) full = addPlayer(full, p.id, tools.byId);
}
const squadLink = encodePlannerState(full, tools.season);
const transfersLink = encodePlannerState({ ...startTransfers(full, tools.byId), bank: 100, freeTransfers: 2 }, tools.season);
const saveSquad = (page: Page) =>
  page.addInitScript((text) => localStorage.setItem("fplstats-planner", text), JSON.stringify({ season: tools.season, search: squadLink }));
const starter = tools.byId.get(full.starters[1])!;

const main = (page: Page) => page.getByRole("main");
const tab = (name: string) => async (page: Page) => {
  await page.goto(PATHS.rivals);
  await page.getByRole("tab", { name }).click();
};

/** What a visitor opens or gets on a page, by name. */
const STATES: Record<string, (page: Page) => Promise<unknown>> = {
  "a menu open": async (page) => {
    await page.goto(PATHS.home);
    const phone = page.getByRole("button", { name: /menu|more/i }).first();
    if (await phone.isVisible()) await phone.click();
    else await page.getByRole("navigation", { name: "Main" }).getByText(/^Players/).click();
  },
  "search with results": async (page) => {
    await page.goto(PATHS.points);
    await page.getByRole("button", { name: "Search", exact: true }).click();
    await page.getByRole("combobox").fill("a");
    await expect(page.getByRole("option").first()).toBeVisible();
  },
  "search with nothing found": async (page) => {
    await page.goto(PATHS.points);
    await page.getByRole("button", { name: "Search", exact: true }).click();
    await page.getByRole("combobox").fill("zzzzz");
  },
  "planner, a player selected": async (page) => {
    await page.goto(`${PATHS.planner}?${squadLink}`);
    await page.getByRole("button", { name: new RegExp(`^${starter.name},`) }).click();
    await expect(page.getByRole("group", { name: `Actions for ${starter.name}` })).toBeVisible();
  },
  "planner, choosing a replacement": async (page) => {
    await page.goto(`${PATHS.planner}?${transfersLink}`);
    await page.getByRole("button", { name: new RegExp(`^${starter.name},`) }).click();
    await page.getByRole("group", { name: `Actions for ${starter.name}` }).getByRole("button", { name: /^Sell/ }).click();
  },
  "planner, a best plan": async (page) => {
    await page.goto(`${PATHS.planner}?${transfersLink}`);
    const panel = page.getByRole("region", { name: "Best plan" });
    await panel.getByLabel("Look ahead").selectOption("1");
    await panel.getByRole("button", { name: "Find the best plan" }).click();
    await expect(panel.getByRole("group", { name: "Plans" })).toBeVisible({ timeout: 20_000 });
  },
  "planner, an import that failed": async (page) => {
    await page.goto(PATHS.planner);
    const box = page.getByRole("region", { name: "Import your team" });
    await box.getByLabel("FPL team id or team link").fill("my team");
    await box.getByRole("button", { name: "Load my team" }).click();
    await expect(box.getByRole("alert")).toBeVisible();
  },
  "hub, Season tab": tab("Season"),
  "hub, Recap tab": tab("Recap"),
  "hub, Chips tab": tab("Chips"),
  "hub, Players tab": tab("Players"),
  "captain, three players": async (page) => {
    await saveSquad(page);
    await page.goto(PATHS.captain);
    await page.getByRole("button", { name: /^Compare / }).nth(2).click();
    await expect(page.getByRole("table", { name: /side by side/ }).getByRole("columnheader")).toHaveCount(3);
  },
  "chips with a squad": async (page) => {
    await saveSquad(page);
    await page.goto(PATHS.chips);
    await expect(main(page).getByRole("heading").nth(2)).toBeVisible();
  },
  "comparison of two players": async (page) => {
    await page.goto(`${PATHS.compare}?p=${full.squad[3]},${full.squad[4]}`);
    await page.waitForLoadState("networkidle");
  },
  "home with a squad": async (page) => {
    await saveSquad(page);
    await page.goto(PATHS.home);
  },
  "live with a squad": async (page) => {
    await saveSquad(page);
    await page.goto(PATHS.live);
  },
  "watchlist with a player": async (page) => {
    await page.goto(playerPath(player));
    await page.getByRole("button", { name: /watch/i }).first().click();
    await page.goto(PATHS.watchlist);
    await expect(main(page).getByText(player.web_name).first()).toBeVisible();
  },
  "players table, nobody found": async (page) => {
    await page.goto(PATHS.players);
    await main(page).getByRole("searchbox").or(main(page).getByLabel(/search/i)).first().fill("zzzzz");
  },
  "an unknown address": (page) => page.goto("/no-such-page/"),
};

const LOOKS: { theme: "light" | "dark"; width: number }[] = [
  { theme: "light", width: 390 },
  { theme: "dark", width: 1280 },
  ...(process.env.A11Y_ALL ? [{ theme: "dark" as const, width: 390 }, { theme: "light" as const, width: 1280 }] : []),
];

/** Tests of a few pages each, so they share out between the workers. */
const groups = Array.from({ length: Math.ceil(PAGES.length / 7) }, (_, i) => PAGES.slice(i * 7, i * 7 + 7));

for (const { theme, width } of LOOKS) {
  test.describe(`axe finds nothing wrong at ${width} px, ${theme}`, () => {
    test.use({ viewport: { width, height: 900 }, colorScheme: theme, contextOptions: { reducedMotion: "reduce" } });

    for (const [i, paths] of groups.entries()) {
      test(`pages, part ${i + 1}`, async ({ page }) => {
        for (const path of paths) {
          await test.step(path, async () => {
            await page.goto(path);
            await page.waitForLoadState("networkidle");
            expect.soft(await axe(page), path).toEqual([]);
          });
        }
      });
    }

    for (const [name, open] of Object.entries(STATES)) {
      test(name, async ({ page, problems }) => {
        if (name === "an unknown address") problems.allowMissing("/no-such-page/");
        await open(page);
        expect(await axe(page)).toEqual([]);
      });
    }
  });
}
