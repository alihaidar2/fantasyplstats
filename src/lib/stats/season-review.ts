// "Your season" (/tools/season/): where a manager's points were won and lost.
// What GET /api/season/{id} answers with, the build's file of every player's
// points by gameweek (/tools/season/data.json), and the review the page works
// out from the two in the browser. Pure and framework-free, so the API, the
// page, the build and the tests share it.
//
// No rule here is new. The answer is turned into the teams file's shape
// (creators/teams.ts) and read by the functions that already grade the tracked
// managers: who had the armband (captaincy.ts), what a chip brought
// (chip-record.ts), what was bought and sold (team-stats.ts) and what that was
// worth over 1, 3 and 6 gameweeks (score.ts).
//
// What it can't know: FPL publishes a team only as it stood at each deadline,
// so transfers are the difference between one deadline's squad and the next,
// and a player bought and sold again inside a week never shows.

import { captaincyRecords, captaincyWeeks, type CaptaincyInputs } from "../creators/captaincy";
import { chipRecords, type Spread } from "../creators/chip-record";
import { CHIP_NAMES, type ChipName } from "../creators/chips";
import { gradeMoves, HORIZONS, movesSkipped, type Horizon } from "../creators/score";
import { movesOf, seasonStats } from "../creators/team-stats";
import type { ManagerGameweek, ManagerTeams } from "../creators/teams";
import { API_ERRORS, type ApiErrorCode } from "./rivals";

// ─── What the API answers with ──────────────────────────────────────────────

/** [player id, multiplier as FPL counted it, role: 0 none, 1 captain, 2 vice-captain]. */
export type SeasonPick = [element: number, multiplier: number, role: number];
/**
 * One gameweek's team in the order the manager named it at the deadline: the
 * first 11 started, the rest are the bench in order. The multipliers are what
 * counted in the end, so a starter FPL substituted has 0 and his replacement 1.
 */
export type SeasonTeam = [gameweek: number, chip: string | null, picks: SeasonPick[]];
/** [gameweek, points before any transfer cost, transfer cost, season total after it, points on the bench, transfers, overall rank]. */
export type SeasonWeek = [gameweek: number, points: number, cost: number, total: number, bench: number | null, transfers: number, rank: number | null];

/** GET /api/season/{id} */
export interface SeasonAnswer {
  id: number;
  team: string;
  /** "2026-27", from the day the team was entered; null when FPL doesn't say. */
  season: string | null;
  /** The newest gameweek the team has played in. */
  gameweek: number;
  /** The season's record, oldest first. From FPL's history, or from the teams themselves when it didn't answer. */
  weeks: SeasonWeek[];
  /** Every chip played, [chip as FPL names it, gameweek]. */
  chips: [name: string, gameweek: number][];
  /** The team of each gameweek FPL gave in time. */
  teams: SeasonTeam[];
  /** Gameweeks whose team FPL didn't give in time. */
  missing: number;
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null;
const isInt = (v: unknown): v is number => Number.isInteger(v);
const isIntOrNull = (v: unknown) => v === null || isInt(v);
const isPick = (v: unknown) => Array.isArray(v) && v.length >= 3 && v.slice(0, 3).every(isInt);

/** Whether a body is the API's answer, and not a page some host sent in its place. */
export const isSeasonAnswer = (v: unknown): v is SeasonAnswer =>
  isObject(v) &&
  isInt(v.id) &&
  typeof v.team === "string" &&
  (v.season === null || typeof v.season === "string") &&
  isInt(v.gameweek) &&
  isInt(v.missing) &&
  Array.isArray(v.weeks) &&
  v.weeks.every((w) => Array.isArray(w) && w.length >= 7 && [0, 1, 2, 3, 5].every((i) => isInt(w[i])) && isIntOrNull(w[4]) && isIntOrNull(w[6])) &&
  Array.isArray(v.chips) &&
  v.chips.every((c) => Array.isArray(c) && typeof c[0] === "string" && isInt(c[1])) &&
  Array.isArray(v.teams) &&
  v.teams.every((t) => Array.isArray(t) && isInt(t[0]) && (t[1] === null || typeof t[1] === "string") && Array.isArray(t[2]) && t[2].every(isPick));

// ─── The build's file ───────────────────────────────────────────────────────

/** Where the build writes every player's points by gameweek. */
export const SEASON_DATA_PATH = "/tools/season/data.json";

/** [gameweek, 1 when its points are final, the game's average score, the game's most-captained player]. */
export type SeasonGameweek = [gameweek: number, settled: 0 | 1, average: number | null, mostCaptained: number | null];
/** [player id, code, name, club, then his points in each of the file's gameweeks, in their order]. */
export type SeasonPlayer = [id: number, code: number, name: string, club: string, ...points: number[]];

export interface SeasonData {
  season: string;
  generatedAt: string;
  /** Every gameweek whose deadline had passed when the site was built, oldest first. */
  gameweeks: SeasonGameweek[];
  players: SeasonPlayer[];
}

export const isSeasonData = (v: unknown): v is SeasonData =>
  isObject(v) &&
  typeof v.season === "string" &&
  typeof v.generatedAt === "string" &&
  Array.isArray(v.gameweeks) &&
  v.gameweeks.every((g) => Array.isArray(g) && isInt(g[0]) && (g[1] === 0 || g[1] === 1) && isIntOrNull(g[2]) && isIntOrNull(g[3])) &&
  Array.isArray(v.players) &&
  v.players.every((p) => Array.isArray(p) && isInt(p[0]) && isInt(p[1]) && typeof p[2] === "string" && typeof p[3] === "string");

export interface PlayerRef {
  id: number;
  /** FPL's lasting code, which names his page; 0 for a player the build doesn't have. */
  code: number;
  name: string;
  club: string;
}

/** The file as the rules read it. */
export interface SeasonContext extends CaptaincyInputs {
  season: string;
  /** The newest gameweek the file has. */
  latest: number;
  averages: ReadonlyMap<number, number>;
  player: (id: number) => PlayerRef;
}

export function seasonContext(data: SeasonData): SeasonContext {
  const column = new Map(data.gameweeks.map(([gameweek], i) => [gameweek, i + 4]));
  const players = new Map(data.players.map((p) => [p[0], p]));
  return {
    season: data.season,
    latest: Math.max(0, ...data.gameweeks.map(([gameweek]) => gameweek)),
    settled: new Set(data.gameweeks.flatMap(([gameweek, settled]) => (settled ? [gameweek] : []))),
    averages: new Map(data.gameweeks.flatMap(([gameweek, settled, average]) => (settled && average !== null ? [[gameweek, average] as const] : []))),
    mostCaptained: new Map(data.gameweeks.flatMap(([gameweek, , , captain]) => (captain === null ? [] : [[gameweek, captain] as const]))),
    points: (id, gameweek) => {
      const row = players.get(id);
      const at = column.get(gameweek);
      const points = row && at !== undefined ? row[at] : undefined;
      return typeof points === "number" ? points : null;
    },
    player: (id) => {
      const row = players.get(id);
      return row ? { id, code: row[1], name: row[2], club: row[3] } : { id, code: 0, name: `Player ${id}`, club: "" };
    },
  };
}

// ─── Into the teams file's shape ────────────────────────────────────────────

/** The id the visitor's team has among the managers: it never leaves the browser. */
const YOU = "you";

/**
 * The answer as a teams file with one manager, so the rules for the tracked
 * managers read it. Gameweeks the build's file doesn't have yet are left out:
 * there are no points to count them with.
 */
export function toManagerTeams(answer: SeasonAnswer, context: Pick<SeasonContext, "season" | "latest" | "settled">): ManagerTeams {
  const gameweek = Math.min(answer.gameweek, context.latest);
  const weeks = new Map(answer.weeks.map((w) => [w[0], w]));
  const chips = new Map(answer.chips.map(([name, gw]) => [gw, name]));
  const gameweeks: Record<string, ManagerGameweek> = {};
  for (const [gw, chip, picks] of answer.teams) {
    if (gw < 1 || gw > gameweek) continue;
    const week = weeks.get(gw);
    gameweeks[gw] = {
      chip,
      points: week?.[1] ?? 0,
      totalPoints: week?.[3] ?? 0,
      overallRank: week?.[6] ?? null,
      transfers: week?.[5] ?? 0,
      transferCost: week?.[2] ?? 0,
      final: context.settled.has(gw),
      picks: picks.map(([element, multiplier, role], i) => ({ element, position: i + 1, multiplier, captain: role === 1, vice: role === 2 })),
    };
  }
  return {
    version: 3,
    season: context.season,
    gameweek: Math.max(1, gameweek),
    generatedAt: new Date(0).toISOString(),
    settled: context.settled.has(gameweek),
    managers: [
      {
        id: YOU,
        entryId: Math.max(1, answer.id),
        gameweeks,
        season: [...answer.weeks]
          .filter((w) => w[0] >= 1 && w[0] <= gameweek)
          .sort((a, b) => a[0] - b[0])
          .map(([gw, points, cost, total, bench, , rank]) => ({
            gameweek: gw,
            points,
            totalPoints: total,
            overallRank: rank,
            transferCost: cost,
            benchPoints: bench ?? 0,
            chip: chips.get(gw) ?? gameweeks[gw]?.chip ?? null,
          })),
        past: [],
      },
    ],
  };
}

// ─── Transfers ──────────────────────────────────────────────────────────────

export interface MoveWeek {
  gameweek: number;
  in: number[];
  out: number[];
  /** "wildcard" or "freehit" when the moves aren't graded for it (score.ts). */
  chip: string | null;
  /** Bought minus sold over each horizon; null for a chip week, and until the gameweek settles. */
  gains: Record<Horizon, number | null> | null;
}

/**
 * Every gameweek a squad changed in, oldest first, graded by score.ts's rules:
 * the difference from the squad of the deadline before (the one before a Free
 * Hit, which is handed back), so the players bought and sold are like for
 * like. A gameweek with no known squad before it is left out.
 */
export function moveWeeks(gameweeks: Readonly<Record<string, ManagerGameweek>>, through: number, inputs: CaptaincyInputs): MoveWeek[] {
  const rows: MoveWeek[] = [];
  for (let gameweek = 2; gameweek <= through; gameweek++) {
    const team = gameweeks[gameweek];
    if (!team) continue;
    const moves = movesOf(gameweeks, gameweek);
    if (moves.against === null) continue;
    const skipped = movesSkipped({ chip: team.chip, in: moves.in, out: moves.out });
    if (skipped === "none") continue;
    const ids = (list: number[]) => list.map((id) => ({ id }));
    rows.push({
      gameweek,
      in: moves.in,
      out: moves.out,
      chip: skipped === "chip" ? team.chip : null,
      gains: skipped ? null : (gradeMoves(gameweek, ids(moves.in), ids(moves.out), inputs)?.gains ?? null),
    });
  }
  return rows;
}

export interface Tally {
  /** Gameweeks' moves counted. */
  n: number;
  total: number;
}

const tallyMoves = (rows: readonly MoveWeek[], horizon: Horizon): Tally => {
  const gains = rows.flatMap((r) => (r.gains?.[horizon] != null ? [r.gains[horizon]] : []));
  return { n: gains.length, total: gains.reduce((sum, g) => sum + g, 0) };
};

// ─── The tracked managers' figures ──────────────────────────────────────────

/** What the tracked managers' recorded teams say, for the same figures as a visitor's. Built with the site. */
export interface SeasonBenchmark {
  /** Managers with a recorded season. */
  managers: number;
  /** The newest settled gameweek counted. */
  through: number;
  /** Their captains' points a gameweek, not doubled; and against the game's most-captained player, a gameweek. */
  captain: number | null;
  captainVsGame: number | null;
  /** Points left on the bench and spent on hits, a gameweek. */
  bench: number | null;
  hits: number | null;
  /** Bought minus sold for a gameweek's moves, over each horizon, and how many gameweeks' moves that is from. */
  transfers: Record<Horizon, { n: number; mean: number } | null>;
  /** What a Bench Boost and a Triple Captain added. */
  chips: Partial<Record<ChipName, Spread>>;
}

const mean = (values: readonly number[]) => (values.length ? values.reduce((sum, v) => sum + v, 0) / values.length : null);

/** Null when the file is from another season or nothing in it has settled. */
export function seasonBenchmark(teams: ManagerTeams, inputs: CaptaincyInputs & { season: string }): SeasonBenchmark | null {
  if (teams.season !== inputs.season) return null;
  const through = Math.max(0, ...[...inputs.settled].filter((gw) => gw <= teams.gameweek));
  const managers = teams.managers.filter((m) => m.season.some((w) => w.gameweek <= through));
  if (through === 0 || managers.length === 0) return null;

  const records = captaincyRecords(teams, captaincyWeeks(teams, inputs)).filter((r) => r.scored > 0);
  const played = managers.map((m) => m.season.filter((w) => w.gameweek <= through));
  const moves = teams.managers.flatMap((m) => moveWeeks(m.gameweeks, through, inputs));
  const transfers = {} as SeasonBenchmark["transfers"];
  for (const horizon of HORIZONS) {
    const { n, total } = tallyMoves(moves, horizon);
    transfers[horizon] = n ? { n, mean: total / n } : null;
  }
  const chips: SeasonBenchmark["chips"] = {};
  for (const set of chipRecords(teams, inputs.points)) {
    for (const record of set.chips) {
      const added = record.plays.flatMap((p) => (p.added === null ? [] : [p.added]));
      const before = chips[record.chip];
      if (added.length === 0) continue;
      const all = [...(before ? [before] : []), { n: added.length, mean: mean(added)!, lowest: Math.min(...added), highest: Math.max(...added) }];
      const n = all.reduce((sum, s) => sum + s.n, 0);
      chips[record.chip] = {
        n,
        mean: Math.round((all.reduce((sum, s) => sum + s.mean * s.n, 0) / n) * 10) / 10,
        lowest: Math.min(...all.map((s) => s.lowest)),
        highest: Math.max(...all.map((s) => s.highest)),
      };
    }
  }
  return {
    managers: managers.length,
    through,
    captain: mean(records.map((r) => r.points / r.scored)),
    captainVsGame: mean(records.map((r) => r.vsGame.gain / r.scored)),
    bench: mean(played.map((weeks) => weeks.reduce((sum, w) => sum + w.benchPoints, 0) / weeks.length)),
    hits: mean(played.map((weeks) => weeks.reduce((sum, w) => sum + w.transferCost, 0) / weeks.length)),
    transfers,
    chips,
  };
}

// ─── The review ─────────────────────────────────────────────────────────────

export interface CaptainRow {
  gameweek: number;
  /** Who had the armband in the end, and his own points. */
  captain: PlayerRef;
  points: number;
  /** The captain named at the deadline, when he didn't play and the vice-captain took the armband. */
  replaced: PlayerRef | null;
  triple: boolean;
  /** What the armband added: his points once more, twice more on a Triple Captain. */
  extra: number;
  /** Hindsight: the top scorer of the eleven named at the deadline (all fifteen on a Bench Boost), and what the armband would have added on him, less what it did. */
  best: { player: PlayerRef; points: number; gap: number };
  /** The game's most-captained player that week, and the same sum for him. Null when FPL doesn't name one. */
  crowd: { player: PlayerRef; points: number; gap: number; same: boolean; owned: boolean } | null;
}

export interface TransferRow {
  gameweek: number;
  in: PlayerRef[];
  out: PlayerRef[];
  /** Points the gameweek's extra transfers cost. */
  cost: number;
  /** "Wildcard" or "Free Hit" when the moves aren't graded for it. */
  chip: string | null;
  gains: Record<Horizon, number | null> | null;
}

export interface ChipRow {
  chip: string;
  gameweek: number;
  /** The gameweek's points after any transfer cost. */
  points: number;
  /** Bench Boost: the bench's points. Triple Captain: the captain's points once more. Null for the others, and before the gameweek settles. */
  added: number | null;
  text: string;
}

export interface WeekRow {
  gameweek: number;
  /** After the transfer cost. */
  points: number;
  /** The game's average score, and the points over it. */
  average: number | null;
  over: number | null;
  rank: number | null;
  bench: number | null;
  cost: number;
  chip: string | null;
}

export type HeadlineKey = "captaincy" | "transfers" | "bench" | "hits";

export interface Headline {
  key: HeadlineKey;
  label: string;
  /** The figure shown, in points: below zero is points lost. Null when there is nothing to count. */
  value: number | null;
  /** What the figure is measured against, in a few words. */
  basis: string;
  /**
   * The figure against its benchmark, which the four are ranked by: the
   * most-captained player, making no transfer, taking no hit, and the tracked
   * managers' bench (which can only count against: a quiet bench isn't points
   * won). Null when it has none.
   */
  against: number | null;
  text: string;
}

/**
 * Whether a headline figure reads as points won or lost. Every bench scores
 * something: it is a loss only past what the tracked managers leave.
 */
export function headlineTone({ key, value, against }: Headline): "up" | "down" | "flat" {
  if (!value || (key === "bench" && !(against !== null && against < 0))) return "flat";
  return value > 0 ? "up" : "down";
}

export interface CompareRow {
  label: string;
  you: string;
  them: string;
  note?: string;
}

export interface SeasonReview {
  team: string;
  /** Settled gameweeks counted, and the newest of them. */
  counted: number;
  through: number;
  /** A gameweek the team has played in whose points aren't final: not counted. */
  pending: number | null;
  /** Gameweeks whose team FPL didn't give in time. */
  missing: number;
  /** FPL's season total after the newest counted gameweek, hits taken off, and the overall rank then. Null when FPL's record of it didn't arrive. */
  total: number | null;
  rank: number | null;
  /** Whether so few gameweeks are counted that nothing here says much (SMALL_SAMPLE). */
  small: boolean;
  headline: Headline[];
  /** One or two sentences naming the biggest loss and gain against their benchmarks. */
  verdict: string;
  captains: {
    rows: CaptainRow[];
    extra: number;
    /** Against the most-captained player: the total, and the gameweeks they had someone else, and how those went. */
    vsCrowd: { weeks: number; total: number; differed: number; won: number; lost: number } | null;
    /** Against the best of their own eleven, and how often they had him. */
    vsBest: number;
    hadBest: number;
    text: string;
  } | null;
  transfers: {
    rows: TransferRow[];
    totals: Record<Horizon, Tally>;
    /** The horizon the headline figure is over: 3 gameweeks, or 1 until any moves have 3. */
    shown: Horizon;
    /** Hits paid in the gameweeks counted for each horizon. */
    hits: Record<Horizon, number>;
    /** Gameweeks' moves that can't be worked out: a team on one side is missing. */
    unread: number;
    text: string;
  } | null;
  bench: { total: number; weeks: number; worst: { gameweek: number; points: number } | null; text: string } | null;
  hits: { total: number; weeks: number; text: string };
  chips: ChipRow[];
  weeks: { rows: WeekRow[]; over: number | null; beat: number; compared: number; text: string } | null;
  compare: { managers: number; through: number; rows: CompareRow[] } | null;
}

/** Below this many counted gameweeks the page says the sample is too small to read a habit into. A caution, not a tested threshold. */
export const SMALL_SAMPLE = 10;

export const CHIP_LABELS: Record<string, string> = { wildcard: "Wildcard", freehit: "Free Hit", bboost: "Bench Boost", "3xc": "Triple Captain" };
const chipLabel = (chip: string) => CHIP_LABELS[chip] ?? chip;

/** "+12", "−3", "0": a real minus sign. */
export const signed = (n: number) => (n > 0 ? `+${n}` : n < 0 ? `−${Math.abs(n)}` : "0");
const weeksText = (n: number) => `${n} gameweek${n === 1 ? "" : "s"}`;
const pointsText = (n: number) => `${Math.abs(n)} point${Math.abs(n) === 1 ? "" : "s"}`;
const rate = (n: number) => (Math.round(n * 10) / 10).toFixed(1);
const signedRate = (n: number) => (Math.round(n * 10) === 0 ? "0.0" : `${n > 0 ? "+" : "−"}${rate(Math.abs(n))}`);

/** The API's error texts, reworded where the Mini-league hub's wording doesn't fit. */
export const SEASON_ERRORS: Record<ApiErrorCode, string> = {
  ...API_ERRORS,
  no_team_yet: "This team hasn't played a gameweek yet, so there is no season to review.",
  unavailable: "The season review can't be reached right now. The rest of the site works without it. Try again later.",
};

export type ReviewProblem =
  /** The team is from another season than the build's file: its player ids name other players. */
  | { kind: "season"; season: string }
  /** No gameweek the team played in has settled. */
  | { kind: "nothing_settled" };

export type ReviewResult = { ok: true; review: SeasonReview } | { ok: false; problem: ReviewProblem };

export function reviewProblemText(problem: ReviewProblem, season: string): string {
  const slash = (s: string) => s.replace("-", "/");
  return problem.kind === "season"
    ? `That team is from the ${slash(problem.season)} season and this page has the ${slash(season)} season's points, so there is nothing to show: FPL gives ids to new teams and players every season.`
    : "None of this team's gameweeks has final points yet. Come back once its first gameweek is over.";
}

/**
 * The review of a team's season from the API's answer and the build's file.
 * Only settled gameweeks count. Each part stands alone: a missing team leaves
 * its gameweek out of the captains and transfers, and a season with no teams
 * at all still has its bench, hits, chips and gameweeks.
 */
export function buildSeasonReview(answer: SeasonAnswer, context: SeasonContext, benchmark: SeasonBenchmark | null = null): ReviewResult {
  if (answer.season !== null && answer.season !== context.season) return { ok: false, problem: { kind: "season", season: answer.season } };
  const teams = toManagerTeams(answer, context);
  const [me] = teams.managers;
  const season = me.season.filter((w) => context.settled.has(w.gameweek));
  const gameweeks = [...new Set([...season.map((w) => w.gameweek), ...Object.keys(me.gameweeks).map(Number).filter((gw) => context.settled.has(gw))])].sort((a, b) => a - b);
  if (gameweeks.length === 0) return { ok: false, problem: { kind: "nothing_settled" } };
  const through = gameweeks[gameweeks.length - 1];
  const counted = gameweeks.length;
  const { player } = context;

  // ── Captains ──
  const record = captaincyRecords(teams, captaincyWeeks(teams, context))[0];
  const captainRows = captaincyWeeks(teams, context).flatMap((week): CaptainRow[] => {
    const [own] = week.captains;
    const team = me.gameweeks[week.gameweek];
    if (!own || own.points === null || !team) return [];
    const factor = own.triple ? 2 : 1;
    const named = team.chip === "bboost" ? team.picks : team.picks.slice(0, 11);
    const best = named.reduce(
      (top, pick) => {
        const points = context.points(pick.element, week.gameweek);
        return points !== null && points > top.points ? { element: pick.element, points } : top;
      },
      { element: own.element, points: own.points },
    );
    const crowd = week.game && week.game.points !== null ? { element: week.game.element, points: week.game.points } : null;
    return [
      {
        gameweek: week.gameweek,
        captain: player(own.element),
        points: own.points,
        replaced: own.replaced === null ? null : player(own.replaced),
        triple: own.triple,
        extra: factor * own.points,
        best: { player: player(best.element), points: best.points, gap: factor * (own.points - best.points) },
        crowd: crowd && {
          player: player(crowd.element),
          points: crowd.points,
          gap: factor * (own.points - crowd.points),
          same: crowd.element === own.element,
          owned: team.picks.some((p) => p.element === crowd.element),
        },
      },
    ];
  });
  const withCrowd = captainRows.flatMap((r) => (r.crowd ? [r.crowd] : []));
  const differed = withCrowd.filter((c) => !c.same);
  const vsCrowd = withCrowd.length
    ? {
        weeks: withCrowd.length,
        total: withCrowd.reduce((sum, c) => sum + c.gap, 0),
        differed: differed.length,
        won: differed.filter((c) => c.gap > 0).length,
        lost: differed.filter((c) => c.gap < 0).length,
      }
    : null;
  const vsBest = captainRows.reduce((sum, r) => sum + r.best.gap, 0);
  const hadBest = captainRows.filter((r) => r.best.gap === 0).length;
  const captains: SeasonReview["captains"] = captainRows.length
    ? {
        rows: captainRows,
        extra: captainRows.reduce((sum, r) => sum + r.extra, 0),
        vsCrowd,
        vsBest,
        hadBest,
        text: [
          `The armband added ${pointsText(captainRows.reduce((sum, r) => sum + r.extra, 0))} over ${weeksText(captainRows.length)}.`,
          vsCrowd &&
            (vsCrowd.differed === 0
              ? "You had the game's most-captained player every time, so there is nothing between you and the crowd."
              : `You went against the game's most-captained player in ${vsCrowd.differed} of ${vsCrowd.weeks}: it paid in ${vsCrowd.won} and cost in ${vsCrowd.lost}, ${signed(vsCrowd.total)} in all.`),
          `With hindsight, the best captain in your own eleven each week would have added ${pointsText(vsBest)} more. Nobody gets that: you had him in ${hadBest} of ${captainRows.length}.`,
        ]
          .filter(Boolean)
          .join(" "),
      }
    : null;

  // ── Transfers ──
  const costOf = new Map(me.season.map((w) => [w.gameweek, w.transferCost]));
  const moves = moveWeeks(me.gameweeks, teams.gameweek, context);
  const transferRows = moves.map(
    (m): TransferRow => ({
      gameweek: m.gameweek,
      in: m.in.map(player),
      out: m.out.map(player),
      cost: costOf.get(m.gameweek) ?? 0,
      chip: m.chip && chipLabel(m.chip),
      gains: m.gains,
    }),
  );
  const totals = {} as Record<Horizon, Tally>;
  const hitsBy = {} as Record<Horizon, number>;
  for (const horizon of HORIZONS) {
    totals[horizon] = tallyMoves(moves, horizon);
    hitsBy[horizon] = transferRows.reduce((sum, r) => sum + (r.gains?.[horizon] != null ? r.cost : 0), 0);
  }
  // A gameweek FPL says had transfers, with no squad on one side of it to see them in.
  const seen = new Set(moves.map((m) => m.gameweek));
  const unread = me.season.filter((w) => w.gameweek > 1 && w.gameweek <= teams.gameweek && !seen.has(w.gameweek) && (answer.weeks.find((a) => a[0] === w.gameweek)?.[5] ?? 0) > 0 && movesOf(me.gameweeks, w.gameweek).against === null).length;
  const shown: Horizon = totals[3].n > 0 ? 3 : 1;
  const transferText = () => {
    const t = totals[shown];
    if (t.n === 0) return transferRows.length ? "None of your moves can be graded yet: a gameweek has to settle first, and Wildcard and Free Hit weeks aren't graded." : "";
    const span = shown === 1 ? "in their first gameweek" : `over their first ${shown} gameweeks`;
    const hits = hitsBy[shown];
    return [
      `The players you bought scored ${pointsText(t.total)} ${t.total >= 0 ? "more" : "fewer"} than the ones you sold ${span}, across ${weeksText(t.n)} of moves.`,
      hits > 0 ? `Those moves cost ${pointsText(hits)} in hits, which leaves ${signed(t.total - hits)}.` : "",
      "These are the players' own points whether or not you kept or started them, so it measures the choice, not your score. A player is often sold because he is injured or dropped, so a figure above zero is normal: the tracked managers' is too.",
    ]
      .filter(Boolean)
      .join(" ");
  };
  const transfers: SeasonReview["transfers"] = transferRows.length || unread ? { rows: transferRows, totals, shown, hits: hitsBy, unread, text: transferText() } : null;

  // ── Bench, hits, chips, gameweeks ──
  const benchKnown = new Map(answer.weeks.flatMap((w) => (w[4] === null ? [] : [[w[0], w[4]] as const])));
  const benchWeeks = season.filter((w) => benchKnown.has(w.gameweek));
  const benchTotal = benchWeeks.reduce((sum, w) => sum + w.benchPoints, 0);
  const worstBench = benchWeeks.reduce<{ gameweek: number; points: number } | null>((worst, w) => (w.benchPoints > (worst?.points ?? 0) ? { gameweek: w.gameweek, points: w.benchPoints } : worst), null);
  const benchLine = benchmark?.bench != null ? Math.round(benchmark.bench * benchWeeks.length) : null;
  const bench: SeasonReview["bench"] = benchWeeks.length
    ? {
        total: benchTotal,
        weeks: benchWeeks.length,
        worst: worstBench,
        text: [
          `Your unused players scored ${pointsText(benchTotal)} over ${weeksText(benchWeeks.length)}, ${rate(benchTotal / benchWeeks.length)} a gameweek.`,
          worstBench ? `The most in one week was ${worstBench.points}, in Gameweek ${worstBench.gameweek}.` : "",
          benchLine !== null
            ? `A bench always scores something: the tracked managers left ${rate(benchmark!.bench!)} a gameweek, or ${benchLine} over as many gameweeks.`
            : "A bench always scores something, so not all of this could have been had.",
        ]
          .filter(Boolean)
          .join(" "),
      }
    : null;

  const hitWeeks = season.filter((w) => w.transferCost > 0);
  const hitTotal = hitWeeks.reduce((sum, w) => sum + w.transferCost, 0);
  const hitGraded = transferRows.filter((r) => r.cost > 0 && r.gains?.[shown] != null);
  const hits: SeasonReview["hits"] = {
    total: hitTotal,
    weeks: hitWeeks.length,
    text:
      hitTotal === 0
        ? "You haven't taken a hit: no points spent on extra transfers."
        : [
            `You spent ${pointsText(hitTotal)} on extra transfers in ${weeksText(hitWeeks.length)}.`,
            hitGraded.length
              ? (() => {
                  const gain = hitGraded.reduce((sum, r) => sum + r.gains![shown]!, 0);
                  const span = shown === 1 ? "in their first gameweek" : `over their first ${shown} gameweeks`;
                  const where = hitGraded.length === hitWeeks.length ? (hitWeeks.length === 1 ? "That week" : "In those weeks") : `In the ${hitGraded.length} of them that can be graded`;
                  return `${where}, the players you bought scored ${pointsText(gain)} ${gain >= 0 ? "more" : "fewer"} than the ones you sold ${span}, against ${hitGraded.reduce((sum, r) => sum + r.cost, 0)} paid. FPL doesn't say which transfer was the extra one.`;
                })()
              : "",
          ]
            .filter(Boolean)
            .join(" "),
  };

  const added = new Map(chipRecords(teams, context.points).flatMap((set) => set.chips.flatMap((c) => c.plays.map((p) => [p.gameweek, p.added] as const))));
  const chips = me.season.flatMap((w): ChipRow[] => {
    if (!w.chip) return [];
    const final = context.settled.has(w.gameweek);
    const gain = final ? (added.get(w.gameweek) ?? null) : null;
    const average = context.averages.get(w.gameweek);
    const net = w.points - w.transferCost;
    const against = final && average !== undefined ? ` You scored ${net} that week against a game average of ${average}.` : "";
    const text = !final
      ? "This gameweek is still being played."
      : w.chip === "bboost"
        ? gain === null
          ? `What the bench scored can't be read: that week's team is missing.${against}`
          : `Your four substitutes scored ${pointsText(gain)}, which the chip added.${against}`
        : w.chip === "3xc"
          ? gain === null
            ? `What the captain scored can't be read: that week's team is missing.${against}`
            : `Your captain scored ${gain}, which the chip counted once more.${against}`
          : `What you would have scored without it isn't recorded, so there is no clean figure for what it brought.${against}`;
    return [{ chip: chipLabel(w.chip), gameweek: w.gameweek, points: net, added: gain, text }];
  });

  const benchOf = (gw: number) => benchKnown.get(gw) ?? null;
  const weekRows = season.map((w): WeekRow => {
    const net = w.points - w.transferCost;
    const average = context.averages.get(w.gameweek) ?? null;
    return { gameweek: w.gameweek, points: net, average, over: average === null ? null : net - average, rank: w.overallRank, bench: benchOf(w.gameweek), cost: w.transferCost, chip: w.chip && chipLabel(w.chip) };
  });
  const stats = seasonStats({ ...teams, managers: [{ ...me, season }] }, context.averages).at(0);
  const compared = weekRows.filter((r) => r.over !== null).length;
  const weeks: SeasonReview["weeks"] = weekRows.length
    ? {
        rows: weekRows,
        over: compared && stats ? stats.aboveAverage : null,
        beat: stats?.weeksAbove ?? 0,
        compared,
        text: compared && stats
          ? `You beat the game's average score in ${stats.weeksAbove} of ${weeksText(compared)}, and are ${pointsText(stats.aboveAverage)} ${stats.aboveAverage >= 0 ? "over" : "under"} it in all. The average is every manager in the game, including teams nobody looks after any more.`
          : "",
      }
    : null;

  // ── Against the tracked managers ──
  const rows: CompareRow[] = [];
  if (benchmark) {
    if (record && record.scored > 0 && benchmark.captain !== null) {
      rows.push({ label: "Captain's points a gameweek", you: rate(record.points / record.scored), them: rate(benchmark.captain), note: "His own points, not doubled." });
      if (benchmark.captainVsGame !== null) {
        rows.push({ label: "Captain against the most-captained, a gameweek", you: signedRate(record.vsGame.gain / record.scored), them: signedRate(benchmark.captainVsGame), note: "Not doubled either." });
      }
    }
    if (bench && benchmark.bench !== null) rows.push({ label: "Left on the bench a gameweek", you: rate(bench.total / bench.weeks), them: rate(benchmark.bench) });
    if (benchmark.hits !== null && season.length) rows.push({ label: "Spent on hits a gameweek", you: rate(hitTotal / season.length), them: rate(benchmark.hits) });
    for (const horizon of HORIZONS) {
      const theirs = benchmark.transfers[horizon];
      const yours = totals[horizon];
      if (!theirs || yours.n === 0) continue;
      rows.push({
        label: `Transfers: bought minus sold, ${horizon === 1 ? "first gameweek" : `first ${horizon} gameweeks`}`,
        you: signedRate(yours.total / yours.n),
        them: signedRate(theirs.mean),
        note: `For each gameweek's moves: ${yours.n} of yours, ${theirs.n} of theirs.`,
      });
    }
    for (const name of CHIP_NAMES) {
      const theirs = benchmark.chips[name];
      const yours = chips.find((c) => c.chip === chipLabel(name) && c.added !== null);
      if (!theirs || !yours) continue;
      rows.push({
        label: `${chipLabel(name)} added`,
        you: String(yours.added),
        them: rate(theirs.mean),
        note: `Theirs ran from ${theirs.lowest} to ${theirs.highest} over ${theirs.n} play${theirs.n === 1 ? "" : "s"}.`,
      });
    }
  }

  // ── The headline ──
  // A quiet bench isn't points won: against the tracked managers' it can only have cost.
  const benchGap = bench && benchLine !== null ? benchLine - bench.total : null;
  const benchAgainst = benchGap === null ? null : Math.min(0, benchGap);
  const transferTotal = totals[shown].n ? totals[shown].total : null;
  const headline: Headline[] = [
    {
      key: "captaincy",
      label: "Captaincy",
      value: vsCrowd?.total ?? null,
      against: vsCrowd?.total ?? null,
      basis: "against the game's most-captained player",
      text: !vsCrowd
        ? "Your captains can't be read yet."
        : vsCrowd.total === 0
          ? `Your captains scored the same as the game's most-captained player over ${weeksText(vsCrowd.weeks)}.`
          : `Your captains added ${pointsText(vsCrowd.total)} ${vsCrowd.total > 0 ? "more" : "fewer"} than the game's most-captained player would have, over ${weeksText(vsCrowd.weeks)}.`,
    },
    {
      key: "transfers",
      label: "Transfers",
      value: transferTotal,
      against: transferTotal,
      basis: shown === 1 ? "bought minus sold, first gameweek" : `bought minus sold, first ${shown} gameweeks`,
      text:
        transferTotal === null
          ? "None of your transfers can be graded yet."
          : `The players you bought scored ${pointsText(transferTotal)} ${transferTotal >= 0 ? "more" : "fewer"} than the ones you sold, across ${weeksText(totals[shown].n)} of moves. Hits are counted on their own.`,
    },
    {
      key: "bench",
      label: "Bench",
      value: bench ? -bench.total : null,
      against: benchAgainst,
      basis: "left on your bench",
      text: !bench
        ? "FPL's record of your bench didn't arrive."
        : benchAgainst === null
          ? `Your bench scored ${pointsText(bench.total)}. There is no fair benchmark for it here, so it isn't ranked with the others.`
          : benchGap === 0
            ? `Your bench scored ${pointsText(bench.total)}, the same as the tracked managers' average over as many gameweeks.`
            : benchGap! < 0
              ? `Your bench scored ${pointsText(bench.total)}, ${-benchGap!} more than the tracked managers' average over as many gameweeks (${benchLine}).`
              : `Your bench scored ${pointsText(bench.total)}, ${benchGap} fewer than the tracked managers' average over as many gameweeks (${benchLine}): nothing was left behind that they don't leave too.`,
    },
    {
      key: "hits",
      label: "Hits",
      value: season.length ? -hitTotal : null,
      against: season.length ? -hitTotal : null,
      basis: "spent on extra transfers",
      text: hitTotal === 0 ? "No points spent on extra transfers." : `${pointsText(hitTotal)} spent on extra transfers in ${weeksText(hitWeeks.length)}.`,
    },
  ];
  const ranked = headline.filter((h): h is Headline & { against: number } => h.against !== null);
  const worst = ranked.reduce<(Headline & { against: number }) | null>((w, h) => (h.against < (w?.against ?? 0) ? h : w), null);
  const bestOf = ranked.reduce<(Headline & { against: number }) | null>((b, h) => (h.against > (b?.against ?? 0) ? h : b), null);
  const benchmarkOf: Record<HeadlineKey, string> = {
    captaincy: "against the game's most-captained player",
    transfers: "against making no transfer",
    bench: "against the tracked managers' bench",
    hits: "against taking none",
  };
  const nameOf: Record<HeadlineKey, string> = { captaincy: "captaincy", transfers: "transfers", bench: "the bench", hits: "hits" };
  const small = counted < SMALL_SAMPLE;
  const latest = season.find((w) => w.gameweek === through);
  const verdict = [
    worst ? `Your biggest loss is ${nameOf[worst.key]}: ${signed(worst.against)} ${benchmarkOf[worst.key]}.` : "None of the four cost you points against its benchmark.",
    bestOf ? `Your biggest gain is ${nameOf[bestOf.key]}: ${signed(bestOf.against)} ${benchmarkOf[bestOf.key]}.` : "",
    small ? `Only ${weeksText(counted)} ${counted === 1 ? "is" : "are"} counted, which is too few to call any of this a habit.` : "",
  ]
    .filter(Boolean)
    .join(" ");

  return {
    ok: true,
    review: {
      team: answer.team,
      counted,
      through,
      pending: answer.gameweek > through ? answer.gameweek : null,
      missing: answer.missing,
      total: latest?.totalPoints ?? null,
      rank: latest?.overallRank ?? null,
      small,
      headline,
      verdict,
      captains,
      transfers,
      bench,
      hits,
      chips,
      weeks,
      compare: benchmark && rows.length ? { managers: benchmark.managers, through: benchmark.through, rows } : null,
    },
  };
}
