// Does what the proven managers own, or buy, say anything about points to
// come beyond what everyone can already see? The sums behind
// `npm run top-managers:eval`; docs/top-managers-evidence.md has the test as
// it was set before any result was looked at, and what it found.

import { effectiveOwnership, topPlayerRow, type TopGroupId, type TopManagersFile } from "../src/lib/creators/top-managers";
import { asOfInput, bootstrap, mean, project, spearman, type Interval, type ProjectionSnapshot } from "../src/lib/stats/projections";

export const HORIZONS = [1, 3, 5] as const;
export type Horizon = (typeof HORIZONS)[number];

/** One player before one deadline: what could be known, and what he went on to do. */
export interface EvalRow {
  id: number;
  position: number;
  /** £m. */
  price: number;
  /** Everyone's ownership and net transfers in at this deadline, percent of managers. */
  overall: number;
  crowdNet: number;
  /** The crowd's net transfers for the gameweek before, which became known when the group's teams did. */
  crowdNetBefore: number;
  /** Started one of his club's last three matches. */
  regular: boolean;
  /** The site's expected points: the next gameweek, and the next three added up. */
  xp1: number;
  xp3: number;
  /** The group in the gameweek before (all that is public before this deadline), percent of its teams. */
  owned: number;
  net: number;
  /** The group in this gameweek: public only after the deadline. */
  ownedNow: number;
  netNow: number;
  /** Points over the next 1, 3 and 5 gameweeks; null when they aren't all played. */
  points: Record<Horizon, number | null>;
}

export interface EvalWeek {
  gameweek: number;
  rows: EvalRow[];
}

function shares(file: TopManagersFile, id: TopGroupId) {
  const group = file.groups.find((g) => g.id === id);
  if (!group) return null;
  const rows = new Map(group.players.map((r) => [r[0], topPlayerRow(r)]));
  return (player: number) => {
    const row = rows.get(player);
    return {
      owned: row && group.teams ? (100 * row.owned) / group.teams : 0,
      net: row && group.movers ? (100 * (row.bought - row.sold)) / group.movers : 0,
      effective: row ? effectiveOwnership(row, group.teams) : 0,
    };
  };
}

/** The table the tests run on: one week per deadline that has the group's teams for the gameweek before it. */
export function evalWeeks(snapshot: ProjectionSnapshot, files: readonly TopManagersFile[], group: TopGroupId, from: number, to: number): EvalWeek[] {
  const byGameweek = new Map(files.map((f) => [f.gameweek, f]));
  const asOf = new Map<number, ReturnType<typeof asOfInput>>();
  for (let gw = from - 1; gw <= to; gw++) asOf.set(gw, asOfInput(snapshot, gw));
  const pointsIn = new Map([...asOf].map(([gw, a]) => [gw, new Map(a?.outcomes.map((o) => [o.id, o.points]) ?? [])]));
  const weeks: EvalWeek[] = [];
  for (let gameweek = from; gameweek <= to; gameweek++) {
    const now = asOf.get(gameweek);
    const beforeFile = byGameweek.get(gameweek - 1);
    const nowFile = byGameweek.get(gameweek);
    if (!now || !beforeFile || !nowFile) continue;
    const before = shares(beforeFile, group);
    const current = shares(nowFile, group);
    if (!before || !current) continue;
    const projected = new Map(project(now.input).players.map((p) => [p.id, p]));
    const crowd = new Map(now.input.players.map((p) => [p.id, p.crowd]));
    const crowdBefore = new Map(asOf.get(gameweek - 1)?.input.players.map((p) => [p.id, p.crowd]) ?? []);
    const rows = now.outcomes
      .filter((o) => o.ownership >= 1 || o.startedRecently)
      .map((o): EvalRow => {
        const p = projected.get(o.id);
        const over = (h: Horizon) => {
          if (gameweek + h - 1 > to) return null;
          let sum = 0;
          for (let gw = gameweek; gw < gameweek + h; gw++) sum += pointsIn.get(gw)?.get(o.id) ?? 0;
          return sum;
        };
        return {
          id: o.id,
          position: o.position,
          price: o.price / 10,
          overall: o.ownership,
          crowdNet: crowd.get(o.id)?.netTransfers ?? 0,
          crowdNetBefore: crowdBefore.get(o.id)?.netTransfers ?? 0,
          regular: o.startedRecently,
          xp1: p?.next.points ?? 0,
          xp3: p?.gameweeks.reduce((sum, g) => sum + g.points, 0) ?? 0,
          owned: before(o.id).owned,
          net: before(o.id).net,
          ownedNow: current(o.id).owned,
          netNow: current(o.id).net,
          points: { 1: over(1), 3: over(3), 5: over(5) },
        };
      });
    weeks.push({ gameweek, rows });
  }
  return weeks;
}

// ─── Regression ─────────────────────────────────────────────────────────────

/** Least squares by the normal equations, with a trace of ridge so a column that never varies gets 0 rather than an error. */
export function leastSquares(x: readonly (readonly number[])[], y: readonly number[]): number[] {
  const k = x[0]?.length ?? 0;
  const a = Array.from({ length: k }, () => new Array<number>(k + 1).fill(0));
  x.forEach((row, n) => {
    for (let i = 0; i < k; i++) {
      for (let j = 0; j < k; j++) a[i][j] += row[i] * row[j];
      a[i][k] += row[i] * y[n];
    }
  });
  for (let i = 0; i < k; i++) a[i][i] += 1e-6;
  for (let i = 0; i < k; i++) {
    let pivot = i;
    for (let r = i + 1; r < k; r++) if (Math.abs(a[r][i]) > Math.abs(a[pivot][i])) pivot = r;
    [a[i], a[pivot]] = [a[pivot], a[i]];
    for (let r = 0; r < k; r++) {
      if (r === i || a[i][i] === 0) continue;
      const f = a[r][i] / a[i][i];
      for (let c = i; c <= k; c++) a[r][c] -= f * a[i][c];
    }
  }
  return a.map((row, i) => (row[i] === 0 ? 0 : row[k] / row[i]));
}

/** What everyone can see before the deadline: position, price, ownership, the crowd's transfers and the site's expected points. */
const known = (r: EvalRow, h: Horizon) => [1, +(r.position === 2), +(r.position === 3), +(r.position === 4), r.price, r.overall, r.crowdNet, h === 1 ? r.xp1 : r.xp3];

export type Signal = "owned" | "net" | "ownedNow" | "netNow";

const complete = (week: EvalWeek, h: Horizon) => week.rows.filter((r) => r.points[h] !== null);

/**
 * Test A. Points per extra 10 percentage points of the group owning (or net
 * buying) a player, everything known held equal: fitted in each gameweek and
 * averaged, with an interval from resampling gameweeks.
 */
export function addedPoints(weeks: readonly EvalWeek[], signal: Signal, h: Horizon, extra: (r: EvalRow) => number[] = () => []): Interval & { weeks: number } {
  const slopes = weeks.flatMap((week) => {
    const rows = complete(week, h);
    if (rows.length < 50) return [];
    const fit = leastSquares(rows.map((r) => [...known(r, h), ...extra(r), r[signal]]), rows.map((r) => r.points[h]!));
    return [10 * fit[fit.length - 1]];
  });
  return { ...bootstrap(slopes, mean), weeks: slopes.length };
}

/**
 * Test A again with players resampled instead of gameweeks, each with all his
 * weeks. The same few players are owned for months, so a dozen gameweeks can
 * agree and still rest on a handful of players having good seasons: this
 * interval says how much.
 */
export function addedPointsByPlayer(weeks: readonly EvalWeek[], signal: Signal, h: Horizon, draws = 1000): Interval {
  const usable = weeks.map((w) => complete(w, h)).filter((rows) => rows.length >= 50);
  const ids = [...new Set(usable.flatMap((rows) => rows.map((r) => r.id)))];
  // A player drawn twice counts double: weighting both sides by the square root does that in least squares.
  const slope = (times: ReadonlyMap<number, number>) =>
    mean(
      usable.map((all) => {
        const rows = all.filter((r) => times.has(r.id));
        const root = rows.map((r) => Math.sqrt(times.get(r.id)!));
        const fit = leastSquares(rows.map((r, i) => [...known(r, h), r[signal]].map((v) => v * root[i])), rows.map((r, i) => r.points[h]! * root[i]));
        return 10 * fit[fit.length - 1];
      }),
    );
  // bootstrap() hands back the whole list first, then the samples.
  return bootstrap(
    ids,
    (sample) => {
      const times = new Map<number, number>();
      for (const id of sample) times.set(id, (times.get(id) ?? 0) + 1);
      return slope(times);
    },
    draws,
  );
}

export interface ForecastGain {
  /** Gameweeks forecast. */
  weeks: number;
  /** With the signals minus without: rank correlation (higher is better), typical miss (lower is better), and the average points of the 15 rated highest. */
  spearman: Interval;
  rmse: Interval;
  topFifteen: Interval;
}

/**
 * Test B. Forecasts each gameweek with a formula fitted only on earlier
 * deadlines whose points were all in by then, with and without the group's
 * ownership and net buying (or whichever `signals` are given).
 */
export function forecastGain(training: readonly EvalWeek[], from: number, h: Horizon, signals: readonly Signal[] = ["owned", "net"]): ForecastGain {
  const results = training.flatMap((week) => {
    const rows = complete(week, h);
    const earlier = training.filter((w) => w.gameweek + h <= week.gameweek);
    if (week.gameweek < from || rows.length < 50 || earlier.length < 2) return [];
    const past = earlier.flatMap((w) => complete(w, h));
    const y = rows.map((r) => r.points[h]!);
    const score = (features: (r: EvalRow) => number[]) => {
      const fit = leastSquares(past.map(features), past.map((r) => r.points[h]!));
      const guess = rows.map((r) => features(r).reduce((sum, v, i) => sum + v * fit[i], 0));
      const top = guess.map((g, i) => [g, i]).sort((a, b) => b[0] - a[0]).slice(0, 15);
      return { spearman: spearman(guess, y), rmse: Math.sqrt(mean(guess.map((g, i) => (g - y[i]) ** 2))), top: mean(top.map(([, i]) => y[i])) };
    };
    const without = score((r) => known(r, h));
    const withThem = score((r) => [...known(r, h), ...signals.map((s) => r[s])]);
    return [{ spearman: withThem.spearman - without.spearman, rmse: withThem.rmse - without.rmse, top: withThem.top - without.top }];
  });
  const over = (pick: (r: (typeof results)[number]) => number) => bootstrap(results.map(pick), mean);
  return { weeks: results.length, spearman: over((r) => r.spearman), rmse: over((r) => r.rmse), topFifteen: over((r) => r.top) };
}

export interface PicksComparison {
  weeks: number;
  /** Points per player over the horizon. */
  group: Interval;
  /** The group's picks minus the crowd's most bought, known at the same time and at this deadline. */
  versusCrowdThen: Interval;
  versusCrowdNow: Interval;
  /** Minus regular starters in the same position within £0.5m. */
  versusSamePrice: Interval;
}

/** Test C. The `size` players ranked highest by `score` against the crowd's most bought and against same-price regulars. */
export function comparePicks(weeks: readonly EvalWeek[], score: (r: EvalRow) => number, h: Horizon, size = 5): PicksComparison {
  const results = weeks.flatMap((week) => {
    const rows = complete(week, h);
    if (rows.length < 50) return [];
    const top = (by: (r: EvalRow) => number) => [...rows].sort((a, b) => by(b) - by(a) || a.id - b.id).slice(0, size);
    const average = (list: readonly EvalRow[]) => mean(list.map((r) => r.points[h]!));
    const picks = top(score);
    const samePrice = picks.map((p) => {
      const alike = rows.filter((r) => r.id !== p.id && r.regular && r.position === p.position && Math.abs(r.price - p.price) <= 0.5);
      return alike.length ? p.points[h]! - average(alike) : null;
    });
    return [{ group: average(picks), then: average(picks) - average(top((r) => r.crowdNetBefore)), now: average(picks) - average(top((r) => r.crowdNet)), same: mean(samePrice.filter((v): v is number => v !== null)) }];
  });
  const over = (pick: (r: (typeof results)[number]) => number) => bootstrap(results.map(pick), mean);
  return { weeks: results.length, group: over((r) => r.group), versusCrowdThen: over((r) => r.then), versusCrowdNow: over((r) => r.now), versusSamePrice: over((r) => r.same) };
}

/** How well each figure alone ranks players by points over the horizon. */
export function rankCorrelations(weeks: readonly EvalWeek[], h: Horizon): Record<"owned" | "overall" | "net" | "crowdNet" | "xp", Interval> {
  const over = (value: (r: EvalRow) => number) =>
    bootstrap(
      weeks.flatMap((week) => {
        const rows = complete(week, h);
        return rows.length < 50 ? [] : [spearman(rows.map(value), rows.map((r) => r.points[h]!))];
      }),
      mean,
    );
  return { owned: over((r) => r.owned), overall: over((r) => r.overall), net: over((r) => r.net), crowdNet: over((r) => r.crowdNet), xp: over((r) => (h === 1 ? r.xp1 : r.xp3)) };
}
