// What the chip planner's page (/tools/chips/) is built from: the rest of the
// season's fixtures for the browser, an example squad for a visitor who has
// none, and the tracked managers' record with each chip. Relative imports, not
// `@/`, so the Vitest tests can import it.

import { chipRecords, type ChipRecords } from "./creators/chip-record";
import type { ManagerTeams } from "./creators/teams";
import { formatDeadline } from "./deadline";
import type { Snapshot } from "./fpl";
import { seasonOf } from "./recap/context";
import type { ChipCalendar } from "./stats/chip-planner";
import { hasStarted } from "./stats/matches/shared";
import { buildTemplateTeam } from "./stats/players-hub";
import type { FixtureTuple } from "./stats/tools";

type CalendarSnapshot = Pick<Snapshot, "bootstrap" | "fixtures" | "generatedAt">;

/** Every gameweek that hasn't started, with each club's matches in it, as FPL's fixture list has them now. */
export function buildChipCalendar(snapshot: CalendarSnapshot): ChipCalendar {
  const { bootstrap, fixtures } = snapshot;
  const upcoming = bootstrap.events.filter((e) => !hasStarted(e, fixtures)).sort((a, b) => a.id - b.id);
  const column = new Map(upcoming.map((e, i) => [e.id, i]));
  const weeks: Record<string, FixtureTuple[][]> = Object.fromEntries(bootstrap.teams.map((t) => [String(t.id), upcoming.map((): FixtureTuple[] => [])]));
  const scheduled = fixtures
    .filter((f) => f.event !== null && column.has(f.event))
    .sort((a, b) => (a.kickoff_time ?? "9999").localeCompare(b.kickoff_time ?? "9999") || a.id - b.id);
  for (const f of scheduled) {
    const col = column.get(f.event!)!;
    weeks[String(f.team_h)]?.[col].push([f.team_a, 1, f.team_h_difficulty]);
    weeks[String(f.team_a)]?.[col].push([f.team_h, 0, f.team_a_difficulty]);
  }
  return {
    season: seasonOf(snapshot),
    gameweeks: upcoming.map((e) => [e.id, e.deadline_time ?? ""]),
    fixtures: weeks,
    unscheduled: fixtures
      .filter((f) => f.event === null && !f.finished)
      .sort((a, b) => a.id - b.id)
      .map((f) => [f.team_h, f.team_a]),
  };
}

/** "Sat 26 Dec, 11:00 UK time" for each gameweek of the calendar, worked out at build time so the page is the same wherever it is opened. */
export const deadlineLabels = (calendar: ChipCalendar): Record<string, string> =>
  Object.fromEntries(calendar.gameweeks.flatMap(([gameweek, deadline]) => (deadline ? [[String(gameweek), formatDeadline(deadline)]] : [])));

/** The most-owned legal squad, for a visitor with no squad of their own: the 15 ids, XI first. Null when the data can't make one. */
export function exampleSquad(snapshot: Pick<Snapshot, "bootstrap">): number[] | null {
  const team = buildTemplateTeam(snapshot.bootstrap);
  return team ? [...team.lines.flatMap((line) => line.players.map((p) => p.id)), ...team.bench.map((p) => p.id)] : null;
}

/** The tracked managers' record with each chip, by set; empty without their teams or for a season whose rules aren't known. */
export function buildChipRecords(snapshot: Pick<Snapshot, "summaries">, teams: ManagerTeams | null): ChipRecords[] {
  if (!teams) return [];
  const points = new Map<string, number>();
  for (const [element, summary] of Object.entries(snapshot.summaries)) {
    for (const match of summary.history) points.set(`${element}:${match.round}`, (points.get(`${element}:${match.round}`) ?? 0) + match.total_points);
  }
  // A player with no match that gameweek scored nothing; one the snapshot has no history for can't be counted.
  const known = new Set(Object.keys(snapshot.summaries));
  return chipRecords(teams, (element, gameweek) => (known.has(String(element)) ? (points.get(`${element}:${gameweek}`) ?? 0) : null));
}
