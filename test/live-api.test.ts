import { describe, expect, it, vi } from "vitest";
import {
  createLive,
  DEADLINE_LEAD_MS,
  gameweekAt,
  MAX_STALE_MS,
  SCHEDULE_TTL_MS,
  UPSTREAM_PER_MINUTE,
  type LiveClient,
} from "../api/src/live";
import { FplRequestError, FplValidationError, type Fixture } from "../src/lib/fpl";
import { isLiveFeed, type LiveFeed } from "../src/lib/stats/live-feed";
import { loadBootstrap, loadFixtures } from "./helpers";
import { sampleGameweek, type Sample, type Stage } from "./live-sample";

const SECOND = 1_000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;

/** The first match of the sample gameweek kicks off here; its stages are the test's to say. */
const FIRST = Date.parse(sampleGameweek(3, []).fixtures[0].kickoff_time!);

function setup(stages: readonly Stage[], startAt = FIRST + 30 * MINUTE) {
  let time = startAt;
  let sample: Sample = sampleGameweek(3, stages);
  /** The timers handlers are waiting on: a test fires them, or leaves them. */
  const waits: { ms: number; done: () => void }[] = [];
  const season = loadFixtures();
  const client = {
    getFixtures: vi.fn<LiveClient["getFixtures"]>(async () => season),
    getGameweekFixtures: vi.fn<LiveClient["getGameweekFixtures"]>(async () => sample.fixtures),
    getEventLive: vi.fn<LiveClient["getEventLive"]>(async () => sample.live),
    getEventStatus: vi.fn<LiveClient["getEventStatus"]>(async () => sample.status),
  };
  const log = vi.fn();
  const live = createLive({
    client,
    now: () => time,
    log,
    wait: (ms) => new Promise((resolve) => waits.push({ ms, done: resolve })),
  });
  return {
    client,
    live,
    log,
    waits,
    calls: () => Object.values(client).reduce((n, f) => n + f.mock.calls.length, 0),
    advance: (ms: number) => void (time += ms),
    at: () => time,
    play: (next: readonly Stage[]) => void (sample = sampleGameweek(3, next)),
    feed: async () => {
      const answer = await live();
      expect(answer.status).toBe(200);
      expect(isLiveFeed(answer.body)).toBe(true);
      return { ...answer, body: answer.body as LiveFeed };
    },
  };
}

const down = () => new FplRequestError("HTTP 500", "https://fpl.test/", 500, true);

describe("gameweekAt", () => {
  it("agrees with every deadline FPL gave", () => {
    const fixtures = loadFixtures();
    for (const event of loadBootstrap().events) {
      const own = fixtures.filter((f) => f.event === event.id);
      if (!event.deadline_time || own.length === 0) continue;
      const deadline = Date.parse(event.deadline_time);
      expect(gameweekAt(fixtures, deadline), `GW${event.id}`).toBe(event.id);
      expect(gameweekAt(fixtures, deadline - 1), `before GW${event.id}`).toBe(event.id === 1 ? null : event.id - 1);
    }
  });

  it("ignores matches without a gameweek or a time", () => {
    const f = (event: number | null, kickoff_time: string | null) => ({ event, kickoff_time }) as Fixture;
    const now = Date.parse("2026-12-26T12:00:00Z");
    expect(gameweekAt([f(null, "2026-12-01T12:00:00Z"), f(18, null), f(17, new Date(now + DEADLINE_LEAD_MS).toISOString())], now)).toBe(17);
    expect(gameweekAt([f(17, "2026-12-26T14:00:00Z")], now)).toBeNull();
  });
});

describe("GET /api/live", () => {
  it("answers everyone from one fetch for a minute while a match is on", async () => {
    const { feed, calls, advance, at } = setup(["live"]);
    const first = await feed();
    expect(first.body).toMatchObject({ gameweek: 3, fetchedAt: at(), sentAt: at() });
    expect(first.headers["Cache-Control"]).toBe("public, max-age=15");
    expect(calls()).toBe(4); // the season's fixtures, then the gameweek's three
    advance(59 * SECOND);
    const later = await feed();
    expect(calls()).toBe(4);
    expect(later.body.sentAt - later.body.fetchedAt).toBe(59 * SECOND);
    advance(SECOND);
    expect((await feed()).body.fetchedAt).toBe(at());
    expect(calls()).toBe(7);
  });

  it("shares one fetch between everyone who asks at once", async () => {
    const { live, calls } = setup(["live"]);
    const answers = await Promise.all(Array.from({ length: 500 }, () => live()));
    expect(new Set(answers.map((a) => a.status))).toEqual(new Set([200]));
    expect(calls()).toBe(4);
  });

  it("asks less when only bonus is awaited, and hardly at all when nothing is on", async () => {
    const waiting = setup(["full-time", ...Array(9).fill("confirmed")] as Stage[], FIRST + 2 * HOUR);
    await waiting.feed();
    waiting.advance(3 * MINUTE - 1);
    await waiting.feed();
    expect(waiting.calls()).toBe(4);
    waiting.advance(1);
    await waiting.feed();
    expect(waiting.calls()).toBe(7);

    const idle = setup([], FIRST + 72 * HOUR);
    await idle.feed();
    idle.advance(10 * MINUTE - 1);
    expect((await idle.feed()).headers["Cache-Control"]).toBe("public, max-age=60");
    expect(idle.calls()).toBe(4);
  });

  it("doesn't let an idle answer run into the next kick-off", async () => {
    // Six minutes before the first match: the answer is good for one of them.
    const { feed, calls, advance, client } = setup(Array(10).fill("upcoming") as Stage[], FIRST - 6 * MINUTE);
    client.getEventLive.mockResolvedValue({ elements: [] });
    expect((await feed()).body.players).toEqual([]);
    advance(MINUTE);
    await feed();
    expect(calls()).toBe(7);
  });

  it("moves to the next gameweek at its deadline", async () => {
    const next = Math.min(...loadFixtures().filter((f) => f.event === 4).map((f) => Date.parse(f.kickoff_time!)));
    const { live, client, advance } = setup([], next - DEADLINE_LEAD_MS - 1);
    await live();
    expect(client.getGameweekFixtures).toHaveBeenLastCalledWith(3);
    client.getGameweekFixtures.mockImplementation(async (gw) => sampleGameweek(gw, Array(10).fill("upcoming") as Stage[]).fixtures);
    client.getEventLive.mockResolvedValue({ elements: [] });
    advance(10 * MINUTE);
    expect((await live()).body).toMatchObject({ gameweek: 4, players: [] });
    expect(client.getEventLive).toHaveBeenLastCalledWith(4);
  });

  it("sends the last answer with its true age when FPL fails, and leaves FPL alone for longer each time", async () => {
    const { feed, client, calls, advance, log } = setup(["live"]);
    const good = await feed();
    client.getGameweekFixtures.mockRejectedValue(down());
    const asked = () => calls() - 4;

    advance(MINUTE);
    const stale = await feed();
    expect(stale.body.fetchedAt).toBe(good.body.fetchedAt);
    expect(stale.body.sentAt - stale.body.fetchedAt).toBe(MINUTE);
    expect(stale.headers["Cache-Control"]).toBe("no-store");
    expect(asked()).toBe(1);
    expect(log).toHaveBeenCalledWith("live: HTTP 500");

    // Every second for ten minutes: FPL hears from us after 1, 2, 4 and then every 5 minutes.
    for (let s = 0; s < 600; s++) {
      advance(SECOND);
      await feed();
    }
    expect(asked()).toBe(4);

    client.getGameweekFixtures.mockImplementation(async () => sampleGameweek(3, ["live"]).fixtures);
    advance(5 * MINUTE);
    const back = await feed();
    expect(back.body.sentAt).toBe(back.body.fetchedAt);
    // Back to a minute, with the count of failures forgotten.
    advance(MINUTE);
    client.getEventLive.mockRejectedValueOnce(down());
    await feed();
    const before = calls();
    advance(MINUTE);
    await feed();
    expect(calls()).toBe(before + 3);
  });

  it("stops sending an answer once it is hours old", async () => {
    const { live, client, advance } = setup(["live"]);
    await live();
    client.getGameweekFixtures.mockRejectedValue(down());
    advance(MAX_STALE_MS - 1);
    expect((await live()).status).toBe(200);
    advance(MINUTE);
    expect((await live()).status).toBe(502);
  });

  it("says why when it has nothing to send, never with a 404", async () => {
    const { live, client, calls, advance } = setup(["live"]);
    client.getFixtures.mockRejectedValue(new FplRequestError("updating", "https://fpl.test/", 503, true, undefined, true));
    expect(await live()).toMatchObject({ status: 503, body: { error: "fpl_updating" }, headers: { "Cache-Control": "no-store" } });
    // The next caller gets the same answer without FPL being asked.
    advance(30 * SECOND);
    expect((await live()).status).toBe(503);
    expect(calls()).toBe(1);

    const other = setup(["live"]);
    other.client.getEventLive.mockRejectedValue(new FplValidationError("https://fpl.test/", "  - elements: bad"));
    expect(await other.live()).toMatchObject({ status: 502, body: { error: "fpl_unavailable" } });
  });

  it("turns away answers that can't be right", async () => {
    const { feed, client, advance, log } = setup(["live"]);
    const good = await feed();
    const bad: [string, () => void][] = [
      ["no points in a match in play", () => client.getEventLive.mockResolvedValueOnce({ elements: [] })],
      ["no matches", () => client.getGameweekFixtures.mockResolvedValueOnce([])],
      ["another gameweek's matches", () => client.getGameweekFixtures.mockResolvedValueOnce(sampleGameweek(4, []).fixtures)],
    ];
    for (const [name, answer] of bad) {
      answer();
      advance(6 * MINUTE);
      expect((await feed()).body.fetchedAt, name).toBe(good.body.fetchedAt);
    }
    expect(log).toHaveBeenCalledTimes(3);
  });

  it("sends the last answer rather than keep a visitor waiting on a slow FPL", async () => {
    const { live, client, waits, advance } = setup(["live"]);
    await live();
    advance(MINUTE);
    let answer!: (fixtures: Fixture[]) => void;
    client.getGameweekFixtures.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
    const waiting = live();
    const wait = waits.at(-1)!;
    expect(wait.ms).toBe(3_000);
    wait.done();
    expect(((await waiting).body as LiveFeed).fetchedAt).toBe(FIRST + 30 * MINUTE);
    // The slow answer still counts when it comes.
    answer(sampleGameweek(3, ["live"]).fixtures);
    expect(((await live()).body as LiveFeed).fetchedAt).toBe(FIRST + 31 * MINUTE);
  });

  it("reads the season's fixtures twice an hour, and lives with an old list when it can't", async () => {
    const { feed, client, advance } = setup(["live"]);
    await feed();
    client.getFixtures.mockRejectedValue(down());
    advance(SCHEDULE_TTL_MS);
    const later = await feed();
    expect(client.getFixtures).toHaveBeenCalledTimes(2);
    expect(later.body.sentAt).toBe(later.body.fetchedAt);
  });

  it("never asks FPL more than the cap in a minute, whatever happens", async () => {
    const { live, client, advance, at } = setup(["live"]);
    const asked: number[] = [];
    let n = 0;
    for (const f of Object.values(client)) {
      const real = f.getMockImplementation()! as (...args: unknown[]) => Promise<unknown>;
      f.mockImplementation((async (...args: unknown[]) => {
        asked.push(at());
        if (n++ % 5 === 4) throw down();
        return real(...args);
      }) as never);
    }
    for (let s = 0; s < 2 * 3600; s += 5) {
      advance(5 * SECOND);
      await live();
    }
    for (const t of asked) expect(asked.filter((u) => u > t - MINUTE && u <= t).length).toBeLessThanOrEqual(UPSTREAM_PER_MINUTE);
    // Two hours of a match: 3 a minute, plus the fixture list, is the most it comes to.
    expect(asked.length).toBeLessThanOrEqual(2 * 60 * 3 + 4 + 120);
  });
});
