// Automatic substitutions and the vice-captain, projected before FPL makes
// them. FPL does both once the gameweek's last match is over; until then its
// picks still have the team as it stood at the deadline. This works out what
// FPL will do from who has played, by FPL's own rules:
//
// - A starter who didn't play is replaced by the first substitute, in the
//   bench's order, who did and who leaves a legal formation. A goalkeeper is
//   only ever replaced by the goalkeeper on the bench.
// - A captain who didn't play hands the armband (doubled, or tripled with a
//   Triple Captain) to the vice-captain. If neither played, nobody has it.
// - With a Bench Boost all fifteen count, so there is nobody to bring on.
//
// A player "didn't play" only once his club's matches in the gameweek are
// over (or it has none). Pure and framework-free.

import type { LiveData } from "./live-feed";
import type { RivalPick, RivalTeam } from "./rivals";
import { POSITION_RULES, SQUAD_SIZE, XI_SIZE, type PositionId } from "./tools";

/**
 * - played: he has been on the pitch this gameweek (or been booked or sent off, which FPL counts as playing).
 * - out: he hasn't, and his club has no match left in it.
 * - pending: he hasn't yet, and still can.
 */
export type PlayerState = "played" | "out" | "pending";

export interface ProjectedSub {
  out: number;
  in: number;
  /** The substitute hasn't played yet: he comes on if he does. */
  waiting: boolean;
}

export interface ProjectedArmband {
  /** The captain who didn't play. */
  from: number;
  /** The vice-captain, or null when he didn't play either: nobody's points are doubled. */
  to: number | null;
  /** The vice-captain hasn't played yet. */
  waiting: boolean;
}

export interface Projection {
  /** The picks in the same order, with the multipliers FPL is expected to end on. */
  picks: RivalPick[];
  /** Substitutions FPL hasn't made yet, in the order it will make them. */
  subs: ProjectedSub[];
  armband: ProjectedArmband | null;
  /** FPL's own substitutions are in the picks already, so none are projected on top. */
  fpl: boolean;
}

const BENCH_BOOST = "bboost";

const legal = (counts: Readonly<Record<PositionId, number>>) => POSITION_RULES.every((r) => counts[r.id] >= r.minXI && counts[r.id] <= r.maxXI);

/**
 * Whether FPL has already made its substitutions in these picks: it says so,
 * or a multiplier shows it (someone in the eleven counts for nothing, or
 * someone on the bench counts, without a Bench Boost).
 */
function alreadyMade({ picks, chip, subs }: Pick<RivalTeam, "picks" | "chip" | "subs">): boolean {
  if (subs && subs.length > 0) return true;
  if (chip === BENCH_BOOST) return false;
  return picks.slice(0, XI_SIZE).some(([, m]) => m === 0) || picks.slice(XI_SIZE).some(([, m]) => m > 0);
}

/**
 * The team as FPL is expected to count it. `state` says whether each player
 * has played, `position` his position (undefined for a player the page doesn't
 * know: then no substitution is projected, because the formation can't be checked).
 */
export function projectTeam(
  team: Pick<RivalTeam, "picks" | "chip" | "vice" | "subs">,
  state: (id: number) => PlayerState,
  position: (id: number) => PositionId | undefined,
): Projection {
  const picks = team.picks.map(([id, m]): RivalPick => [id, m]);
  const fpl = alreadyMade(team);
  const result: Projection = { picks, subs: [], armband: null, fpl };
  if (picks.length !== SQUAD_SIZE) return result;

  // The armband first: a captain who is substituted has already handed it on.
  const captain = picks.find(([, m]) => m >= 2);
  if (captain && state(captain[0]) === "out" && team.vice !== undefined && team.vice !== captain[0]) {
    const vice = picks.find(([id, m]) => id === team.vice && m > 0);
    const times = captain[1];
    captain[1] = 1;
    if (vice && state(vice[0]) !== "out") {
      vice[1] = times;
      result.armband = { from: captain[0], to: vice[0], waiting: state(vice[0]) === "pending" };
    } else {
      result.armband = { from: captain[0], to: null, waiting: false };
    }
  }

  if (fpl || team.chip === BENCH_BOOST) return result;
  const eleven = picks.slice(0, XI_SIZE);
  const bench = picks.slice(XI_SIZE);
  const positions = eleven.map(([id]) => position(id));
  if (positions.some((p) => p === undefined)) return result;
  const counts: Record<PositionId, number> = { 1: 0, 2: 0, 3: 0, 4: 0 };
  for (const p of positions) counts[p!]++;
  // A team FPL wouldn't allow isn't one to reason about.
  if (!legal(counts)) return result;

  const used = new Set<number>();
  eleven.forEach((starter, i) => {
    if (state(starter[0]) !== "out") return;
    const from = positions[i]!;
    for (const sub of bench) {
      const to = position(sub[0]);
      if (to === undefined || used.has(sub[0]) || state(sub[0]) === "out") continue;
      if ((from === 1) !== (to === 1)) continue;
      const after = { ...counts, [from]: counts[from] - 1 };
      after[to]++;
      if (!legal(after)) continue;
      counts[from]--;
      counts[to]++;
      used.add(sub[0]);
      starter[1] = 0;
      sub[1] = 1;
      result.subs.push({ out: starter[0], in: sub[0], waiting: state(sub[0]) === "pending" });
      return;
    }
  });
  return result;
}

// ─── Who has played ─────────────────────────────────────────────────────────

export interface GameweekFacts {
  state: (id: number) => PlayerState;
  /** His club has a match in the gameweek that isn't at full time: in play, or to come. */
  left: (id: number) => boolean;
  /** His club is playing now. */
  playing: (id: number) => boolean;
  /** His club has a match in play or to come in which it hasn't conceded. */
  cleanSheet: (id: number) => boolean;
  /** Some match has kicked off, and not every match is confirmed: the gameweek is being played. */
  inPlay: boolean;
  /** Every match is at full time (or there are none). */
  over: boolean;
}

/**
 * What the live feed says about who has played. `clubOf` gives a player's
 * club by FPL's id; a player it doesn't know is always "pending", so he is
 * never taken off on a guess. A match with no kick-off time has been
 * postponed: its clubs aren't waited for.
 */
export function gameweekFacts({ fixtures, live }: Pick<LiveData, "fixtures" | "live">, clubOf: (id: number) => number | undefined): GameweekFacts {
  const matches = fixtures.filter((f) => f.event === live.gameweek && f.kickoff_time !== null);
  const open = new Set<number>();
  const now = new Set<number>();
  const unbeaten = new Set<number>();
  const appeared = new Set<number>();
  for (const f of matches) {
    if (!f.finished_provisional && !f.finished) {
      for (const club of [f.team_h, f.team_a]) open.add(club);
      if (!f.team_a_score) unbeaten.add(f.team_h);
      if (!f.team_h_score) unbeaten.add(f.team_a);
    }
    if (f.started && !f.finished_provisional && !f.finished) for (const club of [f.team_h, f.team_a]) now.add(club);
    for (const stat of f.stats) {
      if (stat.identifier !== "yellow_cards" && stat.identifier !== "red_cards") continue;
      for (const row of [...stat.h, ...stat.a]) if (row.value > 0) appeared.add(row.element);
    }
  }
  for (const p of live.elements) if (p.stats.minutes > 0) appeared.add(p.id);
  const has = (clubs: ReadonlySet<number>) => (id: number) => {
    const club = clubOf(id);
    return club !== undefined && clubs.has(club);
  };
  const left = has(open);
  return {
    state: (id) => (appeared.has(id) ? "played" : clubOf(id) === undefined || left(id) ? "pending" : "out"),
    left,
    playing: has(now),
    cleanSheet: has(unbeaten),
    inPlay: matches.some((f) => f.started) && !matches.every((f) => f.finished),
    over: matches.every((f) => f.finished_provisional || f.finished),
  };
}
