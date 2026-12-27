// View model for the home page: the gameweek it is about (its state and key
// numbers, as KPI tiles, and its chips), the latest recap as a headline and a
// few short lines, then "this week" (next deadline, easiest upcoming fixtures,
// price changes, most transferred in). Pure functions of the snapshot and the
// published recaps; relative imports, not `@/`, so the Vitest tests can import
// this file.

import {
  rankRuns,
  buildFixtureMatrix,
  currentGameweek,
  type MatrixFixture,
  type Snapshot,
} from "./fpl";
import { formatDeadline, formatShortDeadline } from "./deadline";
import { cardTitle, formatNumbersInText } from "./recap/cards";
import { cardToText } from "./recap/text";
import { buildRecapEntities, playerRefs, type PlayerRef, type RecapEntities } from "./recap-pages";
import { seasonOf } from "./recap/context";
import { formatSeason, latestRecap, type PublishedCard, type PublishedRecap } from "./recaps";
import { buildGameweekSummaries, GAMEWEEK_STATE_LABELS, type GameweekState, type GameweekSummary } from "./stats/matches";
import { gameweekPath, playerPath } from "./site";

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

/** FPL's four positions, as the `pos-*` classes and position chips name them. */
export type PositionCode = "GKP" | "DEF" | "MID" | "FWD";

const POSITION_CODES: Record<number, PositionCode> = { 1: "GKP", 2: "DEF", 3: "MID", 4: "FWD" };

/** What it takes to draw a player as a shirt: their club and position. */
export interface PlayerKit {
  /** The club's short name ("MCI"), which names its shirt. */
  club: string;
  /** "Man City" */
  clubName: string;
  /** Null for a position FPL adds later. */
  position: PositionCode | null;
}

/** A player's kit by the path of their page; null for a player the snapshot doesn't list. */
export type KitLookup = (path: string | null | undefined) => PlayerKit | null;

/**
 * Looks up every player's club and position by their page's path, for the
 * lists that only carry a name and a link (the elite managers' moves, the
 * creators' calls).
 */
export function playerKits(bootstrap: Pick<SnapshotParts["bootstrap"], "elements" | "teams">): KitLookup {
  const teams = new Map(bootstrap.teams.map((t) => [t.id, t]));
  const kits = new Map<string, PlayerKit>();
  for (const e of bootstrap.elements) {
    const team = teams.get(e.team);
    if (team) kits.set(playerPath(e), { club: team.short_name, clubName: team.name, position: POSITION_CODES[e.element_type] ?? null });
  }
  return (path) => (path ? (kits.get(path) ?? null) : null);
}

export interface PriceMove extends PlayerRef {
  /** Price now, in £m. */
  price: number;
  /** Change since the last deadline, in £m. */
  change: number;
  position: PositionCode | null;
  /** "Man City" */
  clubName: string;
  /** Share of managers who own the player, 0 to 100. */
  ownership: number;
}

export interface TransferTarget extends PlayerRef {
  transfersIn: number;
  position: PositionCode | null;
  /** Price now, in £m. */
  price: number;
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

/** One of the gameweek's top scorers, as a shirt card in the band. */
export interface HomeScorer extends PlayerRef {
  points: number;
  position: PositionCode | null;
  /** "Newcastle" */
  clubName: string;
  /** "2 goals, 1 assist": what the points came from; "" without the player's history or anything to name. */
  detail: string;
}

/** How many top scorers the band shows. */
export const HOME_TOP_SCORERS = 3;

/** The gameweek the page is about: the current one once it is settled, else the latest recap's, else the latest that has started. */
export interface HomeGameweek {
  gameweek: number;
  /** Settled, or recapped: nothing in it can change. */
  over: boolean;
  state: GameweekState;
  /** "settled", "in progress" ... */
  stateLabel: string;
  /** The band's title: "Gameweek 16 is settled". */
  title: string;
  /** The band's one line: the top scorer and the most-captained player's score, from FPL's figures; "" with neither. */
  lead: string;
  path: string;
  kpis: HomeKpi[];
  /** The best scores of the gameweek, highest first; empty until any points are in. */
  topScorers: HomeScorer[];
  /** Most played first; empty when none were played. */
  chips: GameweekSummary["chips"];
  /** Managers ranked in the gameweek, the base of each chip's share; null until FPL counts them. */
  managers: number | null;
}

/** A short line of the recap: what it is about, and the line. */
export interface HomeRecapLine {
  label: string;
  text: string;
}

/** A player on one of the home page's story cards. Without a path the snapshot doesn't know them: a name only. */
export interface StoryPlayer {
  name: string;
  path: string | null;
  kit: PlayerKit | null;
}

/** The recap's captaincy card, which leads "The story of the week". */
export interface HomeCaptain extends StoryPlayer {
  points: number;
  /** Share of managers who own the player, 0 to 100; null when the card doesn't give it. */
  ownership: number | null;
  /** The card's figures ("26" "as captain"); `player` when the figure is another player's. */
  tiles: { value: string; label: string; player: string | null }[];
  /** A run or record in a few words; null without one. */
  badge: string | null;
  /** The card's own sentence; null without one. */
  text: string | null;
}

interface StoryBase {
  title: string;
  /** The card's own sentence or two; null without one. */
  text: string | null;
}

/** A story card beside the lead: results, transfers, players or notes, each with the card's own figures. */
export type HomeStory = StoryBase &
  (
    | { kind: "matches"; matches: { home: { name: string; short: string | null }; away: { name: string; short: string | null }; score: string }[] }
    | { kind: "transfers"; moves: (StoryPlayer & { direction: "in" | "out"; netTransfers: number; points: number | null })[] }
    | { kind: "players"; players: (StoryPlayer & { points: number; detail: string | null })[] }
    | { kind: "notes"; items: { player: StoryPlayer | null; text: string; points: number | null }[] }
  );

export interface HomeRecap {
  recap: PublishedRecap;
  seasonLabel: string;
  /** From the season before the snapshot's: until the new one has a recap of its own. */
  lastSeason: boolean;
  /** The recap's own key figures (its numbers card), as "48 average score". */
  figures: string[];
  /** One line per story card, in the recap's order; a version 1 recap gives its first paragraph, unlabelled. */
  lines: HomeRecapLine[];
  /** The captaincy card, drawn in the lead card; null when the recap has none (or is paragraphs). */
  captain: HomeCaptain | null;
  /** The first few other story cards, in the recap's order; empty for a version 1 recap. */
  stories: HomeStory[];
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

/**
 * The recap's cards as the home page draws them: the captaincy for the lead
 * card and the next few story cards beside it, with a shirt for every player
 * and club the snapshot knows. Only what the cards say: nothing is added.
 */
export function recapStories(recap: PublishedRecap, entities: RecapEntities, kits: KitLookup): Pick<HomeRecap, "captain" | "stories"> {
  if (recap.body.kind !== "cards") return { captain: null, stories: [] };
  const player = (name: string, ref?: string): StoryPlayer => {
    const path = (ref && entities.players[ref]?.path) || null;
    return { name, path, kit: kits(path) };
  };
  const club = (name: string) => ({ name, short: entities.clubs[name]?.short ?? null });
  const own = (text?: string) => (text?.trim() ? formatNumbersInText(text.trim()) : null);

  const card = recap.body.cards.find((c) => c.type === "captaincy");
  const captain: HomeCaptain | null = card
    ? {
        ...player(card.player, card.ref),
        points: card.points,
        ownership: card.ownership ?? null,
        tiles: (card.tiles ?? []).map((t) => ({ value: formatNumbersInText(t.value), label: t.label.trim(), player: t.player ?? null })),
        badge: own(card.badge),
        text: own(card.text),
      }
    : null;

  const stories = recap.body.cards.flatMap((c): HomeStory[] => {
    const base = { title: cardTitle(c), text: "text" in c ? own(c.text) : null };
    switch (c.type) {
      case "matches":
        return [{ ...base, kind: "matches", matches: c.matches.map((m) => ({ home: club(m.home), away: club(m.away), score: m.score.replace("-", "–") })) }];
      case "transfers":
        return [
          {
            ...base,
            kind: "transfers",
            moves: c.moves.map((m) => ({ ...player(m.player, m.ref), direction: m.direction, netTransfers: m.netTransfers, points: m.points ?? null })),
          },
        ];
      case "players":
        return [{ ...base, kind: "players", players: c.players.map((p) => ({ ...player(p.player, p.ref), points: p.points, detail: p.detail?.trim() || null })) }];
      case "notes":
        return [
          {
            ...base,
            kind: "notes",
            items: c.items.map((n) => ({ player: n.player ? player(n.player, n.ref) : null, text: formatNumbersInText(n.text.trim()), points: n.points ?? null })),
          },
        ];
      default:
        return [];
    }
  });
  return { captain, stories: stories.slice(0, HOME_RECAP_LINES) };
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

/** How many managers FPL ranked in the gameweek; null until it has counted them. */
function rankedManagers(snapshot: SnapshotParts, gameweek: number): number | null {
  const ranked = snapshot.bootstrap.events.find((e) => e.id === gameweek)?.ranked_count ?? 0;
  return ranked > 0 ? ranked : null;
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

const plural = (n: number, one: string) => `${COUNT.format(n)} ${one}${n === 1 ? "" : "s"}`;

/**
 * The gameweek's best scores, highest first: from FPL's team of the week once
 * the gameweek is settled, from every player's history before that. Each comes with
 * what the points were made of (goals, assists, a clean sheet, bonus), from
 * the player's matches. Empty without either source.
 */
export function topScorers(
  snapshot: SnapshotParts & Partial<Pick<Snapshot, "dreamTeams">>,
  gameweek: number,
  limit = HOME_TOP_SCORERS,
): HomeScorer[] {
  const { bootstrap, summaries = {} } = snapshot;
  const elements = new Map(bootstrap.elements.map((e) => [e.id, e]));
  const teams = new Map(bootstrap.teams.map((t) => [t.id, t]));
  const fixtures = new Map(snapshot.fixtures.map((f) => [f.id, f]));
  const matches = (id: number) => summaries[id]?.history.filter((h) => h.round === gameweek) ?? [];

  const dream = snapshot.dreamTeams?.[gameweek];
  const scores: { id: number; points: number }[] = dream?.team.length
    ? dream.team.map((p) => ({ id: p.element, points: p.points }))
    : // Before FPL names its team, the histories say who scored most, but only when every player's is there.
      bootstrap.elements.every((e) => summaries[e.id])
      ? bootstrap.elements.flatMap((e) => {
          const rows = matches(e.id);
          return rows.length ? [{ id: e.id, points: rows.reduce((n, h) => n + h.total_points, 0) }] : [];
        })
      : [];
  const top = dream?.top_player?.id;

  return scores
    .filter((s) => s.points > 0 && elements.has(s.id))
    .sort((a, b) => b.points - a.points || Number(b.id === top) - Number(a.id === top) || a.id - b.id)
    .slice(0, limit)
    .map(({ id, points }) => {
      const element = elements.get(id)!;
      const team = teams.get(element.team);
      const position = POSITION_CODES[element.element_type] ?? null;
      const rows = matches(id);
      const sum = (pick: (h: (typeof rows)[number]) => number) => rows.reduce((n, h) => n + pick(h), 0);
      const goals = sum((h) => h.goals_scored);
      const assists = sum((h) => h.assists);
      const bonus = sum((h) => h.bonus);
      // FPL's rule: 60 minutes on the pitch and nothing conceded; forwards get no points for it.
      const cleanSheets =
        position === "FWD"
          ? 0
          : rows.filter((h) => {
              const f = fixtures.get(h.fixture);
              const conceded = f && (h.was_home ? f.team_a_score : f.team_h_score);
              return h.minutes >= 60 && conceded === 0;
            }).length;
      const detail = [
        goals > 0 && plural(goals, "goal"),
        assists > 0 && plural(assists, "assist"),
        cleanSheets > 0 && (cleanSheets === 1 ? "clean sheet" : `${cleanSheets} clean sheets`),
        bonus > 0 && `${bonus} bonus`,
      ].filter((part): part is string => Boolean(part));
      return {
        id,
        name: element.web_name.trim() || `${element.first_name} ${element.second_name}`.trim(),
        team: team?.short_name ?? "—",
        clubName: team?.name ?? "",
        path: playerPath(element),
        points,
        position,
        // Two at most, so the line fits a card a third of a phone wide.
        detail: detail.slice(0, 2).join(", "),
      };
    });
}

/** "Gameweek 16 is settled": the band's title. */
export function gameweekTitle(gameweek: number, state: GameweekState): string {
  const verb = state === "settled" ? "is settled" : state === "finished" ? "has finished" : state === "in-progress" ? "is in progress" : "is next";
  return `Gameweek ${gameweek} ${verb}`;
}

/**
 * The band's line under the title, from FPL's own figures: who top scored,
 * what the most-captained player scored, and the gameweek that is next.
 */
export function gameweekLead(snapshot: SnapshotParts, summary: GameweekSummary): string {
  const over = summary.state === "settled" || summary.state === "finished";
  const { topScorer: top, mostCaptained: captain } = summary;
  const captainPoints = captain ? gameweekPoints(snapshot, captain.id, summary.gameweek) : null;
  const parts: string[] = [];
  if (top) parts.push(over ? `${top.name} top scored with ${COUNT.format(top.points)}` : `${top.name} leads with ${COUNT.format(top.points)} so far`);
  if (captain && top?.id === captain.id) parts.push("was the most-captained player");
  else if (captain && captainPoints != null) {
    parts.push(`${captain.name}, the most-captained player, ${over ? "scored" : "has"} ${COUNT.format(captainPoints)}`);
  }
  const next = snapshot.bootstrap.events.find((e) => e.is_next)?.id;
  return [parts.length ? `${parts.join(" and ")}.` : "", next && next > summary.gameweek ? `Next up, Gameweek ${next}.` : ""].filter(Boolean).join(" ");
}

/**
 * The gameweek the page is about when none is being played (home-live.ts has
 * the top of the page for one that is): FPL's current gameweek once it is
 * settled, with or without its recap; until then the latest recap's, when it
 * is from this snapshot's season and has been played; otherwise the current
 * one, or the latest that has started. Null before the season starts.
 */
export function homeGameweek(
  snapshot: SnapshotParts & Partial<Pick<Snapshot, "dreamTeams">>,
  recap: PublishedRecap | null,
): HomeGameweek | null {
  const summaries = buildGameweekSummaries(snapshot);
  const season = seasonOf(snapshot);
  const current = snapshot.bootstrap.events.find((e) => e.is_current)?.id;
  const now = summaries.find((s) => s.gameweek === current);
  const recapped = recap?.season === season ? summaries.find((s) => s.gameweek === recap.gameweek && s.matches.total > 0 && s.matches.played === s.matches.total) : undefined;
  const done = [now?.state === "settled" ? now : undefined, recapped].filter((s) => s !== undefined).sort((a, b) => b.gameweek - a.gameweek)[0];
  const summary = done ?? now ?? summaries[0];
  if (!summary) return null;
  const waiting = summary.state === "settled" && recap?.season === season && recap.gameweek < summary.gameweek;
  return {
    gameweek: summary.gameweek,
    over: done !== undefined || summary.state === "settled",
    state: summary.state,
    stateLabel: summary.state === "settled" ? "settled" : GAMEWEEK_STATE_LABELS[summary.state].toLowerCase(),
    title: gameweekTitle(summary.gameweek, summary.state),
    lead: [gameweekLead(snapshot, summary), waiting && "Its recap isn't out yet."].filter(Boolean).join(" "),
    path: gameweekPath(season, summary.gameweek),
    kpis: gameweekKpis(snapshot, summary),
    topScorers: topScorers(snapshot, summary.gameweek),
    chips: summary.chips,
    managers: rankedManagers(snapshot, summary.gameweek),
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
 * A blank counts as the hardest rating, so it never makes a run easy; ties go
 * to the team with more fixtures (a double), then by name (rankRuns). Teams
 * with no fixtures in the range are left out. Empty once the season's last deadline
 * has passed: the matrix then shows the last gameweek, which isn't a run to plan for.
 */
export function easiestFixtures(
  snapshot: Pick<SnapshotParts, "bootstrap" | "fixtures">,
  limit = HOME_LIST_LENGTH,
): { range: [number, number] | null; teams: EasyRun[] } {
  if (!snapshot.bootstrap.events.some((e) => e.is_next)) return { range: null, teams: [] };
  const matrix = buildFixtureMatrix(snapshot.bootstrap, snapshot.fixtures);
  const [from, to] = matrix.defaultRange;
  const fullName = new Map(snapshot.bootstrap.teams.map((t) => [t.short_name, t.name]));

  const teams = rankRuns(matrix.rows, from, to)
    .slice(0, limit)
    .map(({ team, average, weeks }) => ({ team, name: fullName.get(team) ?? team, average, weeks }));

  return { range: teams.length ? [from, to] : null, teams };
}

const toMillions = (tenths: number) => Math.round(tenths) / 10;

/** Biggest price rises and falls since the last deadline; ties go to the more-owned player. */
export function priceMoves(
  bootstrap: SnapshotParts["bootstrap"],
  limit = HOME_LIST_LENGTH,
): { risers: PriceMove[]; fallers: PriceMove[] } {
  const ref = playerRefs(bootstrap);
  const clubName = new Map(bootstrap.teams.map((t) => [t.id, t.name]));
  const moves = bootstrap.elements
    .filter((e) => e.cost_change_event !== 0)
    .map((e) => ({ e, ref: ref(e.id)! }))
    .map(({ e, ref }) => ({
      move: {
        ...ref,
        price: toMillions(e.now_cost),
        change: toMillions(e.cost_change_event),
        position: POSITION_CODES[e.element_type] ?? null,
        clubName: clubName.get(e.team) ?? ref.team,
        ownership: Number(e.selected_by_percent) || 0,
      },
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
    .map((e) => ({
      ...ref(e.id)!,
      transfersIn: e.transfers_in_event,
      position: POSITION_CODES[e.element_type] ?? null,
      price: toMillions(e.now_cost),
    }));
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

export function buildHomePage(
  snapshot: SnapshotParts & Partial<Pick<Snapshot, "dreamTeams">>,
  recaps: readonly PublishedRecap[],
): HomePage {
  const recap = latestRecap(recaps);
  return {
    latest: recap
      ? {
          recap,
          seasonLabel: formatSeason(recap.season),
          lastSeason: recap.season !== seasonOf(snapshot),
          ...recapPreview(recap),
          ...recapStories(recap, buildRecapEntities(snapshot, recap), playerKits(snapshot.bootstrap)),
        }
      : null,
    gameweek: homeGameweek(snapshot, recap),
    thisWeek: buildThisWeek(snapshot),
  };
}
