import { describe, expect, it, vi } from "vitest";
import { LEAD_MS, packLiveFeed, type LiveFeed } from "../src/lib/stats/live-feed";
import { createLivePoller, feedAge, JITTER_MS, type WatchOptions } from "../src/lib/stats/live-poller";
import { sampleGameweek, type Stage } from "./live-sample";

const SECOND = 1_000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
const sample = sampleGameweek(3, []);
const KICKOFF = Date.parse(sample.fixtures[0].kickoff_time!);
const FIRST_ID = sample.fixtures[0].id;

/** A tab with a clock, timers and an API that are all moved by hand. */
function tab(startAt: number, { offset = 0 } = {}) {
  /** The server's time; the device's own clock is `offset` away from it. */
  let time = startAt;
  let visible = true;
  let stages: Stage[] = [];
  let failing = false;
  let age = 0;
  let gameweek = 3;
  const timers = new Map<number, { at: number; run: () => void }>();
  let ids = 0;
  let listener: (() => void) | null = null;
  const asked: number[] = [];
  const load = vi.fn(async (): Promise<LiveFeed> => {
    asked.push(time);
    if (failing) throw new Error("down");
    return { ...packLiveFeed({ ...sampleGameweek(gameweek, stages), fetchedAt: time - age }), sentAt: time };
  });
  const poller = createLivePoller({
    now: () => time + offset,
    setTimer: (run, ms) => {
      timers.set(++ids, { at: time + ms, run });
      return ids;
    },
    clearTimer: (id) => void timers.delete(id as number),
    random: () => 0.5,
    isVisible: () => visible,
    onVisibility: (run) => {
      listener = run;
      return () => (listener = null);
    },
    load,
  });
  const settle = () => new Promise((resolve) => setImmediate(resolve));
  return {
    poller,
    load,
    asked,
    timers,
    listening: () => listener !== null,
    now: () => time + offset,
    play: (next: Stage[]) => void (stages = next),
    turnTo: (next: number) => void (gameweek = next),
    fail: (on: boolean) => void (failing = on),
    serveOld: (ms: number) => void (age = ms),
    async start(options: WatchOptions) {
      const stop = poller.start(options);
      await this.advance(0);
      return stop;
    },
    async advance(ms: number) {
      const end = time + ms;
      for (;;) {
        const next = [...timers].filter(([, t]) => t.at <= end).sort((a, b) => a[1].at - b[1].at)[0];
        if (!next) break;
        timers.delete(next[0]);
        time = Math.max(time, next[1].at);
        next[1].run();
        await settle();
      }
      time = end;
      await settle();
    },
    async show(on: boolean) {
      visible = on;
      listener?.();
      await settle();
    },
  };
}

const kickoffs = [KICKOFF];

describe("the live poller", () => {
  it("asks nothing when every match was confirmed at the build", async () => {
    const t = tab(KICKOFF + 24 * HOUR);
    await t.start({ kickoffs: [] });
    await t.advance(24 * HOUR);
    expect(t.load).not.toHaveBeenCalled();
    expect(t.timers.size).toBe(0);
    expect(t.poller.getState().status).toBe("off");
  });

  it("waits for the kick-off, follows the match about once a minute, and stops after the bonus", async () => {
    const t = tab(KICKOFF - 2 * HOUR);
    t.play(["upcoming"]);
    await t.start({ kickoffs });
    await t.advance(2 * HOUR - LEAD_MS - 1);
    expect(t.load).not.toHaveBeenCalled();
    await t.advance(JITTER_MS);
    expect(t.load).toHaveBeenCalledTimes(1);
    expect(t.poller.getState().status).toBe("live");

    t.play(["live"]);
    const before = t.asked.length;
    await t.advance(HOUR);
    const inPlay = t.asked.length - before;
    expect(inPlay).toBeGreaterThanOrEqual(50);
    expect(inPlay).toBeLessThanOrEqual(60);

    // Two hours after kick-off: full time, then the bonus.
    t.play(["full-time"]);
    await t.advance(5 * MINUTE);
    const waiting = t.asked.length;
    await t.advance(30 * MINUTE);
    expect(t.asked.length - waiting).toBeLessThanOrEqual(10);
    expect(t.poller.getState().status).toBe("live");

    t.play(["confirmed"]);
    await t.advance(5 * MINUTE);
    const done = t.asked.length;
    expect(t.poller.getState().status).toBe("off");
    await t.advance(24 * HOUR);
    expect(t.asked.length).toBe(done);
  });

  it("asks once about a match that ended since the build, then leaves it", async () => {
    const t = tab(KICKOFF + 6 * HOUR);
    await t.start({ kickoffs });
    expect(t.load).toHaveBeenCalledTimes(1);
    expect(t.poller.getState().feed).not.toBeNull();
    await t.advance(12 * HOUR);
    expect(t.load).toHaveBeenCalledTimes(1);
  });

  it("sets its alarm for the next match in the feed", async () => {
    const t = tab(KICKOFF + 3 * HOUR);
    const later = sample.fixtures.find((f) => Date.parse(f.kickoff_time!) > KICKOFF + 4 * HOUR)!;
    const at = Date.parse(later.kickoff_time!);
    t.play(sample.fixtures.map((f) => (Date.parse(f.kickoff_time!) >= at ? "upcoming" : "confirmed")));
    await t.start({ kickoffs });
    await t.advance(at - LEAD_MS - (KICKOFF + 3 * HOUR) - 1);
    expect(t.load).toHaveBeenCalledTimes(1);
    await t.advance(JITTER_MS + 1);
    expect(t.load).toHaveBeenCalledTimes(2);
  });

  it("is quiet in a hidden tab and catches up when it is shown", async () => {
    const t = tab(KICKOFF + 10 * MINUTE);
    t.play(["live"]);
    await t.start({ kickoffs });
    await t.show(false);
    await t.advance(30 * MINUTE);
    expect(t.load).toHaveBeenCalledTimes(1);
    await t.show(true);
    await t.advance(2 * SECOND);
    expect(t.load).toHaveBeenCalledTimes(2);
    // Flicking between tabs doesn't ask again each time.
    for (let i = 0; i < 20; i++) {
      await t.show(false);
      await t.show(true);
    }
    await t.advance(10 * SECOND);
    expect(t.load).toHaveBeenCalledTimes(2);
  });

  it("backs off while the API fails, keeps what it had, and recovers", async () => {
    const t = tab(KICKOFF + 10 * MINUTE);
    t.play(["live"]);
    await t.start({ kickoffs });
    const { feed } = t.poller.getState();
    t.fail(true);
    await t.advance(HOUR);
    const { status, feed: kept } = t.poller.getState();
    expect(status).toBe("failing");
    expect(kept).toBe(feed);
    // 30 s, 1, 2, 4, 8, then every 10 minutes.
    expect(t.asked.length).toBeLessThanOrEqual(12);
    const gaps = t.asked.slice(2).map((at, i) => at - t.asked[i + 1]);
    expect(gaps.slice(0, 4)).toEqual([30, 60, 120, 240].map((s) => s * SECOND));
    expect(Math.max(...gaps)).toBe(10 * MINUTE);

    t.fail(false);
    await t.advance(10 * MINUTE);
    expect(t.poller.getState().status).toBe("live");
    expect(feedAge(t.poller.getState(), t.now())).toBeLessThan(90 * SECOND);
  });

  it("fails without figures of its own on a first load, and says so", async () => {
    const t = tab(KICKOFF + 10 * MINUTE);
    t.fail(true);
    await t.start({ kickoffs });
    expect(t.poller.getState()).toMatchObject({ status: "failing", feed: null });
  });

  it("follows one match only until that match is over", async () => {
    const t = tab(KICKOFF + 2 * HOUR);
    t.play(["confirmed", "live", "live"]);
    await t.start({ kickoffs, match: FIRST_ID });
    await t.advance(HOUR);
    expect(t.load).toHaveBeenCalledTimes(1);
    expect(t.poller.getState().status).toBe("off");
  });

  it("asks once with nothing on when the page has no figures of its own", async () => {
    const t = tab(KICKOFF + 24 * HOUR);
    await t.start({ kickoffs: [], always: true });
    await t.advance(HOUR);
    expect(t.load).toHaveBeenCalledTimes(1);
  });

  it("keeps asking while the API is still on the gameweek before the page's", async () => {
    const t = tab(KICKOFF - 60 * MINUTE);
    t.turnTo(2);
    t.play(Array<Stage>(10).fill("confirmed"));
    // Teams of Gameweek 3, read just after its deadline.
    await t.start({ kickoffs: [], always: true, gameweek: 3 });
    expect(t.poller.getState().feed?.gameweek).toBe(2);
    await t.advance(10 * MINUTE);
    const asked = t.load.mock.calls.length;
    expect(asked).toBeGreaterThan(5);
    expect(asked).toBeLessThanOrEqual(11);
    t.turnTo(3);
    t.play(Array<Stage>(10).fill("upcoming"));
    await t.advance(2 * MINUTE);
    expect(t.poller.getState().feed?.gameweek).toBe(3);
    // Then only when there is something to ask about: nothing until the match is near.
    const caughtUp = t.load.mock.calls.length;
    await t.advance(30 * MINUTE);
    expect(t.load).toHaveBeenCalledTimes(caughtUp);
    t.play(["live", ...Array<Stage>(9).fill("upcoming")]);
    await t.advance(25 * MINUTE);
    expect(t.load.mock.calls.length).toBeGreaterThan(caughtUp);
    expect(t.poller.getState().status).toBe("live");
  });

  it("asks again at once when the page's teams move on to the next gameweek", async () => {
    const t = tab(KICKOFF - 3 * HOUR);
    t.turnTo(2);
    t.play(Array<Stage>(10).fill("confirmed"));
    const stop = await t.start({ kickoffs: [], always: true, gameweek: 2 });
    await t.advance(2 * HOUR);
    expect(t.load).toHaveBeenCalledTimes(1);
    t.turnTo(3);
    t.play(Array<Stage>(10).fill("upcoming"));
    stop();
    await t.start({ kickoffs: [], always: true, gameweek: 3 });
    await t.advance(5 * SECOND);
    expect(t.poller.getState().feed?.gameweek).toBe(3);
  });

  it("notices the next gameweek in a tab nobody has touched since before the deadline", async () => {
    const t = tab(KICKOFF - 3 * HOUR);
    t.turnTo(2);
    t.play(Array<Stage>(10).fill("confirmed"));
    await t.start({ kickoffs: [KICKOFF], always: true, gameweek: 2 });
    t.turnTo(3);
    t.play(Array<Stage>(10).fill("upcoming"));
    await t.advance(3 * HOUR);
    expect(t.poller.getState().feed?.gameweek).toBe(3);
  });

  it("stops when the page is left, dropping an answer on its way", async () => {
    const t = tab(KICKOFF + 10 * MINUTE);
    t.play(["live"]);
    const stop = await t.start({ kickoffs });
    stop();
    expect(t.timers.size).toBe(0);
    expect(t.listening()).toBe(false);
    await t.advance(HOUR);
    expect(t.load).toHaveBeenCalledTimes(1);
    // The next page starts from the feed this one had, and asks when that runs out.
    await t.start({ kickoffs });
    await t.advance(2 * SECOND);
    expect(t.load).toHaveBeenCalledTimes(2);
  });

  it("tells the age by the server's clock, however wrong the device's is", async () => {
    const t = tab(KICKOFF + 10 * MINUTE, { offset: -3 * HOUR });
    t.play(["live"]);
    t.serveOld(20 * SECOND);
    // By this device the match is hours away, so nothing is asked until it is told to.
    await t.start({ kickoffs, always: true });
    await t.advance(15 * SECOND);
    expect(feedAge(t.poller.getState(), t.now())).toBe(35 * SECOND);
    expect(t.poller.getState().status).toBe("live");
  });

  it("never goes back to an older answer", async () => {
    const t = tab(KICKOFF + 10 * MINUTE);
    t.play(["live"]);
    await t.start({ kickoffs });
    const { feed } = t.poller.getState();
    t.serveOld(30 * MINUTE);
    await t.advance(3 * MINUTE);
    expect(t.load.mock.calls.length).toBeGreaterThan(1);
    expect(t.poller.getState().feed).toBe(feed);
  });
});
