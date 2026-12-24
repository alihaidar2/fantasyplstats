// What the Differentials page shows, built from the snapshot, the site's one
// run of expected points and, when the build has them, the top managers'
// counts. Relative imports, not `@/`, so the Vitest tests can import it.
// Server-only: it reads the file system through projection-pages.ts.

import { availabilityOf, buildFixtureMatrix, type Snapshot } from "./fpl";
import { nextProjections } from "./projection-pages";
import { OWNERSHIP_LIMITS, type DifferentialRow, type DifferentialsData } from "./stats/differentials";
import { publish } from "./stats/projections";
import type { GroupOwnership } from "./top-managers";

/** A player is listed from this many expected points in the next gameweek, or this many over the next three. */
export const MIN_POINTS = 2.5;
export const MIN_POINTS3 = 6.5;

/** The page's rows, or null when there are no expected points to choose by (whyNoProjections says why). */
export function buildDifferentials(snapshot: Snapshot, ownership: readonly GroupOwnership[] = []): DifferentialsData | null {
  const projections = nextProjections(snapshot);
  if (!projections) return null;
  const { bootstrap, fixtures } = snapshot;
  const { gameweeks } = projections;
  const matrix = new Map(buildFixtureMatrix(bootstrap, fixtures).rows.map((r) => [r.team, r.weeks]));
  const elements = new Map(bootstrap.elements.map((e) => [e.id, e]));
  const clubAt = new Map(bootstrap.teams.map((t, i) => [t.id, i]));
  const highest = Math.max(...OWNERSHIP_LIMITS);

  const rows = projections.players.map(publish).flatMap((p): DifferentialRow[] => {
    const e = elements.get(p.id);
    const club = e && clubAt.get(e.team);
    // A player who has left the league ("u") can't be bought.
    if (!e || club === undefined || e.status === "u" || Number(e.selected_by_percent) > highest) return [];
    if (p.points < MIN_POINTS && p.points3 < MIN_POINTS3) return [];
    const flag = availabilityOf(e);
    const row = [
      e.code,
      e.web_name,
      club,
      e.element_type,
      e.now_cost,
      Math.round(Number(e.selected_by_percent) * 10),
      Math.round(p.points * 100),
      Math.round(p.points3 * 100),
      p.startChance === null ? null : Math.round(p.startChance * 100),
      ownership.map((g) => Math.round((g.percent.get(e.id) ?? 0) * 10)),
    ] as const;
    return [flag ? [...row, [flag.status, flag.chance, flag.news]] : row];
  });

  return {
    gameweeks,
    clubs: bootstrap.teams.map((t) => ({
      short: t.short_name,
      weeks: gameweeks.map((gw) => (matrix.get(t.short_name)?.[gw - 1] ?? []).map((f) => [f.opponent, f.home ? 1 : 0, f.difficulty] as const)),
    })),
    groups: ownership.map(({ short, teams }) => ({ short, teams })),
    rows: rows.sort((a, b) => b[6] - a[6] || b[7] - a[7] || a[0] - b[0]),
  };
}
