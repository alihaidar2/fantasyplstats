// The pages that update during a match, with an answer from /api/live made
// from recorded data (test/live-sample.ts): gameweek 4, its first match in
// play and its second at full time. The build is from before it, so this is
// also a gameweek starting between two builds. No request leaves the machine.

import type { Page } from "@playwright/test";
import { PATHS, matchPath } from "../src/lib/site";
import { projectedPoints } from "../src/lib/stats/live";
import { packLiveFeed, unpackLiveFeed, type LiveFeed } from "../src/lib/stats/live-feed";
import { sampleGameweek, type Stage } from "../test/live-sample";
import { addBlockReason, addPlayer, EMPTY_STATE, encodePlannerState } from "../src/lib/stats/tools";
import { gameweek, loadTools, recap, season } from "./site";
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

/** Everything under the band and its strip, by what it is and where: the scores' own words aside. */
const placesBelow = (page: Page) =>
  page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>("main :is(.strip, h2, h3, li, table)")]
      .filter((el) => el.checkVisibility() && !el.closest(".band"))
      .map((el) => `${el.tagName} ${Math.round(el.getBoundingClientRect().y + scrollY)}`),
  );

for (const width of [320, 390, 1280]) {
  test(`the home page's top goes from the settled gameweek through the next one without a reload, and nothing moves (${width} px)`, async ({ page }) => {
    // The page is about gameweek 4, which has its recap. The feed brings gameweek 5.
    const next = recap.gameweek + 1;
    let now = Date.now();
    const start = now;
    let stages: Stage[] | null = null;
    const sample = (list: Stage[]) => {
      const s = sampleGameweek(next, list);
      const fixtures = s.fixtures.map((f, i) => ({ ...f, kickoff_time: new Date(Math.floor(start / 1000) * 1000 + (i === 0 ? 10 : 180) * MINUTE).toISOString() }));
      return { ...packLiveFeed({ ...s, fixtures, fetchedAt: now - 1_000 }), season, sentAt: now };
    };
    let asked = 0;
    await page.route("**/api/live", (route) => (asked++, route.fulfill({ json: stages ? sample(stages) : { error: "fpl_unavailable" } })));
    await page.clock.install({ time: now });
    const pass = async (ms: number) => {
      now += ms;
      await page.clock.fastForward(ms);
    };
    await page.setViewportSize({ width, height: 900 });
    await page.goto(PATHS.home);
    const main = page.getByRole("main");
    const title = page.getByRole("heading", { level: 1 });
    const lead = page.locator(".band .lead");
    const figure = (label: string) => page.locator(".strip > div").filter({ has: page.getByText(label, { exact: true }) });
    await expect(title).toContainText(`Gameweek ${recap.gameweek}`);
    await expect(main.getByText(/ to go$|^Deadline passed$/).first()).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
    const before = await placesBelow(page);
    const same = async () => expect(await placesBelow(page)).toEqual(before);

    const rest = (stage: Stage) => Array<Stage>(9).fill(stage);
    const steps: { wait: number; stages: Stage[]; title: string; lead: RegExp; over: string; on: string }[] = [
      { wait: MINUTE, stages: ["upcoming", ...rest("upcoming")], title: "is locked", lead: /^The deadline has passed\. First match: [A-Z]{3} v [A-Z]{3}, \w{3} \d\d:\d\d UK time\.$/, over: "0", on: "0" },
      { wait: 12 * MINUTE, stages: ["live", ...rest("upcoming")], title: "is live", lead: /^1 match is on now and 9 are still to come\.$/, over: "0", on: "1" },
      { wait: 100 * MINUTE, stages: ["full-time", ...rest("upcoming")], title: "so far", lead: /^1 of 10 matches is over\. Next: [A-Z]{3} v [A-Z]{3} and 8 more, /, over: "1", on: "0" },
      { wait: 80 * MINUTE, stages: ["full-time", ...rest("live")], title: "is live", lead: /^9 matches are on now and 1 is over\.$/, over: "1", on: "9" },
      { wait: 110 * MINUTE, stages: ["confirmed", ...rest("full-time")], title: "is over", lead: /^Every match is over\. FPL hasn't added all the bonus points yet/, over: "10", on: "0" },
      { wait: 10 * MINUTE, stages: ["confirmed", ...rest("confirmed")], title: "is over", lead: /^FPL has confirmed every match\./, over: "10", on: "0" },
    ];
    for (const step of steps) {
      stages = step.stages;
      await pass(step.wait);
      await expect(title).toHaveText(`FPL Stats: Gameweek ${next} ${step.title}`);
      await expect(lead.getByText(step.lead)).toBeVisible();
      await expect(figure("Over")).toContainText(step.over);
      await expect(figure("On now")).toContainText(step.on);
      const scorers = page.getByRole("list", { name: `Top scorers of Gameweek ${next} so far` });
      if (step.title === "is locked") await expect(scorers).toHaveCount(0);
      else {
        // The best score is the live page's: everyone's points with provisional bonus.
        const { fixtures, live } = unpackLiveFeed(sample(step.stages));
        const best = Math.max(...projectedPoints({ fixtures, live }).values());
        await expect(scorers.getByRole("listitem").nth(1)).toContainText(`${best} pts`);
        await expect(figure("Best so far")).toContainText(String(best));
      }
      await expect(page.getByText("Average", { exact: true })).toHaveCount(0);
      await expect(main.getByRole("link", { name: "Live points" }).first()).toHaveAttribute("href", PATHS.live);
      await expect(page.locator(".band").getByText("Next deadline:")).toBeAttached();
      await same();
    }
    // With everything confirmed nobody asks again.
    const then = asked;
    await pass(60 * MINUTE);
    await pass(60 * MINUTE);
    expect(asked).toBe(then);
  });
}

test("the home page stops saying that matches are on when updates stop", async ({ page }) => {
  let answers = true;
  await page.route("**/api/live", (route) => route.fulfill({ json: answers ? { ...packLiveFeed({ ...sampleGameweek(recap.gameweek + 1, ["live", ...Array(9).fill("full-time")]), fetchedAt: started }), season, sentAt: started } : { error: "fpl_unavailable" } }));
  // Twenty minutes into the recorded match, which was put back to then.
  const [first] = sampleGameweek(recap.gameweek + 1, []).fixtures;
  const started = Date.parse(first.kickoff_time!) + 20 * MINUTE;
  await page.clock.install({ time: started });
  await page.goto(PATHS.home);
  const title = page.getByRole("heading", { level: 1 });
  await expect(title).toContainText("is live");
  answers = false;
  await page.clock.fastForward(2 * MINUTE);
  await expect(title).toContainText("so far");
  await expect(page.locator(".band .lead")).toContainText("At the last update, 9 of 10 matches were over.");
  await expect(page.locator(".strip")).toContainText("not known");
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
  await expect(cheer.getByRole("heading", { name: "Hope against" })).toBeVisible();
  // The rival has the substitute in the eleven all along, and the captaincy differs: nothing else does.
  await expect(cheer).toContainText("Nothing left to play for");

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

/** A league of three with different forwards, midfielders and defences, in the sample season's next gameweek. */
function cheerLeague() {
  const { players } = loadTools();
  const of = (position: number) => players.filter((p) => p.position === position).sort((a, b) => b.selected - a.selected);
  const [keepers, backs, mids, forwards] = [of(1), of(2), of(3), of(4)];
  const names = ["Red Rovers", "نجوم الملعب", "Line\nBreak United"];
  const teams = names.map((team, i) => {
    const eleven = [keepers[i], ...backs.slice(i * 2, i * 2 + 4), ...mids.slice(i, i + 4), ...forwards.slice(i, i + 2)];
    const bench = [keepers[i + 3], backs[i * 2 + 4], mids[i + 4], forwards[i + 2]];
    return { entry: i + 1, team, rank: i + 1, total: 9999, chip: null, cost: 0, vice: eleven[5].id, picks: [...eleven.map((p) => [p.id, p === eleven[9] ? 2 : 1]), ...bench.map((p) => [p.id, 0])], captain: eleven[9] };
  });
  const league = { id: 5, name: "Sample league", size: 3, rank: 1 };
  const history = { gameweek: GW, from: 1, missing: 0, teams: teams.map((t, i) => ({ entry: t.entry, weeks: [[GW - 1, 50, 0, 500 - i, 0, 0, null]], chips: [] })) };
  return { teams, league, history, entry: { id: 1, team: names[0], manager: "Sam Sample", leagues: [league], publicLeagues: 0 } };
}

async function openLeague(page: Page) {
  await page.goto(PATHS.rivals);
  await page.getByLabel("FPL team id").fill("1");
  await page.getByRole("button", { name: /find my leagues/i }).click();
  await page.getByRole("button", { name: /Sample league/ }).click();
}

test("the mini-league hub says who to cheer for before kick-off, against the league or one rival, and makes a picture of it", async ({ page }) => {
  const { teams, league, history, entry } = cheerLeague();
  const [you, ...rivals] = teams;
  const before = sampleGameweek(GW, Array(10).fill("upcoming"));
  const now = Date.UTC(2026, 11, 27, 15, 42);
  await page.route("**/api/live", (route) => route.fulfill({ json: { ...packLiveFeed({ ...before, fetchedAt: now }), season, sentAt: Date.now() } }));
  await page.route("**/api/entry/1", (route) => route.fulfill({ json: entry }));
  await page.route("**/api/rivals?*", (route) => route.fulfill({ json: { gameweek: GW, league, you, rivals, missing: 0 } }));
  await page.route("**/api/league-history?*", (route) => route.fulfill({ json: history }));
  await openLeague(page);

  // Above the hub's parts from the deadline on, though nobody has kicked off.
  const cheer = page.getByRole("region", { name: "Who to cheer for" });
  const tabs = page.getByRole("tablist", { name: "Parts of the hub" });
  await expect(cheer).toContainText("Before kick-off, from the teams locked at the deadline");
  expect((await cheer.boundingBox())!.y).toBeLessThan((await tabs.boundingBox())!.y);
  await expect(page.getByRole("heading", { name: `Gameweek ${GW} table` })).toBeVisible();

  // The captain is nobody else's: a goal of his is 8 on each rival, and the row says whose armband it is.
  const mine = cheer.getByRole("list", { name: "Cheer for" }).getByRole("listitem").filter({ hasText: `${you.captain.name} goal` });
  await expect(mine).toContainText("your captain");
  await expect(mine).toContainText(`${you.captain.name} goal gains you 8 on `);
  await expect(mine).toContainText(/\+16\s*in all/);
  // A club's clean sheet is one line, and a name written from the right or over two lines sits in a sentence as one name.
  await expect(cheer.getByRole("listitem").filter({ hasText: "clean sheet" }).first()).toContainText("A clean sheet for ");
  const theirs = cheer.getByRole("list", { name: "Hope against" });
  await expect(cheer).toContainText("Line Break United");

  // One rival: the same lines by the gap to them alone, and how far apart the two are now.
  await cheer.getByRole("combobox", { name: /^Against/ }).selectOption({ label: "نجوم الملعب" });
  await expect(cheer).toContainText("You are 1 ahead of them in this table.");
  await expect(mine).toContainText(/goal gains you 8 on \u2068نجوم الملعب\u2069\./);
  await expect(mine).not.toContainText("in all");
  await expect(theirs.getByRole("listitem").first()).toContainText(/costs you \d+ against \u2068نجوم الملعب\u2069\./);
  await cheer.getByRole("combobox", { name: /^Against/ }).selectOption({ label: "The whole league" });

  // The picture: made only when asked for, with the rivals' names and the time it was true.
  const share = page.getByRole("region", { name: "Share it with your league" });
  await expect(share.getByRole("img")).toHaveCount(0);
  await share.getByRole("button", { name: "Make my picture" }).press("Enter");
  await expect(share.getByRole("group", { name: "Your picture" })).toBeFocused();
  const picture = share.getByRole("img");
  await expect(picture).toBeVisible();
  expect(await picture.evaluate(async (img: HTMLImageElement) => (await img.decode(), [img.naturalWidth, img.naturalHeight]))).toEqual([1080, 1350]);
  const alt = (await picture.getAttribute("alt"))!;
  expect(alt).toContain("Who I'm cheering for, Red Rovers: Gameweek " + GW + ", before kick-off.");
  expect(alt).toContain(`${you.captain.name} goal (my captain), +16`);
  expect(alt).toContain("As it stood Sun 27 Dec, 15:42 UK time.");
  expect(alt).toContain("1st Red Rovers (me), 500; 2nd نجوم الملعب, 499; 3rd Line Break United, 498");
  await expect(share.getByRole("link", { name: "Download PNG" })).toHaveAttribute("download", `my-fpl-league-gw${GW}.png`);
  // A part left out by keyboard is left out of the picture's words too.
  await share.getByRole("checkbox", { name: /^The table/ }).press("Space");
  await expect(picture).not.toHaveAttribute("alt", /The table:/);
  await expect(picture).toHaveAttribute("alt", /Cheering for/);
});

test("the mini-league hub reads the teams again by itself once a deadline has passed", async ({ page }) => {
  await page.clock.install();
  const { teams, league, history, entry } = cheerLeague();
  const [you, ...rivals] = teams;
  const before = sampleGameweek(GW, Array(10).fill("upcoming"));
  await page.route("**/api/live", (route) => route.fulfill({ json: { ...packLiveFeed({ ...before, fetchedAt: Date.now() - 20_000 }), season, sentAt: Date.now() } }));
  await page.route("**/api/entry/1", (route) => route.fulfill({ json: entry }));
  // FPL still shows last gameweek's teams for the first two answers.
  let asked = 0;
  await page.route("**/api/rivals?*", (route) => route.fulfill({ json: { gameweek: asked++ < 2 ? GW - 1 : GW, league, you, rivals, missing: 0 } }));
  await page.route("**/api/league-history?*", (route) => route.fulfill({ json: history }));
  await openLeague(page);
  await expect(page.getByText(`Gameweek ${GW}'s deadline has passed, and these are still Gameweek ${GW - 1}'s teams.`)).toContainText("this page reads them again every couple of minutes");
  await expect(page.getByRole("region", { name: "Who to cheer for" })).toHaveCount(0);
  await expect(async () => {
    await page.clock.runFor(MINUTE);
    await expect(page.getByRole("region", { name: "Who to cheer for" })).toBeVisible({ timeout: 1_000 });
  }).toPass({ timeout: 15_000 });
  // Twice by itself after the first, or once more where the test's clock ran on before a slow browser had drawn the answer.
  expect(asked).toBeGreaterThanOrEqual(3);
  expect(asked).toBeLessThanOrEqual(4);
  await expect(page.getByRole("heading", { name: `Sample league: Gameweek ${GW}` })).toBeVisible();
});

test("the mini-league hub asks again while FPL is updating, also after the visitor has been away", async ({ page }) => {
  await page.clock.install();
  const { teams, league, history, entry } = cheerLeague();
  const [you, ...rivals] = teams;
  await page.route("**/api/live", (route) => route.fulfill({ json: { error: "fpl_updating" } }));
  await page.route("**/api/entry/1", (route) => route.fulfill({ json: entry }));
  let asked = 0;
  let updating = true;
  await page.route("**/api/rivals?*", (route) => {
    asked++;
    // The error without its status, which the browser would log.
    return updating ? route.fulfill({ json: { error: "fpl_updating" } }) : route.fulfill({ json: { gameweek: GW, league, you, rivals, missing: 0 } });
  });
  await page.route("**/api/league-history?*", (route) => route.fulfill({ json: history }));
  await openLeague(page);
  await expect(page.getByText("this page tries again by itself every couple of minutes")).toBeVisible();
  const away = (state: string) => page.evaluate((s) => Object.defineProperty(document, "visibilityState", { configurable: true, get: () => s }), state);
  await away("hidden");
  const before = asked;
  await page.clock.runFor(5 * MINUTE);
  expect(asked).toBe(before);
  updating = false;
  await away("visible");
  // To just past its next look, at six minutes: any further and the clock would run out the request's own time limit.
  await page.clock.runFor(MINUTE + 1_000);
  await expect(page.getByRole("heading", { name: `Sample league: Gameweek ${GW}` })).toBeVisible();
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
