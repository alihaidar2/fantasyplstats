// What the top of the home page says while a gameweek is being played: which
// gameweek it is about, how far it has got, and the title, line and figures
// that go with it. The build works it out from the snapshot and the browser
// from the live feed, by the same functions. Framework-free, no zod. The
// players' part, which needs their names, is home-round-players.ts.

import { formatShortDeadline } from "../deadline";
import { fixturesInGameweek } from "../fpl/accessors";
import type { LiveFixture } from "./live";
import { bonusAdded, matchState } from "./live";
import { livePhase } from "./live-feed";

/**
 * - locked: the deadline has passed and no match has started.
 * - live: a match is on now.
 * - between: some matches are over and none is on: between two matches, or two match days.
 * - over: the last match is over, and FPL hasn't confirmed them all (bonus may still be to come).
 * - confirmed: FPL has confirmed every match. Its last check of the points, which settles the gameweek, may not be done.
 *
 * A settled gameweek has no round: the page is then about its results and its recap.
 */
export type RoundPhase = "locked" | "live" | "between" | "over" | "confirmed";

export interface Round {
  gameweek: number;
  phase: RoundPhase;
  total: number;
  /** At full time, confirmed or not. */
  over: number;
  on: number;
  toCome: number;
  goals: number;
  /** FPL has added the bonus of every match that is over. */
  bonusIn: boolean;
  /** The next kick-off: the clubs' codes, how many more matches start with it, and when ("Sun 14:00", UK time). */
  next: { home: string; away: string; more: number; when: string } | null;
}

/**
 * Where a gameweek is, `at` the moment its figures are from. A match that
 * started and never ended (abandoned) isn't on for ever, and a kick-off that
 * never came isn't the next one: livePhase says when to stop waiting. Null
 * for a gameweek without matches.
 */
export function buildRound(fixtures: readonly LiveFixture[], gameweek: number, clubs: Readonly<Record<number, string>>, at: number): Round | null {
  const matches = fixturesInGameweek({ fixtures }, gameweek);
  if (matches.length === 0) return null;
  const waitedFor = (f: LiveFixture) => livePhase([f], at) === "live";
  const upcoming = matches.filter((f) => matchState(f) === "upcoming");
  const done = matches.filter((f) => f.finished || f.finished_provisional);
  const on = matches.filter((f) => matchState(f) === "live" && waitedFor(f)).length;
  const ahead = upcoming.filter((f) => f.kickoff_time !== null && (Date.parse(f.kickoff_time) > at || waitedFor(f)));
  const first = ahead.reduce<LiveFixture | null>((a, f) => (a && a.kickoff_time! <= f.kickoff_time! ? a : f), null);
  return {
    gameweek,
    phase:
      on > 0
        ? "live"
        : upcoming.length === matches.length
          ? "locked"
          : done.length < matches.length
            ? "between"
            : matches.every((f) => f.finished)
              ? "confirmed"
              : "over",
    total: matches.length,
    over: done.length,
    on,
    toCome: upcoming.length,
    goals: matches.reduce((n, f) => (matchState(f) === "upcoming" ? n : n + (f.team_h_score ?? 0) + (f.team_a_score ?? 0)), 0),
    bonusIn: done.every(bonusAdded),
    next: first && {
      home: clubs[first.team_h] ?? "—",
      away: clubs[first.team_a] ?? "—",
      more: ahead.filter((f) => f.kickoff_time === first.kickoff_time).length - 1,
      when: formatShortDeadline(first.kickoff_time!),
    },
  };
}

// ─── Which gameweek ─────────────────────────────────────────────────────────

/** The gameweek after the page's own, ready for its deadline to pass before the site is built again. */
export interface NextRound {
  /** ISO time. */
  deadline: string;
  round: Round;
}

export interface RoundSources {
  /** From the build; null when the build's page is about a settled gameweek. */
  built: Round | null;
  /** The settled gameweek the build's page is about; null before the season. */
  settled: number | null;
  next: NextRound | null;
}

/** How long the clock alone may say that a gameweek has begun. FPL takes an hour or so to move on after a deadline; much later, something is wrong. */
const CLOCK_MS = 12 * 60 * 60_000;

/** Whether a deadline has passed so lately that FPL may not have moved on. */
export function justLocked(deadline: string, now: number): boolean {
  const since = now - Date.parse(deadline);
  return since >= 0 && since < CLOCK_MS;
}

/**
 * The gameweek the top is about: the newest that anything says has started.
 * The feed counts from its gameweek on, the clock from a deadline
 * (justLocked). Null leaves the settled gameweek's
 * page as it was built: a feed about that gameweek has no news for it.
 */
export function chooseRound(
  { built, settled, next }: RoundSources,
  feed: Round | null,
  deadlinePassed: boolean,
): { round: Round; from: "feed" | "build" | "clock" } | null {
  const own = built?.gameweek ?? (settled ?? 0) + 1;
  const clock = next && deadlinePassed ? next.round : null;
  if (feed && feed.gameweek >= own && feed.gameweek >= (clock?.gameweek ?? 0)) return { round: feed, from: "feed" };
  if (clock && clock.gameweek >= own) return { round: clock, from: "clock" };
  return built && { round: built, from: "build" };
}

// ─── In words ───────────────────────────────────────────────────────────────

/** `stale`: matches should be on and updates aren't getting through, so "now" can't be said. */
export function roundTitle({ gameweek, phase }: Pick<Round, "gameweek" | "phase">, stale = false): string {
  const state = phase === "locked" ? "is locked" : phase === "over" || phase === "confirmed" ? "is over" : phase === "live" && !stale ? "is live" : "so far";
  return `Gameweek ${gameweek} ${state}`;
}

const list = (parts: string[]) => (parts.length < 2 ? parts.join("") : `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}`);
const be = (n: number) => (n === 1 ? "is" : "are");
const some = (n: number) => `${n} ${n === 1 ? "match" : "matches"}`;

export function roundLead(round: Round, stale = false): string {
  const { phase, total, over, on, toCome, next, bonusIn } = round;
  const kickOff = next && `${next.home} v ${next.away}${next.more > 0 ? ` and ${next.more} more` : ""}, ${next.when} UK time.`;
  if (phase === "locked") return `The deadline has passed. ${kickOff ? `First match: ${kickOff}` : "No match has a kick-off time yet."}`;
  if (phase === "confirmed") return "FPL has confirmed every match. Its final check of the points comes next.";
  if (phase === "over") {
    const wait = bonusIn ? "confirmed every result" : "added all the bonus points";
    return stale ? `Every match is over. At the last update, FPL hadn't ${wait}.` : `Every match is over. FPL hasn't ${wait} yet, so points can still change.`;
  }
  if (stale) return `At the last update, ${over} of ${some(total)} ${over === 1 ? "was" : "were"} over.`;
  if (phase === "between") return `${over} of ${some(total)} ${be(over)} over.${kickOff ? ` Next: ${kickOff}` : ""}`;
  return `${list([`${some(on)} ${be(on)} on now`, ...(over > 0 ? [`${over} ${be(over)} over`] : []), ...(toCome > 0 ? [`${toCome} ${be(toCome)} still to come`] : [])])}.`;
}

/**
 * The longest line this gameweek can come to, for the page to keep the room
 * of. Every state's line at its fullest, and a few letters more: how lines
 * break also depends on which letters they have.
 */
export function longestLead(total: number, others: readonly string[] = []): string {
  const full: Round = {
    gameweek: 38, phase: "live", total, over: total, on: total, toCome: total, goals: 0, bonusIn: false,
    next: { home: "MUN", away: "WHU", more: total, when: "Wed 20:00" },
  };
  const leads = (["locked", "live", "between", "over", "confirmed"] as const).map((phase) => roundLead({ ...full, phase }));
  return `${[...leads, ...others].reduce((a, b) => (b.length > a.length ? b : a))} WWW`;
}

// ─── In figures ─────────────────────────────────────────────────────────────

export interface RoundFigure {
  label: string;
  value: string;
  note: string;
  /** The page of the player the note names. */
  path?: string;
}

/** A player and what he has so far, provisional bonus included; null before he has played. */
export interface RoundPlayer {
  name: string;
  path: string;
  points: number | null;
}

/** The figure strip: only what is true while a gameweek is on. FPL works out the average, the best team and the ranks later. */
export function roundFigures(round: Round, players: { best: RoundPlayer | null; captain: RoundPlayer | null }, stale = false): RoundFigure[] {
  const moving = stale && (round.phase === "locked" || round.phase === "live" || round.phase === "between");
  const count = (label: string, n: number, note: string): RoundFigure => (moving ? { label, value: "–", note: "not known" } : { label, value: String(n), note });
  const { best, captain } = players;
  return [
    moving && round.phase !== "locked" ? { label: "Over", value: String(round.over), note: "or more" } : count("Over", round.over, `of ${some(round.total)}`),
    count("On now", round.on, round.on === 1 ? "match" : "matches"),
    count("To come", round.toCome, round.toCome === 1 ? "match" : "matches"),
    { label: "Goals", value: String(round.goals), note: "so far" },
    best?.points != null ? { label: "Best so far", value: String(best.points), note: best.name, path: best.path } : { label: "Best so far", value: "–", note: "nobody yet" },
    ...(captain ? [{ label: "Captain", value: captain.points === null ? "–" : String(captain.points), note: captain.name, path: captain.path }] : []),
  ];
}
