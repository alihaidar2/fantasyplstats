import { PATHS } from "../src/lib/site";
import { addBlockReason, addPlayer, EMPTY_STATE, encodePlannerState, SQUAD_SIZE, type ToolPlayer } from "../src/lib/stats/tools";
import { club, loadTools } from "./site";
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

test.describe("a busy week", () => {
  test.skip(scenario !== "busy-week", "needs the busy-week build");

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

test.describe("the last gameweek", () => {
  test.skip(scenario !== "last-gameweek", "needs the last-gameweek build");

  test("the home page doesn't call the season over, or offer played fixtures as runs", async ({ page }) => {
    await page.goto(PATHS.home);
    const main = page.getByRole("main");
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
