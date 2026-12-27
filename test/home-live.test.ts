// What the top of the home page says in each state of a gameweek, from the
// situations in test/scenarios.ts, and which gameweek it is about when the
// feed or the clock is ahead of the build.

import { describe, expect, it } from "vitest";
import type { Snapshot } from "../src/lib/fpl";
import { buildHomePage } from "../src/lib/home";
import { buildHomeLive } from "../src/lib/home-live";
import type { PublishedRecap } from "../src/lib/recaps";
import { buildRound, chooseRound, justLocked, longestLead, roundFigures, roundLead, roundTitle, type Round, type RoundPhase } from "../src/lib/stats/home-round";
import { roundPlayers } from "../src/lib/stats/home-round-players";
import { buildLivePage } from "../src/lib/stats/live";
import { packLiveNames, unpackLiveNames } from "../src/lib/stats/live-names";
import { packLiveFeed, unpackLiveFeed } from "../src/lib/stats/live-feed";
import { sampleGameweek, type Stage } from "./live-sample";
import { buildScenario, MATCH, SCENARIO_NAMES, type ScenarioName } from "./scenarios";

const SEASON = "2026-27";
const clubsOf = (s: Snapshot) => Object.fromEntries(s.bootstrap.teams.map((t) => [t.id, t.short_name]));
/** Only what decides which gameweek the page is about. */
const recapOf = (gameweek: number) => ({ season: SEASON, gameweek, path: "", headline: "", summary: "", body: { kind: "cards", cards: [] } }) as unknown as PublishedRecap;

function homeOf(s: Snapshot, recapped: number | null) {
  const page = buildHomePage(s, recapped === null ? [] : [recapOf(recapped)]);
  const live = buildHomeLive(s, page.gameweek);
  const shown = live && chooseRound(live, null, false);
  return { page, live, round: shown?.round ?? null };
}
const home = async (name: ScenarioName, recapped: number | null) => homeOf(await buildScenario(name), recapped);

describe("the page in each state", () => {
  const states: [ScenarioName, RoundPhase, title: string, lead: string][] = [
    ["after-deadline", "locked", "Gameweek 4 is locked", "The deadline has passed. First match: AVL v NFO and 4 more, Sat 15:00 UK time."],
    ["live-match", "live", "Gameweek 3 is live", "1 match is on now and 9 are over."],
    ["between-days", "between", "Gameweek 3 so far", "8 of 10 matches are over. Next: EVE v MUN, Sun 14:00 UK time."],
    ["bonus-to-come", "over", "Gameweek 3 is over", "Every match is over. FPL hasn't added all the bonus points yet, so points can still change."],
    ["all-confirmed", "confirmed", "Gameweek 3 is over", "FPL has confirmed every match. Its final check of the points comes next."],
    ["last-gameweek", "live", "Gameweek 6 is live", "1 match is on now, 8 are over and 1 is still to come."],
  ];
  it.each(states)("%s: %s", async (name, phase, title, lead) => {
    const s = await buildScenario(name);
    const { round, live } = homeOf(s, s.bootstrap.events.find((e) => e.is_current)!.id - 1);
    expect(round!.phase).toBe(phase);
    expect(roundTitle(round!)).toBe(title);
    expect(roundLead(round!)).toBe(lead);
    expect(live!.settled).toBe(round!.gameweek - 1);
  });

  it("settled, before its recap: the page is about the settled gameweek, and says so", async () => {
    const { page, round } = await home("settled", 2);
    expect(round).toBeNull();
    expect(page.gameweek).toMatchObject({ gameweek: 3, title: "Gameweek 3 is settled", over: true });
    expect(page.gameweek!.lead).toMatch(/^.+ top scored with \d+.*\. Next up, Gameweek 4\. Its recap isn't out yet\.$/);
    expect(page.gameweek!.kpis.map((k) => k.label)).toContain("Average");
    expect(page.latest!.recap.gameweek).toBe(2);
  });

  it("settled with its recap: the page as it was", async () => {
    const { page, round } = await home("settled", 3);
    expect(round).toBeNull();
    expect(page.gameweek).toMatchObject({ gameweek: 3, title: "Gameweek 3 is settled" });
    expect(page.gameweek!.lead).not.toContain("recap");
  });

  it("after the season's end: the last gameweek, settled, and nothing to follow", async () => {
    const { page, live } = await home("season-over", 6);
    expect(page.gameweek!.title).toBe("Gameweek 6 is settled");
    expect(live).toBeNull();
  });

  it("before the season: the introduction, even with the first deadline near", async () => {
    const s = await buildScenario("after-deadline");
    s.generatedAt = "2026-08-20T12:00:00.000Z";
    for (const e of s.bootstrap.events) Object.assign(e, { is_current: false, is_previous: false, is_next: e.id === 1, finished: false, data_checked: false });
    for (const f of s.fixtures) Object.assign(f, { started: false, finished: false, finished_provisional: false });
    s.live = null;
    const { page, live } = homeOf(s, null);
    expect(page.gameweek).toBeNull();
    expect(live).toBeNull();
  });

  it("the season's first gameweek has nothing settled before it, and is live like any other", async () => {
    const s = await buildScenario("live-match");
    for (const e of s.bootstrap.events) if (e.id < 3) Object.assign(e, { finished: false, data_checked: false, is_previous: false });
    const { live, round } = homeOf(s, null);
    expect(live!.settled).toBeNull();
    expect(roundTitle(round!)).toBe("Gameweek 3 is live");
  });
});

describe("the figures while a gameweek is on", () => {
  it.each(SCENARIO_NAMES)("are the live page's own, and never FPL's later ones: %s", async (name) => {
    const s = await buildScenario(name);
    const current = s.bootstrap.events.find((e) => e.is_current)!.id;
    const { live, round } = homeOf(s, current - 1);
    if (!round) return;
    const page = buildLivePage(s)!;
    const players = live!.players;
    const figures = roundFigures(round, { best: players?.scorers[0] ?? null, captain: players?.captain ?? null });
    const value = (label: string) => figures.find((f) => f.label === label)?.value;
    expect(value("Over")).toBe(String(page.counts.finished + page.counts.confirmed));
    expect(value("On now")).toBe(String(page.counts.live));
    expect(value("To come")).toBe(String(page.counts.upcoming));
    expect(value("Goals")).toBe(String(page.goals));
    expect(value("Best so far")).toBe(page.players[0] ? String(page.players[0].projected) : "–");
    expect(figures.map((f) => f.label).join()).not.toMatch(/average|highest|managers/i);
    expect(players?.scorers.map((p) => p.points)).toEqual(page.players.slice(0, 3).map((p) => p.projected));
    // Every player's points, for a saved squad.
    expect(players?.points).toHaveLength(page.players.length * 2);
  });

  it("give the most-captained player's points so far, or a dash before he has played", async () => {
    const s = await buildScenario("live-match");
    const { live, round } = homeOf(s, 2);
    const id = live!.captain!.id;
    const has = buildLivePage(s)!.players.find((p) => p.id === id)!.projected;
    expect(roundFigures(round!, { best: null, captain: live!.players!.captain }).at(-1)).toMatchObject({ label: "Captain", value: String(has), note: "Haaland" });
    s.live!.elements = s.live!.elements.filter((e) => e.id !== id);
    expect(roundFigures(round!, { best: null, captain: homeOf(s, 2).live!.players!.captain }).at(-1)).toMatchObject({ value: "–" });
    // FPL hasn't said who it is.
    s.bootstrap.events.find((e) => e.id === 3)!.most_captained = null;
    expect(homeOf(s, 2).live!.players!.captain).toBeNull();
  });

  it("name nobody while fewer than three players have points", async () => {
    const s = await buildScenario("live-match");
    s.live!.elements = s.live!.elements.slice(0, 2);
    expect(homeOf(s, 2).live!.players!.scorers).toEqual([]);
  });
});

/** Gameweek 4 of the recordings, as the feed carries it, with its matches in these stages. */
function feedRound(stages: readonly Stage[], at = Date.parse("2026-09-12T16:00:00Z"), clubs: Record<number, string> = {}): { round: Round; data: ReturnType<typeof unpackLiveFeed> } {
  const data = unpackLiveFeed({ ...packLiveFeed({ ...sampleGameweek(4, stages), fetchedAt: at }), sentAt: at });
  return { data, round: buildRound(data.fixtures, data.live.gameweek, clubs, at)! };
}
const all = (stage: Stage): Stage[] => Array(10).fill(stage);

describe("a gameweek that moves on between two builds", () => {
  it("goes from the settled gameweek to locked, live, between, over and confirmed", async () => {
    // The build is from before gameweek 4's deadline: gameweek 3 is settled and recapped.
    const { live } = await home("before-deadline", 3);
    expect(live).toMatchObject({ built: null, settled: 3, next: { deadline: "2026-09-12T12:30:00Z" } });
    expect(live!.deadlines.map((d) => d.gameweek)).toEqual([4, 5]);

    expect(chooseRound(live!, null, false)).toBeNull();
    // The deadline: no feed needed, the clock says.
    const locked = chooseRound(live!, null, true)!;
    expect(locked).toMatchObject({ from: "clock", round: { gameweek: 4, phase: "locked", total: 10 } });
    // FPL's own feed is still about the gameweek before for an hour or so.
    const last = { ...feedRound(all("confirmed")).round, gameweek: 3 };
    expect(chooseRound(live!, last, false)).toBeNull();
    expect(chooseRound(live!, last, true)!.from).toBe("clock");

    const steps: [Stage[], RoundPhase][] = [
      [all("upcoming"), "locked"],
      [["live", ...all("upcoming").slice(1)], "live"],
      [["full-time", ...all("upcoming").slice(1)], "between"],
      [["full-time", "full-time", "live", ...all("upcoming").slice(3)], "live"],
      [all("full-time"), "over"],
      [["confirmed", ...all("full-time").slice(1)], "over"],
      [all("confirmed"), "confirmed"],
    ];
    for (const [stages, phase] of steps) {
      for (const passed of [false, true]) {
        expect(chooseRound(live!, feedRound(stages).round, passed)).toMatchObject({ from: "feed", round: { gameweek: 4, phase } });
      }
    }
  });

  it("a build made after the deadline and before FPL has moved on goes by the time", async () => {
    const s = await buildScenario("settled");
    s.generatedAt = "2026-09-12T12:40:00.000Z";
    const { live, round } = homeOf(s, 3);
    expect(round).toMatchObject({ gameweek: 4, phase: "locked" });
    expect(live!.players).toBeNull();
    expect(live!.deadlines[0].gameweek).toBe(5);
  });

  it("the clock's word is good for half a day: later, FPL would have moved on", () => {
    const at = (hours: number) => Date.parse("2026-09-12T12:30:00Z") + hours * 60 * 60_000;
    expect([-0.01, 0, 1, 11.9, 12, 2000].map((h) => justLocked("2026-09-12T12:30:00Z", at(h)))).toEqual([false, true, true, true, false, false]);
  });

  it("a gameweek nobody has settled gives way once the next deadline has passed", async () => {
    const s = await buildScenario("all-confirmed");
    s.generatedAt = "2026-09-12T11:00:00.000Z";
    const { live } = homeOf(s, 2);
    expect(chooseRound(live!, null, false)!.round).toMatchObject({ gameweek: 3, phase: "confirmed" });
    expect(chooseRound(live!, null, true)!.round).toMatchObject({ gameweek: 4, phase: "locked" });
  });

  it("a deadline days away isn't waited for", async () => {
    const { live } = await home("settled", 3);
    expect(live).toBeNull();
  });

  it("a gameweek the build knew nothing of still reaches the page through the feed", async () => {
    // Its recap is out before FPL has settled it, so the page follows the matches and is about none.
    const { live, round } = await home("all-confirmed", 3);
    expect(round).toBeNull();
    expect(live).toMatchObject({ built: null, settled: 3, next: null });
    expect(chooseRound(live!, feedRound(all("live")).round, false)).toMatchObject({ from: "feed", round: { gameweek: 4, phase: "live" } });
  });

  it("the feed's figures are the build's when both are of the same moment", async () => {
    const s = await buildScenario("live-match");
    const { live } = homeOf(s, 2);
    const at = Date.parse(s.generatedAt);
    const data = unpackLiveFeed({
      ...packLiveFeed({
        gameweek: 3,
        fixtures: s.fixtures.filter((f) => f.event === 3),
        live: s.live as never,
        status: { leagues: "", status: [...s.live!.status.status] },
        fetchedAt: at,
      }),
      sentAt: at,
    });
    expect(buildRound(data.fixtures, 3, clubsOf(s), at)).toEqual(live!.built);
    const names = unpackLiveNames(packLiveNames(s.bootstrap, SEASON));
    expect(roundPlayers(buildLivePage({ bootstrap: names, ...data })!, names, live!.captain!.id)).toEqual(live!.players);
  });
});

describe("what it doesn't claim", () => {
  it("nothing is on now when updates aren't getting through", async () => {
    const { round } = await home("live-match", 2);
    expect(roundTitle(round!, true)).toBe("Gameweek 3 so far");
    expect(roundLead(round!, true)).toBe("At the last update, 9 of 10 matches were over.");
    const figures = roundFigures(round!, { best: null, captain: null }, true);
    expect(figures.slice(0, 3).map((f) => [f.label, f.value, f.note])).toEqual([
      ["Over", "9", "or more"],
      ["On now", "–", "not known"],
      ["To come", "–", "not known"],
    ]);
  });

  it("a next kick-off that has gone by, between match days", async () => {
    const { round } = await home("between-days", 2);
    expect(roundLead(round!, true)).not.toContain("Next");
    expect(roundLead((await home("bonus-to-come", 2)).round!, true)).toMatch(/^Every match is over\. At the last update, /);
  });

  it("a match that was abandoned is not on for ever, and doesn't end the gameweek", async () => {
    const s = await buildScenario("live-match");
    const later = Date.parse(s.fixtures.find((f) => f.id === MATCH.arsenalChelsea)!.kickoff_time!) + 5 * 60 * 60_000;
    const round = buildRound(s.fixtures, 3, clubsOf(s), later)!;
    expect(round).toMatchObject({ phase: "between", on: 0, over: 9, toCome: 0, next: null });
    expect(roundLead(round)).toBe("9 of 10 matches are over.");
  });

  it("a kick-off that never came is not the next one", async () => {
    const s = await buildScenario("between-days");
    const round = buildRound(s.fixtures, 3, clubsOf(s), Date.parse("2026-09-06T15:00:00Z"))!;
    expect(round.next?.home).toBe("EVE");
    expect(buildRound(s.fixtures, 3, clubsOf(s), Date.parse("2026-09-06T16:01:00Z"))!.next?.home).toBe("ARS");
  });
});

describe("the room kept for the line", () => {
  it("is at least as long as any line the gameweek can come to", () => {
    const kept = longestLead(10);
    for (const phase of ["locked", "live", "between", "over", "confirmed"] as const) {
      for (let over = 0; over <= 10; over++) {
        for (let on = 0; on + over <= 10; on++) {
          const round: Round = { gameweek: 17, phase, total: 10, over, on, toCome: 10 - on - over, goals: 0, bonusIn: over % 2 === 0, next: { home: "MUN", away: "WHU", more: 10 - on - over, when: "Wed 20:00" } };
          for (const stale of [false, true]) expect(roundLead(round, stale).length).toBeLessThan(kept.length);
        }
      }
    }
    expect(longestLead(10, ["x".repeat(200)])).toHaveLength(204);
  });
});
