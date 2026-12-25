// Grading the published record: what the site's projections said before a
// deadline (frozen in the deadline archive, docs/deadline-archive.md) against
// what happened, beside two baselines frozen in the same record: FPL's own
// expected points (`ep_next`) and FPL's `form`.
//
// Nothing here is stored: a grade is worked out again from the record and the
// snapshot on every build, so it can't drift from either.

import type { DeadlineArchive, Snapshot } from "../../fpl";
import { settledGameweeks } from "../../fpl";
import { START_MINUTES, type Position } from "./constants";
import {
  compareForecasts,
  compareWithTemplate,
  scoreGameweek,
  summariseForecast,
  type Comparison,
  type ForecastSummary,
  type GameweekScore,
  type ScoredPlayer,
} from "./evaluate";
import { bootstrap, brier, mean, type Interval } from "./metrics";

/** The three forecasts graded side by side. */
export const GRADED = ["model", "fpl", "form"] as const;
export type Graded = (typeof GRADED)[number];
export const GRADED_LABELS: Readonly<Record<Graded, string>> = {
  model: "This site",
  fpl: "FPL's expected points",
  form: "FPL form",
};

/** A player counts as "expected to start" when the site gave him at least this start chance. */
export const EXPECTED_STARTER = 0.5;

export interface StartGrade {
  /** Player-gameweeks with a start chance and a match. */
  players: number;
  /** Brier score of the site's start chance (lower is better). */
  model: number;
  /** The same for "share of his last three club matches started", and for saying the overall start rate for everyone. */
  lastThree: number;
  baseRate: number;
}

export interface GameweekGrade extends GameweekScore {
  season: string;
  /** When the graded figures were captured, and the deadline they were captured before. */
  capturedAt: string;
  deadline: string;
  /** The model version that made the projections. */
  model: string | null;
  /** Mean absolute error over every player who had a match, by forecast (the `forecasts` figures are over expected starters). */
  maeAll: Record<Graded, number>;
  starts: StartGrade;
}

type GradeSnapshot = Pick<Snapshot, "bootstrap" | "summaries">;

/** Whether a record carries the site's projections at all. */
export const hasProjections = (archive: Pick<DeadlineArchive, "players">): boolean => archive.players.some((p) => p.xPts !== null);

/**
 * Grades one archived gameweek. Null when the record has no projections
 * (it is from before they were added, or the capture couldn't make them), or
 * the gameweek isn't settled in `snapshot` yet (FPL still has to confirm its
 * points), or no player in the record has a match row for it.
 *
 * Players are those in the record who had a match in the gameweek. A missing
 * forecast (FPL sent no `ep_next` for him) counts as 0 expected.
 */
export function gradeGameweek(archive: DeadlineArchive, snapshot: GradeSnapshot): GameweekGrade | null {
  if (!hasProjections(archive)) return null;
  if (!settledGameweeks(snapshot.bootstrap.events).includes(archive.gameweek)) return null;

  const players: ScoredPlayer[] = [];
  const chances: number[] = [];
  const lastThree: number[] = [];
  const started: number[] = [];
  for (const p of archive.players) {
    if (p.position < 1 || p.position > 4) continue;
    const history = snapshot.summaries[String(p.id)]?.history ?? [];
    const rows = history.filter((h) => h.round === archive.gameweek);
    if (!rows.length) continue;
    players.push({
      id: p.id,
      position: p.position as Position,
      team: p.team,
      price: p.nowCost,
      ownership: p.selectedByPercent,
      points: rows.reduce((sum, h) => sum + h.total_points, 0),
      relevant: (p.startChance ?? 0) >= EXPECTED_STARTER,
      forecasts: {
        model: p.xPts,
        fpl: p.epNext,
        // FPL's form is points per match; a double gameweek has two.
        form: p.form * rows.length,
      } satisfies Record<Graded, number | null>,
    });
    if (p.startChance !== null) {
      const before = history.filter((h) => h.round < archive.gameweek).slice(-3);
      chances.push(p.startChance);
      lastThree.push(before.length ? before.filter((h) => h.minutes >= START_MINUTES).length / before.length : 0);
      started.push(rows.filter((h) => h.minutes >= START_MINUTES).length / rows.length);
    }
  }
  if (!players.length) return null;

  const score = scoreGameweek(archive.gameweek, players, GRADED);
  const maeOf = (name: Graded) => mean(players.map((p) => Math.abs((p.forecasts[name] ?? 0) - p.points)));
  const rate = mean(started);
  return {
    ...score,
    season: archive.season,
    capturedAt: archive.generatedAt,
    deadline: archive.deadline,
    model: archive.projections?.model ?? null,
    maeAll: { model: maeOf("model"), fpl: maeOf("fpl"), form: maeOf("form") },
    starts: {
      players: started.length,
      model: brier(chances, started),
      lastThree: brier(lastThree, started),
      baseRate: brier(
        started.map(() => rate),
        started,
      ),
    },
  };
}

/** The record so far: every graded gameweek pooled, each figure with a 95% interval from resampling gameweeks. */
export interface GradeSummary {
  gameweeks: number;
  forecasts: Record<Graded, ForecastSummary>;
  maeAll: Record<Graded, Interval>;
  templateXi: Interval;
  /** The site minus each baseline, gameweek by gameweek. */
  versus: Record<Exclude<Graded, "model">, Comparison>;
  xiVersusTemplate: Interval;
  /** Brier scores pooled over every player-gameweek. */
  starts: StartGrade;
}

export function summariseGrades(grades: readonly GameweekGrade[]): GradeSummary | null {
  if (!grades.length) return null;
  const pooledStarts = (pick: (s: StartGrade) => number) =>
    grades.reduce((sum, g) => sum + pick(g.starts) * g.starts.players, 0) / Math.max(1, grades.reduce((sum, g) => sum + g.starts.players, 0));
  const maeAll = (name: Graded) =>
    bootstrap(grades, (sample) => sample.reduce((sum, g) => sum + g.maeAll[name] * g.players, 0) / Math.max(1, sample.reduce((sum, g) => sum + g.players, 0)));
  return {
    gameweeks: grades.length,
    forecasts: { model: summariseForecast(grades, "model"), fpl: summariseForecast(grades, "fpl"), form: summariseForecast(grades, "form") },
    maeAll: { model: maeAll("model"), fpl: maeAll("fpl"), form: maeAll("form") },
    templateXi: bootstrap(grades, (sample) => mean(sample.map((g) => g.templateXi).filter((v): v is number => v !== null))),
    versus: { fpl: compareForecasts(grades, "model", "fpl"), form: compareForecasts(grades, "model", "form") },
    xiVersusTemplate: compareWithTemplate(grades, "model"),
    starts: {
      players: grades.reduce((sum, g) => sum + g.starts.players, 0),
      model: pooledStarts((s) => s.model),
      lastThree: pooledStarts((s) => s.lastThree),
      baseRate: pooledStarts((s) => s.baseRate),
    },
  };
}
