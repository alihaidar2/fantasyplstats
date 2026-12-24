// The live feed: what GET /api/live answers with, and when it is worth asking.
// The API packs FPL's answers into it (api/src/live.ts) and the browser unpacks
// it into the shapes the live pages' own functions take (live.ts, match.ts), so
// both show the same figures by the same rules. Pure and framework-free, and no
// zod: this file is in the page's JavaScript.

import type { EventLive, EventStatus, Fixture, FixtureStat } from "../fpl";
import { seasonOfKickoffs } from "../season";
import { bonusAdded, type LiveFixture, type LivePoints } from "./live";

export const LIVE_FEED_VERSION = 1;

/** The fixture stats sent, by their place in this list: every one in MATCH_STAT_IDENTIFIERS (a test checks). */
export const FEED_STATS = [
  "goals_scored",
  "assists",
  "own_goals",
  "penalties_saved",
  "penalties_missed",
  "yellow_cards",
  "red_cards",
  "saves",
  "bonus",
  "bps",
  "defensive_contribution",
] as const;

/** Players and values in turn: [player id, value, player id, value, ...]. */
type FlatStat = number[];

/**
 * [id, kick-off in seconds since 1970 or null, state (0 not started, 1 in play,
 * 2 full time, 3 confirmed), minutes, home club, away club, home goals, away
 * goals, stats: home and away lists in turn, in FEED_STATS order; empty until kick-off]
 */
export type FeedFixture = [number, number | null, number, number, number, number, number | null, number | null, FlatStat[]];

/**
 * [id, points, minutes, bonus, goals, assists, clean sheets, BPS, matches]. The
 * matches he played in: a fixture's place in the feed's list, or, with more
 * than one, that place, his minutes and his bonus there for each in turn. With
 * more than one, a tenth entry has his points and clean sheets in each, in the same
 * order: at the end, so a page from before it reads the rest as it always did.
 */
export type FeedPlayer = [number, number, number, number, number, number, number, number, number | number[], number[]?];

export interface LiveFeed {
  v: typeof LIVE_FEED_VERSION;
  /** "2026-27", so a page from another season never puts these ids to its own players; "" when no match has a date. */
  season: string;
  gameweek: number;
  /** When FPL was asked, by the server's clock (ms). */
  fetchedAt: number;
  /** When this answer was sent, by the same clock, so the page can tell its age whatever the visitor's clock says. */
  sentAt: number;
  fixtures: FeedFixture[];
  players: FeedPlayer[];
  /** FPL's status per match day: [YYYY-MM-DD, points flag, bonus added]. */
  days: [string, string, boolean][];
}

// ─── Packing (the API) ──────────────────────────────────────────────────────

const flat = (rows: FixtureStat["h"]): FlatStat => rows.flatMap((r) => [r.element, r.value]);

const stateOf = (f: Pick<Fixture, "started" | "finished_provisional" | "finished">) =>
  f.finished ? 3 : f.finished_provisional ? 2 : f.started ? 1 : 0;

/** FPL's three answers for one gameweek, packed. Players with nothing so far are left out. */
export function packLiveFeed(input: {
  gameweek: number;
  fixtures: readonly Fixture[];
  live: EventLive;
  status: EventStatus;
  fetchedAt: number;
}): Omit<LiveFeed, "sentAt"> {
  const place = new Map(input.fixtures.map((f, i) => [f.id, i]));
  return {
    v: LIVE_FEED_VERSION,
    season: seasonOfKickoffs(input.fixtures) ?? "",
    gameweek: input.gameweek,
    fetchedAt: input.fetchedAt,
    fixtures: input.fixtures.map((f) => [
      f.id,
      f.kickoff_time === null ? null : Date.parse(f.kickoff_time) / 1000,
      stateOf(f),
      f.minutes,
      f.team_h,
      f.team_a,
      f.team_h_score,
      f.team_a_score,
      f.started
        ? FEED_STATS.flatMap((id) => {
            const stat = f.stats.find((s) => s.identifier === id);
            return [flat(stat?.h ?? []), flat(stat?.a ?? [])];
          })
        : [],
    ]),
    players: input.live.elements
      .filter(({ stats: s }) => s.minutes > 0 || s.total_points !== 0)
      .map(({ id, stats: s, explain }) => {
        const value = (x: (typeof explain)[number], name: string) => x.stats.find((l) => l.identifier === name)?.value ?? 0;
        const played = explain.filter((x) => value(x, "minutes") > 0 && place.has(x.fixture));
        return [
          id,
          s.total_points,
          s.minutes,
          // The points breakdown's bonus, not the gameweek's own `bonus` figure: only the breakdown
          // says it is already in his points, and the page takes this one to mean just that.
          played.length === 1 ? value(played[0], "bonus") : s.bonus,
          s.goals_scored,
          s.assists,
          s.clean_sheets,
          s.bps,
          played.length === 1
            ? place.get(played[0].fixture)!
            : played.flatMap((x) => [place.get(x.fixture)!, value(x, "minutes"), value(x, "bonus")]),
          ...(played.length > 1 ? [played.flatMap((x) => [x.stats.reduce((n, l) => n + l.points, 0), value(x, "clean_sheets")])] : []),
        ] as FeedPlayer;
      }),
    days: input.status.status.filter((d) => d.event === input.gameweek).map((d) => [d.date, d.points, d.bonus_added]),
  };
}

// ─── Unpacking (the browser) ────────────────────────────────────────────────

/** A feed as the live pages' functions take it. */
export interface LiveData {
  season: string;
  fixtures: LiveFixture[];
  live: LivePoints;
}

const unflat = (list: FlatStat = []): FixtureStat["h"] =>
  Array.from({ length: list.length / 2 }, (_, i) => ({ element: list[i * 2], value: list[i * 2 + 1] }));

/** FPL's own way of writing a time: "2026-12-26T12:30:00Z". */
const isoOf = (seconds: number) => new Date(seconds * 1000).toISOString().replace(".000Z", "Z");

export function unpackLiveFeed(feed: LiveFeed): LiveData {
  return {
    season: feed.season,
    fixtures: feed.fixtures.map(([id, kickoff, state, minutes, home, away, homeGoals, awayGoals, stats]) => ({
      id,
      event: feed.gameweek,
      kickoff_time: kickoff === null ? null : isoOf(kickoff),
      started: state > 0,
      finished_provisional: state > 1,
      finished: state > 2,
      minutes,
      team_h: home,
      team_a: away,
      team_h_score: homeGoals,
      team_a_score: awayGoals,
      stats: stats.length === 0 ? [] : FEED_STATS.map((identifier, i) => ({ identifier, h: unflat(stats[i * 2]), a: unflat(stats[i * 2 + 1]) })),
    })),
    live: {
      gameweek: feed.gameweek,
      elements: feed.players.map(([id, points, minutes, bonus, goals, assists, cleanSheets, bps, matches, byMatch]) => {
        const played = typeof matches === "number" ? [matches, minutes, bonus] : matches;
        return {
          id,
          stats: { total_points: points, minutes, bonus, goals_scored: goals, assists, clean_sheets: cleanSheets, bps },
          explain: Array.from({ length: played.length / 3 }, (_, i) => ({
            fixture: feed.fixtures[played[i * 3]][0],
            ...(byMatch ? { points: byMatch[i * 2] } : {}),
            stats: [
              { identifier: "minutes", value: played[i * 3 + 1] },
              ...(played[i * 3 + 2] ? [{ identifier: "bonus", value: played[i * 3 + 2] }] : []),
              ...(byMatch?.[i * 2 + 1] ? [{ identifier: "clean_sheets", value: byMatch[i * 2 + 1] }] : []),
            ],
          })),
        };
      }),
      status: { status: feed.days.map(([date, points, bonus_added]) => ({ event: feed.gameweek, date, points, bonus_added })) },
    },
  };
}

const isInt = (v: unknown): v is number => Number.isInteger(v);
const isIntOrNull = (v: unknown) => v === null || isInt(v);
/** A flat list of whole numbers in groups of `size`. */
const isFlat = (v: unknown, size: number) => Array.isArray(v) && v.length % size === 0 && v.every(isInt);

/** Whether a body is the feed, whole and well formed, and not a page some host sent in its place. */
export function isLiveFeed(body: unknown): body is LiveFeed {
  if (typeof body !== "object" || body === null) return false;
  const f = body as Partial<Record<keyof LiveFeed, unknown>>;
  if (f.v !== LIVE_FEED_VERSION || typeof f.season !== "string" || !isInt(f.gameweek) || !isInt(f.fetchedAt) || !isInt(f.sentAt)) return false;
  const { fixtures, players, days } = f;
  if (!Array.isArray(fixtures) || !Array.isArray(players) || !Array.isArray(days)) return false;
  const inList = (i: unknown) => isInt(i) && i >= 0 && i < fixtures.length;
  return (
    fixtures.every(
      (x) =>
        Array.isArray(x) &&
        [0, 2, 3, 4, 5].every((i) => isInt(x[i])) &&
        [1, 6, 7].every((i) => isIntOrNull(x[i])) &&
        Array.isArray(x[8]) &&
        x[8].every((s: unknown) => isFlat(s, 2)),
    ) &&
    players.every(
      (p) =>
        Array.isArray(p) &&
        p.slice(0, 8).length === 8 &&
        p.slice(0, 8).every(isInt) &&
        (inList(p[8]) || (isFlat(p[8], 3) && (p[8] as number[]).every((v, i) => i % 3 !== 0 || inList(v)))) &&
        (p[9] === undefined || (isFlat(p[9], 2) && Array.isArray(p[8]) && p[9].length / 2 === p[8].length / 3)),
    ) &&
    days.every((d) => Array.isArray(d) && typeof d[0] === "string" && typeof d[1] === "string" && typeof d[2] === "boolean")
  );
}

// ─── When to ask ────────────────────────────────────────────────────────────

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

/** A match is watched from this long before its kick-off. */
export const LEAD_MS = 5 * MINUTE;

/** How long an answer stays good, by what is going on. The API and the browser both go by it. */
export const REFRESH_MS = {
  /** A match is on, or about to be. */
  live: MINUTE,
  /** Full time, with FPL's bonus still to come. */
  bonus: 3 * MINUTE,
  /** Bonus is in, but FPL hasn't confirmed the match: a late correction can still come. */
  checking: 10 * MINUTE,
  /** Nothing is on. */
  idle: 10 * MINUTE,
} as const;

export type LivePhase = keyof typeof REFRESH_MS;

/**
 * What is going on in these matches at `now`. Each stage has an end, so a
 * match FPL never closes (abandoned, or postponed without a word) can't keep
 * anyone asking: three hours for a kick-off that never comes, four from
 * kick-off to the final whistle, twelve for the bonus and FPL's confirmation.
 */
export function livePhase(
  fixtures: readonly Pick<Fixture, "kickoff_time" | "started" | "finished_provisional" | "finished" | "stats">[],
  now: number,
): LivePhase {
  let phase: LivePhase = "idle";
  for (const f of fixtures) {
    if (f.kickoff_time === null || f.finished) continue;
    const since = now - Date.parse(f.kickoff_time);
    if (since < -LEAD_MS) continue;
    if (f.finished_provisional) {
      if (since >= 12 * HOUR) continue;
      if (!bonusAdded(f)) phase = "bonus";
      else if (phase === "idle") phase = "checking";
    } else if (since < (f.started ? 4 : 3) * HOUR) {
      return "live";
    }
  }
  return phase;
}

/**
 * When the page should be watching: the kick-offs (ms) of the matches that
 * weren't confirmed when the site was built, in the gameweeks given. The
 * browser asks the API only once one of them is near or has gone.
 */
export function openKickoffs(fixtures: readonly Pick<Fixture, "event" | "kickoff_time" | "finished">[], gameweeks: readonly number[]): number[] {
  const times = fixtures
    .filter((f) => !f.finished && f.kickoff_time !== null && f.event !== null && gameweeks.includes(f.event))
    .map((f) => Date.parse(f.kickoff_time!));
  return [...new Set(times)].sort((a, b) => a - b);
}
