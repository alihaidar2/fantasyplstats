// GET /api/live: the current gameweek's scores and points while matches are
// on, packed small (src/lib/stats/live-feed.ts).
//
// Every visitor shares one answer. FPL is asked only when that answer has run
// out, by one request at a time however many visitors are waiting, and never
// more than UPSTREAM_PER_MINUTE times a minute. Nothing a caller sends is
// read, so nothing a caller sends can reach FPL. When FPL fails, the last
// answer is sent again with the time it was really fetched, and FPL is left
// alone for a while.
//
// All of this is per running instance: Azure starts and stops them as it
// likes, so the most FPL can be asked is this much times the instances.

import { FplRequestError, type FplClient, type FplGameweekClient } from "../../src/lib/fpl/client";
import type { Fixture } from "../../src/lib/fpl/schemas";
import { LEAD_MS, livePhase, packLiveFeed, REFRESH_MS, type LiveFeed, type LivePhase } from "../../src/lib/stats/live-feed";
import type { Answer } from "./handlers";

const MINUTE = 60_000;

/** The season's fixture list (which gameweek it is, when the next match starts) is read again after this long. */
export const SCHEDULE_TTL_MS = 30 * MINUTE;
/** FPL's deadline is this long before a gameweek's first kick-off, and the gameweek is current from then. */
export const DEADLINE_LEAD_MS = 90 * MINUTE;
/** The most requests to FPL in any minute. A refresh makes 3, or 4 when the fixture list is due too. */
export const UPSTREAM_PER_MINUTE = 8;
/** After a failure FPL is left alone this long, doubling with each further one. */
const RETRY_MS = MINUTE;
const MAX_RETRY_MS = 5 * MINUTE;
/** An older answer than this isn't sent: the page's own figures are as good. */
export const MAX_STALE_MS = 6 * 60 * MINUTE;
/** With an answer to fall back on, a visitor waits this long for a new one. */
const PATIENCE_MS = 3_000;
/** Without one, this long. Azure cuts a request off after 45 seconds. */
const TIMEOUT_MS = 25_000;

/** How long a shared cache may reuse an answer, in seconds. The page asks past its own cache. */
const MAX_AGE_SECONDS: Record<LivePhase, number> = { live: 15, bonus: 30, checking: 60, idle: 60 };

const HEADERS = { "Content-Type": "application/json; charset=utf-8", "X-Content-Type-Options": "nosniff" };

export type LiveClient = Pick<FplClient, "getFixtures"> & Pick<FplGameweekClient, "getEventLive" | "getEventStatus" | "getGameweekFixtures">;

export interface LiveOptions {
  client: LiveClient;
  now?: () => number;
  log?: (message: string) => void;
  /** Resolves after a time; the tests drive it by hand. */
  wait?: (ms: number) => Promise<void>;
}

type ScheduledFixture = Pick<Fixture, "event" | "kickoff_time">;

/** The gameweek that is current at `now`: the latest whose deadline has passed. Null before the season's first. */
export function gameweekAt(fixtures: readonly ScheduledFixture[], now: number): number | null {
  let current: number | null = null;
  for (const f of fixtures) {
    if (f.event === null || f.kickoff_time === null) continue;
    if (Date.parse(f.kickoff_time) - DEADLINE_LEAD_MS <= now && f.event > (current ?? 0)) current = f.event;
  }
  return current;
}

/** Something FPL sent that is well formed but can't be right. */
class BadData extends Error {}

/** Why a refresh failed, for the page: FPL is updating the game, or it isn't answering. */
const reasonOf = (error: unknown) =>
  error instanceof FplRequestError && (error.updating || error.status === 503) ? "fpl_updating" : "fpl_unavailable";

export function createLive({
  client,
  now = Date.now,
  log = () => {},
  wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms).unref?.()),
}: LiveOptions) {
  let schedule: { fixtures: ScheduledFixture[]; readAt: number } | null = null;
  let last: { feed: Omit<LiveFeed, "sentAt">; phase: LivePhase; expires: number } | null = null;
  let refreshing: Promise<void> | null = null;
  let failures = 0;
  let retryAt = 0;
  let reason = "fpl_unavailable";
  let asked: number[] = [];

  /** One request to FPL, counted. The cap can't be reached by the timings above: it is there in case they are ever wrong. */
  const ask = <T>(request: () => Promise<T>): Promise<T> => {
    const at = now();
    asked = asked.filter((t) => t > at - MINUTE);
    if (asked.length >= UPSTREAM_PER_MINUTE) return Promise.reject(new BadData("too many requests to FPL in a minute"));
    asked.push(at);
    return request();
  };

  async function readSchedule(at: number): Promise<ScheduledFixture[]> {
    if (schedule && at - schedule.readAt < SCHEDULE_TTL_MS) return schedule.fixtures;
    try {
      const fixtures = await ask(() => client.getFixtures());
      if (!fixtures.some((f) => f.event !== null)) throw new BadData("fixtures/ has no gameweeks");
      schedule = { fixtures: fixtures.map(({ event, kickoff_time }) => ({ event, kickoff_time })), readAt: at };
    } catch (error) {
      // An old list still says which gameweek it is.
      if (!schedule) throw error;
      log(`live: kept the old fixture list: ${error instanceof Error ? error.message : "unknown error"}`);
    }
    return schedule.fixtures;
  }

  async function refresh(): Promise<void> {
    const at = now();
    const list = await readSchedule(at);
    const gameweek = gameweekAt(list, at);
    if (gameweek === null) throw new BadData("no gameweek has started");
    // One after another: this client is allowed one request at a time (service.ts).
    const fixtures = await ask(() => client.getGameweekFixtures(gameweek));
    const live = await ask(() => client.getEventLive(gameweek));
    const status = await ask(() => client.getEventStatus());

    if (fixtures.length === 0 || fixtures.some((f) => f.event !== gameweek)) throw new BadData(`fixtures/?event=${gameweek} isn't that gameweek`);
    // The list can be from before FPL opened a new season, whose gameweek of that number is months away.
    if (gameweekAt(fixtures, at) !== gameweek) {
      schedule = null;
      throw new BadData(`gameweek ${gameweek} hasn't started: the fixture list was out of date`);
    }
    // FPL answers with no players for a gameweek it hasn't started: wrong once someone has played.
    if (fixtures.some((f) => f.minutes > 0) && !live.elements.some((e) => e.stats.minutes > 0)) {
      throw new BadData(`event/${gameweek}/live/ has no points for a match in play`);
    }

    const phase = livePhase(fixtures, at);
    // An idle answer mustn't outlast the wait for the next match, this gameweek's or the next one's.
    const upcoming = [...list, ...fixtures].flatMap((f) => (f.kickoff_time === null ? [] : [Date.parse(f.kickoff_time) - LEAD_MS])).filter((t) => t > at);
    last = {
      feed: packLiveFeed({ gameweek, fixtures, live, status, fetchedAt: at }),
      phase,
      expires: Math.min(at + REFRESH_MS[phase], ...upcoming),
    };
  }

  /** Starts a refresh unless one is running or FPL is being left alone. */
  function update(): Promise<void> | null {
    if (refreshing) return refreshing;
    const at = now();
    if ((last && at < last.expires) || at < retryAt) return null;
    refreshing = refresh()
      .then(
        () => {
          failures = 0;
        },
        (error: unknown) => {
          failures++;
          retryAt = now() + Math.min(RETRY_MS * 2 ** (failures - 1), MAX_RETRY_MS);
          reason = reasonOf(error);
          log(`live: ${error instanceof Error ? error.message : "unknown error"}`);
        },
      )
      .finally(() => {
        refreshing = null;
      });
    return refreshing;
  }

  const usable = () => last !== null && now() - last.feed.fetchedAt < MAX_STALE_MS;

  return async function live(): Promise<Answer> {
    const pending = update();
    if (pending) await Promise.race([pending, wait(usable() ? PATIENCE_MS : TIMEOUT_MS)]);
    if (!last || !usable()) {
      return { status: reason === "fpl_updating" ? 503 : 502, headers: { ...HEADERS, "Cache-Control": "no-store" }, body: { error: reason } };
    }
    const fresh = now() < last.expires;
    const body: LiveFeed = { ...last.feed, sentAt: now() };
    return {
      status: 200,
      headers: { ...HEADERS, "Cache-Control": fresh ? `public, max-age=${MAX_AGE_SECONDS[last.phase]}` : "no-store" },
      body,
    };
  };
}
