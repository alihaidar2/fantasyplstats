// "Transfer ideas" in the squad planner: single transfers worth a look, found
// by fixed rules on the tools' data file. Nothing here predicts points: a
// player is suggested out because of a problem the data already shows, and in
// because of figures the data already holds. Runs in the browser; pure and
// framework-free like the rest of src/lib/stats.
//
// The rules were checked against gameweeks 5 to 15 of 2026/27, and two of them
// come from that check: elite ownership counts in the ranking, and a player with
// nothing but a hard run against him comes after every other idea. The crowd's
// buying and recent minutes are shown
// as reasons but change nothing, because in the check they didn't reliably help.
// The same goes for the site's expected points (src/lib/stats/projections): each
// idea says what they make of the swap, and one they count against is marked, but
// they don't choose or order the ideas, because in the check that wasn't shown to
// make them better. docs/transfer-ideas-evidence.md has the numbers.

import { AVAILABILITY_LABELS, weekSortValue } from "../fpl/transforms";
import {
  addPlayer,
  clearReplacement,
  clubCounts,
  clubsOver,
  horizonLabel,
  MAX_PER_CLUB,
  pointsPerMillion,
  resultingSquad,
  SQUAD_SIZE,
  startTransfers,
  transferOut,
  transferSummary,
  type PlannerState,
  type PlayerLookup,
  type PositionId,
  type ToolPlayer,
  type ToolsData,
  type ToolTeam,
} from "./tools";

// ─── The rules' numbers ─────────────────────────────────────────────────────

/** How many gameweeks ahead count (fewer when the season has fewer left). */
export const IDEAS_FIXTURE_WEEKS = 4;
/** Ideas shown at most, one per player going out. */
export const MAX_IDEAS = 5;
/** Other replacements offered for the same player going out. */
export const MAX_ALTERNATIVES = 2;

/** FPL's difficulty from which a fixture counts as hard, and up to which as easy (1 easiest, 5 hardest). */
export const HARD_DIFFICULTY = 4;
export const EASY_DIFFICULTY = 2;
/** A run is hard from this average a gameweek: halfway from a middling fixture (3) to a hard one (4). A blank counts as 6: part of the tested rules, so not the 5 of the averages the site shows (docs/transfer-ideas-evidence.md). */
export const HARD_RUN_AVERAGE = 3.5;

/** When a player goes out for his fixtures, his replacement's average must be easier by at least this. */
export const MIN_FIXTURE_GAIN = 0.5;

/** Form is judged against this many regular starters of the same position, the closest in price. */
export const FORM_PEERS = 10;
/** With fewer comparable players than this, form isn't judged at all. */
export const MIN_FORM_PEERS = 3;
/** Form is poor at or below this share of those players' average: half. */
export const POOR_FORM_SHARE = 0.5;

/** A player who started less than this share of the matches isn't playing regularly. */
export const REGULAR_START_SHARE = 0.5;
/** A full match, for turning recent minutes into a share. */
export const MATCH_MINUTES = 90;
/** Form and starts say little before a club has played this many matches, so neither is a problem until then. */
export const MIN_MATCHES = 4;

/**
 * How much each problem counts towards selling a player. Each is double the
 * next, so a bigger problem always outranks all the smaller ones together.
 */
export const OUT_WEIGHTS = {
  /** Injured, suspended, gone or not eligible: he can't score. */
  unavailable: 16,
  /** Doubtful: he may not play. */
  doubtful: 8,
  /** A hard run of fixtures, blanks included. */
  fixtures: 4,
  /** Poor form for his price and position. */
  form: 2,
  /** Few starts: a season's total, so it says the least about now. */
  minutes: 1,
} as const;
/** A bench player's problems count half, one step down the list: he only matters when a starter doesn't play. */
export const BENCH_FACTOR = 0.5;

/**
 * How a replacement is ranked: each part runs from 0 to 1 and is multiplied by
 * its weight. The first four put most weight on what is recent and least on
 * the season's total; `elite` was added, with this weight, after the check in
 * docs/transfer-ideas-evidence.md, which found no reason to change the others.
 */
export const IN_WEIGHTS = {
  /** Form, as a share of the best form in his position. */
  form: 4,
  /** Average difficulty of the gameweeks ahead: 1 is an average of 1, 0 an average of 5 or worse. */
  fixtures: 3,
  /** Share of the matches he started. */
  minutes: 2,
  /** Points per £1m, as a share of the best in his position. */
  value: 1,
  /** Added for each double gameweek: small, since a double is already two fixtures to judge. */
  double: 0.5,
  /** Share of the tracked elite managers who own him. Only when the data file has their teams. */
  elite: 3,
} as const;

/** Elite ownership is given as a reason from this share of the tracked managers. */
export const ELITE_REASON_SHARE = 0.25;
/**
 * The crowd's buying is given as a reason when his transfers in minus out since the last deadline reach
 * this share of the most for a regular in his position. It never changes the ranking.
 */
export const CROWD_REASON_SHARE = 0.25;

// ─── Types ──────────────────────────────────────────────────────────────────

export type ProblemKind = keyof typeof OUT_WEIGHTS;

export interface IdeaReason {
  /** Which of the two players it is about. */
  about: "out" | "in";
  text: string;
}

export interface TransferSuggestion {
  out: ToolPlayer;
  in: ToolPlayer;
  reasons: IdeaReason[];
  /** Price in minus price out, in tenths: positive costs money. */
  costChange: number;
  /** Bank after this transfer, in tenths. */
  bankAfter: number;
  /**
   * The site's expected points over the next gameweeks (up to three, later ones counting less) for
   * the player coming in minus the player going out, to one decimal place. Null when the data has
   * no projections. Shown, and marked when negative, but never used to choose or order ideas.
   */
  expectedGain: number | null;
}

export interface TransferIdea extends TransferSuggestion {
  /** The next-best replacements for the same player going out. */
  alternatives: TransferSuggestion[];
  /**
   * True when a hard run is all that is wrong with the player going out. In the check that alone
   * didn't pick out players who went on to do badly, so the idea rests on the replacement: it comes
   * after the ideas with another problem, and the panel says so.
   */
  fixturesOnly: boolean;
}

export interface TransferIdeas {
  ideas: TransferIdea[];
  /**
   * Squad players with a problem who can't be the next one sold: the squad has more than three from another
   * club, and FPL confirms no transfers until it is back to three. Left out for any other squad.
   */
  waiting?: ToolPlayer[];
  /** Squad players with a problem but no legal replacement that is better by these rules, worst problem first. */
  stuck: ToolPlayer[];
}

export interface TransferIdeasInput {
  /** The squad after any planned transfers. */
  squad: readonly number[];
  /** The starters among them. Without them, everyone counts as a starter. */
  starters?: readonly number[];
  /** In tenths, after any planned transfers. */
  bank: number;
  /** Players who can't come in besides the squad: those already transferred out. */
  excluded?: readonly number[];
}

type IdeasData = Pick<ToolsData, "gameweeks" | "teams" | "players" | "byId" | "elite"> &
  Partial<Pick<ToolsData, "recentMatches" | "projections">>;

/** In minus out over the projected gameweeks, to one decimal place; null when either has no figure. */
export function expectedGain(out: Pick<ToolPlayer, "xp3">, incoming: Pick<ToolPlayer, "xp3">): number | null {
  if (out.xp3 === undefined || incoming.xp3 === undefined) return null;
  const gain = Math.round((incoming.xp3 - out.xp3) * 10) / 10;
  return gain === 0 ? 0 : gain;
}

/** "+2.1", "-0.4" or "0.0": a gain in expected points. */
export const formatGain = (gain: number): string => `${gain > 0 ? "+" : ""}${gain.toFixed(1)}`;

// ─── Reading the data ───────────────────────────────────────────────────────

interface Run {
  /** Average over the gameweeks: a double is its matches' mean, a blank 6. */
  average: number;
  matches: number;
  hard: number;
  easy: number;
  /** Mean difficulty of the matches themselves; null with none. */
  matchAverage: number | null;
  blanks: number[];
  doubles: number[];
}

/** A club's next gameweeks, or null when none are left. */
function fixtureRun(team: ToolTeam | undefined, gameweeks: readonly number[]): Run | null {
  const window = gameweeks.slice(0, IDEAS_FIXTURE_WEEKS);
  if (window.length === 0) return null;
  const weeks = window.map((_, i) => team?.fixtures[i] ?? []);
  const difficulties = weeks.flat().map((f) => f.difficulty);
  return {
    average: weeks.reduce((sum, w) => sum + weekSortValue(w), 0) / weeks.length,
    matches: difficulties.length,
    hard: difficulties.filter((d) => d >= HARD_DIFFICULTY).length,
    easy: difficulties.filter((d) => d <= EASY_DIFFICULTY).length,
    matchAverage: difficulties.length ? difficulties.reduce((a, b) => a + b, 0) / difficulties.length : null,
    blanks: window.filter((_, i) => weeks[i].length === 0),
    doubles: window.filter((_, i) => weeks[i].length > 1),
  };
}

/** Two matches in a gameweek are two chances to score, so a run with a double isn't called hard. */
const isHardRun = (run: Run | null) => run !== null && run.doubles.length === 0 && run.average >= HARD_RUN_AVERAGE;

/** Starts out of the club's matches so far; null when the file doesn't say, or before the first. */
function startsOf(p: ToolPlayer, team: ToolTeam | undefined): { starts: number; played: number } | null {
  const played = team?.played ?? 0;
  return played > 0 ? { starts: Math.min(p.starts, played), played } : null;
}

/** Minutes out of those in the club's latest matches; null when the file doesn't have them. */
function recentOf(p: ToolPlayer, recentMatches: number | null | undefined): { minutes: number; of: number } | null {
  if (!recentMatches || p.recentMinutes === undefined) return null;
  const of = recentMatches * MATCH_MINUTES;
  return { minutes: Math.min(Math.max(p.recentMinutes, 0), of), of };
}

/** Whether he starts regularly. Without the clubs' matches, any start is the best evidence there is. */
function isRegular(p: ToolPlayer, team: ToolTeam | undefined): boolean {
  const s = startsOf(p, team);
  return s ? s.starts / s.played >= REGULAR_START_SHARE : p.starts > 0;
}

/** Transfers in minus out since the last deadline; null when the file doesn't say. */
const netTransfers = (p: ToolPlayer): number | null =>
  p.transfersIn === undefined || p.transfersOut === undefined ? null : p.transfersIn - p.transfersOut;

/**
 * His starts this season, with his minutes in the club's latest matches where the file has them. The
 * recent minutes are information only: using them in the rules didn't improve the ideas in the check.
 */
function startsReason(p: ToolPlayer, team: ToolTeam | undefined, recentMatches: number | null | undefined): string | null {
  const s = startsOf(p, team);
  if (!s) return null;
  const recent = recentOf(p, recentMatches);
  const text = `Started ${s.starts} of ${s.played} matches`;
  return recent ? `${text} (${recent.minutes} of the last ${recent.of} minutes)` : text;
}

// ─── Sentences ──────────────────────────────────────────────────────────────

const POSITION_NAMES: Record<PositionId, string> = {
  1: "goalkeepers",
  2: "defenders",
  3: "midfielders",
  4: "forwards",
};

const listWeeks = (gws: readonly number[]) =>
  gws.map((gw) => `GW${gw}`).join(", ").replace(/, ([^,]*)$/, " and $1");

/** 39960 -> "39,960". */
const wholeNumber = (n: number) => String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ",");

/** 3.25 -> "3.25", 3 -> "3". */
const plainNumber = (n: number) => String(Math.round(n * 100) / 100);

function countOf(count: number, matches: number, word: string): string {
  if (matches === 1) return `The next fixture is rated ${word}`;
  return `${count} of the next ${matches} fixtures ${count === 1 ? "is" : "are"} rated ${word}`;
}

function availabilityReason(p: ToolPlayer): string {
  const a = p.availability!;
  const news = a.news.trim().replace(/\.$/, "");
  const chance = a.chance !== null && !news.includes("%") ? `${a.chance}% chance of playing` : "";
  const label = AVAILABILITY_LABELS[a.status];
  if (!news) return chance ? `${label}: ${chance}` : label;
  return `${label}: ${news}${chance ? ` (${chance})` : ""}`;
}

function hardRunReason(run: Run): string {
  const parts: string[] = [];
  if (run.blanks.length > 0) parts.push(`No match in ${listWeeks(run.blanks)}`);
  if (run.hard > 0) {
    parts.push(`${countOf(run.hard, run.matches, "hard")} (average difficulty ${plainNumber(run.matchAverage!)})`);
  }
  return parts.join("; ");
}

function incomingReasons(
  p: ToolPlayer,
  team: ToolTeam | undefined,
  run: Run,
  data: IdeasData,
  topCrowd: number,
): string[] {
  const { elite } = data;
  const reasons = [`Form ${p.form.toFixed(1)} over 30 days`];
  if (run.matchAverage !== null) {
    const average = plainNumber(run.matchAverage);
    reasons.push(
      run.easy > 0
        ? `${countOf(run.easy, run.matches, "easy")} (average difficulty ${average})`
        : run.matches === 1
          ? `The next fixture has difficulty ${average}`
          : `The next ${run.matches} fixtures have an average difficulty of ${average}`,
    );
  }
  if (run.doubles.length > 0) reasons.push(`Two matches in ${listWeeks(run.doubles)}`);
  if (run.blanks.length > 0) reasons.push(`But no match in ${listWeeks(run.blanks)}`);
  const starts = startsReason(p, team, data.recentMatches);
  if (starts) reasons.push(starts);
  const value = pointsPerMillion(p.points, p.price);
  if (value !== null) reasons.push(`${value.toFixed(1)} points per £1m this season`);
  const owned = elite?.owned.get(p.id) ?? 0;
  if (elite && owned > 0 && owned / elite.managers >= ELITE_REASON_SHARE) {
    reasons.push(`${owned} of ${elite.managers} elite teams own him`);
  }
  const net = netTransfers(p);
  if (net !== null && net > 0 && net >= topCrowd * CROWD_REASON_SHARE) {
    reasons.push(
      `Bought by ${wholeNumber(p.transfersIn!)} managers since the last deadline, sold by ${wholeNumber(p.transfersOut!)}`,
    );
  }
  return reasons;
}

/** A difficulty rating's track record is only given once this many team-matches had it. */
export const MIN_RECORD_MATCHES = 30;

/**
 * What the difficulty ratings have meant this season, as one sentence: goals scored a match and how
 * often a clean sheet, for each rating with enough matches. Null until two ratings have enough.
 */
export function fixtureRecordLine(record: ToolsData["fixtureRecord"] | undefined): string | null {
  const rows = (record ?? []).filter((r) => r.matches >= MIN_RECORD_MATCHES);
  if (rows.length < 2) return null;
  const parts = rows.map((r, i) => {
    const goals = (r.goalsFor / r.matches).toFixed(1);
    const clean = `${Math.round((100 * r.cleanSheets) / r.matches)}%`;
    return i === 0
      ? `teams with a fixture rated ${r.difficulty} have scored ${goals} goals a match and kept a clean sheet in ${clean}`
      : `rated ${r.difficulty}, ${goals} and ${clean}`;
  });
  return `This season, ${parts.join("; ")}. These are today's ratings, which FPL revises.`;
}

// ─── The rules ──────────────────────────────────────────────────────────────

interface Problem {
  kind: ProblemKind;
  text: string;
}

const NONE: TransferIdeas = { ideas: [], stuck: [] };

/**
 * Suggests single transfers for a full squad, worst problem first. Each is
 * legal on its own (position, money at list prices, 3 per club). No ideas for
 * a squad that isn't full, or once no gameweek is left.
 *
 * A squad a real-life transfer has left with more than three from a club has to
 * go back to three with its next transfers (tools.ts). So only that club's
 * players are suggested out, with or without a problem of their own: those with
 * one first. With five from a club, or two clubs with four, each idea is one of
 * the sales that FPL has to be given together.
 */
export function transferIdeas(input: TransferIdeasInput, data: IdeasData): TransferIdeas {
  const squad = [...new Set(input.squad)].flatMap((id) => data.byId.get(id) ?? []);
  if (squad.length !== SQUAD_SIZE || data.gameweeks.length === 0) return NONE;

  const teamOf = (p: ToolPlayer) => data.teams.get(p.teamId);
  const runs = new Map([...data.teams.values()].map((t) => [t.id, fixtureRun(t, data.gameweeks)!]));
  const runOf = (p: ToolPlayer) => runs.get(p.teamId)!;

  // The players form is judged against, by position.
  const regulars = new Map<PositionId, ToolPlayer[]>();
  // The best figures by position, which scale the replacements' scores.
  const NO_BEST = { form: 0, value: 0, crowd: 0 };
  const best = new Map<PositionId, typeof NO_BEST>();
  for (const p of data.players) {
    if (p.availability !== null || !isRegular(p, teamOf(p))) continue;
    regulars.set(p.position, [...(regulars.get(p.position) ?? []), p]);
    const b = best.get(p.position) ?? NO_BEST;
    best.set(p.position, {
      form: Math.max(b.form, p.form),
      value: Math.max(b.value, pointsPerMillion(p.points, p.price) ?? 0),
      crowd: Math.max(b.crowd, netTransfers(p) ?? 0),
    });
  }

  const poorForm = (p: ToolPlayer): string | null => {
    const peers = (regulars.get(p.position) ?? [])
      .filter((q) => q.id !== p.id)
      .sort((a, b) => Math.abs(a.price - p.price) - Math.abs(b.price - p.price) || a.id - b.id)
      .slice(0, FORM_PEERS);
    if (peers.length < MIN_FORM_PEERS) return null;
    const average = peers.reduce((sum, q) => sum + q.form, 0) / peers.length;
    if (average <= 0 || p.form > average * POOR_FORM_SHARE) return null;
    return `Form ${p.form.toFixed(1)} over 30 days; the ${peers.length} regular ${POSITION_NAMES[p.position]} closest in price average ${average.toFixed(1)}`;
  };

  const problemsOf = (p: ToolPlayer): Problem[] => {
    const problems: Problem[] = [];
    if (p.availability) {
      const kind = p.availability.status === "doubtful" && p.availability.chance !== 0 ? "doubtful" : "unavailable";
      problems.push({ kind, text: availabilityReason(p) });
    }
    if (isHardRun(runOf(p))) problems.push({ kind: "fixtures", text: hardRunReason(runOf(p)) });
    const starts = startsOf(p, teamOf(p));
    // An older file doesn't say how many matches were played: judge form, but not starts.
    if (starts === null ? teamOf(p)?.played === undefined : starts.played >= MIN_MATCHES) {
      const form = poorForm(p);
      if (form) problems.push({ kind: "form", text: form });
    }
    if (starts && starts.played >= MIN_MATCHES && !isRegular(p, teamOf(p))) {
      problems.push({ kind: "minutes", text: startsReason(p, teamOf(p), data.recentMatches)! });
    }
    return problems;
  };

  const inScore = (p: ToolPlayer): number => {
    const top = best.get(p.position) ?? NO_BEST;
    const run = runOf(p);
    const starts = startsOf(p, teamOf(p));
    const share = (n: number, of: number) => (of > 0 ? Math.min(1, Math.max(0, n / of)) : 0);
    return (
      IN_WEIGHTS.form * share(p.form, top.form) +
      IN_WEIGHTS.fixtures * share(5 - run.average, 4) +
      IN_WEIGHTS.minutes * (starts ? starts.starts / starts.played : 0) +
      IN_WEIGHTS.value * share(pointsPerMillion(p.points, p.price) ?? 0, top.value) +
      IN_WEIGHTS.double * run.doubles.length +
      // Without the managers' teams in the file, this adds nothing for anyone.
      IN_WEIGHTS.elite * (data.elite ? share(data.elite.owned.get(p.id) ?? 0, data.elite.managers) : 0)
    );
  };

  const ids = squad.map((p) => p.id);
  const over = clubsOver(ids, data.byId);
  const fromFull = (p: ToolPlayer) => over.some((c) => c.teamId === p.teamId);
  const clubReason = (p: ToolPlayer) => {
    const club = over.find((c) => c.teamId === p.teamId)!;
    return `One of your ${club.count} ${club.team} players: your next transfers have to take the club back to ${MAX_PER_CLUB}`;
  };

  const starters = input.starters && new Set(input.starters);
  const flaggedPlayers = squad
    .map((player) => {
      const benched = starters !== undefined && !starters.has(player.id);
      // Only one goalkeeper plays, so the one on the bench is usually a cheap
      // reserve on purpose: only being unavailable counts against him.
      const problems = problemsOf(player).filter(
        (x) => !benched || player.position !== 1 || x.kind === "unavailable" || x.kind === "doubtful",
      );
      const weight = problems.reduce((sum, x) => sum + OUT_WEIGHTS[x.kind], 0);
      return { player, problems, score: weight * (benched ? BENCH_FACTOR : 1) };
    })
    .filter((o) => o.problems.length > 0 || fromFull(o.player))
    // Equal problems: the harder run, then the lower form, then the id.
    .sort(
      (a, b) =>
        b.score - a.score ||
        runOf(b.player).average - runOf(a.player).average ||
        a.player.form - b.player.form ||
        a.player.id - b.player.id,
    );
  // A hard run on its own isn't a reason to sell: in the check, players flagged only for their fixtures
  // went on to score as much as others at their price, though their suggested replacements did well.
  // So those ideas come after every idea with another problem, whatever the weights say.
  const onlyFixtures = (problems: Problem[]) => problems.every((x) => x.kind === "fixtures");
  const ordered = [
    ...flaggedPlayers.filter((o) => !onlyFixtures(o.problems)),
    ...flaggedPlayers.filter((o) => onlyFixtures(o.problems)),
  ];
  // With a club over the limit, its players are the only ones who can go.
  const outgoing = over.length > 0 ? ordered.filter((o) => fromFull(o.player)) : ordered;
  const waiting = ordered.filter((o) => !fromFull(o.player) && !onlyFixtures(o.problems)).map((o) => o.player);

  // Replacements have none of the problems themselves, so a swap can't trade one for another.
  const barred = new Set([...squad.map((p) => p.id), ...(input.excluded ?? [])]);
  const positions = new Set(outgoing.map((o) => o.player.position));
  const pool = (regulars.get(1) ?? [])
    .concat(regulars.get(2) ?? [], regulars.get(3) ?? [], regulars.get(4) ?? [])
    .filter((p) => positions.has(p.position) && !barred.has(p.id) && problemsOf(p).length === 0)
    .map((player) => ({ player, score: inScore(player) }))
    .sort((a, b) => b.score - a.score || a.player.id - b.player.id);

  const ideas: TransferIdea[] = [];
  const stuck: ToolPlayer[] = [];
  const suggested = new Set<number>();
  for (const { player: out, problems } of outgoing) {
    if (ideas.length === MAX_IDEAS) break;
    const flagged = out.availability !== null;
    const has = (kind: ProblemKind) => problems.some((x) => x.kind === kind);
    const own = inScore(out);
    const clubs = clubCounts(
      ids.filter((id) => id !== out.id),
      data.byId,
    );
    const clubsAllow = (p: ToolPlayer) =>
      over.length > 0
        ? (clubs.get(p.teamId) ?? 0) < MAX_PER_CLUB
        : [...clubs].every(([id, n]) => n + (id === p.teamId ? 1 : 0) <= MAX_PER_CLUB);
    const candidates = pool.filter(
      ({ player: p, score }) =>
        p.position === out.position &&
        p.price <= out.price + input.bank &&
        clubsAllow(p) &&
        // A player who can play is only worth replacing with one who ranks higher overall.
        (flagged || score > own) &&
        // Whatever is wrong must get clearly better, even if he is flagged too.
        (!has("form") || p.form > out.form) &&
        (!has("fixtures") || runOf(out).average - runOf(p).average >= MIN_FIXTURE_GAIN),
    );
    if (candidates.length === 0) {
      // A hard run alone isn't a problem to be stuck with, nor is the club alone.
      if (!onlyFixtures(problems)) stuck.push(out);
      continue;
    }
    // What the site's expected points make of the swap: a reason like the crowd's buying, never part of the ranking.
    const gainOf = (p: ToolPlayer) => (data.projections ? expectedGain(out, p) : null);
    const expectedReason = (p: ToolPlayer): IdeaReason[] =>
      gainOf(p) === null
        ? []
        : [
            {
              about: "in",
              text: `${p.xp3!.toFixed(1)} expected points over ${horizonLabel(data.projections!.gameweeks)}, against ${out.xp3!.toFixed(1)} for ${out.name}`,
            },
          ];
    const suggestion = (p: ToolPlayer): TransferSuggestion => ({
      out,
      in: p,
      reasons: [
        ...(fromFull(out) ? [{ about: "out" as const, text: clubReason(out) }] : []),
        ...problems.map((x): IdeaReason => ({ about: "out", text: x.text })),
        ...incomingReasons(p, teamOf(p), runOf(p), data, best.get(p.position)?.crowd ?? 0).map(
          (text): IdeaReason => ({ about: "in", text }),
        ),
        ...expectedReason(p),
      ],
      costChange: p.price - out.price,
      bankAfter: input.bank + out.price - p.price,
      expectedGain: gainOf(p),
    });
    // Two players going out get two different replacements where there is a choice.
    const pick = (candidates.find((c) => !suggested.has(c.player.id)) ?? candidates[0]).player;
    suggested.add(pick.id);
    ideas.push({
      ...suggestion(pick),
      alternatives: candidates
        .filter((c) => c.player.id !== pick.id)
        .slice(0, MAX_ALTERNATIVES)
        .map((c) => suggestion(c.player)),
      fixturesOnly: problems.length > 0 && onlyFixtures(problems),
    });
  }
  return { ideas, ...(over.length > 0 ? { waiting } : {}), stuck };
}

// ─── In the planner ─────────────────────────────────────────────────────────

/** Whether the plan has a full squad to suggest for: 15 players, and a replacement picked for everyone sold. */
export const canSuggest = (state: PlannerState): boolean =>
  resultingSquad(state).length === SQUAD_SIZE && state.transfers.every((t) => t.in !== null);

/**
 * Ideas for the planner's squad after its planned transfers. While building,
 * the bank is what "Plan transfers" would start with, so an idea shows the
 * same money before and after it is applied.
 */
export function planIdeas(state: PlannerState, data: IdeasData): TransferIdeas {
  if (!canSuggest(state)) return NONE;
  const plan = startTransfers(state, data.byId);
  return transferIdeas(
    {
      squad: resultingSquad(plan),
      starters: plan.starters,
      bank: transferSummary(plan, data.byId).bankAfter,
      excluded: plan.squad,
    },
    data,
  );
}

/**
 * Makes the transfer in transfers mode, starting it first if needed. A player
 * who is himself a planned replacement is replaced in that transfer rather
 * than sold in a second one. The state is unchanged if the transfer isn't allowed.
 */
export function applyIdea(state: PlannerState, outId: number, inId: number, players: PlayerLookup): PlannerState {
  if (!canSuggest(state) || players.get(outId)?.position !== players.get(inId)?.position) return state;
  const plan = startTransfers(state, players);
  const planned = plan.transfers.find((t) => t.in === outId);
  const opened = planned ? clearReplacement(plan, planned.out) : transferOut(plan, outId);
  const next = addPlayer(opened, inId, players);
  return next === opened ? state : next;
}
