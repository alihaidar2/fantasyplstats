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
import { allowClipboard, expect, pastedText, test } from "./test";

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

test("the mini-league hub re-ranks the league while a match is in play", async ({ page }) => {
  await page.clock.install();
  const asked = await serveLive(page);
  const { fixtures, live } = unpackLiveFeed(feedAt(Date.now()));
  const points = projectedPoints({ fixtures, live });
  const of = (id: number) => points.get(id) ?? 0;
  const minutes = new Map(live.elements.map((e) => [e.id, e.stats.minutes]));
  // The second match is at full time: its players who never came on are out, and the rest of the gameweek is still to play.
  const done = [fixtures[1].team_h, fixtures[1].team_a];
  const { players } = loadTools();
  const there = (position: number, on: boolean) => players.filter((p) => p.position === position && done.includes(p.teamId) && (minutes.get(p.id) ?? 0) > 0 === on);
  const elsewhere = (position: number) => players.filter((p) => p.position === position && !done.includes(p.teamId) && !minutes.has(p.id));
  const [keeper, keeper2] = elsewhere(1);
  const backs = elsewhere(2);
  const mids = elsewhere(3);
  const forwards = elsewhere(4);
  const [absent] = there(3, false);
  const [vice, sub] = there(3, true);
  // 4-4-2. The captain never came on, so the armband goes to the vice-captain and the first substitute who played comes on.
  const eleven = [keeper, ...backs.slice(0, 4), absent, vice, mids[0], mids[1], forwards[0], forwards[1]];
  const bench = [keeper2, sub, backs[4], forwards[2]];
  const you = {
    entry: 1,
    team: "Team 1",
    rank: 1,
    total: 9999,
    chip: null,
    cost: 4,
    vice: vice.id,
    picks: [...eleven.map((p) => [p.id, p === absent ? 2 : 1]), ...bench.map((p) => [p.id, 0])],
  };
  // The rival's captain played, and nobody of theirs is out.
  const rival = { entry: 2, team: "Team 2", rank: 2, total: 9999, chip: null, cost: 0, vice: mids[0].id, picks: [...eleven.map((p) => [p === absent ? sub.id : p.id, p === vice ? 2 : 1]), ...bench.map((p) => [p === sub ? mids[2].id : p.id, 0])] };
  const league = { id: 5, name: "Sample league", size: 2, rank: 1 };
  const before = (total: number) => [[GW - 1, 50, 0, total, 0, 0, null]];
  await page.route("**/api/entry/1", (route) => route.fulfill({ json: { id: 1, team: "Team 1", manager: "Sam Sample", leagues: [league], publicLeagues: 0 } }));
  await page.route("**/api/rivals?*", (route) => route.fulfill({ json: { gameweek: GW, league, you, rivals: [rival], missing: 0 } }));
  await page.route("**/api/league-history?*", (route) =>
    route.fulfill({ json: { gameweek: GW, from: 1, missing: 0, teams: [{ entry: 1, weeks: before(500), chips: [] }, { entry: 2, weeks: before(490), chips: [] }] } }),
  );
  await page.goto(PATHS.rivals);
  await page.getByLabel("FPL team id").fill("1");
  await page.getByRole("button", { name: /find my leagues/i }).click();
  await page.getByRole("button", { name: /Sample league/ }).click();

  const table = page.getByRole("region", { name: "Live table" });
  await expect(table.getByRole("listitem")).toHaveCount(2);
  const mine = table.getByRole("listitem").filter({ hasText: "You" });
  // By hand: everyone but the absent captain, the vice-captain twice, the substitute, less the hit.
  const total = eleven.reduce((sum, p) => sum + (p === absent ? 0 : of(p.id)), 0) + of(vice.id) + of(sub.id) - 4;
  await expect(mine).toContainText(`${total} points this gameweek`);
  await expect(mine).toContainText(`${500 + total} in total`);
  await expect(mine).toContainText("4-point hit");
  await expect(mine).toContainText(`Projected: ${sub.name} on for ${absent.name}; armband to ${vice.name}`);
  await expect(mine).toContainText(`${vice.name} (V) ${of(vice.id)}`);
  const theirs = eleven.reduce((sum, p) => sum + of(p === absent ? sub.id : p.id), 0) + of(vice.id);
  await expect(table.getByRole("listitem").filter({ hasText: "Team 2" })).toContainText(`${490 + theirs} in total`);
  // Whoever has more is first, and the places say so.
  await expect(table.getByRole("listitem").first()).toContainText(500 + total >= 490 + theirs ? "Team 1" : "Team 2");
  await expect(table).toContainText("Live. Updated");

  // During a match it comes before the hub's parts.
  const tabs = page.getByRole("tablist", { name: "Parts of the hub" });
  expect((await table.boundingBox())!.y).toBeLessThan((await tabs.boundingBox())!.y);

  // Who is still to play, and what they would do to the gap.
  const cheer = page.getByRole("region", { name: "Who to cheer for" });
  await expect(cheer.getByRole("heading", { name: "Cheer for", exact: true })).toBeVisible();
  await expect(cheer.getByRole("heading", { name: "Hope he blanks" })).toBeVisible();
  // The rival has the substitute in the eleven all along, and the captaincy differs: nothing else does.
  await expect(cheer).toContainText("Nobody left to play");

  // The Recap part reads the same feed: opening and leaving it doesn't end the updates.
  await tabs.getByRole("tab", { name: "Recap" }).click();
  await expect(page.getByRole("heading", { name: /recap/i }).first()).toBeVisible();
  await tabs.getByRole("tab", { name: "Players" }).click();
  const soFar = asked();
  await page.clock.runFor(70_000);
  await expect.poll(asked).toBeGreaterThan(soFar);
});

test("the mini-league hub keeps asking when the points are still last gameweek's", async ({ page }) => {
  await page.clock.install();
  const last = sampleGameweek(GW - 1, []);
  let asked = 0;
  // What the API says for a while after a deadline, then the new gameweek.
  await page.route("**/api/live", (route) => {
    const now = Date.now();
    return route.fulfill({ json: asked++ < 2 ? { ...packLiveFeed({ ...last, fetchedAt: now - 20_000 }), season, sentAt: now } : feedAt(now) });
  });
  const picks = loadTools().players.slice(0, 15).map((p, i) => [p.id, i === 0 ? 2 : i < 11 ? 1 : 0]);
  const team = (entry: number) => ({ entry, team: `Team ${entry}`, rank: entry, total: 500 - entry, chip: null, cost: 0, picks });
  const league = { id: 5, name: "Sample league", size: 2, rank: 1 };
  await page.route("**/api/entry/1", (route) => route.fulfill({ json: { id: 1, team: "Team 1", manager: "Sam Sample", leagues: [league], publicLeagues: 0 } }));
  await page.route("**/api/rivals?*", (route) => route.fulfill({ json: { gameweek: GW, league, you: team(1), rivals: [team(2)], missing: 0 } }));
  await page.route("**/api/league-history?*", (route) => route.fulfill({ json: { error: "fpl_unavailable" } }));
  await page.goto(PATHS.rivals);
  await page.getByLabel("FPL team id").fill("1");
  await page.getByRole("button", { name: "Find my leagues" }).click();
  await page.getByRole("button", { name: /Sample league/ }).click();
  await expect(page.getByText(`The points for Gameweek ${GW} aren't in yet. This page keeps checking.`)).toBeVisible();
  await expect(async () => {
    await page.clock.runFor(MINUTE);
    await expect(page.getByRole("heading", { name: "Live table" })).toBeVisible({ timeout: 1_000 });
  }).toPass({ timeout: 15_000 });
  expect(asked).toBe(3);
  await page.getByRole("tab", { name: "Players" }).click();
  await expect(page.getByText("As named at the deadline.")).toBeVisible();
});

test("the mini-league hub's recap: a settled gameweek in lines to copy, share or select", async ({ page, context }) => {
  await allowClipboard(context);
  // The phone's share sheet, which this browser doesn't have.
  await page.addInitScript(() => {
    navigator.share = async (data) => void ((window as unknown as { shared?: string }).shared = data?.text);
  });
  // The newest gameweek that was final when the site was built, before the next deadline.
  const FINAL = gameweek - 1;
  const settled = sampleGameweek(FINAL, []);
  const feed: LiveFeed = { ...packLiveFeed({ ...settled, fetchedAt: Date.now() }), season, sentAt: Date.now() };
  let asked = 0;
  await page.route("**/api/live", (route) => {
    asked++;
    return route.fulfill({ json: feed });
  });
  const { fixtures, live } = unpackLiveFeed(feed);
  const points = projectedPoints({ fixtures, live });
  const known = loadTools().byId;
  const ids = [...points.keys()].filter((id) => known.has(id)).sort((a, b) => points.get(b)! - points.get(a)!);
  // Each team's captain scored less than the one before's, and so did the rest of it.
  const names = ["Red Rovers", "نجوم الملعب", "A <b>very</b> long name"];
  const teams = names.map((team, i) => {
    const picks = ids.slice(i * 40, i * 40 + 15).map((id, n): [number, number] => [id, n === 0 ? 2 : n < 11 ? 1 : 0]);
    const sum = (from: number, to: number) => picks.slice(from, to).reduce((n, [id, m]) => n + points.get(id)! * Math.max(1, m), 0);
    const [scored, bench] = [sum(0, 11), sum(11, 15)];
    const before = Array.from({ length: FINAL - 1 }, (_, w) => [w + 1, 50 + i, 0, (50 + i) * (w + 1), 0, 0, null]);
    const total = (50 + i) * (FINAL - 1) + scored;
    return { entry: i + 1, team, rank: i + 1, total, chip: null, cost: 0, picks, scored, weeks: [...before, [FINAL, scored, 0, total, bench, 0, null]] };
  });
  const league = { id: 5, name: "Sample league", size: 3, rank: 1 };
  const [you, ...rivals] = teams;
  await page.route("**/api/entry/1", (route) => route.fulfill({ json: { id: 1, team: names[0], manager: "Sam Sample", leagues: [league], publicLeagues: 0 } }));
  await page.route("**/api/rivals?*", (route) => route.fulfill({ json: { gameweek: FINAL, league, you, rivals, missing: 0 } }));
  await page.route("**/api/league-history?*", (route) =>
    route.fulfill({ json: { gameweek: FINAL, from: 1, missing: 0, teams: teams.map(({ entry, weeks }) => ({ entry, weeks, chips: entry === 1 ? [["wildcard", 1]] : [] })) } }),
  );
  await page.goto(PATHS.rivals);
  await page.getByLabel("FPL team id").fill("1");
  await page.getByRole("button", { name: /find my leagues/i }).click();
  await page.getByRole("button", { name: /Sample league/ }).click();
  await page.getByRole("tab", { name: "Recap" }).click();

  const recap = page.getByRole("region", { name: `Gameweek ${FINAL} recap` });
  const line = (name: RegExp) => recap.getByRole("checkbox", { name });
  await expect(line(/^Best captain /)).toBeVisible();
  const captain = `${known.get(you.picks[0][0])!.name} scored ${points.get(you.picks[0][0])} (Red Rovers)`;
  await recap.getByRole("button", { name: "Copy recap" }).click();
  await expect(recap.getByRole("status")).toContainText("Copied");
  const text = await pastedText(page);
  expect(text.split("\n")[0]).toBe(`Gameweek ${FINAL} recap: Sample league`);
  expect(text).toContain(`🏆 Top score: Red Rovers, ${you.scored} points`);
  expect(text).toContain(`🥄 Lowest score: ${names[2]}, `);
  expect(text).toContain(`🎯 Best captain: ${captain}`);
  expect(text).toMatch(/\nhttps:\/\/fantasyplstats\.com\/tools\/rivals\/$/);

  // A line left out by keyboard: what was copied is out of date, so it no longer says so.
  await line(/^Lowest score /).press("Space");
  await expect(recap.getByRole("status")).toHaveText("");
  await recap.getByRole("button", { name: "Share…" }).click();
  await expect.poll(() => page.evaluate(() => (window as unknown as { shared?: string }).shared)).toBe(text.replace(/🥄.*\n/, ""));

  // Without permission the text is there to copy by hand, selected.
  await page.evaluate(() => {
    navigator.clipboard.writeText = () => Promise.reject(new DOMException("No", "NotAllowedError"));
  });
  await recap.getByRole("button", { name: "Copy recap" }).click();
  const box = recap.getByRole("textbox", { name: "The recap as text" });
  await expect(box).toBeFocused();
  expect(await box.evaluate((el: HTMLTextAreaElement) => el.value.slice(el.selectionStart, el.selectionEnd))).toBe(text.replace(/🥄.*\n/, ""));

  // An earlier gameweek has its chip, and no captains.
  await recap.getByLabel("Gameweek", { exact: true }).selectOption("1");
  const first = page.getByRole("region", { name: "Gameweek 1 recap" });
  await expect(first).toContainText("Captains are left out");
  await expect(first.getByRole("checkbox", { name: /^Wildcard Red Rovers scored 50/ })).toBeVisible();
  await expect(first.getByRole("checkbox", { name: /captain / })).toHaveCount(0);
  // The League part had asked for the points already.
  expect(asked).toBe(1);
});
