// The pages that update during a match, with an answer from /api/live made
// from recorded data (test/live-sample.ts): gameweek 4, its first match in
// play and its second at full time. The build is from before it, so this is
// also a gameweek starting between two builds. No request leaves the machine.

import type { Page } from "@playwright/test";
import { PATHS, matchPath } from "../src/lib/site";
import { projectedPoints } from "../src/lib/stats/live";
import { packLiveFeed, unpackLiveFeed, type LiveFeed } from "../src/lib/stats/live-feed";
import { sampleGameweek } from "../test/live-sample";
import { addBlockReason, addPlayer, EMPTY_STATE, encodePlannerState } from "../src/lib/stats/tools";
import { gameweek, loadTools, season } from "./site";
import { expect, test } from "./test";

const MINUTE = 60_000;
const GW = gameweek + 1;
const recorded = sampleGameweek(GW, ["live", "full-time", ...Array(8).fill("upcoming")]);
const [playing] = recorded.fixtures;

/** The sample season's answer at `now`, as if the first match had kicked off 67 minutes ago. `more` goals have gone in for the home side since. */
function feedAt(now: number, more = 0): LiveFeed {
  const starts = [-67, -130, ...Array(8).fill(24 * 60)] as number[];
  const fixtures = recorded.fixtures.map((f, i) => ({
    ...f,
    kickoff_time: new Date(Math.floor((now + starts[i] * MINUTE) / 1000) * 1000).toISOString(),
    team_h_score: i === 0 ? f.team_h_score! + more : f.team_h_score,
  }));
  return { ...packLiveFeed({ ...recorded, fixtures, fetchedAt: now - 20_000 }), season, sentAt: now };
}

/** Answers /api/live with a match in play; the first match has one more goal from the second answer on. */
async function serveLive(page: Page) {
  let asked = 0;
  await page.route("**/api/live", (route) => route.fulfill({ json: feedAt(Date.now(), asked++ === 0 ? 0 : 1) }));
  return () => asked;
}

const goals = playing.team_h_score!;
const away = playing.team_a_score!;

test("the live page follows a match in play without a reload", async ({ page }) => {
  await page.clock.install();
  const asked = await serveLive(page);
  await page.goto(PATHS.live);
  const figures = page.getByLabel(`Gameweek ${GW} so far`);
  await expect(figures).toBeVisible();
  await expect(page.getByText("Live, updated")).toBeVisible();
  await expect(page.getByText(/^\d+ seconds ago$/)).toBeVisible();

  const card = page.getByRole("article").filter({ hasText: "Live · 67′" });
  await expect(card).toHaveCount(1);
  await expect(card).toContainText("Provisional bonus (from BPS so far)");
  await expect(card.getByRole("link", { name: /Match stats/ })).toHaveAttribute("href", matchPath(season, playing.id));
  await expect(card.getByRole("heading", { level: 4 })).toContainText(`${goals}– to ${away}`);
  const table = page.getByRole("table", { name: "Players this gameweek" });
  await expect(table.getByRole("columnheader", { name: "Proj." })).toHaveAttribute("aria-sort", "descending");

  // A goal: the next answer is about a minute later.
  await page.clock.runFor(60_000);
  await expect(card.getByRole("heading", { level: 4 })).toContainText(`${goals + 1}– to ${away}`);
  expect(asked()).toBe(2);
});

test("the home page's scores go live in place", async ({ page }) => {
  await serveLive(page);
  let answer = () => {};
  const held = new Promise<void>((resolve) => (answer = resolve));
  await page.route("**/api/live", async (route) => {
    await held;
    return route.fallback();
  });
  await page.goto(PATHS.home);
  const scores = page.getByRole("region", { name: /Gameweek \d+ scores/ });
  await expect(scores.getByRole("heading")).toHaveText(`Gameweek ${gameweek} scores`);
  await scores.scrollIntoViewIfNeeded();
  const height = async () => (await scores.boundingBox())!.height;
  const before = await height();
  answer();
  await expect(scores.getByRole("heading")).toHaveText(`Gameweek ${GW} scores`);
  await expect(scores.getByRole("listitem").first()).toContainText(/Full time|67′/);
  await expect(scores.getByText(/^Live\. Updated/)).toBeVisible();
  expect(await height()).toBe(before);
});

test("an answer from another season never reaches the pages", async ({ page }) => {
  // A tab left open over the summer: the same ids are other players and matches now.
  await page.route("**/api/live", (route) => route.fulfill({ json: { ...feedAt(Date.now()), season: "2031-32" } }));
  await page.goto(PATHS.live);
  await expect(page.getByText(/Live updates aren't getting through right now/)).toBeVisible();
  await expect(page.getByLabel(`Gameweek ${gameweek} so far`)).toBeVisible();
  await page.goto(matchPath(season, playing.id));
  await expect(page.getByText(/Live updates aren't getting through/)).toBeVisible();
  await expect(page.getByText("Live, 67'")).toHaveCount(0);
});

test("a match's page follows it", async ({ page }) => {
  await serveLive(page);
  await page.goto(matchPath(season, playing.id));
  // Its gameweek has no page yet, so the way back is the list of them.
  await expect(page.getByRole("main").getByRole("link", { name: `Gameweek ${GW}` })).toHaveAttribute("href", PATHS.gameweeks);
  await expect(page.getByRole("heading", { level: 1 })).toContainText(String(goals));
  await expect(page.getByText("Live, 67'")).toBeVisible();
  await expect(page.getByText(/In progress, 67 minutes played/)).toBeVisible();
  await expect(page.getByRole("region", { name: "Bonus points system (BPS)" }).getByRole("row").nth(1)).toContainText("3");
});

test("the pages keep their own figures, and say so, when the live service is down", async ({ page }) => {
  await page.goto(PATHS.live);
  await expect(page.getByText(/Live updates aren't getting through right now/)).toBeVisible();
  await expect(page.getByLabel(`Gameweek ${gameweek} so far`)).toBeVisible();
  await expect(page.getByRole("table", { name: "Players this gameweek" }).getByRole("row").nth(1)).toBeVisible();
  await page.goto(PATHS.home);
  await expect(page.getByRole("region", { name: `Gameweek ${gameweek} scores` })).toContainText("Live updates aren't getting through");
});

test("the live page adds up a saved squad and can show only its players", async ({ page }) => {
  await serveLive(page);
  const { fixtures, live } = unpackLiveFeed(feedAt(Date.now()));
  const points = projectedPoints({ fixtures, live });
  const tools = loadTools();
  // Players who have played, first, so the total is of something.
  const played = new Set(live.elements.filter((e) => e.stats.minutes > 0).map((e) => e.id));
  let state = EMPTY_STATE;
  for (const p of [...tools.players].sort((a, b) => Number(played.has(b.id)) - Number(played.has(a.id)))) {
    if (addBlockReason(state, p.id, tools.byId) === null) state = addPlayer(state, p.id, tools.byId);
  }
  state = { ...state, captain: state.starters.find((id) => played.has(id))! };
  await page.addInitScript((text) => localStorage.setItem("fplstats-planner", text), JSON.stringify({ season, search: encodePlannerState(state, season) }));
  await page.goto(PATHS.live);
  const card = page.getByRole("region", { name: `Your squad in Gameweek ${GW}` });
  const total = [...state.starters, state.captain!].reduce((sum, id) => sum + (points.get(id) ?? 0), 0);
  await expect(card.getByRole("definition").first()).toHaveText(String(total));
  await expect(card).toContainText("counted twice");
  await expect(card).toContainText("Automatic substitutions and the vice-captain don't count");

  const table = page.getByRole("table", { name: "Players this gameweek" });
  const mine = state.squad.filter((id) => played.has(id)).length;
  await page.getByRole("button", { name: `Your squad only (${mine} played)` }).click();
  await expect(table.getByRole("row")).toHaveCount(mine + 1);
  await page.getByRole("button", { name: /^Your squad only/ }).click();
  await expect(table.getByRole("row")).toHaveCount(26);
});

test("the mini-league hub adds up this gameweek's points", async ({ page }) => {
  await serveLive(page);
  const { fixtures, live } = unpackLiveFeed(feedAt(Date.now()));
  const points = projectedPoints({ fixtures, live });
  const ids = live.elements.map((e) => e.id);
  const team = (entry: number, first: number, cost: number) => ({
    entry,
    team: `Team ${entry}`,
    rank: entry,
    total: 900 - entry,
    chip: null,
    cost,
    picks: ids.slice(first, first + 15).map((id, i) => [id, i === 0 ? 2 : i < 11 ? 1 : 0]),
  });
  const you = team(1, 0, 4);
  const league = { id: 5, name: "Sample league", size: 2, rank: 1 };
  await page.route("**/api/entry/1", (route) => route.fulfill({ json: { id: 1, team: "Team 1", manager: "Sam Sample", leagues: [league], publicLeagues: 0 } }));
  await page.route("**/api/rivals?*", (route) => route.fulfill({ json: { gameweek: GW, league, you, rivals: [team(2, 15, 0)], missing: 0 } }));
  await page.route("**/api/league-history?*", (route) => route.fulfill({ json: { gameweek: GW, from: 1, teams: [], missing: 2 } }));
  await page.goto(PATHS.rivals);
  await page.getByLabel("FPL team id").fill("1");
  await page.getByRole("button", { name: /find my leagues/i }).click();
  await page.getByRole("button", { name: /Sample league/ }).click();
  const mine = page.getByRole("region", { name: `Gameweek ${GW} points` }).getByRole("listitem").filter({ hasText: "You" });
  const total = you.picks.reduce((sum, [id, m]) => sum + (points.get(id) ?? 0) * m, -4);
  await expect(mine).toContainText(`${total} points`);
  await expect(mine).toContainText("4-point hit taken off");
});
