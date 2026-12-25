import { describe, expect, it, vi } from "vitest";
import { createNews, DEADLINE_TTL_MS, DEADLINE_WINDOW_MS, MAX_STALE_MS, NEWS_TTL_MS, newsExpiry } from "../api/src/news";
import { FplRequestError } from "../src/lib/fpl";
import type { FplNewsClient } from "../src/lib/fpl/client";
import { isNewsFeed, type NewsFeed } from "../src/lib/stats/news-feed";
import { knock, sampleNews } from "./news-sample";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DEADLINE = Date.parse(sampleNews().events.find((e) => e.id === 4)!.deadline_time!);

function setup(startAt = DEADLINE - 48 * HOUR) {
  let time = startAt;
  let game = sampleNews();
  const waits: { ms: number; done: () => void }[] = [];
  const getNewsBootstrap = vi.fn<FplNewsClient["getNewsBootstrap"]>(async () => game);
  const news = createNews({
    client: { getNewsBootstrap },
    now: () => time,
    wait: (ms) => new Promise((resolve) => waits.push({ ms, done: resolve })),
  });
  return {
    news,
    getNewsBootstrap,
    waits,
    calls: () => getNewsBootstrap.mock.calls.length,
    advance: (ms: number) => void (time += ms),
    at: () => time,
    change: (next: ReturnType<typeof sampleNews>) => void (game = next),
    feed: async () => {
      const answer = await news();
      expect(answer.status).toBe(200);
      expect(isNewsFeed(answer.body)).toBe(true);
      return { ...answer, body: answer.body as NewsFeed };
    },
  };
}

const down = () => new FplRequestError("HTTP 500", "https://fpl.test/", 500, true);

describe("GET /api/news", () => {
  it("asks FPL nothing until someone asks it", () => {
    const { calls, advance } = setup();
    advance(24 * HOUR);
    expect(calls()).toBe(0);
  });

  it("answers everyone from one request for 15 minutes", async () => {
    const { feed, calls, advance, at, change } = setup();
    const answers = await Promise.all(Array.from({ length: 500 }, () => feed()));
    expect(calls()).toBe(1);
    expect(answers[499].body).toMatchObject({ season: "2026-27", fetchedAt: at(), sentAt: at() });
    expect(answers[0].headers["Cache-Control"]).toBe("public, max-age=60");
    change(sampleNews({ 1: knock }));
    advance(NEWS_TTL_MS - 1);
    const old = (await feed()).body;
    expect(calls()).toBe(1);
    expect(old.sentAt - old.fetchedAt).toBe(NEWS_TTL_MS - 1);
    advance(1);
    expect((await feed()).body.flagged.find(([id]) => id === 1)).toMatchObject({ 6: "d", 7: 50 });
    expect(calls()).toBe(2);
  });

  it("asks every 5 minutes in a deadline's last 3 hours, and as they begin", async () => {
    expect(newsExpiry([DEADLINE], DEADLINE - DEADLINE_WINDOW_MS)).toBe(DEADLINE - DEADLINE_WINDOW_MS + DEADLINE_TTL_MS);
    // Read ten minutes before those hours: good until they start.
    expect(newsExpiry([DEADLINE], DEADLINE - DEADLINE_WINDOW_MS - 10 * MINUTE)).toBe(DEADLINE - DEADLINE_WINDOW_MS);
    // One minute before: never sooner than 5 minutes.
    expect(newsExpiry([DEADLINE], DEADLINE - DEADLINE_WINDOW_MS - MINUTE)).toBe(DEADLINE - DEADLINE_WINDOW_MS + 4 * MINUTE);
    expect(newsExpiry([DEADLINE], DEADLINE)).toBe(DEADLINE + NEWS_TTL_MS);
    expect(newsExpiry([], DEADLINE)).toBe(DEADLINE + NEWS_TTL_MS);

    // Someone asks every ten seconds from four hours before the deadline to an hour after it.
    const { news, calls, advance } = setup(DEADLINE - 4 * HOUR);
    const perHour: number[] = [];
    for (let hour = 0; hour < 5; hour++) {
      const before = calls();
      for (let i = 0; i < 360; i++) {
        await news();
        advance(10_000);
      }
      perHour.push(calls() - before);
    }
    expect(perHour).toEqual([4, 12, 12, 12, 4]);
  });

  it("sends the last answer with its true age when FPL fails, and leaves FPL alone for longer each time", async () => {
    const { news, feed, calls, advance, getNewsBootstrap, at } = setup();
    const read = (await feed()).body.fetchedAt;
    getNewsBootstrap.mockImplementation(async () => {
      throw down();
    });
    advance(NEWS_TTL_MS);
    const stale = await feed();
    expect(stale.body.fetchedAt).toBe(read);
    expect(stale.body.sentAt).toBe(at());
    expect(stale.headers["Cache-Control"]).toBe("no-store");
    const before = calls();
    for (let i = 0; i < 60 * 6; i++) {
      await feed();
      advance(10_000);
    }
    // After 1, 2, 4, 8 and then 15 minutes.
    expect(calls() - before).toBeLessThanOrEqual(6);
    // Hours later it is no use to anyone.
    advance(MAX_STALE_MS);
    expect((await news()).status).toBe(502);
  });

  it("says that FPL is updating, or isn't there, when it has nothing to send", async () => {
    const { news, getNewsBootstrap, advance } = setup();
    getNewsBootstrap.mockRejectedValueOnce(new FplRequestError("updating", "https://fpl.test/", 503, true, undefined, true));
    expect(await news()).toMatchObject({ status: 503, body: { error: "fpl_updating" }, headers: { "Cache-Control": "no-store" } });
    advance(MINUTE);
    getNewsBootstrap.mockRejectedValueOnce(down());
    expect(await news()).toMatchObject({ status: 502, body: { error: "fpl_unavailable" } });
    advance(2 * MINUTE);
    expect((await news()).status).toBe(200);
  });

  it("doesn't keep a visitor waiting for a slow FPL when it has an answer", async () => {
    const { feed, getNewsBootstrap, advance, waits, at } = setup();
    await feed();
    getNewsBootstrap.mockImplementation(() => new Promise(() => {}));
    const read = at();
    advance(NEWS_TTL_MS);
    const answer = feed();
    waits.at(-1)!.done();
    expect(waits.at(-1)!.ms).toBe(3_000);
    expect((await answer).body.fetchedAt).toBe(read);
  });

  it("refuses an answer it can't tell the season of", async () => {
    const { news, change } = setup();
    change({ ...sampleNews(), events: [{ id: 2, deadline_time: null }] });
    expect((await news()).status).toBe(502);
  });
});
