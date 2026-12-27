import type { Page } from "@playwright/test";
import { PATHS } from "../src/lib/site";
import { addBlockReason, addPlayer, EMPTY_STATE, encodePlannerState, SQUAD_SIZE, type ToolPlayer } from "../src/lib/stats/tools";
import { club, loadTools, season } from "./site";
import { expect, test } from "./test";

// The site built from one of the made-up situations in test/scenarios.ts,
// named in SMOKE_SCENARIO (see README.md). Without it these are skipped: the
// ordinary build has no double, no live match and a next gameweek.

const scenario = process.env.SMOKE_SCENARIO;

/** The planner's address with a full squad in it: players of the clubs in `first` before anyone else. */
function plannerWith(first: readonly string[] = []): string {
  const tools = loadTools();
  const wanted = (p: ToolPlayer) => Number(first.includes(p.team));
  let state = EMPTY_STATE;
  for (const p of tools.players.filter((p) => !p.availability).sort((a, b) => wanted(b) - wanted(a) || a.price - b.price)) {
    if (addBlockReason(state, p.id, tools.byId) === null) state = addPlayer(state, p.id, tools.byId);
  }
  expect(state.squad).toHaveLength(SQUAD_SIZE);
  return `${PATHS.planner}?${encodePlannerState(state, tools.season)}`;
}

/** The band's title, and the figure under a label of the strip. */
const title = (page: Page) => page.getByRole("heading", { level: 1 });
const figure = (page: Page, label: string) => page.locator(".strip > div").filter({ has: page.getByText(label, { exact: true }) });

test.describe("a busy week", () => {
  test.skip(scenario !== "busy-week", "needs the busy-week build");

  test("the home page is about the gameweek being played, before any script and without the live service", async ({ page, request }) => {
    const text = (await (await request.get(PATHS.home)).text()).replace(/<[^>]*>/g, "");
    expect(text.includes("Gameweek 3 is live")).toBe(true);
    expect(text.includes("1 match is on now and 10 are over.")).toBe(true);
    await page.goto(PATHS.home);
    // Nobody answers: nothing is said to be on, and the build's figures stay.
    await expect(title(page)).toContainText("Gameweek 3 so far");
    await expect(page.getByRole("list", { name: "Top scorers of Gameweek 3 so far" }).getByRole("listitem")).toHaveCount(3);
    await expect(figure(page, "Over")).toContainText("10");
    await expect(page.getByText("Average", { exact: true })).toHaveCount(0);
    // The scores come first after the figures, and the recap below says which gameweek it is of.
    const [first, second] = await page.getByRole("main").getByRole("heading", { level: 2 }).filter({ visible: true }).allTextContents();
    expect(first).toContain("Gameweek 3 so far");
    expect(second).toContain("Gameweek 3 scores");
    await expect(page.getByRole("heading", { name: "The story of Gameweek 4" })).toBeVisible();
  });

  test("the home page leads a saved squad with its points so far, and nothing moves when they come", async ({ page }) => {
    const search = plannerWith(["ARS", "SUN"]).split("?")[1];
    await page.addInitScript((text) => localStorage.setItem("fplstats-planner", text), JSON.stringify({ season, search }));
    let answer = () => {};
    const held = new Promise<void>((resolve) => (answer = resolve));
    await page.route(/\/(live\/names|tools\/data)\.json/, async (route) => (await held, route.continue()));
    await page.goto(PATHS.home);
    const card = page.getByRole("region", { name: "Your squad in Gameweek 3" });
    await expect(card).toContainText("Loading your squad…");
    const next = page.getByRole("region", { name: "Your squad for Gameweek 4" });
    const story = page.getByRole("heading", { name: /^The story of/ });
    const tops = async () => [(await next.boundingBox())!.y, (await story.boundingBox())!.y];
    await page.evaluate(() => document.fonts.ready);
    const before = await tops();
    answer();
    await expect(card.getByText("Points so far")).toBeVisible();
    await expect(next.getByText("Expected points")).toBeVisible();
    expect(await tops()).toEqual(before);
    // The live page counts the same squad the same way.
    const points = await card.getByRole("definition").allTextContents();
    await page.goto(PATHS.live);
    const live = page.getByRole("region", { name: "Your squad in Gameweek 3" });
    await expect(live.getByText("Points so far")).toBeVisible();
    expect(await live.getByRole("definition").allTextContents()).toEqual(points);
  });

  test("the live page follows a club through its second match, with provisional bonus", async ({ page }) => {
    await page.goto(PATHS.live);
    const row = page.getByRole("table").getByRole("row").filter({ hasText: /Raya.*×2/ });
    await expect(row.getByRole("cell", { name: "17", exact: true })).toBeVisible();
    // Filtered to one match, a player's figures are from that match alone.
    await page.getByRole("combobox", { name: "Filter by match" }).selectOption({ label: "SUN 0–2 ARS" });
    await expect(row.getByRole("cell", { name: "63", exact: true })).toBeAttached();
    await expect(page.getByRole("main")).toContainText("The figures are from this match only");
    await page.getByRole("main").getByRole("link", { name: /Sunderland v Arsenal/ }).click();
    await expect(page.getByRole("main")).toContainText("Live, 63'");
    await expect(page.getByRole("main")).toContainText("Bonus is provisional");
  });

  test("doubles, blanks and the postponed match are where a planner looks for them", async ({ page }) => {
    await page.goto(PATHS.schedule);
    const main = page.getByRole("main");
    await expect(main.getByRole("heading", { name: /^Next double/ })).toContainText("Gameweek 4");
    await expect(main.getByText("Leeds v Newcastle")).toBeVisible();

    // Arsenal are playing now and have no match in the next gameweek: only the second is a blank.
    await page.goto(club.path);
    const next = page.getByRole("region", { name: "Next 3 gameweeks" });
    await expect(next.getByRole("listitem")).toHaveText([/^GW4.*no match/i, /^GW5.*BHA/, /^GW6.*LEE/]);
  });

  test("the planner warns about players with no match", async ({ page }) => {
    await page.goto(plannerWith(["LEE", "SUN"]));
    const ideas = page.getByRole("region", { name: "Transfer ideas" });
    await expect(ideas).toContainText("No match in GW4");
  });
});

// Not one of the builds CI makes: run it by hand (see README.md) after a change to the band.
test.describe("a deadline between two builds", () => {
  test.skip(scenario !== "before-deadline", "needs the before-deadline build");

  for (const width of [320, 390, 1280]) {
    test(`the home page moves on by the clock, without the feed, and nothing moves (${width} px)`, async ({ page }) => {
      let asked = 0;
      await page.route("**/api/live", (route) => (asked++, route.fulfill({ json: { error: "fpl_unavailable" } })));
      await page.setViewportSize({ width, height: 900 });
      await page.clock.install({ time: new Date("2026-09-12T12:00:00Z") });
      await page.goto(PATHS.home);
      await expect(title(page)).toContainText("Gameweek 3 is settled");
      const band = page.locator(".band");
      await expect(band).toContainText("30 minutes to go");
      await page.evaluate(() => document.fonts.ready);
      const scores = page.getByRole("region", { name: "Gameweek 4 scores" });
      const top = async () => (await scores.boundingBox())!.y + (await page.evaluate(() => scrollY));
      const before = await top();
      await page.clock.fastForward(31 * 60_000);
      await expect(title(page)).toContainText("Gameweek 4 is locked");
      await expect(band).toContainText("First match: AVL v NFO and 4 more, Sat 15:00 UK time.");
      await expect(band.getByRole("time").first()).toContainText("Gameweek 5, ");
      expect(await top()).toBe(before);
      // Nothing is asked until the first match is near.
      expect(asked).toBe(0);
    });
  }
});

test.describe("the last gameweek", () => {
  test.skip(scenario !== "last-gameweek", "needs the last-gameweek build");

  test("the home page doesn't call the season over, or offer played fixtures as runs", async ({ page }) => {
    await page.goto(PATHS.home);
    const main = page.getByRole("main");
    await expect(title(page)).toContainText("Gameweek 6");
    await expect(figure(page, "Over")).toContainText("8");
    await expect(main).toContainText("The season's last deadline has passed.");
    await expect(main).not.toContainText("season is over");
    await expect(page.getByRole("region", { name: "Easiest fixtures" })).toContainText("No fixtures left to plan for");
  });

  test("a club with nothing left to play says so", async ({ page }) => {
    await page.goto(club.path);
    await expect(page.getByRole("region", { name: "Next fixtures", exact: true })).toContainText("No fixtures left this season.");
  });

  test("the fixture matrix ranks no runs", async ({ page }) => {
    await page.goto(PATHS.fixtures);
    await expect(page.getByRole("main")).toContainText("there are no runs of fixtures left to plan for");
    await expect(page.getByRole("heading", { name: "Easiest runs" })).toHaveCount(0);
  });

  test("the planner still checks a squad, without fixtures or transfer ideas", async ({ page }) => {
    await page.goto(plannerWith());
    await expect(page.getByRole("region", { name: "Your squad", exact: true })).toBeVisible();
    await expect(page.getByRole("main")).toContainText("there are no transfers left to plan");
    await expect(page.getByRole("main")).not.toContainText("season is over");
    await expect(page.getByText("Your squad is full")).toBeVisible();
    for (const name of ["Transfer ideas", "Best plan"]) {
      await expect(page.getByRole("heading", { name, exact: true })).toHaveCount(0);
    }
    await expect(page.getByRole("main")).not.toContainText("undefined");
  });
});
