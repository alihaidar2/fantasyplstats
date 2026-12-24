// What the rotation planner (/fixtures/rotation/) loads: every gameweek still
// to come for each club, with the clean sheet chance the site's team strength
// figures give each match, and the regular goalkeepers and defenders with
// their price, start chance and expected points. Built once, at build time;
// rotation-view.ts reads it in the browser.

import { availabilityOf, buildFixtureMatrix, seasonOfEvents, type Snapshot } from "../fpl";
import { fixtureExpectation, publish, type Projections } from "./projections";
import { isRegular, type RotationFixture } from "./rotation";
import { packWeeks, type RotationData, type RotationPlayerRow } from "./rotation-view";
import { buildClubs } from "./teams";

/** `projections` is the site's one run for the next gameweek (nextProjections); null when it makes none. */
export function buildRotationData(snapshot: Snapshot, projections: Projections | null): RotationData {
  const { bootstrap, fixtures, summaries } = snapshot;
  const season = seasonOfEvents(bootstrap.events);
  const next = bootstrap.events.find((e) => e.is_next)?.id ?? null;
  const matrix = buildFixtureMatrix(bootstrap, fixtures);
  const clubs = buildClubs(bootstrap.teams).sort((a, b) => a.name.localeCompare(b.name, "en-GB"));
  const index = new Map(clubs.map((c, i) => [c.id, i]));
  const byShort = new Map(clubs.map((c) => [c.shortName, c]));
  const none = { season, next, clubs: [], weeks: [], cleanSheets: false, projected: [], players: [], unscheduled: [] };
  if (next === null) return none;

  // An unfitted model gives every match the same chance, which says nothing about the fixtures.
  const team = projections?.team.fitted ? projections.team : null;
  const weeks = clubs.map((club) =>
    matrix.rows
      .find((r) => r.team === club.shortName)!
      .weeks.slice(next - 1)
      .map((week) =>
        week.map((f): RotationFixture => {
          const opponent = byShort.get(f.opponent)!.id;
          const e = team && fixtureExpectation(team, f.home ? club.id : opponent, f.home ? opponent : club.id);
          return { ...f, cleanSheet: e && Math.round(100 * (f.home ? e.homeCleanSheet : e.awayCleanSheet)) };
        }),
      ),
  );

  const over = new Set(fixtures.filter((f) => f.finished || f.finished_provisional).map((f) => f.id));
  const projected = new Map((projections?.players ?? []).map((p) => [p.id, p]));
  const players = bootstrap.elements
    .filter((e) => e.element_type === 1 || e.element_type === 2)
    .filter((e) => {
      const history = (summaries[String(e.id)]?.history ?? []).filter((h) => over.has(h.fixture));
      return isRegular([...history].sort((a, b) => (a.kickoff_time ?? "").localeCompare(b.kickoff_time ?? "")).map((h) => h.minutes));
    })
    .map((e): RotationPlayerRow => {
      const p = projected.get(e.id);
      const start = p ? publish(p).startChance : null;
      return [
        e.code,
        e.web_name,
        index.get(e.team)!,
        e.element_type as 1 | 2,
        e.now_cost,
        start === null ? null : Math.round(start * 100),
        p ? p.gameweeks.map((g) => Math.round(g.points * 10)) : [],
        availabilityOf(e) ?? 0,
      ];
    })
    .sort((a, b) => a[2] - b[2] || a[3] - b[3] || (b[6][0] ?? 0) - (a[6][0] ?? 0) || a[4] - b[4] || a[0] - b[0]);

  const codes = clubs.map((c) => c.shortName);
  return {
    season,
    next,
    clubs: clubs.map((c) => [c.shortName, c.name, c.path]),
    weeks: weeks.map((w) => packWeeks(w, codes)),
    cleanSheets: team !== null,
    projected: projections?.gameweeks ?? [],
    players,
    unscheduled: fixtures.filter((f) => f.event === null && !f.finished).map((f) => [index.get(f.team_h)!, index.get(f.team_a)!]),
  };
}
