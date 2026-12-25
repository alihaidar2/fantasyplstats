// Build-time encoder for /tools/data.json: the snapshot cut down to what the
// planner and the comparison need. Server-only in practice (the route handler
// calls it); framework-free like src/lib/fpl so it can be tested directly.

import type { Snapshot } from "../fpl/snapshot-schema";
import { buildFixtureMatrix, foldForSearch } from "../fpl/transforms";
import { seasonOf } from "../recap/context";
import { HORIZON_WEIGHTS, LONG_HORIZON_WEIGHTS, PROJECTION_MODEL } from "./projections/constants";
import { buildSuspensionWatch } from "./players-hub/suspensions";
import type { Projections } from "./projections/engine";
import { publish } from "./projections/file";
import {
  PLAYER_FIELDS,
  TOOLS_DATA_VERSION,
  type FixtureRecordTuple,
  type FixtureTuple,
  type PlayerTuple,
  type ToolsDataFile,
  type ToolsEliteFile,
  type ToolsProjectionsFile,
} from "./tools";

/** How many gameweeks of fixtures the tools show. */
export const TOOLS_FIXTURE_WEEKS = 6;

/** Recent minutes are counted over this many of a club's latest finished matches. */
export const RECENT_MATCHES = 3;

const round2 = (n: number) => Math.round(n * 100) / 100;

/**
 * The gameweeks from the next deadline on, at most `count`. Empty once the
 * season's last deadline has passed: the planner is for the next deadline,
 * and there isn't one.
 */
export function upcomingGameweeks(events: Snapshot["bootstrap"]["events"], count = TOOLS_FIXTURE_WEEKS): number[] {
  const next = events.find((e) => e.is_next)?.id;
  if (next === undefined) return [];
  const last = Math.max(...events.map((e) => e.id));
  return Array.from({ length: Math.min(count, last - next + 1) }, (_, i) => next + i);
}

/**
 * Drops trailing fields at their default (available, no chance, no news; no transfers either way, no
 * recent minutes) to keep the file small.
 */
function trimTuple(t: PlayerTuple): PlayerTuple {
  const out = [...t];
  const defaults: unknown[] = [];
  defaults[20] = "a";
  defaults[21] = null;
  defaults[22] = "";
  defaults[23] = 0;
  defaults[24] = 0;
  defaults[25] = 0;
  while (out.length > 20 && out[out.length - 1] === defaults[out.length - 1]) out.pop();
  return out as PlayerTuple;
}

type Fixtures = Snapshot["fixtures"];

const isOver = (f: Fixtures[number]) => f.finished || f.finished_provisional;

/**
 * Each player's minutes in his club's latest `matches` finished matches, by player id (players with
 * none are left out). Only matches the players' histories already hold count, so a result that is in
 * before the histories are doesn't read as nobody having played. Null until every club has that many:
 * the figure would mean different things for different clubs. A player who joined since has no minutes
 * for the matches before he came.
 */
export function recentMinutes(snapshot: Snapshot, matches = RECENT_MATCHES): Map<number, number> | null {
  const inHistories = new Set<number>();
  for (const summary of Object.values(snapshot.summaries)) for (const h of summary.history) inHistories.add(h.fixture);
  const latest = new Map<number, number[]>(snapshot.bootstrap.teams.map((t) => [t.id, []]));
  const over = snapshot.fixtures
    .filter((f) => isOver(f) && f.kickoff_time !== null && inHistories.has(f.id))
    .sort((a, b) => (a.kickoff_time! < b.kickoff_time! ? 1 : a.kickoff_time! > b.kickoff_time! ? -1 : b.id - a.id));
  for (const f of over) {
    for (const id of [f.team_h, f.team_a]) {
      const list = latest.get(id);
      if (list && list.length < matches) list.push(f.id);
    }
  }
  if (latest.size === 0 || [...latest.values()].some((list) => list.length < matches)) return null;
  const minutes = new Map<number, number>();
  for (const e of snapshot.bootstrap.elements) {
    const wanted = new Set(latest.get(e.team));
    let sum = 0;
    for (const h of snapshot.summaries[String(e.id)]?.history ?? []) if (wanted.has(h.fixture)) sum += h.minutes;
    if (sum > 0) minutes.set(e.id, sum);
  }
  return minutes;
}

/**
 * What each difficulty rating has meant so far: per rating, the finished team-matches that had it,
 * the goals those teams scored and how often they conceded none. The ratings are today's, which FPL
 * revises, so this looks back with what is known now.
 */
export function fixtureRecord(fixtures: Fixtures): FixtureRecordTuple[] {
  const byDifficulty = new Map<number, FixtureRecordTuple>();
  for (const f of fixtures) {
    if (!f.finished || f.team_h_score === null || f.team_a_score === null) continue;
    const sides = [
      [f.team_h_difficulty, f.team_h_score, f.team_a_score],
      [f.team_a_difficulty, f.team_a_score, f.team_h_score],
    ];
    for (const [difficulty, scored, conceded] of sides) {
      const row = byDifficulty.get(difficulty) ?? [difficulty, 0, 0, 0];
      row[1] += 1;
      row[2] += scored;
      row[3] += conceded === 0 ? 1 : 0;
      byDifficulty.set(difficulty, row);
    }
  }
  return [...byDifficulty.values()].sort((a, b) => a[0] - b[0]);
}

/**
 * The model's published figures for the players the tools list, with the later gameweeks one by one for
 * the transfer solver (about 6 KB more, 2 KB gzipped), and the fourth to sixth after them for its longer
 * look (`further`; about 8 KB more, 3 KB gzipped). A player with nothing expected in any of the gameweeks
 * is left out (he reads as 0), which keeps the file about 6 KB smaller.
 */
export function toolsProjections(projections: Projections, ids: ReadonlySet<number>): ToolsProjectionsFile {
  const further = projections.further ?? [];
  return {
    model: PROJECTION_MODEL,
    gameweek: projections.gameweek,
    gameweeks: projections.gameweeks,
    weights: HORIZON_WEIGHTS.slice(0, projections.gameweeks.length),
    ...(further.length > 0 ? { further: { gameweeks: further, weights: LONG_HORIZON_WEIGHTS.slice(projections.gameweeks.length, projections.gameweeks.length + further.length) } } : {}),
    players: projections.players
      .filter((p) => ids.has(p.id))
      .map((p) => ({ ...publish(p), later: [...p.gameweeks.slice(1), ...(further.length > 0 ? p.further : [])].map((week) => round2(week.points)) }))
      .filter((p) => p.points > 0 || p.points3 > 0 || p.later.some((x) => x > 0))
      .map((p) => [p.id, p.startChance, p.points, p.points3, ...p.later] as ToolsProjectionsFile["players"][number]),
  };
}

/**
 * `elite` is the tracked managers' ownership, when the build has their teams; `projections` the
 * expected-points model's run on the same snapshot (docs/projections.md), when a gameweek is next.
 */
export function buildToolsData(
  snapshot: Snapshot,
  elite: ToolsEliteFile | null = null,
  projections: Projections | null = null,
): ToolsDataFile {
  const { bootstrap, fixtures } = snapshot;
  const gameweeks = upcomingGameweeks(bootstrap.events);
  const playing = gameweeks.length === 0 ? bootstrap.events.find((e) => e.is_current && !e.finished) : undefined;

  // Reuse the fixture matrix (it handles doubles, blanks and kickoff order),
  // then map its short names back to ids, which are shorter in the file.
  const idByShort = new Map(bootstrap.teams.map((t) => [t.short_name, t.id]));
  const matrix = buildFixtureMatrix(bootstrap, fixtures);
  const fixturesByTeam: Record<string, FixtureTuple[][]> = {};
  for (const row of matrix.rows) {
    const id = idByShort.get(row.team);
    if (id === undefined) continue;
    fixturesByTeam[String(id)] = gameweeks.map((gw) =>
      (row.weeks[gw - 1] ?? []).map((f): FixtureTuple => [
        idByShort.get(f.opponent) ?? 0,
        f.home ? 1 : 0,
        f.difficulty,
      ]),
    );
  }

  // FPL's own teams[].played reads 0 all season, so count the matches. One under
  // way counts, since FPL's `starts` already includes it.
  const played = new Map<number, number>();
  for (const f of fixtures) {
    if (!f.started) continue;
    for (const id of [f.team_h, f.team_a]) played.set(id, (played.get(id) ?? 0) + 1);
  }

  const recent = recentMinutes(snapshot);
  const record = fixtureRecord(fixtures);

  // Only the four squad positions: FPL added managers as type 5 in 2024/25, and they can't be picked.
  const listed = bootstrap.elements.filter((e) => e.element_type >= 1 && e.element_type <= 4);
  const players = listed.map((e) => {
    const fullName = `${e.first_name} ${e.second_name}`.trim();
    const name = e.web_name.trim() || fullName;
    return trimTuple([
      e.id,
      name,
      // Search matches the short or full name; skip the full name when it adds nothing.
      foldForSearch(fullName) === foldForSearch(name) ? "" : fullName,
      e.team,
      e.element_type,
      e.now_cost,
      e.total_points,
      Number(e.form),
      Number(e.selected_by_percent),
      e.minutes,
      e.starts,
      e.goals_scored,
      e.assists,
      round2(Number(e.expected_goals)),
      round2(Number(e.expected_assists)),
      round2(Number(e.expected_goal_involvements)),
      e.bonus,
      e.defensive_contribution,
      e.clean_sheets,
      e.saves,
      e.status,
      e.chance_of_playing_next_round,
      e.news,
      e.transfers_in_event,
      e.transfers_out_event,
      recent?.get(e.id) ?? 0,
    ]);
  });

  return {
    v: TOOLS_DATA_VERSION,
    generatedAt: snapshot.generatedAt,
    season: seasonOf(snapshot),
    gameweeks,
    ...(playing ? { playing: playing.id } : {}),
    teams: [...bootstrap.teams]
      .sort((a, b) => a.short_name.localeCompare(b.short_name))
      .map((t) => [t.id, t.short_name, t.name, played.get(t.id) ?? 0]),
    fixtures: fixturesByTeam,
    fields: PLAYER_FIELDS,
    players,
    codes: listed.map((e) => e.code),
    ...(elite ? { elite } : {}),
    ...(recent ? { recentMatches: RECENT_MATCHES } : {}),
    ...(record.length > 0 ? { fixtureRecord: record } : {}),
    oneBooking: buildSuspensionWatch(bootstrap, fixtures).oneAway.map((p) => p.id),
    // Only for the gameweek the fixtures start at: a run for another gameweek would be read against the wrong fixtures.
    ...(projections && projections.gameweek === gameweeks[0]
      ? { projections: toolsProjections(projections, new Set(players.map((t) => t[0]))) }
      : {}),
  };
}
