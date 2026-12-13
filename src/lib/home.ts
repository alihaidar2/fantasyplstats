// View model for the home page: the gameweek it is about (its state and key
// numbers, as KPI tiles, and its chips), the latest recap as a headline and a
// few short lines, then "this week" (next deadline, easiest upcoming fixtures,
// price changes, most transferred in). Pure functions of the snapshot and the
// published recaps; relative imports, not `@/`, so the Vitest tests can import
// this file.

import {
  averageDifficulty,
  buildFixtureMatrix,
  currentGameweek,
  type MatrixFixture,
  type Snapshot,
} from "./fpl";
import { formatDeadline, formatShortDeadline } from "./deadline";
import { cardTitle, formatNumbersInText } from "./recap/cards";
import { cardToText } from "./recap/text";
import { playerRefs, type PlayerRef } from "./recap-pages";
import { seasonOf } from "./recap/context";
import { formatSeason, latestRecap, type PublishedCard, type PublishedRecap } from "./recaps";
import { buildGameweekSummaries, GAMEWEEK_STATE_LABELS, type GameweekState, type GameweekSummary } from "./stats/matches";
import { gameweekPath } from "./site";

export { formatDeadline, formatShortDeadline };

type SnapshotParts = Pick<Snapshot, "bootstrap" | "fixtures" | "generatedAt"> & Partial<Pick<Snapshot, "summaries">>;

/** How many teams and players each list on the home page shows. */
export const HOME_LIST_LENGTH = 5;

export interface Deadline {
  gameweek: number;
  /** ISO timestamp. */
  time: string;
  /** "Sat 12 Sep, 11:30 UK time" */
  label: string;
  /** "Sat 11:30" (UK time), for the phone's top bar. */
  short: string;
}

export interface EasyRun {
  /** Short name ("BHA"). */
  team: string;
  /** Full name ("Brighton"). */
  name: string;
  /** Mean FPL difficulty over the range, as the Fixtures page's "Avg" column shows it. */
  average: number;
  /** One entry per gameweek in the range: empty for a blank, two for a double. */
  weeks: MatrixFixture[][];
}

export interface PriceMove extends PlayerRef {
  /** Price now, in £m. */
  price: number;
  /** Change since the last deadline, in £m. */
  change: number;
}

export interface TransferTarget extends PlayerRef {
  transfersIn: number;
}

export interface ThisWeek {
  /** The next deadline, or null when the season is over. */
  deadline: Deadline | null;
  /** The gameweek FPL's "this gameweek" counters run from (its deadline), or null before the season starts. */
  sinceGameweek: number | null;
  /** The gameweeks the easiest-fixtures list covers (the Fixtures page's default range). */
  fixtureRange: [number, number] | null;
  easiestFixtures: EasyRun[];
  risers: PriceMove[];
  fallers: PriceMove[];
  mostTransferredIn: TransferTarget[];
}

/** One KPI tile: a label, a big figure and a small note (a player's name links to their page). */
export interface HomeKpi {
  label: string;
  value: string;
  note?: string;
  player?: PlayerRef;
}

/** The gameweek the home page is about: the latest recap's, or the latest that has started. */
export interface HomeGameweek {
  gameweek: number;
  state: GameweekState;
  /** "settled", "in progress" ... */
  stateLabel: string;
  path: string;
  kpis: HomeKpi[];
  /** Most played first; empty when none were played. */
  chips: GameweekSummary["chips"];
}

/** A short line of the recap: what it is about, and the line. */
export interface HomeRecapLine {
  label: string;
  text: string;
}

export interface HomeRecap {
  recap: PublishedRecap;
  seasonLabel: string;
  /** The recap's own key figures (its numbers card), as "48 average score". */
  figures: string[];
  /** One line per story card, in the recap's order; a version 1 recap gives its first paragraph, unlabelled. */
  lines: HomeRecapLine[];
}

/** How many story cards the home page gives a line. */
export const HOME_RECAP_LINES = 3;

const lowerFirst = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);

/**
 * A story card's line for the home page: the sentence or two the card says
 * itself, or, for a card without one, the card as text (cardToText) without
 * its title. Either way, only what the checker passed.
 */
export function recapLine(card: PublishedCard): HomeRecapLine {
  const title = cardTitle(card);
  const own = "text" in card && card.text?.trim();
  const text = own ? formatNumbersInText(own) : cardToText({ ...card, evidence: [] } as Parameters<typeof cardToText>[0]).slice(title.length + 2);
  return { label: lowerFirst(title), text };
}

/** The recap as the home page shows it: its figures and a line for each of the first few story cards. */
export function recapPreview(recap: PublishedRecap): Pick<HomeRecap, "figures" | "lines"> {
  if (recap.body.kind === "paragraphs") {
    return { figures: [], lines: recap.body.paragraphs.slice(0, 1).map((p) => ({ label: "", text: formatNumbersInText(p) })) };
  }
  const numbers = recap.body.cards.find((c) => c.type === "numbers");
  return {
    figures: numbers ? numbers.items.map((i) => `${formatNumbersInText(i.value)} ${i.label.trim()}`) : [],
    lines: recap.body.cards
      .filter((c) => c.type !== "numbers")
      .slice(0, HOME_RECAP_LINES)
      .map(recapLine),
  };
}

export interface HomePage {
  /** Null until the first recap is published. */
  latest: HomeRecap | null;
  /** Null before the season's first gameweek starts: the page then opens on "this week". */
  gameweek: HomeGameweek | null;
  thisWeek: ThisWeek;
}

const COUNT = new Intl.NumberFormat("en-GB");
const COMPACT = new Intl.NumberFormat("en-GB", { notation: "compact", maximumFractionDigits: 1 });
/** 11,300,000 -> "11.3m" */
const compact = (n: number) => COMPACT.format(n).toLowerCase();

/** The points a player scored in a gameweek (both matches of a double), or null without their history. */
function gameweekPoints(snapshot: SnapshotParts, playerId: number, gameweek: number): number | null {
  const history = snapshot.summaries?.[playerId]?.history;
  if (!history) return null;
  const rows = history.filter((h) => h.round === gameweek);
  return rows.length ? rows.reduce((sum, h) => sum + h.total_points, 0) : null;
}

/** The KPI tiles: FPL's numbers for the gameweek, with goals from the results and the captain's points from the history. */
export function gameweekKpis(snapshot: SnapshotParts, summary: GameweekSummary): HomeKpi[] {
  const event = snapshot.bootstrap.events.find((e) => e.id === summary.gameweek);
  const fixtures = snapshot.fixtures.filter((f) => f.event === summary.gameweek && f.team_h_score != null && f.team_a_score != null);
  const goals = fixtures.reduce((n, f) => n + (f.team_h_score ?? 0) + (f.team_a_score ?? 0), 0);
  const kpis: HomeKpi[] = [];
  if (summary.averageScore != null) kpis.push({ label: "Average", value: COUNT.format(summary.averageScore), note: "points" });
  if (summary.highestScore != null) kpis.push({ label: "Highest", value: COUNT.format(summary.highestScore), note: "points" });
  if (fixtures.length) {
    kpis.push({ label: "Goals", value: COUNT.format(goals), note: `in ${fixtures.length} ${fixtures.length === 1 ? "match" : "matches"}` });
  }
  if (summary.topScorer) {
    kpis.push({ label: "Top scorer", value: COUNT.format(summary.topScorer.points), note: summary.topScorer.name, player: summary.topScorer });
  }
  if (summary.mostCaptained) {
    const points = gameweekPoints(snapshot, summary.mostCaptained.id, summary.gameweek);
    kpis.push(
      points == null
        ? { label: "Most captained", value: summary.mostCaptained.name, player: summary.mostCaptained }
        : { label: "Captain", value: COUNT.format(points), note: summary.mostCaptained.name, player: summary.mostCaptained },
    );
  }
  if (event && event.ranked_count > 0) kpis.push({ label: "Managers", value: compact(event.ranked_count), note: "ranked this week" });
  return kpis;
}

/**
 * The gameweek the page is about: the latest recap's when it is from this
 * snapshot's season and has started, otherwise FPL's current gameweek, or the
 * latest that has started. Null before the season starts.
 */
export function homeGameweek(snapshot: SnapshotParts, recap: PublishedRecap | null): HomeGameweek | null {
  const summaries = buildGameweekSummaries(snapshot);
  let season: string | null = null;
  try {
    season = seasonOf(snapshot);
  } catch {
    season = null;
  }
  const current = snapshot.bootstrap.events.find((e) => e.is_current)?.id;
  const summary =
    (recap && recap.season === season ? summaries.find((s) => s.gameweek === recap.gameweek) : undefined) ??
    summaries.find((s) => s.gameweek === current) ??
    summaries[0];
  if (!summary) return null;
  return {
    gameweek: summary.gameweek,
    state: summary.state,
    stateLabel: summary.state === "settled" ? "settled" : GAMEWEEK_STATE_LABELS[summary.state].toLowerCase(),
    path: gameweekPath(summary.gameweek),
    kpis: gameweekKpis(snapshot, summary),
    chips: summary.chips,
  };
}

export function nextDeadline(events: SnapshotParts["bootstrap"]["events"]): Deadline | null {
  const next = events.find((e) => e.is_next);
  if (!next?.deadline_time) return null;
  return {
    gameweek: next.id,
    time: next.deadline_time,
    label: formatDeadline(next.deadline_time),
    short: formatShortDeadline(next.deadline_time),
  };
}

/**
 * The teams with the lowest average difficulty over the Fixtures page's
 * default range (from the next gameweek), using the same matrix and average.
 * Ties go to the team with more fixtures (a double), then by name. Teams with
 * no fixtures in the range are left out.
 */
export function easiestFixtures(
  snapshot: Pick<SnapshotParts, "bootstrap" | "fixtures">,
  limit = HOME_LIST_LENGTH,
): { range: [number, number] | null; teams: EasyRun[] } {
  const matrix = buildFixtureMatrix(snapshot.bootstrap, snapshot.fixtures);
  const [from, to] = matrix.defaultRange;
  const fullName = new Map(snapshot.bootstrap.teams.map((t) => [t.short_name, t.name]));

  const teams = matrix.rows
    .map((row) => {
      const weeks = row.weeks.slice(from - 1, to);
      return {
        team: row.team,
        name: fullName.get(row.team) ?? row.team,
        average: averageDifficulty(row, from, to),
        weeks,
        count: weeks.reduce((n, w) => n + w.length, 0),
      };
    })
    .filter((t): t is typeof t & { average: number } => t.average !== undefined)
    .sort((a, b) => a.average - b.average || b.count - a.count || a.team.localeCompare(b.team))
    .slice(0, limit)
    .map(({ team, name, average, weeks }) => ({ team, name, average, weeks }));

  return { range: teams.length ? [from, to] : null, teams };
}

const toMillions = (tenths: number) => Math.round(tenths) / 10;

/** Biggest price rises and falls since the last deadline; ties go to the more-owned player. */
export function priceMoves(
  bootstrap: SnapshotParts["bootstrap"],
  limit = HOME_LIST_LENGTH,
): { risers: PriceMove[]; fallers: PriceMove[] } {
  const ref = playerRefs(bootstrap);
  const moves = bootstrap.elements
    .filter((e) => e.cost_change_event !== 0)
    .map((e) => ({ e, ref: ref(e.id)! }))
    .map(({ e, ref }) => ({
      move: { ...ref, price: toMillions(e.now_cost), change: toMillions(e.cost_change_event) },
      owned: Number(e.selected_by_percent),
    }));
  const pick = (rising: boolean) =>
    moves
      .filter((m) => (rising ? m.move.change > 0 : m.move.change < 0))
      .sort((a, b) => (rising ? b.move.change - a.move.change : a.move.change - b.move.change) || b.owned - a.owned || a.move.id - b.move.id)
      .slice(0, limit)
      .map((m) => m.move);
  return { risers: pick(true), fallers: pick(false) };
}

/** Most transferred in since the last deadline. */
export function mostTransferredIn(
  bootstrap: SnapshotParts["bootstrap"],
  limit = HOME_LIST_LENGTH,
): TransferTarget[] {
  const ref = playerRefs(bootstrap);
  return bootstrap.elements
    .filter((e) => e.transfers_in_event > 0)
    .sort((a, b) => b.transfers_in_event - a.transfers_in_event || a.id - b.id)
    .slice(0, limit)
    .map((e) => ({ ...ref(e.id)!, transfersIn: e.transfers_in_event }));
}

export function buildThisWeek(snapshot: SnapshotParts): ThisWeek {
  const { bootstrap } = snapshot;
  const fixtures = easiestFixtures(snapshot);
  return {
    deadline: nextDeadline(bootstrap.events),
    sinceGameweek: currentGameweek(bootstrap.events),
    fixtureRange: fixtures.range,
    easiestFixtures: fixtures.teams,
    ...priceMoves(bootstrap),
    mostTransferredIn: mostTransferredIn(bootstrap),
  };
}

export function buildHomePage(snapshot: SnapshotParts, recaps: readonly PublishedRecap[]): HomePage {
  const recap = latestRecap(recaps);
  return {
    latest: recap ? { recap, seasonLabel: formatSeason(recap.season), ...recapPreview(recap) } : null,
    gameweek: homeGameweek(snapshot, recap),
    thisWeek: buildThisWeek(snapshot),
  };
}
