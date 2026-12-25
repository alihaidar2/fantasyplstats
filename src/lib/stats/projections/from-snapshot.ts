// Turns the site's snapshot into the model's input (engine.ts), two ways:
//
// - `liveInput`: for the next gameweek, from everything the snapshot has now.
//   This is what the build and the deadline archive use.
// - `asOfInput`: for a past gameweek, from only what was known before its
//   deadline. This is what the walk-forward evaluation uses.
//
// Both read the same match rows the same way, so the model that is tested is
// the model that is published.

import type { Bootstrap, Fixture, HistoryEntry, Snapshot } from "../../fpl";
import { ukDateKey } from "../../fpl/schedule";
import { banEnds } from "./availability";
import { LONG_HORIZON, START_MINUTES, type Position } from "./constants";
import type { ProjectionInput, ProjectionPlayer, UpcomingFixture } from "./engine";
import type { MatchRow } from "./minutes";
import type { PlayedMatch } from "./team-model";

export type ProjectionSnapshot = Pick<Snapshot, "bootstrap" | "fixtures" | "summaries">;

const isPosition = (type: number): type is Position => type >= 1 && type <= 4;

const byTime = (a: HistoryEntry, b: HistoryEntry) =>
  a.round - b.round || (a.kickoff_time ?? "").localeCompare(b.kickoff_time ?? "") || a.fixture - b.fixture;

/** What each player did in each fixture, from the fixtures' own stat lists (the history rows lack these two). */
function fixtureStats(fixtures: readonly Fixture[], identifier: string): Map<string, number> {
  const values = new Map<string, number>();
  for (const fixture of fixtures) {
    const stat = fixture.stats.find((s) => s.identifier === identifier);
    for (const item of [...(stat?.h ?? []), ...(stat?.a ?? [])]) values.set(`${fixture.id}:${item.element}`, item.value);
  }
  return values;
}

/** The club a history row was played for: the fixture's home or away side. */
function clubOf(row: HistoryEntry, fixtures: ReadonlyMap<number, Fixture>): number | null {
  const fixture = fixtures.get(row.fixture);
  return fixture ? (row.was_home ? fixture.team_h : fixture.team_a) : null;
}

/**
 * How many managers were playing in each gameweek. Every squad has 15 players, so it is the owners of every
 * player added up, over 15: how the model was trained. That needs a row from all 20 clubs. With one match
 * of the gameweek played it is about a tenth of the managers, and in a blank it is short all week, so FPL's
 * own count is the least it can be: the gameweek's, or while that is 0 (not settled yet) the last one's.
 */
function managersByRound(bootstrap: Bootstrap, selected: ReadonlyMap<number, number>): Map<number, number> {
  const counted = bootstrap.events.filter((e) => e.ranked_count > 0).sort((a, b) => b.id - a.id);
  return new Map([...selected].map(([round, owners]) => [round, Math.max(owners / 15, counted.find((e) => e.id <= round)?.ranked_count ?? 0)]));
}

interface Prepared {
  fixtures: Map<number, Fixture>;
  /** Each club's expected goals in each fixture: the sum of its players' in the snapshot. */
  teamXg: Map<string, number>;
  saves: Map<string, number>;
  yellows: Map<string, number>;
  /** Managers in the game in each gameweek (managersByRound). */
  managers: Map<number, number>;
}

function prepare(snapshot: ProjectionSnapshot): Prepared {
  const fixtures = new Map(snapshot.fixtures.map((f) => [f.id, f]));
  const teamXg = new Map<string, number>();
  const selected = new Map<number, number>();
  for (const summary of Object.values(snapshot.summaries)) {
    const rounds = new Set<number>();
    for (const row of summary.history) {
      // One row per player per gameweek: a double has two.
      if (!rounds.has(row.round)) selected.set(row.round, (selected.get(row.round) ?? 0) + row.selected);
      rounds.add(row.round);
      const club = clubOf(row, fixtures);
      if (club === null) continue;
      const key = `${row.fixture}:${club}`;
      teamXg.set(key, (teamXg.get(key) ?? 0) + Number(row.expected_goals));
    }
  }
  const managers = managersByRound(snapshot.bootstrap, selected);
  return { fixtures, teamXg, saves: fixtureStats(snapshot.fixtures, "saves"), yellows: fixtureStats(snapshot.fixtures, "yellow_cards"), managers };
}

function toMatchRow(id: number, row: HistoryEntry, prepared: Prepared): MatchRow {
  const club = clubOf(row, prepared.fixtures);
  const key = `${row.fixture}:${id}`;
  const managers = prepared.managers.get(row.round) ?? 0;
  return {
    minutes: row.minutes,
    started: row.minutes >= START_MINUTES,
    goals: row.goals_scored,
    assists: row.assists,
    bonus: row.bonus,
    yellowCards: prepared.yellows.get(key) ?? 0,
    saves: prepared.saves.get(key) ?? 0,
    defensiveContribution: row.defensive_contribution,
    xg: Number(row.expected_goals),
    xa: Number(row.expected_assists),
    teamXg: club === null ? null : (prepared.teamXg.get(`${row.fixture}:${club}`) ?? null),
    price: row.value,
    netTransfers: managers > 0 ? (100 * row.transfers_balance) / managers : 0,
  };
}

const isOver = (fixture: Fixture | undefined) => !!fixture && (fixture.finished || fixture.finished_provisional);

/** Finished matches of gameweeks before `gameweek`, with each side's expected goals. */
function playedMatches(snapshot: ProjectionSnapshot, prepared: Prepared, gameweek: number): PlayedMatch[] {
  return snapshot.fixtures
    .filter((f) => f.event !== null && f.event < gameweek && isOver(f) && f.team_h_score !== null && f.team_a_score !== null && f.kickoff_time)
    .map((f) => ({
      home: f.team_h,
      away: f.team_a,
      homeGoals: f.team_h_score!,
      awayGoals: f.team_a_score!,
      homeXg: prepared.teamXg.get(`${f.id}:${f.team_h}`) ?? null,
      awayXg: prepared.teamXg.get(`${f.id}:${f.team_a}`) ?? null,
      kickoff: Date.parse(f.kickoff_time!),
    }));
}

function upcomingFixtures(snapshot: ProjectionSnapshot, gameweek: number): UpcomingFixture[] {
  return snapshot.fixtures
    .filter((f) => f.event !== null && f.event >= gameweek && f.event < gameweek + LONG_HORIZON)
    .map((f) => ({ id: f.id, gameweek: f.event!, home: f.team_h, away: f.team_a }));
}

/** The gameweek's deadline, or its first kickoff when FPL gives no deadline. */
function deadlineOf(bootstrap: Bootstrap, fixtures: readonly Fixture[], gameweek: number): number | null {
  const deadline = bootstrap.events.find((e) => e.id === gameweek)?.deadline_time;
  if (deadline && Number.isFinite(Date.parse(deadline))) return Date.parse(deadline);
  const kickoffs = fixtures.filter((f) => f.event === gameweek && f.kickoff_time).map((f) => Date.parse(f.kickoff_time!));
  return kickoffs.length ? Math.min(...kickoffs) : null;
}

/** The latest gameweek, before `gameweek`, that any player has a row for. */
function lastPlayedRound(snapshot: ProjectionSnapshot, gameweek: number): number | null {
  let last: number | null = null;
  for (const summary of Object.values(snapshot.summaries)) {
    for (const row of summary.history) if (row.round < gameweek && (last === null || row.round > last)) last = row.round;
  }
  return last;
}

/**
 * The model's input for the gameweek FPL calls next, from the snapshot as it
 * stands. Null when no gameweek is next (the season is over) or it has no
 * fixtures and no deadline.
 */
export function liveInput(snapshot: ProjectionSnapshot): ProjectionInput | null {
  const next = snapshot.bootstrap.events.find((e) => e.is_next);
  if (!next) return null;
  const gameweek = next.id;
  const now = deadlineOf(snapshot.bootstrap, snapshot.fixtures, gameweek);
  if (now === null) return null;
  const prepared = prepare(snapshot);
  const lastRound = lastPlayedRound(snapshot, gameweek);
  const managers = lastRound === null ? 0 : (prepared.managers.get(lastRound) ?? 0);

  /** How many gameweeks ahead a banned player's club first plays with him allowed; undefined when his news has no date. */
  const banOver = (news: string, team: number): number | undefined => {
    const day = banEnds(news, now);
    if (day === null) return undefined;
    const back = snapshot.fixtures
      .filter((f) => f.event !== null && f.event >= gameweek && (f.team_h === team || f.team_a === team) && f.kickoff_time && ukDateKey(new Date(f.kickoff_time)) >= day)
      .map((f) => f.event! - gameweek);
    return back.length > 0 ? Math.min(...back) : Infinity;
  };

  const players: ProjectionPlayer[] = [];
  for (const element of snapshot.bootstrap.elements) {
    if (!isPosition(element.element_type)) continue;
    // Matches that are over, of gameweeks before the next: a match still being played isn't a full row yet.
    const history = (snapshot.summaries[String(element.id)]?.history ?? [])
      .filter((h) => h.round < gameweek && isOver(prepared.fixtures.get(h.fixture)))
      .sort(byTime);
    const rows = history.map((h) => toMatchRow(element.id, h, prepared));
    players.push({
      id: element.id,
      position: element.element_type,
      team: element.team,
      price: element.now_cost,
      crowd: {
        ownership: Number(element.selected_by_percent),
        netTransfers: managers > 0 ? (100 * (element.transfers_in_event - element.transfers_out_event)) / managers : 0,
        priceChange: rows.length ? element.now_cost - rows[rows.length - 1].price : 0,
      },
      rows,
      chance: element.chance_of_playing_next_round,
      status: element.status,
      ...(element.status === "s" ? { backFrom: banOver(element.news, element.team) } : {}),
    });
  }
  return { gameweek, now, players, matches: playedMatches(snapshot, prepared, gameweek), fixtures: upcomingFixtures(snapshot, gameweek) };
}

/** What a player went on to do in a gameweek. */
export interface Outcome {
  id: number;
  position: Position;
  team: number;
  /** Price and ownership at that deadline. */
  price: number;
  ownership: number;
  points: number;
  minutes: number;
  /** Matches his club played in the gameweek. */
  fixtures: number;
  /** Of those, how many he started (inferred from minutes). */
  starts: number;
  /** Started one of his club's three matches before the gameweek. */
  startedRecently: boolean;
  /** FPL-style form at the deadline: points per club match over the 30 days before it. */
  form: number;
}

export interface AsOf {
  input: ProjectionInput;
  /** One per player who had a match in the gameweek. */
  outcomes: Outcome[];
}

const DAY_MS = 86_400_000;

/**
 * The model's input for a past `gameweek`, from only what was known before
 * its deadline: match rows and results of earlier gameweeks, and the price,
 * ownership and net transfers FPL recorded at that deadline (they are on the
 * gameweek's own history row). No injury flags: FPL keeps no history of them.
 * Only players who had a match in the gameweek are included, with what they
 * went on to do. Null when the gameweek has no rows.
 *
 * `blanks` adds the players whose club has no match in the gameweek, as they
 * were at their club's last one (price and ownership; no transfers), without
 * an outcome: a plan has to know them, because they play again later.
 */
export function asOfInput(snapshot: ProjectionSnapshot, gameweek: number, { blanks = false }: { blanks?: boolean } = {}): AsOf | null {
  const prepared = prepare(snapshot);
  const managers = prepared.managers.get(gameweek) ?? 0;
  if (!(managers > 0)) return null;
  const kickoffs = snapshot.fixtures.filter((f) => f.event === gameweek && f.kickoff_time).map((f) => Date.parse(f.kickoff_time!));
  if (!kickoffs.length) return null;
  // The backtest's clock: the gameweek's first kickoff.
  const now = Math.min(...kickoffs);

  const busy = new Set(snapshot.fixtures.filter((f) => f.event === gameweek).flatMap((f) => [f.team_h, f.team_a]));

  const players: ProjectionPlayer[] = [];
  const outcomes: Outcome[] = [];
  for (const element of snapshot.bootstrap.elements) {
    if (!isPosition(element.element_type)) continue;
    const history = [...(snapshot.summaries[String(element.id)]?.history ?? [])].sort(byTime);
    const target = history.filter((h) => h.round === gameweek);
    if (!target.length) {
      const last = blanks ? history.filter((h) => h.round < gameweek).at(-1) : undefined;
      const club = last ? clubOf(last, prepared.fixtures) : null;
      if (!last || club === null || busy.has(club)) continue;
      const rows = history.filter((h) => h.round < gameweek).map((h) => toMatchRow(element.id, h, prepared));
      const ownership = (100 * last.selected) / (prepared.managers.get(last.round) || managers);
      players.push({ id: element.id, position: element.element_type, team: club, price: last.value, crowd: { ownership, netTransfers: 0, priceChange: 0 }, rows });
      continue;
    }
    const team = clubOf(target[0], prepared.fixtures);
    if (team === null) continue;
    const before = history.filter((h) => h.round < gameweek);
    const rows = before.map((h) => toMatchRow(element.id, h, prepared));
    const ownership = (100 * target[0].selected) / managers;
    players.push({
      id: element.id,
      position: element.element_type,
      team,
      price: target[0].value,
      crowd: {
        ownership,
        netTransfers: (100 * target[0].transfers_balance) / managers,
        priceChange: rows.length ? target[0].value - rows[rows.length - 1].price : 0,
      },
      rows,
    });
    const recent = before.filter((h) => {
      const kickoff = h.kickoff_time ? Date.parse(h.kickoff_time) : NaN;
      return kickoff < now && kickoff >= now - 30 * DAY_MS;
    });
    outcomes.push({
      id: element.id,
      position: element.element_type,
      team,
      price: target[0].value,
      ownership,
      points: target.reduce((sum, h) => sum + h.total_points, 0),
      minutes: target.reduce((sum, h) => sum + h.minutes, 0),
      fixtures: target.length,
      starts: target.filter((h) => h.minutes >= START_MINUTES).length,
      startedRecently: rows.slice(-3).some((r) => r.started),
      form: recent.length ? recent.reduce((sum, h) => sum + h.total_points, 0) / recent.length : 0,
    });
  }
  if (!players.length) return null;
  return {
    input: { gameweek, now, players, matches: playedMatches(snapshot, prepared, gameweek), fixtures: upcomingFixtures(snapshot, gameweek) },
    outcomes,
  };
}
