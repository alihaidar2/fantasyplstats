// Every kind of page, and the states that a visitor opens on it, checked with
// axe-core: light on a phone and dark on a desktop here, so both themes and
// both layouts are covered. A11Y_ALL=1 runs all four combinations.

import type { Page } from "@playwright/test";
import { creatorPath, gameweekPath, managerPath, matchPath, PATHS, playerPath, recapPath } from "../src/lib/site";
import { addBlockReason, addPlayer, EMPTY_STATE, encodePlannerState, startTransfers } from "../src/lib/stats/tools";
import { packLiveFeed } from "../src/lib/stats/live-feed";
import { sampleGameweek } from "../test/live-sample";
import { axe } from "./axe";
import { club, creatorId, gameweek, loadTools, managerId, matchId, player, recap, season } from "./site";
import { expect, test } from "./test";

// Chromium only: what is checked is the page's HTML and styles, which every browser gets the same.
test.skip(({ browserName }) => browserName !== "chromium", "checked once, in Chromium");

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

test.describe("the keyboard's place is kept", () => {
  const focused = (page: Page) => page.evaluate(() => (document.activeElement === document.body ? "nothing" : document.activeElement?.textContent?.trim()));

  test("on the players table's pager at the last page", async ({ page }) => {
    await page.goto(PATHS.players);
    const pages = page.getByRole("navigation", { name: "Pages" });
    await pages.getByRole("button", { name: /^Page \d+$/ }).last().click();
    await pages.getByRole("button", { name: "Previous" }).click();
    const next = pages.getByRole("button", { name: "Next" });
    await next.press("Enter");
    await expect(next).toBeDisabled();
    await expect(next).toBeFocused();
    // And pressing it again goes nowhere.
    const text = await pages.getByText(/^Page \d+ of/).textContent();
    await next.press("Enter");
    await expect(pages.getByText(/^Page \d+ of/)).toHaveText(text!);
  });

  test("when a season is asked for again, and when changing the team is called off", async ({ page }) => {
    await page.route("**/api/season/1", (route) => route.fulfill({ json: { error: "fpl_unavailable" } }));
    await page.goto(PATHS.season);
    await page.getByLabel("FPL team id").fill("x");
    await page.getByLabel("FPL team id").press("Enter");
    await expect(page.getByLabel("FPL team id")).toHaveAccessibleDescription(/That isn't a team id/);
    await page.getByLabel("FPL team id").fill("1");
    await page.getByRole("button", { name: "Review my season" }).press("Enter");
    const again = page.getByRole("button", { name: "Try again" });
    await expect(page.getByRole("button", { name: "Review my season" })).toBeFocused();
    await again.press("Enter");
    await expect(again).toBeVisible();
    expect(await focused(page)).toContain("FPL didn't answer in time");

    await page.goto(`${PATHS.planner}?${squadLink}`);
    const box = page.getByRole("region", { name: "Import your team" });
    await box.getByRole("button", { name: "Enter your team id" }).press("Enter");
    await box.getByRole("button", { name: "Cancel" }).press("Enter");
    await expect(box.getByRole("button", { name: "Enter your team id" })).toBeFocused();
  });

  test("in the mini-league hub, when FPL doesn't answer and when changing the team is called off", async ({ page }) => {
    const league = { id: 5, name: "Sample league", size: 2, rank: 1 };
    const team = (entry: number) => ({ entry, team: `Team ${entry}`, rank: entry, total: 100 - entry, chip: null, cost: 0, picks: full.squad.map((id, i) => [id, i === 0 ? 2 : i < 11 ? 1 : 0]) });
    /** Fails once, then answers. */
    const second = (json: object) => {
      let asked = 0;
      return () => (asked++ === 0 ? { error: "fpl_unavailable" } : json);
    };
    const entry = second({ id: 1, team: "Team 1", manager: "Sam Sample", leagues: [league], publicLeagues: 0 });
    const rivals = second({ gameweek, league, you: team(1), rivals: [team(2)], missing: 0 });
    await page.route("**/api/entry/1", (route) => route.fulfill({ json: entry() }));
    await page.route("**/api/rivals?*", (route) => route.fulfill({ json: rivals() }));
    await page.route("**/api/league-history?*", (route) => route.fulfill({ json: { error: "fpl_unavailable" } }));
    await page.goto(PATHS.rivals);
    const id = page.getByLabel("FPL team id");
    const find = page.getByRole("button", { name: "Find my leagues" });
    const again = page.getByRole("button", { name: "Try again" });

    await id.fill("x");
    await id.press("Enter");
    await expect(id).toHaveAccessibleDescription(/That isn't a team id/);
    await id.fill("1");
    await find.press("Enter");
    await expect(again).toBeVisible();
    await expect(find).toBeFocused();
    await again.press("Enter");
    await expect(page.getByRole("heading", { name: "Pick a league" })).toBeVisible();
    expect(await focused(page)).toContain("Pick a league");

    await page.getByRole("button", { name: /Sample league/ }).press("Enter");
    await again.press("Enter");
    await expect(page.getByRole("tablist", { name: "Parts of the hub" })).toBeVisible();
    expect(await focused(page)).toContain("Sample league: Gameweek");

    await page.getByRole("tab", { name: "Season" }).press("Enter");
    await again.press("Enter");
    await expect(again).toBeVisible();
    await expect(page.getByRole("tabpanel", { name: "Season" })).toBeFocused();

    await page.getByRole("button", { name: "Change team" }).press("Enter");
    await page.getByRole("button", { name: "Cancel" }).press("Enter");
    await expect(page.getByRole("button", { name: "Change team" })).toBeFocused();
  });

  test("when a player is put back on the watchlist", async ({ page }) => {
    await page.goto(playerPath(player));
    await page.getByRole("button", { name: /watch/i }).first().click();
    await page.goto(PATHS.watchlist);
    await main(page).getByRole("button", { name: /watch/i }).first().press("Enter");
    const undo = page.getByRole("button", { name: "Undo" });
    await expect(undo).toBeFocused();
    await expect(undo).toHaveAccessibleDescription(/is off your watchlist\.$/);
    await undo.press("Enter");
    await expect(main(page)).toBeFocused();
  });
});

test("the live table says which bonus is provisional, in words too", async ({ page }) => {
  const recorded = sampleGameweek(gameweek + 1, ["live", ...Array(9).fill("upcoming")]);
  await page.route("**/api/live", (route) => route.fulfill({ json: { ...packLiveFeed({ ...recorded, fetchedAt: Date.now() - 20_000 }), season, sentAt: Date.now() } }));
  await page.goto(PATHS.live);
  const table = page.getByRole("table", { name: "Players this gameweek" });
  await expect(table.getByRole("cell", { name: /^3 ?\*?, 3 of it provisional$/ }).first()).toBeVisible();
  await expect(page.getByText(/^\* Bonus isn't final/)).toBeVisible();
  await expect(page.getByRole("table", { name: /^Provisional bonus, .+ v .+/ }).getByRole("rowheader").first()).toBeVisible();
});

test("a figure shown with an arrow in place of its sign says the sign", async ({ page }) => {
  await page.goto(PATHS.creatorTeams);
  const gaps = await main(page).evaluate((element) => {
    // What a screen reader reads: the text without what is hidden from it.
    const read = (from: Element) => {
      const copy = from.cloneNode(true) as Element;
      for (const hidden of copy.querySelectorAll("[aria-hidden=true]")) hidden.remove();
      return copy.textContent!.trim();
    };
    return [...element.querySelectorAll(".cr-up, .cr-dn")].filter((e) => /^[▲▼]\s/.test(e.textContent!) && /\d/.test(e.textContent!)).map(read);
  });
  expect(gaps.length).toBeGreaterThan(0);
  expect(gaps.filter((gap) => !/^(plus |minus |[+−-])/.test(gap))).toEqual([]);
});

test("the planner says what a pick did once", async ({ page }) => {
  await page.goto(PATHS.planner);
  const first = page.getByRole("button", { name: /^Add (?!a |players)/ }).first();
  const name = (await first.getAttribute("aria-label"))!.replace("Add ", "");
  await first.press("Enter");
  await expect(page.getByRole("status").filter({ hasText: `${name} is in your squad, £` })).toContainText("left to spend.");
  // The count over the list says it too, but not aloud.
  expect(await page.getByText(/^1 of 15 picked/).evaluate((e) => e.closest("[aria-live], [role=status]"))).toBeNull();
});

test.describe("at 320 px, which is also a page zoomed in to 400%", () => {
  test.use({ viewport: { width: 320, height: 800 } });

  test("nothing sticks out, and every table has a name and headings", async ({ page }) => {
    test.setTimeout(90_000);
    for (const path of PAGES) {
      await page.goto(path);
      const { wrong, out } = await page.evaluate(() => {
        const wrong = [...document.querySelectorAll("table")].flatMap((table) => {
          const by = table.getAttribute("aria-labelledby");
          const name = table.getAttribute("aria-label") ?? (by ? document.getElementById(by)?.textContent : table.caption?.textContent);
          const missing = [!name && "a name", !table.querySelector("thead th[scope]") && "column headings", !table.querySelector("tbody th:is([scope=row], [scope=rowgroup])") && "row headings"].filter(Boolean);
          return missing.length ? [`${name ?? table.className} has no ${missing.join(", no ")}`] : [];
        });
        // The page clips what is wider than the window, so it would be lost, unless it is in something that scrolls or cuts it short on purpose.
        const held = (element: Element) => {
          for (let up = element.parentElement; up && up.tagName !== "MAIN"; up = up.parentElement) {
            const { overflowX } = getComputedStyle(up);
            if (overflowX !== "visible" && up.getBoundingClientRect().right <= innerWidth + 1) return true;
          }
          return false;
        };
        const out = [...document.querySelectorAll("main *")]
          .filter((e) => e.getBoundingClientRect().width > 2 && e.getBoundingClientRect().right > innerWidth + 1 && !held(e))
          .map((e) => `${e.tagName} ${e.textContent?.trim().slice(0, 30)}`);
        return { wrong, out: out.slice(0, 5) };
      });
      expect.soft(out, `${path}: past the edge`).toEqual([]);
      expect.soft(wrong, `${path}: tables`).toEqual([]);
    }
  });
});
