import type { Locator, Page } from "@playwright/test";
import { matchesPlayerSearch } from "../src/lib/fpl/transforms";
import { FEED_PATH, gameweekPath, matchPath, PATHS, playerPath } from "../src/lib/site";
import {
  addBlockReason,
  addPlayer,
  decodePlannerState,
  EMPTY_STATE,
  encodePlannerState,
  expectedTotal,
  MAX_PER_CLUB,
  SQUAD_SIZE,
  startTransfers,
  swapBlockReason,
  transferOut,
  type PlannerState,
  type ToolPlayer,
} from "../src/lib/stats/tools";
import { DEFAULT_PLAN_OPTIONS, planInput } from "../src/lib/stats/best-plan";
import { quickValues } from "../src/lib/stats/chip-planner";
import { CHIP_SEARCH_SHOWN } from "../src/lib/stats/chip-benchmarks";
import { solvePlans } from "../src/lib/stats/transfer-solver";
import { applyViews, canHaveView } from "../src/lib/stats/your-view";
import { club, gameweek, loadTools, matchId, player, season } from "./site";
import { allowClipboard, expect, test } from "./test";

/** The player data the planner and the comparison load. */
const tools = loadTools();

const mainMenu = (page: Page) => page.getByRole("navigation", { name: "Main" });

/** Marks the page's window, so a later check can tell whether it was ever reloaded. */
const markWindow = (page: Page) => page.evaluate(() => void ((window as { smoke?: boolean }).smoke = true));
const sameWindow = (page: Page) => page.evaluate(() => (window as { smoke?: boolean }).smoke === true);

// ─── Navigation and theme ───────────────────────────────────────────────────

/** Opens one of the top bar's menus ("Players"), or a phone's one menu, and returns the link in it. */
const menuLink = async (page: Page, section: string, link: string) => {
  const found = mainMenu(page).getByRole("link", { name: link });
  if (await found.isVisible()) return found;
  if (test.info().project.use.isMobile) await page.getByRole("button", { name: "Menu", exact: true }).click();
  else await mainMenu(page).getByText(new RegExp(`^${section}`)).click();
  return found;
};

test("the top bar's menus open a page without a full reload", { tag: "@wide" }, async ({ page }) => {
  await page.goto(PATHS.home);
  await markWindow(page);
  for (const [section, link, path] of [
    ["Players", "All players", PATHS.players],
    ["Tools", "Squad planner", PATHS.planner],
    ["Experts", "Elite managers' teams", PATHS.creatorTeams],
  ]) {
    await (await menuLink(page, section, link)).click();
    await expect(page).toHaveURL(path);
    // Following a link closes its menu.
    await expect(mainMenu(page).getByRole("link", { name: link })).toBeHidden();
    await expect(await menuLink(page, section, link)).toHaveAttribute("aria-current", "page");
    await expect(page.getByRole("heading", { level: 1 })).toHaveCount(1);
  }
  expect(await sameWindow(page), "the page was reloaded").toBe(true);
});

test("a menu in the top bar closes on Escape and gives focus back", { tag: "@wide" }, async ({ page }) => {
  await page.goto(PATHS.home);
  const players = mainMenu(page).getByText(/^Players/);
  const link = mainMenu(page).getByRole("link", { name: "All players" });
  await players.click();
  await expect(link).toBeVisible();
  await link.focus();
  await page.keyboard.press("Escape");
  await expect(link).toBeHidden();
  await expect(players).toBeFocused();

  // Opening another menu closes the first, and so does a click outside.
  await players.click();
  await mainMenu(page).getByText(/^Tools/).click();
  await expect(link).toBeHidden();
  await expect(mainMenu(page).getByRole("link", { name: "Squad planner" })).toBeVisible();
  // The empty grass at the right: the open menu is over the page's title.
  await page.getByRole("main").click({ position: { x: 1000, y: 30 } });
  await expect(mainMenu(page).getByRole("link", { name: "Squad planner" })).toBeHidden();
});

test("a link to a player page works without a full reload", async ({ page }) => {
  await page.goto(PATHS.players);
  await markWindow(page);
  await page.getByLabel("Search players by name").fill(player.web_name);
  await page.getByRole("table").getByRole("link", { name: player.web_name }).first().click();
  await expect(page).toHaveURL(playerPath(player));
  await expect(page.getByRole("heading", { level: 1 })).toContainText(player.web_name);
  expect(await sameWindow(page), "the page was reloaded").toBe(true);
});

test.describe("on a phone", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

  test("the menu opens, closes and navigates", async ({ page }) => {
    await page.goto(PATHS.home);
    const button = page.getByRole("button", { name: "Menu" });
    await expect(mainMenu(page)).toBeHidden();

    await button.click();
    await expect(mainMenu(page)).toBeVisible();
    await expect(button).toHaveAttribute("aria-expanded", "true");

    await page.keyboard.press("Escape");
    await expect(mainMenu(page)).toBeHidden();
    await expect(button).toHaveAttribute("aria-expanded", "false");
    await expect(button).toBeFocused();

    await button.click();
    await mainMenu(page).getByRole("link", { name: "Fixture swings" }).click();
    await expect(page).toHaveURL(PATHS.swings);
    await expect(mainMenu(page)).toBeHidden();
  });
});

// ─── Rotation planner ───────────────────────────────────────────────────────

test("the rotation planner keeps its choices in the address, and works from the keyboard", async ({ page }) => {
  await page.goto(PATHS.rotation);
  const pairs = page.getByRole("region", { name: /^Best / });
  const grid = pairs.getByRole("group", { name: /^Fixtures by club/ });
  await expect(grid).toBeVisible();
  // Another pair opens, and the first one closes.
  const rows = pairs.getByRole("heading", { level: 3 }).getByRole("button");
  await rows.nth(1).focus();
  await page.keyboard.press("Enter");
  await expect(rows.nth(1)).toHaveAttribute("aria-expanded", "true");
  await expect(rows.nth(0)).toHaveAttribute("aria-expanded", "false");
  await expect(page).toHaveURL(/pair=[A-Z]{3}-[A-Z]{3}&s=\d{4}-\d{2}$/);

  await page.getByRole("button", { name: "Defenders" }).click();
  await page.getByRole("combobox", { name: "Price" }).selectOption({ label: "Any price" });
  await page.getByRole("combobox", { name: "I already have" }).selectOption({ label: `Any ${club.name} defender` });
  await expect(pairs.getByRole("heading", { level: 2 })).toContainText(`Best with ${club.name}`);
  await page.getByRole("slider", { name: "Last gameweek" }).focus();
  await page.keyboard.press("ArrowLeft");
  await expect(page).toHaveURL(/gw=4-5&pos=def&max=any&own=[A-Z]{3}&s=/);

  // The address alone brings it all back.
  const first = await rows.first().textContent();
  await page.reload();
  await expect(pairs.getByRole("heading", { level: 2 })).toContainText(`Best with ${club.name}, GW4–5`);
  await expect(rows.first()).toHaveText(first!);
  await expect(rows.first()).toContainText(club.name);
});

// ─── Site-wide search ───────────────────────────────────────────────────────

const searchBox = (page: Page) => page.getByRole("dialog", { name: "Search the site" }).getByRole("combobox");

test("the search opens a player's page from the keyboard and remembers them", async ({ page }) => {
  const asked: string[] = [];
  page.on("request", (request) => asked.push(new URL(request.url()).pathname));
  await page.goto(PATHS.points);
  await page.waitForLoadState("networkidle");
  expect(asked, "the names are fetched only when the search is opened").not.toContain("/search.json");
  await markWindow(page);

  // The link becomes a button in the same step that starts listening for "/".
  await expect(page.getByRole("button", { name: "Search", exact: true })).toBeVisible();
  await page.keyboard.press("/");
  await expect(searchBox(page)).toBeFocused();
  await expect(page.getByRole("group", { name: "Most owned players" }).getByRole("option")).toHaveCount(4);
  await searchBox(page).fill(player.web_name);
  const best = page.getByRole("option").first();
  await expect(best).toContainText(player.web_name);
  await expect(best).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(playerPath(player));
  await expect(searchBox(page)).toBeHidden();
  expect(await sameWindow(page), "the page was reloaded").toBe(true);

  await page.keyboard.press("Control+k");
  await expect(page.getByRole("group", { name: "Recent" }).getByRole("option")).toContainText([player.web_name]);
  await page.getByRole("button", { name: "Clear recent" }).click();
  await expect(page.getByRole("group", { name: "Recent" })).toBeHidden();
});

test("the search closes on Escape, gives focus back and leaves typing alone", async ({ page }) => {
  await page.goto(PATHS.players);
  const button = page.getByRole("button", { name: "Search", exact: true });
  await button.click();
  await expect(searchBox(page)).toBeFocused();
  await page.keyboard.press("ArrowUp");
  await expect(page.getByRole("option").last()).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("Escape");
  await expect(searchBox(page)).toBeHidden();
  await expect(button).toBeFocused();

  const field = page.getByLabel("Search players by name");
  await field.focus();
  await page.keyboard.press("/");
  await expect(field).toHaveValue("/");
  await expect(searchBox(page)).toBeHidden();
});

test("the marked result stays marked when the names load above it", async ({ page }) => {
  let release = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  await page.route("**/search.json", async (route) => {
    await held;
    await route.continue();
  });
  await page.goto(PATHS.points);
  // The button's role comes from the script that also listens for "/".
  await page.getByRole("button", { name: "Search", exact: true }).click();
  await expect(searchBox(page)).toBeFocused();
  await page.keyboard.press("ArrowDown");
  const marked = page.getByRole("option", { selected: true });
  const text = await marked.innerText();
  release();
  await expect(page.getByRole("group", { name: "Most owned players" }).getByRole("option")).toHaveCount(4);
  await expect(marked).toHaveCount(1);
  expect(await marked.innerText()).toBe(text);
});

test("the search says when nothing is found", async ({ page }) => {
  await page.goto(PATHS.points);
  await page.getByRole("button", { name: "Search", exact: true }).click();
  await searchBox(page).fill("zzzzqqqq");
  const dialog = page.getByRole("dialog", { name: "Search the site" });
  await expect(dialog.getByText("No results for “zzzzqqqq”").first()).toBeVisible();
  await dialog.getByRole("link", { name: "Browse all players" }).click();
  await expect(page).toHaveURL(PATHS.players);
});

test.describe("the search on a phone", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

  test("opens from the menu, fills the screen and finds a club", async ({ page }) => {
    await page.goto(PATHS.home);
    await page.getByRole("button", { name: "Menu" }).click();
    await page.getByRole("button", { name: "Search players, clubs and pages" }).click();
    await expect(mainMenu(page)).toBeHidden();
    await expect(searchBox(page)).toBeFocused();
    await searchBox(page).fill(club.shortName);
    const option = page.getByRole("option").first();
    await expect(option).toContainText(club.name);
    expect((await option.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await option.click();
    await expect(page).toHaveURL(club.path);
  });
});

test.describe("without JavaScript", () => {
  test.use({ javaScriptEnabled: false });

  test("the search button is a link to the players table", async ({ page, problems }) => {
    await page.goto(PATHS.home);
    await page.getByRole("link", { name: "Search", exact: true }).click();
    await expect(page).toHaveURL(PATHS.players);
    // With scripts off, Chrome reports the ones it doesn't load as blocked ("csp"). Anything else is still a failure.
    await page.waitForLoadState("networkidle");
    expect(problems.take().filter((problem) => !/\.js \(csp\)$/.test(problem))).toEqual([]);
  });
});

test("the theme changes and is kept after a reload", async ({ page, isMobile }) => {
  await page.goto(PATHS.home);
  /** How light the page's background is, 0 to 255: light on the light theme, dark on the dark one. (The heading is white on the green band in both.) */
  const pageLightness = () =>
    page.evaluate(() => {
      const context = document.createElement("canvas").getContext("2d")!;
      context.fillStyle = getComputedStyle(document.body).backgroundColor;
      context.fillRect(0, 0, 1, 1);
      const [r, g, b] = context.getImageData(0, 0, 1, 1).data;
      return (r + g + b) / 3;
    });
  // On a phone the choice is at the end of the menu.
  const opener = page.getByRole("button", { name: isMobile ? "Menu" : "Colour theme", exact: true });
  const button = (name: string) => page.getByRole("group", { name: "Colour theme" }).getByRole("button", { name });

  await expect.poll(pageLightness).toBeGreaterThan(155);
  await opener.click();
  await button("Dark").click();
  await expect(button("Dark")).toHaveAttribute("aria-pressed", "true");
  await expect.poll(pageLightness).toBeLessThan(100);

  await page.keyboard.press("Escape");
  await expect(button("Dark")).toBeHidden();
  await expect(opener).toBeFocused();

  await page.reload();
  await expect.poll(pageLightness).toBeLessThan(100);
  await opener.click();
  await expect(button("Dark")).toHaveAttribute("aria-pressed", "true");

  await button("Light").click();
  await expect.poll(pageLightness).toBeGreaterThan(155);
});

test("the home page lists the highest expected points and links to how they have done", async ({ page }) => {
  await page.goto(PATHS.home);
  const card = page.getByRole("region", { name: "Highest expected points" });
  await expect(card.getByRole("listitem")).toHaveCount(4);
  await expect(card.getByRole("link", { name: "See the top 50" })).toHaveAttribute("href", PATHS.projections);
});

test("the mini-league hub shows a labelled example until a team is looked up", async ({ page }) => {
  await page.goto(PATHS.rivals);
  const example = page.getByRole("region", { name: "What you'll get" });
  await expect(example).toContainText("Real players, but a made-up league");
  await expect(example.getByRole("region", { name: "The table" })).toBeVisible();
  // A made-up gameweek in play: the live table with something projected, and who to cheer for.
  const live = example.getByRole("region", { name: "Live table" });
  await expect(live).toContainText("A gameweek half played, with made-up points.");
  await expect(live).toContainText("Projected");
  await expect(example.getByRole("region", { name: "Who to cheer for" }).getByRole("listitem").first()).toBeVisible();
  // Every part works on the example, with no API.
  for (const [tab, region] of [["Season", "The title race"], ["Season", "Where points were gained and lost"], ["Recap", /Gameweek \d+ recap/], ["Chips", /set of chips/i], ["Players", "They have, you don't"]] as const) {
    await example.getByRole("tab", { name: tab }).click();
    await expect(example.getByRole("region", { name: region })).toBeVisible();
  }
});

test("your season shows a labelled example, then a team's own season from the API", async ({ page, isMobile }) => {
  await page.goto(PATHS.season);
  const example = page.getByRole("region", { name: "What you'll get" });
  await expect(example).toContainText("A made-up team");
  await expect(example.getByRole("region", { name: "Where the points went" })).toBeVisible();
  await expect(example.getByRole("region", { name: "Your captains" })).toBeVisible();

  // A made-up team of the sample's players: the same fifteen in gameweeks 1 and 2, one swapped in gameweek 3.
  const ids = loadTools().players.slice(0, 16).map((p) => p.id);
  const picks = (squad: number[]) => squad.map((id, i) => [id, i === 1 ? 2 : i < 11 ? 1 : 0, i === 1 ? 1 : i === 2 ? 2 : 0]);
  const swapped = ids.slice(0, 15).map((id, i) => (i === 5 ? ids[15] : id));
  const answer = {
    id: 1,
    team: "Sample Team",
    season,
    gameweek: 3,
    weeks: [1, 2, 3].map((gw) => [gw, 50 + gw, gw === 2 ? 4 : 0, 50 * gw, 6, 0, 1000 * gw]),
    chips: [],
    teams: [[1, null, picks(ids.slice(0, 15))], [2, null, picks(swapped)], [3, null, picks(swapped)]],
    missing: 1,
  };
  let asked = 0;
  await page.route("**/api/season/1", (route) => route.fulfill({ json: asked++ === 0 ? { error: "fpl_unavailable" } : answer }));
  await page.getByLabel("FPL team id").fill("not a number");
  await page.getByRole("button", { name: "Review my season" }).click();
  const alert = page.getByRole("main").getByRole("alert");
  await expect(alert).toContainText("That isn't a team id");
  await page.getByLabel("FPL team id").fill("1");
  await page.getByLabel("FPL team id").press("Enter");
  // The first answer fails: the page says so and offers another go, and the example stays.
  await expect(alert).toContainText("FPL didn't answer in time");
  await page.getByRole("button", { name: "Try again" }).click();
  const review = page.getByRole("region", { name: "Sample Team", exact: true });
  await expect(review).toContainText("2 gameweeks are counted, up to Gameweek 2.");
  await expect(review).toContainText("Gameweek 3 isn't final yet");
  await expect(review).toContainText("FPL didn't give one gameweek's team in time");
  // A heading and two gameweeks, or a phone's list of the two.
  const captains = review.getByRole("region", { name: "Your captains" });
  await expect(isMobile ? captains.getByRole("listitem") : captains.getByRole("row")).toHaveCount(isMobile ? 2 : 3);
  await expect(review.getByRole("region", { name: "Your transfers" })).toContainText("hit");
  await expect(review.getByRole("region", { name: "Hits: 4 points spent" })).toBeVisible();
  await expect(page.getByText("A made-up team")).toHaveCount(0);
  // The id is remembered, and the next visit opens on the team.
  await page.reload();
  await expect(page.getByRole("region", { name: "Sample Team", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Change team" }).click();
  await expect(page.getByLabel("FPL team id")).toHaveValue("1");
});

/** The size a PNG says it is. */
const pngSize = (png: Buffer) => [png.toString("latin1", 1, 4), png.readUInt32BE(16), png.readUInt32BE(20)];

test("your season makes a picture to share, only when asked, and sends nothing anywhere", async ({ page, context, browserName }) => {
  await allowClipboard(context);
  // A device whose share sheet takes pictures.
  await page.addInitScript(() => {
    navigator.canShare = (data) => Boolean(data?.files?.length);
    navigator.share = async (data) => void ((window as { shared?: unknown }).shared = { keys: Object.keys(data ?? {}), name: data?.files?.[0].name, type: data?.files?.[0].type });
  });
  const sent: string[] = [];
  page.on("request", (request) => {
    if (request.method() !== "GET" || request.url().includes("/api/season")) sent.push(request.url());
  });
  await page.goto(PATHS.season);
  const share = page.getByRole("region", { name: "Share your season as a picture" });
  await expect(share.getByRole("img")).toHaveCount(0);
  await share.getByRole("button", { name: "Make the example picture" }).press("Enter");
  await expect(share.getByRole("group", { name: "Your picture" })).toBeFocused();
  const picture = share.getByRole("img", { name: /^An example with a made-up team\. My FPL season/ });
  await expect(picture).toBeVisible();
  await expect(picture).toHaveAttribute("alt", /Example United.*fantasyplstats\.com$/);

  // Without the team's name, by keyboard: another picture takes its place.
  const before = await picture.getAttribute("src");
  await share.getByRole("checkbox", { name: /^Team name/ }).press("Space");
  await expect(picture).not.toHaveAttribute("src", before!);
  await expect(picture).not.toHaveAttribute("alt", /Example United/);

  const [download] = await Promise.all([page.waitForEvent("download"), share.getByRole("link", { name: "Download PNG" }).click()]);
  expect(download.suggestedFilename()).toBe("example-fpl-season-gw2.png");
  const chunks: Buffer[] = [];
  for await (const chunk of await download.createReadStream()) chunks.push(chunk as Buffer);
  expect(pngSize(Buffer.concat(chunks))).toEqual(["PNG", 1080, 1350]);

  await share.getByRole("button", { name: "Share…" }).click();
  expect(await page.evaluate(() => (window as { shared?: unknown }).shared)).toEqual({ keys: ["files"], name: "example-fpl-season-gw2.png", type: "image/png" });
  await share.getByRole("button", { name: "Copy image" }).click();
  await expect(share.getByRole("status")).toHaveText("Copied. Paste it into your chat.");
  // The others ask the visitor before a script may read it; the browser took the picture, or the page wouldn't say so.
  if (browserName === "chromium") expect(await page.evaluate(async () => (await navigator.clipboard.read())[0].types)).toContain("image/png");

  // Refused: the page says what to do instead.
  await page.evaluate(() => {
    navigator.clipboard.write = () => Promise.reject(new DOMException("no", "NotAllowedError"));
    navigator.share = () => Promise.reject(new DOMException("no", "NotAllowedError"));
  });
  await share.getByRole("button", { name: "Copy image" }).click();
  await expect(share.getByRole("status")).toContainText("didn't allow that. Press and hold the picture");
  await share.getByRole("button", { name: "Share…" }).click();
  await expect(share.getByRole("status")).toContainText("couldn't share it. Press and hold the picture");

  // Nothing ticked is no picture.
  for (const box of await share.getByRole("checkbox", { checked: true }).all().then((all) => all.reverse())) await box.uncheck();
  await expect(share).toContainText("Tick at least one figure.");
  await expect(share.getByRole("link", { name: "Download PNG" })).toHaveCount(0);
  expect(sent).toEqual([]);
});

test("your season holds the room for a saved team, so nothing moves when it opens", async ({ page, browserName }) => {
  await page.addInitScript((saved) => {
    localStorage.setItem("fplstats-team-id", saved);
    const moved = ((window as { moved?: number[] }).moved = [] as number[]);
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries() as (PerformanceEntry & { value: number })[]) moved.push(entry.value);
    }).observe({ type: "layout-shift", buffered: true });
  }, `1@${season}`);
  const ids = loadTools().players.slice(0, 15).map((p) => p.id);
  let answer = () => {};
  const asked = new Promise<void>((resolve) => (answer = resolve));
  await page.route("**/api/season/1", async (route) => {
    await asked;
    await route.fulfill({
      json: { id: 1, team: "Sample Team", season, gameweek: 2, weeks: [1, 2].map((gw) => [gw, 50, 0, 50 * gw, 6, 0, 1000]), chips: [], teams: [1, 2].map((gw) => [gw, null, ids.map((id, i) => [id, i === 1 ? 2 : i < 11 ? 1 : 0, i === 1 ? 1 : 0])]), missing: 0 },
    });
  });
  await page.goto(PATHS.season);
  await expect(page.getByText("Opening your season…")).toBeVisible();
  await expect(page.getByText("A made-up team")).toBeHidden();
  await expect(page.getByLabel("FPL team id")).toBeHidden();
  await page.waitForTimeout(300);
  answer();
  await expect(page.getByRole("region", { name: "Sample Team", exact: true })).toBeVisible();
  await page.waitForTimeout(300);
  // Only Chromium measures this. The layout it measures is the same stylesheet's in the others.
  if (browserName !== "chromium") return;
  const moved = await page.evaluate(() => (window as { moved?: number[] }).moved!.reduce((sum, value) => sum + value, 0));
  // The font arriving can move the band by up to 0.005 on its own; the swap was 0.026 and more.
  expect(moved).toBeLessThan(0.015);
});

test("the mini-league hub follows a league: the table, a rival, the season and the chips, and remembers them", async ({ page }) => {
  const { gameweek: GW, picks } = { gameweek, picks: loadTools().players.slice(0, 45).map((p) => p.id) };
  const league = { id: 5, name: "Sample league", size: 3, rank: 2 };
  const team = (entry: number, rank: number, total: number) => ({ entry, team: `Team ${entry}`, rank, total, chip: null, cost: 0, picks: picks.slice(entry * 5, entry * 5 + 15).map((id, i) => [id, i === 0 ? 2 : i < 11 ? 1 : 0]) });
  const weeks = (points: number[], from = 1) => points.map((p, i) => [from + i, p, 0, points.slice(0, i + 1).reduce((a, b) => a + b, 0), 6, 0, 1000]);
  await page.route("**/api/entry/1", (route) => route.fulfill({ json: { id: 1, team: "Team 1", manager: "Sam Sample", leagues: [league], publicLeagues: 0 } }));
  await page.route("**/api/rivals?*", (route) => route.fulfill({ json: { gameweek: GW, league, you: team(1, 2, 150), rivals: [team(2, 1, 170), team(3, 3, 60)], missing: 0 } }));
  // The first answer about the teams' seasons fails: the rest of the hub doesn't wait for it.
  let asked = 0;
  await page.route("**/api/league-history?*", (route) =>
    route.fulfill({
      json:
        asked++ === 0
          ? { error: "fpl_unavailable" }
          : {
              gameweek: GW,
              from: 1,
              missing: 0,
              teams: [
                { entry: 1, weeks: weeks([60, 50, 40]), chips: [["wildcard", 2]] },
                { entry: 2, weeks: weeks([50, 60, 60]), chips: [] },
                { entry: 3, weeks: weeks([60], 3), chips: [] },
              ],
            },
    }),
  );
  await page.goto(PATHS.rivals);
  await page.getByLabel("FPL team id").fill("1");
  await page.getByRole("button", { name: /find my leagues/i }).click();
  await page.getByRole("button", { name: /Sample league/ }).click();
  const table = page.getByRole("region", { name: "The table" });
  await expect(table.getByRole("listitem")).toHaveCount(3);

  // By keyboard along the tabs, then the failed part is asked for again.
  await page.getByRole("tab", { name: "League" }).press("End");
  await expect(page.getByRole("tab", { name: "Players" })).toBeFocused();
  await page.getByRole("tab", { name: "Season" }).click();
  await page.getByRole("button", { name: "Try again" }).click();
  const race = page.getByRole("region", { name: "The title race" });
  const slider = race.getByRole("slider");
  await expect(slider).toHaveAttribute("aria-valuetext", /Gameweek 3: You 20 behind/);
  // The pointer picks a gameweek too, and it was left where "Try again" was, which can be over the chart by now.
  await page.mouse.move(0, 0);
  await slider.press("ArrowLeft");
  await expect(slider).toHaveAttribute("aria-valuetext", /Gameweek 2:/);
  await slider.press("ArrowLeft");
  await expect(slider).toHaveAttribute("aria-valuetext", /Gameweek 1: You leading/);
  await race.getByRole("button", { name: "Position" }).click();
  await race.getByText("Show as a table").click();
  await expect(race.getByRole("row", { name: /Team 3/ })).toContainText("–");

  // The build's newest final gameweek is the one before: it is recapped, and the page says when the next comes.
  await page.getByRole("tab", { name: "Recap" }).click();
  const recap = page.getByRole("region", { name: `Gameweek ${GW - 1} recap` });
  await expect(recap).toContainText(`Gameweek ${GW}'s recap comes when FPL has confirmed its points`);
  await expect(recap.getByRole("checkbox", { name: "Top score Team 2, 60 points" })).toBeChecked();

  await page.getByRole("tab", { name: "Chips" }).click();
  await expect(page.getByRole("region", { name: /set of chips/i }).getByRole("row", { name: /^You/ })).toContainText("GW2");

  // A rival from the table, who is still there after a reload, with nothing typed.
  await page.getByRole("tab", { name: "League" }).click();
  await page.getByRole("button", { name: "Compare with Team 3" }).click();
  await expect(page.getByRole("region", { name: "You against Team 3" })).toContainText("90 points ahead");
  await page.reload();
  await expect(page.getByRole("region", { name: "You against Team 3" })).toBeVisible();
  await expect(page.getByRole("region", { name: /Who has the edge in Gameweek 4/ })).toContainText("expected points");
  await expect(page.getByLabel("Choose a rival")).toHaveValue("3");
});

test("the mini-league hub's catch-up plan: the gap, both teams' chips and the transfers with the most expected points", async ({ page }) => {
  // The example first: nothing is asked of the API.
  const asked: string[] = [];
  page.on("request", (r) => r.url().includes("/api/") && !/\/api\/(live|news)$/.test(r.url()) && asked.push(r.url()));
  await page.goto(`${PATHS.rivals}#head-to-head`);
  const card = page.getByRole("region", { name: /^(Closing the gap|Keeping your lead|Getting in front)$/ });
  await expect(card).toContainText("Example");
  await page.getByRole("button", { name: "What to do next" }).press("Enter");
  await expect(card.getByRole("heading").first()).toBeFocused();
  await card.getByRole("button", { name: "Find transfers" }).press("Enter");
  const plan = card.getByRole("group", { name: "The plan" });
  await expect(plan).toBeFocused();
  await expect(plan).toContainText("If neither of you makes a transfer");
  await expect(plan).not.toContainText(/Player \d/);
  expect(asked).toEqual([]);

  // A real league: the visitor's cheap squad, 30 points behind a team that played its Free Hit.
  const tools = loadTools();
  const squad = cheapest.state.squad;
  const picks = squad.map((id, i) => [id, i === 0 ? 2 : i < 11 ? 1 : 0]);
  const league = { id: 5, name: "Sample league", size: 2, rank: 2 };
  const team = (entry: number, rank: number, total: number, chip: string | null) => ({ entry, team: `Team ${entry}`, rank, total, chip, cost: 0, picks });
  const lasting = (id: number, freeHit: boolean, bank: number) => ({
    id, team: `Team ${id}`, season: tools.season, gameweek, squadGameweek: freeHit ? gameweek - 1 : gameweek, freeHit, chip: freeHit ? "freehit" : null,
    picks: squad, captain: squad[0], vice: squad[1], bank, value: 700 + bank, transfers: 0, cost: 0,
  });
  await page.route("**/api/entry/1", (route) => route.fulfill({ json: { id: 1, team: "Team 1", manager: "Sam Sample", leagues: [league], publicLeagues: 0 } }));
  await page.route("**/api/rivals?*", (route) => route.fulfill({ json: { gameweek, league, you: team(1, 2, 120, null), rivals: [team(2, 1, 150, "freehit")], missing: 0 } }));
  await page.route("**/api/team/1", (route) => route.fulfill({ json: lasting(1, false, 200) }));
  await page.route("**/api/team/2", (route) => route.fulfill({ json: lasting(2, true, 0) }));
  const week = (points: number) => Array.from({ length: gameweek }, (_, i) => [i + 1, points, 0, points * (i + 1), 0, 0, null]);
  await page.route("**/api/league-history?*", (route) =>
    route.fulfill({ json: { gameweek, from: 1, missing: 0, teams: [{ entry: 1, weeks: week(40), chips: [["wildcard", 2]] }, { entry: 2, weeks: week(50), chips: [["freehit", gameweek]] }] } }),
  );
  await page.getByLabel("FPL team id").fill("1");
  await page.getByRole("button", { name: /find my leagues/i }).click();
  await page.getByRole("button", { name: /Sample league/ }).click();
  await expect(card).toContainText(`30 points behind, ${38 - gameweek} gameweeks left`);
  await expect(card).toContainText("You: Free Hit, Bench Boost, Triple Captain");
  await expect(card).toContainText("Team 2: Wildcard, Bench Boost, Triple Captain");
  await card.getByRole("button", { name: "Find transfers" }).click();
  await expect(plan).toContainText("£20.0m in the bank");
  await expect(plan).toContainText("Who else has him doesn't change the expected gap");
  // Both have the same squad, so every player bought is one they don't have.
  await expect(plan.getByRole("heading", { name: "Most expected points" })).toBeVisible();
  await expect(plan).toContainText("being different costs nothing");
  await expect(plan).toContainText("goes by the 1 set above");
  await card.getByLabel("Free transfers").selectOption("2");
  await expect(plan).toContainText("goes by the 2 set above");
  await expect(card).not.toContainText(/% chance|chance of|will catch/i);
});

// ─── Season leaders ─────────────────────────────────────────────────────────

test("the season leaders change with the position and per 90, and keep their view in the address", async ({ page }) => {
  await page.goto(PATHS.leaders);
  const points = page.getByRole("region", { name: "Points", exact: true });
  await expect(points.getByRole("listitem")).toHaveCount(5);
  await page.getByRole("button", { name: "Top 10" }).click();
  await expect(points.getByRole("listitem")).toHaveCount(10);

  await page.getByRole("button", { name: "Goalkeepers" }).click();
  await expect(page).toHaveURL(/\?pos=gk$/);
  await expect(page.getByRole("region", { name: "Saves", exact: true })).toBeVisible();
  await expect(page.getByRole("region", { name: "Goals", exact: true })).toHaveCount(0);

  await page.getByRole("button", { name: "Per 90" }).click();
  await expect(page).toHaveURL(/\?per=90&pos=gk$/);
  await expect(page.getByRole("status").filter({ hasText: "goalkeepers only, per 90 minutes" })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("region", { name: "Saves per 90" })).toBeVisible();
  await expect(page.getByRole("region", { name: "Minutes", exact: true })).toHaveCount(0);
});

// ─── Players table ──────────────────────────────────────────────────────────

test.describe("the players table", () => {
  test.beforeEach(({ page }) => page.goto(PATHS.players));

  /** The text of one column, by its header, read in one go so a redraw can't come between two rows. Empty when there's no such column. */
  const column = (page: Page, header: RegExp) =>
    page.getByRole("table").evaluate((table, source) => {
      const [head, ...rows] = [...(table as HTMLTableElement).rows];
      const index = [...head.cells].findIndex((cell) => new RegExp(source, "i").test(cell.innerText.trim()));
      return index < 0 ? [] : rows.map((row) => row.cells[index]?.innerText.trim() ?? "");
    }, header.source);

  test("sorts by a column, both ways", { tag: "@wide" }, async ({ page }) => {
    const header = page.getByRole("columnheader", { name: /price/i });
    const isSorted = async (direction: 1 | -1) => {
      const prices = (await column(page, /price/i)).map((text) => Number(text.replace(/[^\d.]/g, "")));
      return prices.length > 1 && prices.every((p, i) => i === 0 || (p - prices[i - 1]) * direction >= 0);
    };
    await header.getByRole("button").click();
    await expect(header).toHaveAttribute("aria-sort", "descending");
    await expect.poll(() => isSorted(-1)).toBe(true);
    const [dearestPrice] = await column(page, /price/i);

    await header.getByRole("button").click();
    await expect(header).toHaveAttribute("aria-sort", "ascending");
    await expect.poll(() => isSorted(1)).toBe(true);
    expect((await column(page, /price/i))[0]).not.toBe(dearestPrice);
  });

  test("filters by position", async ({ page }) => {
    // Filter chips: each is a button named by the position and how many players it has.
    await page.getByRole("group", { name: "Filter by position" }).getByRole("button", { name: /^Goalkeepers/ }).click();
    await expect.poll(async () => [...new Set(await column(page, /^pos/i))]).toEqual(["GKP"]);
  });

  test("searches by name", async ({ page }) => {
    // The search also looks at full names, so it can find more than the one asked for.
    const matches = tools.players.filter((p) => matchesPlayerSearch(p, player.web_name)).map((p) => p.name);
    expect(matches).toContain(player.web_name);
    await page.getByLabel("Search players by name").fill(player.web_name);
    // One player to a row; the club's code beside it is a link of its own.
    await expect(page.getByRole("table").getByRole("rowheader").getByRole("link")).toHaveCount(matches.length);
    for (const name of matches) await expect(page.getByRole("table").getByRole("link", { name }).first()).toBeVisible();
    await page.getByLabel("Search players by name").fill("zzzz");
    await expect(page.getByRole("table")).toContainText("No results");
  });

  test("filters by price", async ({ page }) => {
    const prices = async () => (await column(page, /price/i)).map((text) => Number(text.replace(/[^\d.]/g, "")));
    await page.getByLabel("Filter by price").selectOption({ label: "Up to £4.5m" });
    await expect.poll(async () => Math.max(...(await prices()))).toBeLessThanOrEqual(4.5);
    expect((await prices()).length).toBeGreaterThan(1);
  });

  test("opens on 25 rows and remembers another choice", async ({ page }) => {
    const rows = page.getByRole("table").getByRole("rowheader");
    await expect(rows).toHaveCount(25);
    await page.getByLabel("Players per page").selectOption("50");
    await expect(rows).toHaveCount(50);
    await page.reload();
    await expect(rows).toHaveCount(50);
    await expect(page.getByLabel("Players per page")).toHaveValue("50");
    // The room held for them while the page loaded has been handed back.
    await expect(page.locator("html")).not.toHaveAttribute("data-rows");
  });

  test("pages forwards and back", async ({ page }) => {
    const names = () => column(page, /^(player|name)/i);
    const first = await names();
    expect(first.length).toBeGreaterThan(1);
    await expect(page.getByRole("button", { name: "Previous" })).toBeDisabled();
    await page.getByRole("button", { name: "Next" }).click();
    // Another full page of other players.
    await expect.poll(async () => (await names()).filter((name) => !first.includes(name)).length).toBe(first.length);
    await page.getByRole("button", { name: "Previous" }).click();
    await expect.poll(names).toEqual(first);
  });
});

// ─── Choices made before the page is ready ──────────────────────────────────

/** Opens a page and holds back its scripts, so that it shows but React hasn't started. The function returned lets them through. */
async function openBeforeScripts(page: Page, path: string): Promise<() => Promise<void>> {
  let release = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  await page.route(/\/_next\/.*\.js(\?|$)/, async (route) => {
    await held;
    await route.continue();
  });
  await page.goto(path, { waitUntil: "commit" });
  return async () => {
    release();
    // React has a control of the page once it has put its own notes on it.
    await page.waitForFunction(() => Object.keys(document.querySelector("main select") ?? {}).some((key) => key.startsWith("__reactProps")));
  };
}

test.describe("a choice made before the page's scripts have run", () => {
  test("filters the players table by everything its controls show", async ({ page }) => {
    const ready = await openBeforeScripts(page, PATHS.players);
    const search = page.getByLabel("Search players by name");
    const price = page.getByLabel("Filter by price");
    const clubFilter = page.getByLabel("Filter by club");
    const rows = page.getByRole("table").getByRole("rowheader");
    // One cheap player, by what each control can narrow the list to.
    const cheap = tools.players.find((p) => p.price <= 45)!;
    const letters = cheap.name.slice(0, 2);
    await search.fill(letters);
    await price.selectOption({ label: "Up to £4.5m" });
    await clubFilter.selectOption(cheap.team);
    await page.getByLabel("Players per page").selectOption("50");
    // Nothing has answered yet: the page is still the one that was sent.
    await expect(rows).toHaveCount(25);
    await ready();
    const wanted = tools.players.filter((p) => p.price <= 45 && p.team === cheap.team).map((p) => p.name);
    await expect.poll(() => rows.count()).toBeLessThan(25);
    const names = await rows.getByRole("link").allTextContents();
    expect(names).toContain(cheap.name);
    for (const name of names) expect(wanted).toContain(name);
    // The controls say what the table shows.
    await expect(search).toHaveValue(letters);
    await expect(price).toHaveValue("4.5");
    await expect(clubFilter).toHaveValue(cheap.team);
    await expect(page.getByLabel("Players per page")).toHaveValue("50");
  });

  test("filters the differentials, and keeps the rest of a shared view", async ({ page }) => {
    const ready = await openBeforeScripts(page, `${PATHS.differentials}?pos=mid`);
    const price = page.getByLabel(/^Price/);
    await price.selectOption({ index: 1 });
    const chosen = await price.inputValue();
    await ready();
    await expect(page).toHaveURL(/pos=mid/);
    await expect(page).toHaveURL(/price=/);
    await expect(price).toHaveValue(chosen);
  });

  test("sets the rotation planner's price and club together", async ({ page }) => {
    const ready = await openBeforeScripts(page, PATHS.rotation);
    await page.getByLabel("Price").selectOption("");
    await page.getByLabel("I already have").selectOption({ index: 1 });
    await ready();
    await expect(page).toHaveURL(/max=any/);
    await expect(page).toHaveURL(/own=/);
  });
});

// ─── Differentials ──────────────────────────────────────────────────────────

test("the differentials list filters at once and keeps its view in the address", { tag: "@wide" }, async ({ page }) => {
  await page.goto(PATHS.differentials);
  const rows = page.getByRole("group", { name: "Low-owned players" }).getByRole("rowheader");
  await expect(rows).toHaveCount(20);
  await page.getByRole("button", { name: "5%", exact: true }).click();
  await page.getByRole("button", { name: "Defenders" }).click();
  await page.getByRole("combobox", { name: /^Price/ }).selectOption({ label: "Up to £5.0m" });
  await expect(page).toHaveURL(/\?own=5&pos=def&price=5$/);
  const status = page.getByRole("status").filter({ hasText: "owned by 5% or fewer, defenders, up to £5.0m" });
  await expect(status).toBeVisible();

  const price = page.getByRole("columnheader", { name: "Price" });
  await price.getByRole("button").click();
  await expect(price).toHaveAttribute("aria-sort", "descending");
  await expect(page).toHaveURL(/&sort=price$/);
  const first = await rows.first().innerText();

  // The address alone opens the same list.
  await page.reload();
  await expect(status).toBeVisible();
  await expect(price).toHaveAttribute("aria-sort", "descending");
  await expect(rows.first()).toHaveText(first, { useInnerText: true });

  await page.goto(`${PATHS.differentials}?own=5&pos=gk&price=4.5&sort=nonsense`);
  await expect(page.getByRole("button", { name: "Goalkeepers" })).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("columnheader", { name: "Exp. points" })).toHaveAttribute("aria-sort", "descending");
});

// ─── Tools ──────────────────────────────────────────────────────────────────

/** Players whose name nobody shares, so "Add Saka" is one button. */
const named = tools.players.filter((p) => tools.players.filter((q) => q.name === p.name).length === 1);

/** A full squad within FPL's position and club rules, taking players in the order given. */
function fullSquad(order: (a: ToolPlayer, b: ToolPlayer) => number): { state: PlannerState; players: ToolPlayer[] } {
  let state = EMPTY_STATE;
  for (const p of [...named].sort(order)) {
    if (addBlockReason(state, p.id, tools.byId) === null) state = addPlayer(state, p.id, tools.byId);
  }
  if (state.squad.length !== SQUAD_SIZE) throw new Error(`The sample data only fills ${state.squad.length} squad places`);
  return { state, players: state.squad.map((id) => tools.byId.get(id)!) };
}
const cheapest = fullSquad((a, b) => a.price - b.price);
const dearest = fullSquad((a, b) => b.price - a.price);

const picker = (page: Page) => page.getByRole("region", { name: /^(add (a player|players)|replace .+)$/i });
/** The home page's card about the next gameweek: the sample's own isn't settled, so another card has its points. */
const HOME_SQUAD = `Your squad for Gameweek ${gameweek + 1}`;
const squad = (page: Page) => page.getByRole("region", { name: "Your squad", exact: true });
/** The same section once transfers are being planned. */
const squad2 = (page: Page) => page.getByRole("region", { name: "Your squad after transfers", exact: true });
/** A player's shirt on the planner's pitch: a button whose name starts with his. */
const escaped = (name: string) => name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const onPitch = (page: Page, p: ToolPlayer): Locator =>
  page.getByRole("region", { name: /^Your squad( after transfers)?$/ }).getByRole("button", { name: new RegExp(`^${escaped(p.name)},`) });
const inSquad = onPitch;
/** The planner's one bar of actions, for the player selected on the pitch. */
const actions = (page: Page, p: ToolPlayer) => page.getByRole("group", { name: `Actions for ${p.name}`, exact: true });

/** The planner's list of players to add. On a phone it is a sheet, opened from an empty place for one of `p`'s position. */
async function addList(page: Page, p: ToolPlayer): Promise<Locator> {
  if (!test.info().project.use.isMobile) return picker(page);
  const place = ["", "goalkeeper", "defender", "midfielder", "forward"][p.position];
  await squad(page).getByRole("button", { name: new RegExp(`^Add a ${place}`) }).first().click();
  return page.getByRole("dialog", { name: "Add players" });
}

async function pick(page: Page, p: ToolPlayer, action: "Add" | "Compare") {
  const list = action === "Add" ? await addList(page, p) : picker(page);
  await list.getByLabel("Search players by name").fill(p.name);
  await list.getByRole("button", { name: `${action} ${p.name}`, exact: true }).click();
  const done = list.getByRole("button", { name: "Done", exact: true });
  if (await done.isVisible()) await done.click();
}

test("the squad planner fills a squad, keeps it after a reload and suggests transfers", async ({ page, isMobile }) => {
  await page.goto(PATHS.planner);
  const panel = page.getByRole("region", { name: "Transfer ideas" });
  // An empty squad is fifteen places to fill, and there is nothing to suggest yet.
  await expect(squad(page).getByRole("button", { name: /^Add a / })).toHaveCount(SQUAD_SIZE);
  await expect(panel).toHaveCount(0);
  for (const p of cheapest.players) {
    await pick(page, p, "Add");
    await expect(inSquad(page, p)).toBeVisible();
  }
  await expect(squad(page).getByRole("button", { name: /^Add a / })).toHaveCount(0);
  // On a phone this line is in the list, which is closed.
  if (!isMobile) await expect(page.getByText("Your squad is full")).toBeVisible();

  // Back to the page's own address: the squad comes from the browser's storage, not the link.
  await page.goto(PATHS.planner);
  for (const p of cheapest.players) await expect(inSquad(page, p)).toBeVisible();

  await expect(panel).toBeVisible();
  await expect(panel.getByText("How these are chosen")).toBeVisible();
});

test("the squad planner imports a team by its FPL id, explains what it can't know, and undoes it", async ({ page, problems }) => {
  // The API's "FPL is updating" answer is a 503, which the browser logs.
  problems.allowMissing("/api/team/41");
  const { state } = cheapest;
  const order = [...state.starters, ...state.squad.filter((id) => !state.starters.includes(id))];
  const answer = {
    id: 42,
    team: "Sample United",
    season: tools.season,
    gameweek: 6,
    squadGameweek: 6,
    freeHit: false,
    chip: null,
    picks: order,
    captain: order[3],
    vice: order[4],
    bank: 17,
    value: 1000,
    transfers: 0,
    cost: 0,
  };
  await page.route("**/api/team/41", (route) => route.fulfill({ status: 503, json: { error: "fpl_updating" } }));
  await page.route("**/api/team/42", (route) => route.fulfill({ json: answer }));
  await page.route("**/api/team/43", (route) => route.fulfill({ json: { ...answer, picks: [...order.slice(0, 14), 99_999_999] } }));

  // A squad from a link is already there, so the import is one button and loading can be undone.
  await page.goto(`${PATHS.planner}?${encodePlannerState(dearest.state, tools.season)}`);
  const box = page.getByRole("region", { name: "Import your team" });
  await box.getByRole("button", { name: "Enter your team id" }).click();
  const field = box.getByLabel("FPL team id or team link");
  await expect(field).toBeFocused();

  await field.fill("my team");
  await box.getByRole("button", { name: "Load my team" }).click();
  await expect(box.getByRole("alert")).toContainText("That isn't a team id");
  await field.fill("41");
  await field.press("Enter");
  await expect(box.getByRole("alert")).toContainText("FPL is updating the game");
  // A player this build doesn't know: nothing is loaded.
  await field.fill("43");
  await field.press("Enter");
  await expect(box.getByRole("alert")).toContainText("One player in that team isn't in this page's data yet");
  await expect(inSquad(page, dearest.players[0])).toBeVisible();

  await field.fill("https://fantasy.premierleague.com/entry/42/event/6");
  await field.press("Enter");
  await expect(box.getByRole("heading", { name: "Sample United is loaded" })).toBeFocused();
  await expect(
    box.getByText("Your team as it was at the Gameweek 6 deadline. Transfers made since then aren't public: add them yourself."),
  ).toBeVisible();
  await expect(box.getByText(/Free transfers aren't public/)).toBeVisible();
  for (const p of cheapest.players) await expect(inSquad(page, p)).toBeVisible();
  const captain = tools.byId.get(order[3])!;
  await expect(page.getByRole("region", { name: /^Your squad/ }).getByRole("button", { name: new RegExp(`^${escaped(captain.name)},.*captain`, "i") })).toBeVisible();
  await expect(page.getByLabel("Money in the bank now, in millions")).toHaveValue("1.7");

  await page.getByRole("region", { name: /^Your squad/ }).getByRole("button", { name: "Undo", exact: true }).click();
  await expect(inSquad(page, dearest.players[0])).toBeVisible();
});

test("the squad planner adds up the lineup's expected points and follows the captain", async ({ page }) => {
  // The sample data has a next gameweek, so the tools data carries the model's figures.
  expect(tools.projections).not.toBeNull();
  const search = encodePlannerState(cheapest.state, tools.season);
  const state = decodePlannerState(search, tools.byId).state;
  const total = (s: PlannerState) => expectedTotal(s, tools.byId)!.points.toFixed(1);
  await page.goto(`${PATHS.planner}?${search}`);
  const figure = (value: string) => page.getByRole("definition").filter({ hasText: new RegExp(`^${escaped(value)}GW${tools.projections!.gameweek}$`) });
  await expect(page.getByRole("term").filter({ hasText: /^Expected points$/ })).toBeVisible();
  await expect(figure(total(state))).toBeVisible();
  await expect(page.getByRole("link", { name: "How these are made and how they have done" })).toHaveAttribute("href", PATHS.projections);

  // Naming the starter with the most expected points captain counts his twice.
  const starter = state.starters.map((id) => tools.byId.get(id)!).sort((a, b) => (b.xp ?? 0) - (a.xp ?? 0))[0];
  expect(starter.xp).toBeGreaterThan(0);
  await onPitch(page, starter).click();
  await actions(page, starter).getByRole("button", { name: "Captain", exact: true }).click();
  const captained = total({ ...state, captain: starter.id });
  expect(captained).not.toBe(total({ ...state, captain: null }));
  await expect(figure(captained)).toBeVisible();

  // The shirts can show each player's expected points instead of his fixtures.
  const shirts = page.getByRole("group", { name: "Shirts show" });
  await expect(shirts.getByRole("button", { name: "Fixtures" })).toHaveAttribute("aria-pressed", "true");
  await shirts.getByRole("button", { name: "Expected points" }).click();
  await expect(onPitch(page, starter)).toContainText(starter.xp!.toFixed(1));
});

test("the squad planner finds the best plan, makes its transfers and takes them back", async ({ page }) => {
  const start: PlannerState = { ...startTransfers(cheapest.state, tools.byId), bank: 100, freeTransfers: 2 };
  const link = encodePlannerState(start, tools.season);
  const state = decodePlannerState(link, tools.byId).state;
  const loaded: string[] = [];
  page.on("request", (request) => loaded.push(request.url()));
  await page.goto(`${PATHS.planner}?${link}`);
  const panel = page.getByRole("region", { name: "Best plan" });
  await expect(panel).toBeVisible();
  // The search is only loaded when it is asked for, and it runs in a worker.
  await page.waitForLoadState("networkidle");
  expect(loaded.filter((url) => /worker/.test(url))).toEqual([]);

  // One gameweek is a small search, so the test's own answer is quick to find: the page has to agree with it.
  await panel.getByLabel("Look ahead").selectOption("1");
  const { best, stay } = solvePlans(planInput(state, tools, { ...DEFAULT_PLAN_OPTIONS, horizon: 1 })!);
  expect(best.weeks[0].in.length).toBeGreaterThan(0);
  const worker = page.waitForEvent("worker");
  await panel.getByRole("button", { name: "Find the best plan" }).click();
  await worker;
  await expect(panel).toContainText(`+${(best.value - stay.value).toFixed(1)} expected points over Gameweek ${tools.gameweeks[0]}`);
  await expect(panel.getByRole("group", { name: "Plans" }).getByRole("button", { name: "No transfer yet" })).toBeVisible();

  await panel.getByRole("button", { name: /^Apply Gameweek \d+'s transfers?$/ }).click();
  await expect(panel.getByRole("status")).toContainText("Made in your squad");
  for (const id of best.weeks[0].in) await expect(onPitch(page, tools.byId.get(id)!)).toBeVisible();
  await panel.getByRole("button", { name: "Undo" }).click();
  for (const id of best.weeks[0].out) await expect(onPitch(page, tools.byId.get(id)!)).toBeVisible();
  for (const id of best.weeks[0].in) await expect(onPitch(page, tools.byId.get(id)!)).toHaveCount(0);
});

test("the squad planner puts a Wildcard in the plan beside the plan without it, with no figure for the chip", async ({ page }) => {
  const start: PlannerState = { ...startTransfers(cheapest.state, tools.byId), bank: 100, freeTransfers: 1 };
  await page.goto(`${PATHS.planner}?${encodePlannerState(start, tools.season)}`);
  const panel = page.getByRole("region", { name: "Best plan" });
  // The planner says what it plans from.
  await expect(panel).toContainText("1 free transfer now");
  const second = tools.projections!.gameweeks[1];
  await panel.getByLabel("Wildcard").selectOption({ label: `In Gameweek ${second}` });
  await expect(panel).toContainText(`A Wildcard makes every change in Gameweek ${second} free`);
  await panel.getByRole("button", { name: "Find the best plan" }).click();
  const answer = panel.getByRole("group", { name: "The best plan" });
  await expect(answer).toContainText(`A Wildcard in Gameweek ${second} would change`);
  await expect(answer).toContainText("not what the Wildcard is worth");
  const plans = panel.getByRole("group", { name: "Plans" });
  await expect(plans.getByRole("button")).toHaveCount(2);
  // Neither plan carries a total: the difference would read as the chip's value.
  await expect(plans).not.toContainText("expected points");
  await expect(panel.getByRole("heading", { name: `Gameweek ${second} Wildcard` })).toBeVisible();
  await plans.getByRole("button", { name: /Without a Wildcard/ }).click();
  await expect(panel.getByRole("heading", { name: /Wildcard$/ })).toHaveCount(0);
  // Looking no further than the Wildcard's gameweek takes it out of the plan.
  await panel.getByLabel("Look ahead").selectOption("1");
  await expect(panel.getByLabel("Wildcard")).toHaveValue("");
});

test("a visitor's own figures replace the site's in the planner, and can be taken back", { tag: "@wide" }, async ({ page }) => {
  const start: PlannerState = { ...startTransfers(cheapest.state, tools.byId), bank: 100, freeTransfers: 1 };
  const link = encodePlannerState(start, tools.season);
  const state = decodePlannerState(link, tools.byId).state;
  const starter = state.starters.map((id) => tools.byId.get(id)!).find((p) => canHaveView(p, tools) && p.startChance! > 0.2)!;
  const siteTotal = expectedTotal(state, tools.byId)!.points.toFixed(1);
  const total = (value: string) => page.getByRole("definition").filter({ hasText: new RegExp(`^${escaped(value)}GW`) });
  await page.goto(`${PATHS.planner}?${link}`);
  const list = page.getByRole("region", { name: "Your view", exact: true });
  await expect(total(siteTotal)).toBeVisible();
  await expect(list).toHaveCount(0);

  const plans = page.getByRole("region", { name: "Best plan" });
  await plans.getByLabel("Look ahead").selectOption("1");
  await plans.getByRole("button", { name: "Find the best plan" }).click();
  await expect(plans.getByRole("group", { name: "The best plan" })).toBeVisible();

  // From the squad: a start chance alone, and the points follow it.
  await onPitch(page, starter).click();
  const open = actions(page, starter).getByRole("button", { name: `Your view of ${starter.name}` });
  await open.click();
  const form = page.getByRole("dialog", { name: `Your view of ${starter.name}` });
  await form.getByLabel("Start chance, %").fill("500");
  await form.getByRole("button", { name: "Use my figures" }).click();
  await expect(form.getByLabel("Start chance, %")).toBeFocused();
  await form.getByLabel("Start chance, %").fill("10");
  const mine = applyViews(tools, new Map([[starter.code!, { start: 0.1, all: false }]]));
  await expect(form.getByLabel("Expected points", { exact: true })).toHaveValue(mine.byId.get(starter.id)!.xp!.toFixed(1));
  await form.getByRole("button", { name: "Use my figures" }).click();
  await expect(form).toBeHidden();
  await expect(open).toBeFocused();
  await expect(total(expectedTotal(state, mine.byId)!.points.toFixed(1))).toBeVisible();
  await expect(onPitch(page, starter)).toHaveAccessibleName(/start chance 10% in your view, \d+% the site's/);
  await expect(list).toContainText(starter.name);
  await expect(plans).toContainText("have changed since the last plan");
  await expect(plans.getByRole("group", { name: "The best plan" })).toHaveCount(0);

  // From the player list: his expected points, which put him first and into the best plan.
  const wanted = [...named].filter((p) => canHaveView(p, tools) && !state.squad.includes(p.id) && p.position === 3 && p.price <= 100).sort((a, b) => a.xp! - b.xp!)[0];
  const picked = page.getByRole("region", { name: "Bring a player in" });
  await picked.getByLabel("Search players by name").fill(wanted.name);
  await picked.getByRole("button", { name: `Your view of ${wanted.name}`, exact: true }).click();
  const other = page.getByRole("dialog", { name: `Your view of ${wanted.name}` });
  await other.getByLabel("Expected points", { exact: true }).fill("25");
  await page.keyboard.press("Enter");
  await expect(picked).toContainText(`25.0 expected pts (yours, site ${wanted.xp!.toFixed(1)})`);
  await plans.getByRole("button", { name: "Find the best plan" }).click();
  await expect(plans.getByRole("link", { name: wanted.name, exact: true })).toBeVisible();
  // Never in the link that is shared.
  expect(new URL(page.url()).search).toBe(`?${link}`);

  // Kept in this browser, taken back one at a time or all at once.
  await page.reload();
  await expect(list.getByRole("listitem")).toHaveCount(2);
  await list.getByRole("button", { name: `Reset ${wanted.name} to the site's figures` }).click();
  await expect(list.getByRole("listitem")).toHaveCount(1);
  await list.getByRole("button", { name: "Reset it" }).click();
  await expect(list).toHaveCount(0);
  await expect(total(siteTotal)).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem("fplstats-planner-views"))).toBeNull();
});

test("the squad planner knows the visitor's own link, and a plan from before a deadline", async ({ page }) => {
  const [out, incoming] = [cheapest.players[0], named.find((p) => p.position === cheapest.players[0].position && !cheapest.state.squad.includes(p.id))!];
  const plan = addPlayer(transferOut({ ...startTransfers(cheapest.state, tools.byId), bank: 500 }, out.id), incoming.id, tools.byId);
  const freeHit = encodePlannerState({ ...plan, chip: "freehit" }, tools.season);
  await page.goto(PATHS.home);
  const save = (at: string) => page.evaluate((text) => localStorage.setItem("fplstats-planner", text), JSON.stringify({ season: tools.season, search: freeHit, at }));

  // Saved now: the plan and its chip stand, and a Free Hit's squad can't be kept.
  await save(new Date().toISOString());
  await page.goto(`${PATHS.planner}?${freeHit}`);
  await expect(page.getByRole("button", { name: "Keep this transfer" })).toBeDisabled();
  await expect(page.getByText("A Free Hit squad lasts one gameweek")).toBeVisible();
  await expect(page.getByText("This squad is from a link")).toHaveCount(0);

  // Saved before the last deadline: it says so, on a reload too, until the plan is changed.
  await save("2026-08-01T10:00:00Z");
  for (const go of [() => page.goto(PATHS.planner), () => page.reload()]) {
    await go();
    await expect(page.getByText(/You planned this before the Gameweek \d+ deadline/)).toBeVisible();
    await expect(page.getByText("This squad is from a link")).toHaveCount(0);
  }
  // The Free Hit is over, so its transfer is too: here and on the captain page the squad is the one from before it.
  await expect(page.getByText("this is your squad from before it")).toBeVisible();
  await expect(page.getByRole("button", { name: "Keep this transfer" })).toBeDisabled();
  await page.goto(PATHS.captain);
  await expect(page.getByText("this is your squad from before it")).toBeVisible();

  // Somebody else's link still says what it is.
  await page.goto(`${PATHS.planner}?${encodePlannerState(dearest.state, tools.season)}`);
  await expect(page.getByText("This squad is from a link")).toBeVisible();
});

test("the squad planner enforces the budget and the club limit", async ({ page }) => {
  await page.goto(`${PATHS.planner}?${encodePlannerState(dearest.state, tools.season)}`);
  await expect(page.getByRole("region", { name: "Squad rules" })).toContainText(/over budget by £/i);

  // Three from one club, in different positions so that only the club limit can stop the fourth.
  const club = [...tools.teams.keys()]
    .map((id) => named.filter((p) => p.teamId === id))
    .find((players) => [1, 2, 3, 4].every((position) => players.some((p) => p.position === position)))!;
  const four = [1, 2, 3, 4].map((position) => club.find((p) => p.position === position)!);
  await page.goto(PATHS.planner);
  for (const p of four.slice(0, MAX_PER_CLUB)) await pick(page, p, "Add");
  const list = await addList(page, four[MAX_PER_CLUB]);
  await list.getByLabel("Search players by name").fill(four[MAX_PER_CLUB].name);
  await expect(list).toContainText(`${MAX_PER_CLUB} ${four[0].team} players already`);
  await expect(list.getByRole("button", { name: `Add ${four[MAX_PER_CLUB].name}`, exact: true })).toHaveCount(0);
});

test("every opponent under a shirt fits its cell, beside the text and on a small phone", async ({ page }) => {
  // Five defenders: the widest line there is, with the most names that don't break.
  const { squad: ids } = dearest.state;
  const of = (position: number) => ids.filter((id) => tools.byId.get(id)!.position === position);
  const starters = [...of(1).slice(0, 1), ...of(2), ...of(3).slice(0, 4), ...of(4).slice(0, 1)];
  const [captain, vice] = starters;
  for (const width of [320, 390, 768, 1024, 1040, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(`${PATHS.planner}?${encodePlannerState({ ...dearest.state, starters, captain, vice }, tools.season)}`);
    const cells = page.locator("[data-slot] [class*='fdr-']");
    await expect(cells.first()).toBeVisible();
    const { shown, cut } = await cells.evaluateAll((all) => {
      const seen = all.filter((cell) => cell.getClientRects().length > 0);
      // The text's own boxes: the cell clips what runs out of it, so its size alone wouldn't tell.
      const runsOut = (cell: Element) => {
        const box = cell.getBoundingClientRect();
        const text = document.createRange();
        text.selectNodeContents(cell);
        return [...text.getClientRects()].some((r) => r.width > 1.5 && (r.left < box.left - 0.5 || r.right > box.right + 0.5));
      };
      return { shown: seen.length, cut: seen.filter(runsOut).map((cell) => cell.textContent) };
    });
    expect(shown, `cells at ${width} px`).toBeGreaterThanOrEqual(SQUAD_SIZE);
    expect(cut, `cut off at ${width} px`).toEqual([]);
    // Five in a line stay on the pitch.
    const off = await page.locator("[data-slot]").evaluateAll((all) => {
      const pitch = all[0].closest("section")!.getBoundingClientRect();
      return all.filter((slot) => slot.getBoundingClientRect().left < pitch.left - 0.5 || slot.getBoundingClientRect().right > pitch.right + 0.5).length;
    });
    expect(off, `players off the pitch at ${width} px`).toBe(0);
  }
  await expect(onPitch(page, dearest.players[0])).toHaveAccessibleName(/Next: Gameweek \d+ [A-Z]{3} (home|away); Gameweek \d+ [A-Z]{3} (home|away)/);
});

/** A full squad with four from one club, as a real-life transfer can leave one, and the club. */
function squadWithFour(): { state: PlannerState; four: ToolPlayer[]; others: ToolPlayer[] } {
  const priced = named.filter((p) => !p.availability).sort((a, b) => a.price - b.price);
  const four = [...tools.teams.keys()]
    .map((id) => [1, 2, 3, 4].flatMap((position) => priced.find((p) => p.teamId === id && p.position === position) ?? []))
    .find((players) => players.length === 4)!;
  let rest = EMPTY_STATE;
  // Room is kept for one of the four in each position.
  const room = { 1: 1, 2: 4, 3: 4, 4: 2 };
  for (const p of priced) {
    if (p.teamId === four[0].teamId || rest.squad.filter((id) => tools.byId.get(id)!.position === p.position).length >= room[p.position]) continue;
    if (addBlockReason(rest, p.id, tools.byId) === null) rest = addPlayer(rest, p.id, tools.byId);
  }
  const ids = [...four.map((p) => p.id), ...rest.squad];
  const { state } = decodePlannerState(`squad=${ids.join(".")}&s=${tools.season}&mode=transfers&ft=1&bank=100`, tools.byId);
  const [captain, vice] = state.starters;
  return { state: { ...state, captain, vice }, four, others: rest.squad.map((id) => tools.byId.get(id)!) };
}

test("a squad a real-life transfer left with four from a club is planned for everywhere, and never called wrong", async ({ page }) => {
  const { state, four, others } = squadWithFour();
  const team = four[0].team;
  const note = `You have 4 ${team} players. FPL allows that when a player changes clubs`;
  const short = `4 ${team} players: your next transfer has to sell one of them.`;
  await page.goto(`${PATHS.planner}?${encodePlannerState(state, tools.season)}`);
  const rules = page.getByRole("region", { name: "Squad rules" });
  await expect(rules).toContainText("Your squad is complete");
  await expect(rules).toContainText(note);
  await expect(rules).not.toContainText("Rule broken");
  await expect(page.getByRole("region", { name: "Transfer ideas" })).toContainText(short);

  // The exact plan, and the longer look with a Wildcard: both sell one of the four with their first transfers.
  const panel = page.getByRole("region", { name: "Best plan" });
  await expect(panel).toContainText(short);
  const { best } = solvePlans(planInput(state, tools)!);
  await panel.getByRole("button", { name: "Find the best plan" }).click();
  await expect(panel.getByRole("group", { name: "The best plan" })).toBeVisible();
  const first = best.weeks.find((w) => w.out.length > 0)!;
  expect(first.out.some((id) => four.some((p) => p.id === id))).toBe(true);
  await expect(panel).toContainText(tools.byId.get(first.in[0])!.name);
  await panel.getByLabel("Wildcard").selectOption({ index: 1 });
  await panel.getByRole("button", { name: "Find the best plan" }).click();
  await expect(panel.getByRole("group", { name: "The best plan" })).toContainText("A Wildcard in Gameweek");

  // Another club's player sold: the transfer can't be kept, and the page says who has to go too.
  const out = others.find((p) => state.starters.includes(p.id))!;
  await onPitch(page, out).click();
  await actions(page, out).getByRole("button", { name: "Sell" }).click();
  await page.getByRole("region", { name: `Replace ${out.name}`, exact: true }).getByRole("button", { name: /^Add / }).first().click();
  await expect(rules).toContainText(`Sell 1 more from ${team}: you still have 4`);
  await expect(page.getByRole("button", { name: "Keep this transfer" })).toBeDisabled();
  await expect(panel).toContainText(`leave you with 4 ${team} players, so FPL wouldn't confirm them`);
  await page.getByRole("button", { name: `Undo the transfer of ${out.name}` }).click();

  // The other pages that read the saved squad.
  await expect(rules).toContainText(note);
  await page.goto(PATHS.chips);
  await expect(page.getByRole("region", { name: "Your squad", exact: true })).toContainText(note);
  await expect(page.getByRole("region", { name: "Bench Boost", exact: true })).toBeVisible();
  await page.goto(PATHS.captain);
  await expect(page.getByRole("region", { name: "Your squad", exact: true })).toContainText(short);
  await page.goto(PATHS.home);
  await expect(page.getByRole("region", { name: HOME_SQUAD })).toContainText(short);
});

test("the squad planner acts on the player selected on the pitch", async ({ page }) => {
  await page.goto(`${PATHS.planner}?${encodePlannerState(cheapest.state, tools.season)}`);
  const [first, second] = cheapest.state.starters.map((id) => tools.byId.get(id)!);

  // An empty place opens the player list instead (none here), a player is selected.
  await onPitch(page, first).click();
  await expect(onPitch(page, first)).toHaveAttribute("aria-pressed", "true");
  await expect(squad(page).getByRole("status")).toContainText(first.name);
  await expect(actions(page, first).getByRole("link", { name: first.name, exact: true })).toHaveAttribute(
    "href",
    playerPath(first),
  );
  await actions(page, first).getByRole("button", { name: "Captain", exact: true }).click();
  await expect(onPitch(page, first)).toHaveAccessibleName(/, captain/);

  // By keyboard: the pitch is one Tab stop, arrows move, Enter selects, Escape lets go.
  await onPitch(page, first).focus();
  await page.keyboard.press("Escape");
  await expect(onPitch(page, first)).toHaveAttribute("aria-pressed", "false");
  await expect(onPitch(page, first)).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(onPitch(page, first)).not.toBeFocused();
  await page.keyboard.press("ArrowUp");
  await expect(onPitch(page, first)).toBeFocused();

  await onPitch(page, second).focus();
  await page.keyboard.press("Enter");
  await actions(page, second).getByRole("button", { name: "Vice-captain" }).click();
  await expect(onPitch(page, second)).toHaveAccessibleName(/, vice-captain/);
  // Making the vice-captain captain swaps the two armbands.
  await actions(page, second).getByRole("button", { name: "Captain", exact: true }).click();
  await expect(onPitch(page, second)).toHaveAccessibleName(/, captain/);
  await expect(onPitch(page, first)).toHaveAccessibleName(/, vice-captain/);
});

test("the squad planner swaps a starter with a bench player in two taps, and says why when it can't", async ({ page }) => {
  const { state } = cheapest;
  await page.goto(`${PATHS.planner}?${encodePlannerState(state, tools.season)}`);
  const starters = state.starters.map((id) => tools.byId.get(id)!);
  const bench = cheapest.players.filter((p) => !state.starters.includes(p.id));
  const pairs = starters.flatMap((s) => bench.map((b) => [s, b, swapBlockReason(state, s.id, b.id, tools.byId)] as const));
  const [off, on] = pairs.find(([, , reason]) => reason === null)!;
  const [stays, blocked, reason] = pairs.find(([, , why]) => why !== null)!;
  const xi = squad(page).getByRole("group", { name: /^(Goalkeepers|Defenders|Midfielders|Forwards)$/ });
  const substitutes = squad(page).getByRole("group", { name: "Bench" });
  const named = (p: ToolPlayer) => ({ name: new RegExp(`^${escaped(p.name)},`) });

  // A swap that breaks the formation changes nothing and is explained.
  await onPitch(page, stays).click();
  await expect(onPitch(page, blocked)).toHaveAccessibleName(/Can't swap with/);
  await onPitch(page, blocked).click();
  await expect(squad(page).getByRole("status")).toContainText(reason!);
  await expect(xi.getByRole("button", named(stays))).toHaveCount(1);
  await expect(substitutes.getByRole("button", named(blocked))).toHaveCount(1);
  await onPitch(page, stays).click();
  await expect(onPitch(page, stays)).toHaveAttribute("aria-pressed", "false");

  // Select, then tap the other player.
  await onPitch(page, off).click();
  await expect(onPitch(page, on)).toHaveAccessibleName(/Press to swap with/);
  await onPitch(page, on).click();
  await expect(xi.getByRole("button", named(on))).toHaveCount(1);
  await expect(substitutes.getByRole("button", named(off))).toHaveCount(1);
  await expect(onPitch(page, on)).toBeFocused();
  await squad(page).getByRole("button", { name: "Undo" }).click();
  await expect(xi.getByRole("button", named(off))).toHaveCount(1);

  // The action bar does it too: Bench, then Start, on the same button.
  await onPitch(page, off).click();
  await actions(page, off).getByRole("button", { name: "Bench" }).click();
  await expect(substitutes.getByRole("button", named(off))).toHaveCount(1);
  await actions(page, off).getByRole("button", { name: "Start" }).click();
  await expect(xi.getByRole("button", named(off))).toHaveCount(1);
});

test("the squad planner sells a player and lists the replacements that fit", { tag: "@wide" }, async ({ page }) => {
  const state = startTransfers(cheapest.state, tools.byId);
  await page.goto(`${PATHS.planner}?${encodePlannerState(state, tools.season)}`);
  const out = tools.byId.get(state.starters[0])!;
  await onPitch(page, out).click();
  await actions(page, out).getByRole("button", { name: "Sell" }).click();

  const list = page.getByRole("region", { name: `Replace ${out.name}`, exact: true });
  await expect(list.getByLabel("Search players by name")).toBeFocused();
  await expect(list.getByRole("checkbox", { name: "Only players I can buy" })).toBeChecked();
  // Everyone listed can be bought: every player (one link each) has an Add button.
  const listed = list.getByRole("link");
  await expect(listed.first()).toBeVisible();
  expect(await list.getByRole("button", { name: /^Add / }).count()).toBe(await listed.count());

  const add = list.getByRole("button", { name: /^Add / }).first();
  const incoming = (await add.getAttribute("aria-label"))!.slice("Add ".length);
  await add.click();
  const bought = squad2(page).getByRole("button", { name: new RegExp(`^${escaped(incoming)},.*, new`) });
  await expect(bought).toBeFocused();
  await expect(page.getByRole("region", { name: "Your transfer", exact: true })).toContainText(out.name);
  await expect(page.getByRole("region", { name: "Your transfer", exact: true })).toContainText(incoming);
});

test.describe("the squad planner on a phone", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

  test("opens the player list as a sheet, from an empty place and from Sell", async ({ page }) => {
    await page.goto(PATHS.planner);
    await squad(page).getByRole("button", { name: /^Add a goalkeeper/ }).first().tap();
    const sheet = page.getByRole("dialog", { name: "Add players" });
    await expect(sheet).toBeVisible();
    const keeper = cheapest.players.find((p) => p.position === 1)!;
    await sheet.getByLabel("Search players by name").fill(keeper.name);
    await sheet.getByRole("button", { name: `Add ${keeper.name}`, exact: true }).tap();
    await sheet.getByRole("button", { name: "Done" }).tap();
    await expect(sheet).toBeHidden();
    await expect(onPitch(page, keeper)).toBeVisible();

    const state = startTransfers(cheapest.state, tools.byId);
    await page.goto(`${PATHS.planner}?${encodePlannerState(state, tools.season)}`);
    const out = tools.byId.get(state.starters[0])!;
    await onPitch(page, out).tap();
    await actions(page, out).getByRole("button", { name: "Sell" }).tap();
    const replace = page.getByRole("dialog", { name: `Replace ${out.name}` });
    await expect(replace).toBeVisible();
    await replace.getByRole("button", { name: /^Add / }).first().tap();
    await expect(replace).toBeHidden();
    await expect(squad2(page).getByRole("button", { name: /, new/ })).toBeFocused();
  });

  test("opens a player's figures over the list, and goes back to it", async ({ page }) => {
    await page.goto(PATHS.planner);
    await squad(page).getByRole("button", { name: /^Add a midfielder/ }).first().tap();
    const sheet = page.getByRole("dialog", { name: "Add players" });
    const p = named.filter((q) => q.position === 3 && canHaveView(q, tools)).sort((a, b) => b.points - a.points)[0];
    await sheet.getByLabel("Search players by name").fill(p.name);
    const open = sheet.getByRole("button", { name: `Your view of ${p.name}`, exact: true });
    await open.tap();
    const form = page.getByRole("dialog", { name: `Your view of ${p.name}` });
    await form.getByLabel("Expected points", { exact: true }).fill("9.5");
    await form.getByRole("button", { name: "Use my figures" }).tap();
    await expect(form).toBeHidden();
    await expect(sheet).toContainText(`9.5 expected pts (yours, site ${p.xp!.toFixed(1)})`);
    await expect(open).toBeFocused();
  });
});

test("the comparison puts two players side by side", async ({ page }) => {
  await page.goto(PATHS.compare);
  const two = dearest.players.slice(0, 2);
  for (const p of two) await pick(page, p, "Compare");
  const table = page.getByRole("region", { name: "Comparison" }).getByRole("table");
  for (const p of two) await expect(table.getByRole("columnheader", { name: p.name })).toBeVisible();
  // A header and a value for each of them in every row of figures.
  const price = table.getByRole("row").filter({ has: page.getByRole("rowheader", { name: /price/i }) }).first();
  await expect(price.getByRole("cell")).toHaveCount(2);
  // The site's estimates sit beside the season's figures, with the way to their record.
  const expected = table.getByRole("row").filter({ has: page.getByRole("rowheader", { name: /^Expected points\s*In Gameweek/ }) });
  await expect(expected.getByRole("cell").first()).toContainText(two[0].xp!.toFixed(1));
  await expect(page.getByRole("link", { name: "how these are made and how they have done" })).toHaveAttribute("href", PATHS.projections);
});

test("Elite teams compares the squad saved by the planner", async ({ page }) => {
  await page.goto(PATHS.creatorTeams);
  const section = page.getByRole("region", { name: /your squad against/i });
  await section.getByRole("button", { name: "Compare my squad" }).click();
  await expect(section).toContainText("No squad is saved in this browser yet");

  await section.getByRole("link", { name: /squad planner/i }).click();
  for (const p of dearest.players.slice(0, 2)) await pick(page, p, "Add");
  await expect(inSquad(page, dearest.players[1])).toBeVisible();

  await (await menuLink(page, "Experts", "Elite managers' teams")).click();
  await section.getByRole("button", { name: "Compare my squad" }).click();
  await expect(section).toContainText("of your 2 players are in most of these teams");
  await expect(section).toContainText("It has 2 of 15 players");
});

// ─── The saved squad on other pages ─────────────────────────────────────────

/** What the API answers for a team made of `state`'s players. */
function teamAnswer(state: PlannerState, extra: object = {}) {
  const picks = [...state.starters, ...state.squad.filter((id) => !state.starters.includes(id))];
  return { id: 42, team: "Sample United", season: tools.season, gameweek, squadGameweek: gameweek, freeHit: false, chip: null, picks, captain: picks[3], vice: picks[4], bank: 17, value: 1000, transfers: 0, cost: 0, ...extra };
}
const keepSquad = (page: Page, saved: object) => page.addInitScript((text) => localStorage.setItem("fplstats-planner", text), JSON.stringify(saved));

test("the home page has one line for a visitor with no squad, and fetches nothing for it", async ({ page }) => {
  const asked: string[] = [];
  page.on("request", (request) => asked.push(new URL(request.url()).pathname));
  await page.goto(PATHS.home);
  const main = page.getByRole("main");
  await expect(main.getByText("Import your team and this page will show")).toBeVisible();
  await expect(main.getByRole("heading", { name: "Your squad" })).toBeHidden();
  await page.waitForLoadState("networkidle");
  expect(asked).not.toContain("/tools/data.json");
});

for (const width of [390, 800, 1440]) {
  test(`the home page shows a saved squad at ${width} px, and nothing moves when it arrives`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    const state = { ...dearest.state, captain: dearest.state.starters[4] };
    await keepSquad(page, {
      season: tools.season,
      search: encodePlannerState(state, tools.season),
      at: "2026-08-01T10:00:00Z",
      prices: state.squad.map((id) => [id, tools.byId.get(id)!.price - 1]),
    });
    let answer = () => {};
    const held = new Promise<void>((resolve) => (answer = resolve));
    await page.route("**/tools/data.json*", async (route) => {
      await held;
      return route.fallback();
    });
    await page.goto(PATHS.home);
    const card = page.getByRole("region", { name: HOME_SQUAD });
    const next = page.getByRole("heading", { name: /^The story of/ });
    await expect(card.getByText("Loading your squad")).toBeVisible();
    await expect(page.getByText("Import your team and this page")).toBeHidden();
    const top = async () => (await next.boundingBox())!.y;
    await page.evaluate(() => document.fonts.ready);
    const before = await top();
    answer();
    await expect(card.getByRole("definition").first()).toHaveText(expectedTotal(state, tools.byId)!.points.toFixed(1));
    await expect(card.getByText("Price changes")).toBeVisible();
    await expect(card).toContainText("+£1.5m");
    await expect(card).toContainText(/Saved on 1 Aug, before the Gameweek \d+ deadline/);
    expect(await top()).toBe(before);
    await expect(card.getByRole("link")).toHaveCount(1);
    await expect(card.getByRole("link", { name: "Open the planner" })).toHaveAttribute("href", PATHS.planner);
  });
}

test("the home page holds the countdown's room, so nothing moves when it starts", async ({ page }) => {
  let release = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  await page.route(/\/_next\/.*\.js(\?|$)/, async (route) => {
    await held;
    await route.continue();
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(PATHS.home, { waitUntil: "commit" });
  const heading = page.getByRole("main").getByRole("heading", { level: 2 }).filter({ visible: true }).first();
  await expect(heading).toBeVisible();
  // Not document.fonts.ready: in WebKit that waits for the scripts too.
  await page.waitForFunction(() => [...document.fonts].some((font) => font.status === "loaded"));
  const countdown = page.getByRole("main").getByText(/ to go$|^Deadline passed$/).first();
  await expect(countdown).toBeHidden();
  const top = async () => (await heading.boundingBox())!.y;
  const before = await top();
  release();
  await expect(countdown).toBeVisible();
  expect(await top()).toBe(before);
});

test("the home page explains a saved squad it can't use", async ({ page }) => {
  const search = encodePlannerState(dearest.state, tools.season);
  const save = (saved: object) => page.evaluate((text) => localStorage.setItem("fplstats-planner", text), JSON.stringify(saved));
  await page.goto(PATHS.home);
  await save({ season: "2025-26", search });
  await page.reload();
  await expect(page.getByText("The squad saved here is from another season.")).toBeVisible();
  await save({ season: tools.season, search: encodePlannerState(addPlayer(EMPTY_STATE, dearest.players[0].id, tools.byId), tools.season) });
  await page.reload();
  await expect(page.getByText("Your saved squad isn't full yet.")).toBeVisible();
  // One of the fifteen isn't in this season's data.
  await save({ season: tools.season, search: search.replace(String(dearest.players[14].id), "999999") });
  await page.reload();
  await expect(page.getByRole("region", { name: HOME_SQUAD })).toContainText("1 player in the squad saved here isn't in this season's data any more");
});

test("Elite teams imports a squad on the page, and gives the old one back", async ({ page }) => {
  await page.route("**/api/team/42", (route) => route.fulfill({ json: teamAnswer(cheapest.state) }));
  await page.goto(PATHS.creatorTeams);
  const section = page.getByRole("region", { name: /your squad against/i });
  await section.getByRole("button", { name: "Compare my squad" }).click();
  await section.getByLabel("FPL team id or team link").fill("42");
  await section.getByRole("button", { name: "Load my team" }).click();
  await expect(section.getByRole("heading", { name: "Sample United is loaded" })).toBeFocused();
  await expect(section).toContainText("of your 15 players are in most of these teams");
  await expect(section.getByRole("button", { name: "Undo" })).toHaveCount(0);

  // The planner has it, with the team as FPL showed it.
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem("fplstats-planner")!));
  expect(saved.team).toMatchObject({ gameweek, cost: 0 });
  await page.goto(PATHS.planner);
  await expect(inSquad(page, cheapest.players[0])).toBeVisible();

  // Another import can be taken back.
  await page.route("**/api/team/43", (route) => route.fulfill({ json: teamAnswer(dearest.state, { id: 43, team: "Other Rovers" }) }));
  await page.goto(PATHS.creatorTeams);
  await section.getByRole("button", { name: "Compare my squad" }).click();
  await section.getByRole("button", { name: "Enter your team id" }).click();
  await section.getByLabel("FPL team id or team link").fill("43");
  await section.getByRole("button", { name: "Load my team" }).click();
  await expect(section).toContainText("Other Rovers took the place of the squad you had saved");
  await section.getByRole("button", { name: "Undo" }).click();
  await expect(section.getByRole("heading", { name: "Other Rovers is loaded" })).toHaveCount(0);
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem("fplstats-planner")!).search)).toBe(saved.search);
});

test("Top managers compares a squad with both groups, even when the browser keeps nothing", async ({ page }) => {
  await page.addInitScript(() => {
    Storage.prototype.getItem = Storage.prototype.setItem = () => {
      throw new Error("blocked");
    };
  });
  await page.route("**/api/team/42", (route) => route.fulfill({ json: teamAnswer(dearest.state) }));
  await page.goto(PATHS.topManagers);
  const section = page.getByRole("region", { name: "Your squad against theirs" });
  await section.getByRole("button", { name: "Compare my squad" }).click();
  await section.getByLabel("FPL team id or team link").fill("42");
  await section.getByRole("button", { name: "Load my team" }).click();
  await expect(section).toContainText("of your 15 players are in most of the proven managers' teams");
  await expect(section).toContainText("your squad is forgotten when you leave the page");
  await section.getByRole("button", { name: "The top 1,000" }).click();
  await expect(section).toContainText("of your 15 players are in most of the top 1,000's teams");
});

// ─── Seasons ────────────────────────────────────────────────────────────────

test("the addresses pages had before the season was in them lead to the same page", async ({ page }) => {
  for (const [old, now] of [
    [`/players/${player.id}/`, playerPath(player)],
    [`/matches/${matchId}/`, matchPath(season, matchId)],
    [`/gameweeks/${gameweek}/#results`, `${gameweekPath(season, gameweek)}#results`],
  ]) {
    await page.goto(old);
    await expect(page).toHaveURL(now);
    await expect(page.getByRole("heading", { level: 1 })).toHaveCount(1);
  }
});

test("a squad or link from another season is explained, not loaded", async ({ page }) => {
  const squadLink = encodePlannerState(addPlayer(EMPTY_STATE, tools.players[0].id, tools.byId), "2025-26");
  await page.goto(`${PATHS.planner}?${squadLink}`);
  await expect(page.getByText("That link is from another season")).toBeVisible();
  // The planner tidies the address and saves its own empty squad in one step, just after it shows: not before the next line, or that is overwritten.
  await expect(page).toHaveURL(PATHS.planner);

  await page.evaluate((saved) => localStorage.setItem("fplstats-planner", saved), JSON.stringify({ season: "2025-26", search: squadLink }));
  await page.goto(PATHS.planner);
  await expect(page.getByText("The squad saved in this browser is from the 2025/26 season")).toBeVisible();
  await expect(squad(page)).toContainText("0 of 11 starting");
  // Looking doesn't wipe it.
  expect(await page.evaluate(() => localStorage.getItem("fplstats-planner"))).toContain("2025-26");

  // An id kept from last season would be a stranger's team.
  await page.evaluate(() => localStorage.setItem("fplstats-team-id", "123@2025-26"));
  await page.goto(PATHS.rivals);
  await expect(page.getByLabel("FPL team id")).toHaveValue("");
});

test("the chip planner values a squad's chips, remembers the ones played and shows what is known for the rest", async ({ page }) => {
  const start: PlannerState = { ...startTransfers(cheapest.state, tools.byId), bank: 100, freeTransfers: 1 };
  const state = decodePlannerState(encodePlannerState(start, tools.season), tools.byId).state;
  const input = planInput({ ...state, chip: "none" }, tools)!;
  const quick = quickValues(input);
  const gameweeks = tools.projections!.gameweeks;
  const loaded: string[] = [];
  page.on("request", (request) => loaded.push(request.url()));
  await page.goto(`${PATHS.chips}?${encodePlannerState(start, tools.season)}`);

  await expect(page.getByRole("region", { name: "Your squad", exact: true })).toContainText("The squad in this page's link");
  const boost = page.getByRole("region", { name: "Bench Boost", exact: true });
  const tiles = boost.getByRole("listitem").filter({ hasText: /^GW\d+/ });
  // The page's sums are the test's own: the bench's expected points, gameweek by gameweek.
  for (const q of quick) await expect(tiles.nth(q.week)).toContainText(`GW${gameweeks[q.week]}+${q.bench.toFixed(1)}`);
  const triple = page.getByRole("region", { name: "Triple Captain", exact: true });
  await expect(triple).toContainText(`+${quick[0].captain.toFixed(1)}${tools.byId.get(quick[0].lineup.captain)!.name}`);

  // A chip that has been played has no figure in its set's gameweeks, and the tick is kept in the browser.
  const left = page.getByRole("region", { name: "Chips you have left" });
  await left.getByRole("checkbox", { name: /^Bench Boost/ }).check();
  await expect(tiles.first()).toContainText("Played");
  await expect(boost).toContainText("Played");
  await page.reload();
  await expect(left.getByRole("checkbox", { name: /^Bench Boost/ })).toBeChecked();
  await expect(left.getByRole("checkbox", { name: /^Free Hit/ })).not.toBeChecked();

  // Free Hit and Wildcard have no figure in points (the search didn't hold up when tested), and its worker is never loaded.
  await page.waitForLoadState("networkidle");
  expect(loaded.filter((url) => /worker/.test(url))).toEqual([]);
  expect(CHIP_SEARCH_SHOWN).toBe(false);
  const hit = page.getByRole("region", { name: "Free Hit", exact: true });
  await expect(hit).toContainText("No figure in points");
  await expect(hit.getByRole("listitem").filter({ hasText: /^GW\d+/ }).first()).toContainText(/^GW\d+\d+with no match/);
  await expect(page.getByRole("button", { name: /Work out/ })).toHaveCount(0);
  const wildcard = page.getByRole("region", { name: "Wildcard", exact: true });
  await expect(wildcard).toContainText("Flagged now");
  await expect(wildcard.getByRole("link", { name: "How it was tested" })).toHaveAttribute("href", "#chips-method");

  // Later gameweeks are compared on what FPL's list says, and a gameweek with nothing announced says so.
  const ahead = page.getByRole("group", { name: "Every gameweek still to come for your squad" });
  await expect(ahead.getByRole("row").filter({ hasText: `Gameweek ${gameweeks[0]}` }).first()).toBeVisible();
  await expect(ahead).toContainText("None announced. Not yet known");
});

test("the chip planner shows a labelled example without a squad, and takes a team's chips from an import", async ({ page }) => {
  const { state } = cheapest;
  const order = [...state.starters, ...state.squad.filter((id) => !state.starters.includes(id))];
  const answer = { id: 42, team: "Sample United", season: tools.season, gameweek: 3, squadGameweek: 3, freeHit: false, chip: null, picks: order, captain: order[3], vice: order[4], bank: 17, value: 1000, transfers: 0, cost: 0 };
  await page.route("**/api/team/42", (route) => route.fulfill({ json: { ...answer, chips: [["bboost", 1], ["wildcard", 3]] } }));

  await page.goto(PATHS.chips);
  await expect(page.getByRole("region", { name: "No squad yet." })).toContainText("Everything below is worked out for the 15 most-owned players");
  await expect(page.getByRole("heading", { name: /chip by chip/ })).toContainText("Example squad");
  await expect(page.getByRole("region", { name: "Bench Boost", exact: true }).getByRole("listitem").filter({ hasText: /^GW\d+/ }).first()).toContainText(/\+\d+\.\d/);

  const box = page.getByRole("region", { name: "Import your team" });
  await box.getByLabel("FPL team id or team link").fill("42");
  await box.getByRole("button", { name: "Load my team" }).click();
  await expect(page.getByRole("region", { name: "Your squad", exact: true })).toContainText("Sample United, as it was at the last deadline");
  await expect(page.getByRole("heading", { name: /chip by chip/ })).not.toContainText("Example squad");
  const left = page.getByRole("region", { name: "Chips you have left" });
  await expect(left.getByRole("checkbox", { name: /^Bench Boost/ })).toBeChecked();
  await expect(left.getByRole("checkbox", { name: /^Wildcard/ })).toBeChecked();
  await expect(left.getByRole("checkbox", { name: /^Triple Captain/ })).not.toBeChecked();
  await expect(left).toContainText("Ticked from Sample United's history on FPL");
  // The planner had no squad, so the import is kept for it too.
  expect(await page.evaluate(() => localStorage.getItem("fplstats-planner"))).toContain(String(order[0]));
});

test("the captain comparison sets two or three of a saved squad's players side by side and recommends nobody", async ({ page }) => {
  const start: PlannerState = { ...startTransfers(cheapest.state, tools.byId), bank: 100, freeTransfers: 1 };
  const saved = JSON.stringify({ season: tools.season, search: encodePlannerState({ ...start, captain: null }, tools.season) });
  await page.addInitScript((text) => localStorage.setItem("fplstats-planner", text), saved);
  await page.goto(PATHS.captain);
  await expect(page.getByRole("region", { name: "Your squad", exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: /captain options/ })).not.toContainText("Example squad");

  // In order of the site's own expected points, the first two side by side.
  const options = page.getByRole("region", { name: /captain options/ });
  const list = options.getByRole("listitem").filter({ has: page.getByRole("button", { name: /^Compare / }) });
  const best = start.squad.map((id) => tools.byId.get(id)!).sort((a, b) => (b.xp ?? 0) - (a.xp ?? 0) || b.selected - a.selected || a.id - b.id)[0];
  await expect(list.first()).toContainText(best.name);
  const table = options.getByRole("table", { name: /side by side/ });
  await expect(table.getByRole("columnheader")).toHaveCount(2);
  await expect(table).toContainText((best.xp ?? 0).toFixed(1));

  // A third joins by keyboard, a fourth can't, and taking one out makes room.
  const toggles = options.getByRole("button", { name: /^Compare / });
  await toggles.nth(2).focus();
  await page.keyboard.press("Enter");
  await expect(table.getByRole("columnheader")).toHaveCount(3);
  await expect(toggles.nth(3)).toBeDisabled();
  await toggles.first().click();
  await expect(table.getByRole("columnheader")).toHaveCount(2);
  await expect(toggles.nth(3)).toBeEnabled();
  await options.getByRole("button", { name: /^Show the other/ }).click();
  await expect(list).toHaveCount(15);
  await expect(options).toContainText("That is an order, not a recommendation");
});

test("the captain comparison shows a labelled example, then an imported team with its captain", async ({ page }) => {
  const { state } = cheapest;
  const order = [...state.starters, ...state.squad.filter((id) => !state.starters.includes(id))];
  const answer = { id: 42, team: "Sample United", season: tools.season, gameweek: 3, squadGameweek: 3, freeHit: false, chip: null, picks: order, captain: order[10], vice: order[4], bank: 17, value: 1000, transfers: 0, cost: 0 };
  await page.route("**/api/team/42", (route) => route.fulfill({ json: answer }));
  await page.goto(PATHS.captain);
  const heading = page.getByRole("heading", { name: /captain options/ });
  await expect(heading).toContainText("Example squad");
  const box = page.getByRole("region", { name: "Import your team" });
  await box.getByLabel("FPL team id or team link").fill("42");
  await box.getByRole("button", { name: "Load my team" }).click();
  await expect(heading).not.toContainText("Example squad");
  await expect(page.getByRole("table", { name: /side by side/ })).toContainText("your captain now");
  expect(await page.evaluate(() => localStorage.getItem("fplstats-planner"))).toContain(String(order[0]));
});

// ─── Charts, 404 and XML ────────────────────────────────────────────────────

test("a player's chart shows a gameweek's figures on hover and by keyboard", async ({ page }) => {
  await page.goto(playerPath(player));
  const chart = page.getByRole("slider", { name: /^points/i }).first();
  await chart.scrollIntoViewIfNeeded();
  const first = Number(await chart.getAttribute("aria-valuemin"));
  const last = Number(await chart.getAttribute("aria-valuenow"));
  // The readout over the chart names the latest gameweek until another is pointed at.
  const readout = (gameweek: number) =>
    page.getByRole("region", { name: /^points/i }).getByText(`GW${gameweek}`, { exact: true });
  await expect(readout(last)).toBeVisible();

  await chart.hover({ position: { x: 2, y: 20 } });
  await expect(readout(first)).toBeVisible();
  await page.mouse.move(0, 0);
  await expect(readout(last)).toBeVisible();

  await chart.focus();
  await chart.press("ArrowLeft");
  await expect(chart).toHaveAttribute("aria-valuenow", String(last - 1));
  await expect(readout(last - 1)).toBeVisible();
  await chart.press("Escape");
  await expect(readout(last)).toBeVisible();
});

// ─── The band and the figure strip ──────────────────────────────────────────

test("the figure strip straddles the band's lower edge, on a phone too", async ({ page }) => {
  const pages: [string, RegExp][] = [
    [PATHS.home, /^Best so far$/],
    [gameweekPath(season, gameweek), /^Average$/],
    [playerPath(player), /^Per game$/],
  ];
  for (const size of [{ width: 1280, height: 900 }, { width: 390, height: 844 }]) {
    await page.setViewportSize(size);
    for (const [path, label] of pages) {
      await page.goto(path);
      // The strip is the list that holds this label; the band is the part of the page that holds the h1 and not the strip.
      const overlap = await page
        .getByRole("term")
        .filter({ hasText: label })
        .first()
        .evaluate((term) => {
          const strip = term.closest("dl")!;
          let band: Element = document.querySelector("h1")!;
          while (band.parentElement && !band.parentElement.contains(strip)) band = band.parentElement;
          const [top, bottom] = [strip.getBoundingClientRect(), band.getBoundingClientRect()].map((box, i) => (i ? box.bottom : box.top));
          return { into: bottom - top, below: strip.getBoundingClientRect().bottom - bottom };
        });
      // Part of it on the grass, part of it on the page.
      expect(overlap.into, `${path} at ${size.width}: on the band`).toBeGreaterThan(40);
      expect(overlap.below, `${path} at ${size.width}: below the band`).toBeGreaterThan(10);
    }
  }
});

test("an unknown address shows the 404 page", async ({ page, problems }) => {
  problems.allowMissing("/no-such-page/");
  const response = await page.goto("/no-such-page/");
  expect(response?.status()).toBe(404);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(/not found/i);
  await page.getByRole("main").getByRole("link", { name: "Players" }).click();
  await expect(page).toHaveURL(PATHS.players);
});

test("the feed and the sitemap are valid XML", async ({ page, request }) => {
  for (const [path, root, entry] of [
    [FEED_PATH, "rss", "item"],
    ["/sitemap.xml", "urlset", "url"],
  ]) {
    const response = await request.get(path);
    expect(response.status(), path).toBe(200);
    const parsed = await page.evaluate(
      ([xml, tag]) => {
        const doc = new DOMParser().parseFromString(xml, "application/xml");
        return {
          error: doc.querySelector("parsererror")?.textContent ?? null,
          root: doc.documentElement.tagName,
          entries: doc.getElementsByTagName(tag).length,
        };
      },
      [await response.text(), entry],
    );
    expect(parsed, path).toMatchObject({ error: null, root });
    expect(parsed.entries, `${path}: entries`).toBeGreaterThan(0);
  }
});

test("the expected points table sorts by a column", async ({ page }) => {
  await page.goto(PATHS.projections);
  const table = page.getByRole("table", { name: /Expected points for Gameweek/ });
  const rows = table.locator("tbody tr");
  await expect(rows).toHaveCount(50);
  const chances = async () => (await rows.locator("td:nth-child(6)").allTextContents()).map((text) => parseInt(text, 10));
  await table.getByRole("button", { name: "Start chance" }).click();
  await expect(table.getByRole("columnheader", { name: "Start chance" })).toHaveAttribute("aria-sort", "descending");
  const down = await chances();
  expect(down).toEqual([...down].sort((a, b) => b - a));
  await table.getByRole("button", { name: "Start chance" }).click();
  await expect(table.getByRole("columnheader", { name: "Start chance" })).toHaveAttribute("aria-sort", "ascending");
  const up = await chances();
  expect(up).toEqual([...up].sort((a, b) => a - b));
  await expect(page.getByRole("heading", { name: "The record so far" })).toBeVisible();
});

test("the live table fits a phone and shows the figure it is sorted by", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(PATHS.live);
  const table = page.getByRole("table", { name: "Players this gameweek" });
  const headers = () => table.getByRole("columnheader").allInnerTexts();
  expect(await headers()).toHaveLength(4);
  await page.getByLabel("Sort by").selectOption({ label: "Minutes" });
  await expect(table.getByRole("columnheader", { name: "Min" })).toHaveAttribute("aria-sort", "descending");
  expect(await headers()).toHaveLength(4);
  expect(await table.evaluate((t) => t.parentElement!.scrollWidth - t.parentElement!.clientWidth)).toBeLessThanOrEqual(0);
});

test("Second opinions narrows to the players its sources disagree on, and sorts by one source", async ({ page }) => {
  await page.goto(PATHS.opinions);
  const table = page.getByRole("table", { name: /How each source reads players/ });
  const rows = table.locator("tbody tr");
  const all = await rows.count();
  const filter = page.getByRole("button", { name: "Sources disagree" });
  await filter.click();
  await expect(filter).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("status")).toContainText(`of ${all} players`);
  const kept = await rows.count();
  expect(kept).toBeGreaterThan(0);
  expect(kept).toBeLessThan(all);
  // Each row left has a source on each side (the level is in the cell's text for screen readers).
  for (const text of await rows.allTextContents()) {
    expect(text).toContain(", high");
    expect(text).toContain(", low");
  }
  await filter.click();
  await expect(rows).toHaveCount(all);

  await table.getByRole("button", { name: "Crowd" }).click();
  await expect(table.getByRole("columnheader", { name: "Crowd" })).toHaveAttribute("aria-sort", "descending");
  const owned = (await rows.locator("td:last-child").allTextContents()).map(parseFloat);
  expect(owned).toEqual([...owned].sort((a, b) => b - a));
});

test.describe("the watchlist", () => {
  const { web_name: name } = player;
  const star = (page: Page) => page.getByRole("button", { name: "Watch", exact: true });

  test("keeps a player starred on his page, shows what changed, and offers a way back", async ({ page }) => {
    await page.goto(PATHS.watchlist);
    await expect(page.getByText("No players on your watchlist yet.")).toBeVisible();

    await page.goto(playerPath(player));
    await expect(star(page)).toHaveAttribute("aria-pressed", "false");
    await star(page).click();
    await expect(star(page)).toHaveAttribute("aria-pressed", "true");
    await page.reload();
    await expect(star(page)).toHaveAttribute("aria-pressed", "true");

    // As if he had been added when he cost £0.2m less and was injured.
    await page.evaluate(() => {
      const [key] = Object.keys(localStorage).filter((k) => k.endsWith("watchlist"));
      const saved = JSON.parse(localStorage.getItem(key)!);
      saved.players[0][4] -= 2;
      saved.players[0][5] = "injured";
      localStorage.setItem(key, JSON.stringify(saved));
    });
    await page.goto(PATHS.watchlist);
    await expect(page.getByRole("heading", { name })).toBeVisible();
    await expect(page.getByText("+£0.2m")).toBeVisible();
    await expect(page.getByText("was injured")).toBeVisible();
    expect(await page.getByRole("link", { name: `Compare ${name}` }).getAttribute("href")).toContain(`ids=${player.id}`);

    await page.getByRole("button", { name: `Watch ${name}` }).click();
    await expect(page.getByRole("heading", { name })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Undo" })).toBeFocused();
    await page.getByRole("button", { name: "Undo" }).click();
    await expect(page.getByText("+£0.2m")).toBeVisible();
  });

  test("filters the players table, and works when the browser blocks storage", async ({ page }) => {
    await page.addInitScript(() => Object.defineProperty(window, "localStorage", { get: () => { throw new Error("blocked"); } }));
    await page.goto(PATHS.players);
    const only = page.getByRole("button", { name: "Watched only" });
    await only.click();
    await expect(page.getByText("You aren't watching anyone yet.")).toBeVisible();
    await only.click();
    const first = page.getByRole("row").nth(1).getByRole("button", { name: /^Watch / });
    const label = await first.getAttribute("aria-label");
    await first.click();
    await expect(first).toHaveAttribute("aria-pressed", "true");
    await only.click();
    await expect(page.getByRole("row")).toHaveCount(2);
    await expect(page.getByRole("button", { name: label!, exact: true })).toHaveAttribute("aria-pressed", "true");
  });

  test("stars a player from the planner's list", async ({ page, isMobile }) => {
    await page.goto(PATHS.planner);
    if (isMobile) await squad(page).getByRole("button", { name: /^Add a midfielder/ }).first().click();
    const button = page.getByRole("button", { name: /^Watch / }).first();
    await button.click();
    await expect(button).toHaveAttribute("aria-pressed", "true");
  });

  test("has 44 px stars on a phone", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(PATHS.players);
    const box = await page.getByRole("button", { name: /^Watch / }).first().boundingBox();
    expect(box!.width).toBeGreaterThanOrEqual(44);
    expect(box!.height).toBeGreaterThanOrEqual(44);
  });
});

test("a first visit: the home page says what the site is, the menu opens on the tools, and the words are explained", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 664 });
  await page.goto(PATHS.home);
  await expect(page.getByText("Free Fantasy Premier League stats and tools")).toBeInViewport();
  await expect(page.getByRole("region", { name: "Get your team ready" }).getByRole("link", { name: "Open my league" })).toHaveAttribute("href", PATHS.rivals);

  await page.getByRole("button", { name: "More", exact: true }).click();
  const menu = page.getByRole("navigation", { name: "Main" });
  for (const name of ["Squad planner", "Mini-league hub"]) await expect(menu.getByRole("link", { name, exact: true })).toBeInViewport({ ratio: 1 });

  await page.goto(playerPath(player));
  await page.getByRole("link", { name: "What the words mean" }).click();
  await expect(page.getByRole("heading", { name: "What the words mean" })).toBeInViewport();
  await expect(page.getByRole("region", { name: "What the words mean" })).toContainText("xGI is the two added up");
});

test("the planner keeps the picked player's buttons in sight, with his shirt, and says a plan is only a plan", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 640 });
  await page.goto(`${PATHS.planner}?${encodePlannerState({ ...dearest.state, mode: "transfers" }, tools.season)}`);
  const squadHeading = page.getByRole("heading", { name: "Your squad after transfers" });
  // A goalkeeper at the top of the pitch, a forward near its foot and a substitute.
  const { starters, squad: all } = dearest.state;
  const picked = [starters.find((id) => tools.byId.get(id)!.position === 1)!, starters.find((id) => tools.byId.get(id)!.position === 4)!, all.find((id) => !starters.includes(id))!].map((id) => tools.byId.get(id)!);
  for (const [width, p] of [390, 320].flatMap((w) => picked.map((p) => [w, p] as const))) {
    await page.setViewportSize({ width, height: 640 });
    await squadHeading.evaluate((el) => el.scrollIntoView({ block: "start" }));
    const shirt = onPitch(page, p);
    await shirt.click();
    const bar = actions(page, p);
    for (const name of [/^Sell/, /^(Bench|Start)$/]) await expect(bar.getByRole("button", { name })).toBeInViewport({ ratio: 1 });
    // The bar covers neither the shirt nor the phone's tab bar.
    await expect
      .poll(async () => {
        const [s, b, t] = await Promise.all([shirt, bar, page.getByRole("navigation", { name: "Shortcuts" })].map((l) => l.boundingBox()));
        return s!.y + s!.height <= b!.y + 1 && b!.y + b!.height <= t!.y;
      })
      .toBe(true);
    await shirt.click();
  }

  await onPitch(page, picked[1]).click();
  await actions(page, picked[1]).getByRole("button", { name: /^Sell/ }).click();
  await page.getByRole("dialog", { name: /^Replace/ }).getByRole("button", { name: "Done" }).click();
  await expect(page.getByRole("region", { name: "Your transfer", exact: true })).toContainText("This is only a plan");

  // A name typed for an id: what is wrong is said where a phone shows it, on each page that asks.
  await page.setViewportSize({ width: 390, height: 640 });
  for (const [path, button] of [[PATHS.planner, "Load my team"], [PATHS.rivals, "Find my leagues"], [PATHS.season, "Review my season"]] as const) {
    await page.evaluate(() => localStorage.clear());
    await page.goto(path);
    await page.getByLabel(/^FPL team id/).fill("My team");
    await page.getByRole("button", { name: button }).click();
    await expect(page.getByRole("alert").filter({ hasText: "It's a number, not your team's name" })).toBeInViewport({ ratio: 1 });
  }
});

test("how points work opens with FPL's rules, which fit a small phone, and labels the evidence as a check", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto(PATHS.points);
  const rules = page.getByRole("region", { name: "FPL's scoring rules, 2026/27" });
  await expect(rules.getByRole("row", { name: /^Plays 60 minutes or more/ })).toContainText("+2");
  await expect(rules.getByRole("row", { name: /^Goal / }).getByRole("cell")).toHaveText(["+10", "+6", "+5", "+4"]);
  await expect(rules).not.toContainText("Some points don't fit");
  const fits = await rules.getByRole("table").evaluate((t) => t.getBoundingClientRect().right <= t.closest("section")!.getBoundingClientRect().right);
  expect(fits, "the table runs out of its card").toBe(true);

  const check = page.getByRole("region", { name: "The check: what FPL's points show" });
  await expect(check).toContainText(/(\S+) of Gameweek \d+'s \1 lines give exactly the points in the rules above/);
  expect((await check.boundingBox())!.y).toBeGreaterThan((await rules.boundingBox())!.y);
  await page.getByRole("link", { name: "the words", exact: true }).click();
  await expect(page.getByRole("heading", { name: "What the words mean" })).toBeInViewport();
});
