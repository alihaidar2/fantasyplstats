// Asks the API for the live feed, only while it is worth it: a match is on,
// about to start or waiting for its bonus, and the tab is being looked at. It
// stops otherwise, slows down after failures, and never replaces newer figures
// with older ones. One per tab (src/components/features/live/use-live.ts).
// Framework-free, with its clock, timers and tab passed in, so the tests drive it.

import { LEAD_MS, livePhase, REFRESH_MS, unpackLiveFeed, type LiveData, type LiveFeed, type LivePhase } from "./live-feed";

export interface PollerEnv {
  now: () => number;
  setTimer: (run: () => void, ms: number) => unknown;
  clearTimer: (timer: unknown) => void;
  /** 0 to 1, for the jitter. */
  random: () => number;
  isVisible: () => boolean;
  /** Calls back whenever the tab is shown or hidden. Returns how to stop. */
  onVisibility: (run: () => void) => () => void;
  /** Fetches one feed, or throws. */
  load: (signal: AbortSignal) => Promise<LiveFeed>;
}

export interface WatchOptions {
  /** Kick-offs (ms) of the matches still open when the page was built: nothing is asked before the first is near. */
  kickoffs: readonly number[];
  /** Follow this match only: stop once it is over, whatever else is on. */
  match?: number;
  /** Ask once even with nothing on (rival analysis has no figures of its own to fall back on). */
  always?: boolean;
  /** The gameweek the page is about. With `always`, a feed that is still on an earlier one counts as none, so it asks again. */
  gameweek?: number;
}

export interface LiveState {
  feed: LiveFeed | null;
  data: LiveData | null;
  /** When the feed arrived, by this device's clock. */
  receivedAt: number;
  /**
   * off: nothing to follow. live: following along. failing: there is something
   * to follow, and the last try didn't work.
   */
  status: "off" | "live" | "failing";
}

export const OFF: LiveState = { feed: null, data: null, receivedAt: 0, status: "off" };

/** Everyone's next question is spread over this long, so they don't all arrive together. */
export const JITTER_MS = 15_000;
/** The same for a tab that has just been opened again and is behind. */
const BACK_JITTER_MS = 2_000;
/** Never sooner than this after an answer. */
const MIN_DELAY_MS = 20_000;
const FIRST_RETRY_MS = 30_000;
const MAX_RETRY_MS = 10 * 60_000;
/** A longer wait is cut into pieces of this: browsers can't hold a timer for more than 24 days. */
const MAX_TIMER_MS = 6 * 60 * 60_000;

/**
 * What a page may use of the tab's feed. One that isn't newer than the page's
 * own figures (`builtAt`) is left out. One from another season can't be used at
 * all: its ids are other players and matches now. That is a tab left open over
 * the summer, or a site not rebuilt since FPL opened the new game, and the page
 * says that updates aren't getting through.
 */
export function stateFor(state: LiveState, season: string, builtAt?: string): LiveState {
  if (state.feed === null) return state;
  if (state.feed.season !== season) return { ...state, feed: null, data: null, status: "failing" };
  return builtAt === undefined || state.feed.fetchedAt > Date.parse(builtAt) ? state : { ...state, feed: null, data: null };
}

/** How old the figures are now, by the server's clock: right even when the device's clock isn't. */
export const feedAge = (state: Pick<LiveState, "feed" | "receivedAt">, now: number): number | null =>
  state.feed ? Math.max(0, state.feed.sentAt - state.feed.fetchedAt + (now - state.receivedAt)) : null;

export function createLivePoller(env: PollerEnv) {
  let state = OFF;
  let watch: WatchOptions | null = null;
  let timer: unknown = null;
  let request: AbortController | null = null;
  let failures = 0;
  /** When the last try ended, whichever way. */
  let triedAt = 0;
  let stopListening: (() => void) | null = null;
  const listeners = new Set<() => void>();

  const set = (change: Partial<LiveState>) => {
    const next = { ...state, ...change };
    if ((Object.keys(next) as (keyof LiveState)[]).every((k) => next[k] === state[k])) return;
    state = next;
    for (const listener of listeners) listener();
  };

  /** The time by the server's clock, once it has told us. */
  const serverNow = () => (state.feed ? state.feed.sentAt + (env.now() - state.receivedAt) : env.now());

  const phase = (options: WatchOptions, now: number): LivePhase => {
    if (!state.data) return "idle";
    const { fixtures } = state.data;
    return livePhase(options.match === undefined ? fixtures : fixtures.filter((f) => f.id === options.match), now);
  };

  /** The page has nothing of its own to show, and what it has been told is nothing, or is about an earlier gameweek. */
  const lacking = (options: WatchOptions) => Boolean(options.always) && (!state.feed || state.feed.gameweek < (options.gameweek ?? 0));

  /** How long to wait before the next question; null when there is nothing left to ask about. */
  function nextDelay(options: WatchOptions): number | null {
    const now = serverNow();
    const { feed } = state;
    // A match's window has opened, and what we have is from before it did.
    const opened = options.kickoffs.some((k) => k - LEAD_MS <= now && (!feed || feed.fetchedAt < k - LEAD_MS));
    const current = phase(options, now);
    if (opened || current !== "idle" || lacking(options)) {
      if (failures > 0) {
        const wait = Math.min(FIRST_RETRY_MS * 2 ** (failures - 1), MAX_RETRY_MS) * (0.75 + env.random() / 2);
        return Math.max(0, triedAt + wait - env.now());
      }
      if (!feed || triedAt === 0) return 0;
      const good = REFRESH_MS[current === "idle" ? "live" : current];
      // Ask when the API's answer runs out. One that is already old means FPL is failing: wait the full time.
      const left = good - (now - feed.fetchedAt);
      const sinceTried = env.now() - triedAt;
      const wait = Math.max(left > 0 ? left : good - sinceTried, MIN_DELAY_MS - sinceTried);
      // Overdue: someone has come back to the tab, so don't keep them waiting.
      return wait > 0 ? wait + env.random() * JITTER_MS : env.random() * BACK_JITTER_MS;
    }
    const later = [...options.kickoffs, ...(options.match === undefined ? upcoming() : [])].map((k) => k - LEAD_MS - now).filter((ms) => ms > 0);
    return later.length > 0 ? Math.min(...later) + env.random() * JITTER_MS : null;
  }

  const upcoming = () => state.data?.fixtures.flatMap((f) => (f.kickoff_time === null || f.started ? [] : [Date.parse(f.kickoff_time)])) ?? [];

  function statusNow(options: WatchOptions): LiveState["status"] {
    const now = serverNow();
    const on = phase(options, now) !== "idle" || options.kickoffs.some((k) => k - LEAD_MS <= now && (state.feed?.fetchedAt ?? 0) < k - LEAD_MS);
    if (failures > 0 && (on || lacking(options))) return "failing";
    return on && state.feed ? "live" : "off";
  }

  function plan() {
    if (timer !== null) env.clearTimer(timer);
    timer = null;
    if (!watch) return;
    set({ status: statusNow(watch) });
    if (request || !env.isVisible()) return;
    const delay = nextDelay(watch);
    if (delay === null) return;
    timer = env.setTimer(
      () => {
        timer = null;
        if (delay > MAX_TIMER_MS) plan();
        else void ask();
      },
      Math.min(delay, MAX_TIMER_MS),
    );
  }

  async function ask() {
    if (request || !watch) return;
    const mine = new AbortController();
    request = mine;
    try {
      const feed = await env.load(mine.signal);
      if (request !== mine) return;
      failures = 0;
      // Another of the API's instances can be behind this one.
      if (!state.feed || feed.fetchedAt >= state.feed.fetchedAt) {
        set({ feed, data: feed.fetchedAt === state.feed?.fetchedAt ? state.data : unpackLiveFeed(feed), receivedAt: env.now() });
      }
    } catch {
      if (request !== mine) return;
      failures++;
    }
    request = null;
    triedAt = env.now();
    plan();
  }

  return {
    getState: () => state,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    /** Follows these matches until the function it returns is called. A new call replaces the last one. */
    start(options: WatchOptions): () => void {
      watch = options;
      stopListening?.();
      stopListening = env.onVisibility(plan);
      plan();
      return () => {
        if (watch !== options) return;
        watch = null;
        stopListening?.();
        stopListening = null;
        request?.abort();
        request = null;
        plan();
      };
    },
  };
}

export type LivePoller = ReturnType<typeof createLivePoller>;
