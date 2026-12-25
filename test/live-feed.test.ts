import { beforeAll, describe, expect, it } from "vitest";
import { MATCH_STAT_IDENTIFIERS, type Fixture, type Snapshot } from "../src/lib/fpl";
import { buildLivePage, pendingBonus, projectedPoints } from "../src/lib/stats/live";
import {
  FEED_STATS,
  isLiveFeed,
  LEAD_MS,
  livePhase,
  openKickoffs,
  packLiveFeed,
  unpackLiveFeed,
  type LiveFeed,
} from "../src/lib/stats/live-feed";
import { packLiveNames, unpackLiveNames } from "../src/lib/stats/live-names";
import { buildMatch, buildMatchPage, buildMatchPageOrSoon, builtMatchIds, kicksOffSoon, SOON_MS } from "../src/lib/stats/matches";
import { SCORES_LEAD_MS, scoresGameweek, scoreTiles } from "../src/lib/stats/score-tiles";
import { buildFixtureSnapshot } from "./fixture-client";
import { sampleGameweek, type Sample } from "./live-sample";

const AT = Date.parse("2026-09-12T15:00:00Z");
/** Packed, sent as JSON and read back, as the browser gets it. */
const feedOf = (s: Sample): LiveFeed => JSON.parse(JSON.stringify({ ...packLiveFeed({ ...s, fetchedAt: AT }), sentAt: AT }));

let snapshot: Snapshot;
beforeAll(async () => {
  snapshot = (await buildFixtureSnapshot(new Date("2026-11-21T12:00:00Z"))).snapshot;
});

const names = () => unpackLiveNames(JSON.parse(JSON.stringify(packLiveNames(snapshot.bootstrap, "2026-27"))));
/** What the build would make of the same answers. */
const builtFrom = (s: Sample): Pick<Snapshot, "bootstrap" | "fixtures" | "live"> => ({
  bootstrap: snapshot.bootstrap,
  fixtures: s.fixtures,
  live: { gameweek: s.gameweek, elements: s.live.elements, status: s.status },
});

describe("the live feed", () => {
  it("sends every match stat FPL lists", () => {
    expect(FEED_STATS).toEqual(MATCH_STAT_IDENTIFIERS);
  });

  it.each([
    ["all confirmed", []],
    ["in play, full time and to come", ["confirmed", "live", "full-time", "upcoming"]],
    ["not started", Array(10).fill("upcoming")],
  ] as const)("gives the live page exactly what a build would: %s", (_, stages) => {
    const sample = sampleGameweek(3, stages);
    const feed = feedOf(sample);
    expect(isLiveFeed(feed)).toBe(true);
    const page = buildLivePage({ bootstrap: names(), ...unpackLiveFeed(feed) })!;
    const built = buildLivePage(builtFrom(sample))!;
    expect(page).toEqual(built);
    expect(page.players.length > 200).toBe(stages.length !== 10);
  });

  it("gives a match page exactly what a build would", () => {
    const sample = sampleGameweek(3, ["live", "full-time"]);
    const { fixtures } = unpackLiveFeed(feedOf(sample));
    for (const f of fixtures) {
      expect(buildMatch({ bootstrap: names() }, f)).toEqual(buildMatchPage(builtFrom(sample), f.id));
    }
    expect(buildMatch({ bootstrap: names() }, fixtures[0])).toMatchObject({ state: "live", minutes: 67, bonusSource: "provisional" });
  });

  it("stays small", () => {
    expect(JSON.stringify(feedOf(sampleGameweek(3, []))).length).toBeLessThan(30_000);
  });

  it("adds both matches of a double gameweek, each with its own bonus", () => {
    // GW3 and GW4 played as one gameweek: everyone's second match is still on.
    const first = sampleGameweek(3, []);
    const second = sampleGameweek(4, Array(10).fill("live"));
    const extra = new Map(second.live.elements.map((e) => [e.id, e]));
    const double: Sample = {
      ...first,
      fixtures: [...first.fixtures, ...second.fixtures.map((f) => ({ ...f, event: 3 }))],
      live: {
        elements: first.live.elements.map((e) => {
          const more = extra.get(e.id);
          if (!more) return e;
          const stats = { ...e.stats };
          for (const key of ["minutes", "total_points", "bonus", "goals_scored", "assists", "clean_sheets", "bps"] as const) stats[key] += more.stats[key];
          return { ...e, stats, explain: [...e.explain, ...more.explain] };
        }),
      },
    };
    const page = buildLivePage({ bootstrap: names(), ...unpackLiveFeed(feedOf(double)) })!;
    expect(page).toEqual(buildLivePage(builtFrom(double)));
    expect(page.matches).toHaveLength(20);
    const twice = page.players.filter((p) => p.matches.length === 2);
    expect(twice.length).toBeGreaterThan(100);
    // Someone has FPL's bonus from the first and provisional bonus from the second, and both count once.
    const both = twice.find((p) => p.provisionalBonus > 0 && p.bonus > p.provisionalBonus)!;
    const line = double.live.elements.find((e) => e.id === both.id)!;
    expect(both.projected).toBe(line.stats.total_points + both.provisionalBonus);
    expect(both.bonus).toBe(line.stats.bonus + both.provisionalBonus);
    // Each match's own figures come through the feed as well.
    expect(twice.filter((p) => p.perMatch).length).toBe(twice.length);
    expect(both.perMatch!.map((m) => m.provisionalBonus)).toEqual([0, both.provisionalBonus]);

    // A feed from before those figures still reads: the totals, and no split.
    const older = feedOf(double);
    for (const p of older.players) p.length = 9;
    expect(isLiveFeed(older)).toBe(true);
    const totals = buildLivePage({ bootstrap: names(), ...unpackLiveFeed(older) })!;
    expect(totals.players.map((p) => p.projected)).toEqual(page.players.map((p) => p.projected));
    expect(totals.players.some((p) => p.perMatch)).toBe(false);
    const broken = feedOf(double);
    broken.players.find((p) => p[9])![9] = [1];
    expect(isLiveFeed(broken)).toBe(false);
  });

  it("drops a match that was postponed after the build, and keeps one with no date", () => {
    const sample = sampleGameweek(3, ["upcoming", "upcoming"]);
    const [gone, undated, ...rest] = sample.fixtures;
    const page = buildLivePage({ bootstrap: names(), ...unpackLiveFeed(feedOf({ ...sample, fixtures: [{ ...undated, kickoff_time: null }, ...rest] })) })!;
    expect(page.matches.map((m) => m.id)).not.toContain(gone.id);
    expect(page.days.at(-1)).toMatchObject({ date: null, label: "Date to be confirmed" });
  });

  it("turns away anything that isn't a whole feed", () => {
    const feed = feedOf(sampleGameweek(3, ["live"]));
    const broken: unknown[] = [
      null,
      "<html>",
      {},
      { error: "fpl_unavailable" },
      { ...feed, v: 2 },
      { ...feed, sentAt: undefined },
      { ...feed, players: [[1, 2]] },
      { ...feed, players: [[1, 2, 90, 0, 0, 0, 0, 10, 99]] },
      { ...feed, players: [[1, 2, 90, 0, 0, 0, 0, 10, [0, 90]]] },
      { ...feed, fixtures: [[1, null, 1, 5, 1, 2, "0", 0, []]] },
      { ...feed, fixtures: [[1, null, 1, 5, 1, 2, 0, 0, [[7]]]] },
      { ...feed, days: [["2026-09-12", "p"]] },
    ];
    for (const body of broken) expect(isLiveFeed(body), JSON.stringify(body)?.slice(0, 60)).toBe(false);
  });
});

describe("bonus while FPL is adding it", () => {
  const sample = () => sampleGameweek(3, ["full-time"]);
  const total = (map: Map<number, number>) => [...map.values()].reduce((a, b) => a + b, 0);

  it("comes to the same total before, during and after, whichever answer is newer", () => {
    const before = sample();
    const after = sampleGameweek(3, []);
    const id = before.fixtures[0].id;
    const live = (s: Sample) => ({ gameweek: 3, elements: s.live.elements, status: s.status });
    // FPL has listed the match's bonus, but not confirmed the match.
    const listed = before.fixtures.map((f) => (f.id === id ? { ...f, stats: after.fixtures[0].stats } : f));

    const final = projectedPoints({ fixtures: after.fixtures, live: live(after) });
    expect(total(pendingBonus(before.fixtures, live(before)))).toBeGreaterThanOrEqual(6);
    // The BPS order held, so the provisional bonus was FPL's: every one of these must agree.
    expect(projectedPoints({ fixtures: before.fixtures, live: live(before) })).toEqual(final);
    expect(projectedPoints({ fixtures: listed, live: live(before) })).toEqual(final);
    expect(projectedPoints({ fixtures: before.fixtures, live: live(after) })).toEqual(final);
    expect(projectedPoints({ fixtures: listed, live: live(after) })).toEqual(final);
  });

  it("still counts provisional bonus when FPL fills the gameweek's bonus figure before the points", () => {
    const early = sample();
    const { fixture, stats } = { fixture: early.fixtures[0].id, stats: new Map(sampleGameweek(3, []).live.elements.map((e) => [e.id, e.stats.bonus])) };
    const elements = early.live.elements.map((e) =>
      e.explain.some((x) => x.fixture === fixture) ? { ...e, stats: { ...e.stats, bonus: stats.get(e.id) ?? 0 } } : e,
    );
    const filled = { ...early, live: { ...early.live, elements } } as Sample;
    const built = projectedPoints({ fixtures: filled.fixtures, live: { gameweek: 3, elements, status: filled.status } });
    expect(total(built)).toBeGreaterThan(elements.reduce((n, e) => n + e.stats.total_points, 0));
    const page = projectedPoints(unpackLiveFeed(feedOf(filled)));
    for (const [id, points] of page) expect(points, `player ${id}`).toBe(built.get(id));
  });
});

describe("what is on", () => {
  const kickoff = Date.parse("2026-12-26T15:00:00Z");
  const match = (extra: Partial<Fixture> = {}) =>
    ({ kickoff_time: "2026-12-26T15:00:00Z", started: false, finished_provisional: false, finished: false, stats: [], ...extra }) as Fixture;
  const HOUR = 3_600_000;
  const bonus = [{ identifier: "bonus", h: [{ element: 1, value: 3 }], a: [] }];

  it("follows a match from just before kick-off to its bonus", () => {
    expect(livePhase([match()], kickoff - LEAD_MS - 1)).toBe("idle");
    expect(livePhase([match()], kickoff - LEAD_MS)).toBe("live");
    expect(livePhase([match()], kickoff + 10 * 60_000)).toBe("live"); // late to start
    expect(livePhase([match({ started: true })], kickoff + HOUR)).toBe("live");
    const fullTime = { started: true, finished_provisional: true };
    expect(livePhase([match(fullTime)], kickoff + 2 * HOUR)).toBe("bonus");
    expect(livePhase([match({ ...fullTime, stats: bonus })], kickoff + 3 * HOUR)).toBe("checking");
    expect(livePhase([match({ ...fullTime, stats: bonus })], kickoff + 12 * HOUR)).toBe("idle");
    expect(livePhase([match({ ...fullTime, stats: bonus, finished: true })], kickoff + 3 * HOUR)).toBe("idle");
    expect(livePhase([match({ ...fullTime, finished: true })], kickoff + 3 * HOUR)).toBe("idle");
  });

  it("puts a match in play before one waiting for bonus", () => {
    expect(livePhase([match({ started: true, finished_provisional: true }), match({ started: true })], kickoff + HOUR)).toBe("live");
  });

  it("gives up on a match FPL never closes", () => {
    expect(livePhase([match()], kickoff + 3 * HOUR)).toBe("idle"); // never kicked off
    expect(livePhase([match({ started: true })], kickoff + 4 * HOUR)).toBe("idle"); // abandoned
    expect(livePhase([match({ started: true, finished_provisional: true })], kickoff + 12 * HOUR)).toBe("idle");
    expect(livePhase([match({ kickoff_time: null })], kickoff)).toBe("idle"); // postponed
  });

  it("lists the kick-offs a page should watch", () => {
    const f = (event: number | null, kickoff_time: string | null, finished = false) => ({ event, kickoff_time, finished });
    const later = "2026-12-26T17:30:00Z";
    const list = [f(17, later), f(17, "2026-12-26T15:00:00Z"), f(17, later), f(17, null), f(null, null), f(16, "2026-12-21T20:00:00Z", true), f(18, "2027-01-01T15:00:00Z")];
    expect(openKickoffs(list, [16, 17])).toEqual([kickoff, Date.parse(later)]);
  });
});

describe("match pages for matches about to start", () => {
  it("are built from a day and a half before", () => {
    const upcoming = { ...snapshot.fixtures.find((f) => f.event === 4)!, started: false, finished: false, finished_provisional: false, stats: [] };
    const kickoff = Date.parse(upcoming.kickoff_time!);
    expect(kicksOffSoon(upcoming, kickoff - SOON_MS)).toBe(false);
    expect(kicksOffSoon(upcoming, kickoff - SOON_MS + 1)).toBe(true);
    expect(kicksOffSoon({ ...upcoming, event: null }, kickoff)).toBe(false);

    const at = (ms: number) => ({ bootstrap: snapshot.bootstrap, fixtures: [upcoming], generatedAt: new Date(ms).toISOString() });
    expect(builtMatchIds(at(kickoff - SOON_MS))).toEqual([]);
    expect(builtMatchIds(at(kickoff - 1000))).toEqual([upcoming.id]);
    expect(builtMatchIds(at(kickoff - 1000), [3])).toEqual([]);
    expect(buildMatchPageOrSoon(at(kickoff - SOON_MS), upcoming.id)).toBeNull();
    expect(buildMatchPageOrSoon(at(kickoff - 1000), upcoming.id)).toMatchObject({ state: "upcoming", players: [] });
  });
});

describe("the home page's scores", () => {
  const event = (id: number, extra: object = {}) => ({ id, is_current: false, is_next: false, finished: false, data_checked: false, ...extra });
  const settled = { finished: true, data_checked: true };
  const first = Date.parse("2026-12-26T12:30:00Z");
  const fixtures = [{ event: 17, kickoff_time: "2026-12-26T12:30:00Z" }];

  it("are the current gameweek's until it is final, then the next one's once it is near", () => {
    const during = [event(16, { is_current: true, finished: true }), event(17, { is_next: true })];
    expect(scoresGameweek(during, fixtures, first - 99 * SCORES_LEAD_MS)).toBe(16);
    const between = [event(16, { is_current: true, ...settled }), event(17, { is_next: true })];
    expect(scoresGameweek(between, fixtures, first - SCORES_LEAD_MS)).toBeNull();
    expect(scoresGameweek(between, fixtures, first - SCORES_LEAD_MS + 1)).toBe(17);
    expect(scoresGameweek([event(38, { is_current: true, ...settled })], fixtures, first)).toBeNull();
  });

  it("are one tile per match, linked only when there is a page", () => {
    const sample = sampleGameweek(3, ["live", "full-time", "upcoming"]);
    const clubs = Object.fromEntries(snapshot.bootstrap.teams.map((t) => [t.id, t.short_name]));
    const [live, over, next, done] = scoreTiles(unpackLiveFeed(feedOf(sample)).fixtures, 3, clubs, sample.fixtures.slice(1).map((f) => f.id), "2026-27");
    expect(live).toMatchObject({ state: "live", when: "67′", path: null });
    expect(live.score).toEqual([sample.fixtures[0].team_h_score, sample.fixtures[0].team_a_score]);
    expect(over).toMatchObject({ when: "Full time", path: `/matches/2026-27/${sample.fixtures[1].id}/` });
    expect(next).toMatchObject({ state: "upcoming", score: null, path: null });
    expect(next.when).toMatch(/^[A-Z][a-z]{2} \d\d:\d\d$/);
    expect(done.when).toBe("Confirmed");
  });
});
