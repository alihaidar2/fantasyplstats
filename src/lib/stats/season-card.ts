// The picture of a season a visitor can share from "Your season"
// (/tools/season/): what it says. Every figure is read from the page's own
// review (season-review.ts) and none is worked out here, so the picture and
// the page can't disagree. season-card-layout.ts places it, and
// components/features/tools/season-card-draw.ts draws it. Pure and
// framework-free.

import { headlineTone, signed, type CaptainRow, type HeadlineKey, type SeasonReview, type TransferRow } from "./season-review";

export type CardStatId = "total" | "rank" | "over";
export type CardBestId = "bestCaptain" | "bestTransfer";
/** Everything a visitor can leave out. */
export type CardPartId = "team" | CardStatId | HeadlineKey | CardBestId | "chart";

/** A figure in the green band. */
export interface CardStat {
  id: CardStatId;
  value: string;
  label: string;
}

/** One of the page's four headline figures, in words that need no page beside them. */
export interface CardFigure {
  id: HeadlineKey;
  label: string;
  /** Signed, in points, as on the page. */
  value: string;
  tone: "up" | "down" | "flat";
  text: string;
}

export interface CardBest {
  id: CardBestId;
  label: string;
  /** The player, or who came in for whom. */
  name: string;
  detail: string;
  value: string;
  /** Whose shirt goes beside it: a club's short name, or "" for the plain one. */
  club: string;
}

export interface CardWeek {
  gameweek: number;
  /** Points over the game's average; null when FPL's figures for the week are missing. */
  over: number | null;
}

export interface SeasonCard {
  example: boolean;
  /** "My FPL season 2026/27" */
  title: string;
  /** Null when it is left out, or has nothing in it that can be drawn. */
  team: string | null;
  counted: string;
  stats: CardStat[];
  figures: CardFigure[];
  bests: CardBest[];
  /** One entry for every gameweek from the first counted to the last, so a missing one leaves a gap. Empty when there is nothing to draw. */
  chart: CardWeek[];
  /** The page's caution, kept short. */
  note: string;
}

/** What the picture shows of one part, for the list the visitor unticks. */
export interface CardOption {
  id: CardPartId;
  label: string;
  text: string;
}

const count = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;
const number = (n: number) => n.toLocaleString("en-GB");

/**
 * A team name as it can be drawn: on one line, and without the invisible
 * characters that turn the direction of the text around them (a name is drawn
 * alone, in its own direction).
 */
export const drawnName = (name: string) =>
  name
    .replace(/[\u202a-\u202e\u2066-\u2069\u200e\u200f\u061c\ufeff]/g, "")
    .replace(/[\p{Cc}\s]+/gu, " ")
    .trim();

const LABELS: Record<HeadlineKey, string> = { captaincy: "Captaincy", transfers: "Transfers", bench: "Bench", hits: "Hits" };

function figureText(key: HeadlineKey, review: SeasonReview): string {
  switch (key) {
    case "captaincy":
      return "against picking the most popular captain every week";
    case "transfers":
      return `players I bought against those I sold, over ${review.transfers?.shown === 3 ? "3 gameweeks" : "1 gameweek"}`;
    case "bench":
      return "scored by players I left on the bench";
    case "hits":
      return review.hits.total === 0 ? "no points spent on extra transfers" : "spent on extra transfers";
  }
}

/** The captain the armband added most on; the earlier of two that match. */
const bestCaptain = (rows: readonly CaptainRow[]) => rows.reduce<CaptainRow | null>((best, row) => (row.extra > (best?.extra ?? 0) ? row : best), null);

function bestTransfer({ rows, shown }: NonNullable<SeasonReview["transfers"]>) {
  return rows.reduce<{ row: TransferRow; gain: number } | null>((best, row) => {
    const gain = row.gains?.[shown] ?? 0;
    return gain > (best?.gain ?? 0) ? { row, gain } : best;
  }, null);
}

function bestsOf(review: SeasonReview): CardBest[] {
  const bests: CardBest[] = [];
  const captain = review.captains && bestCaptain(review.captains.rows);
  if (captain) {
    bests.push({
      id: "bestCaptain",
      label: "Best captain",
      name: captain.captain.name,
      detail: `GW${captain.gameweek}, counted ${captain.triple ? "three times" : "twice"}`,
      value: count(captain.points, "pt"),
      club: captain.captain.club,
    });
  }
  const transfer = review.transfers && bestTransfer(review.transfers);
  if (transfer) {
    const { row, gain } = transfer;
    const names = (players: TransferRow["in"]) => players.map((p) => p.name).join(", ");
    bests.push({
      id: "bestTransfer",
      label: row.in.length > 1 ? "Best transfers" : "Best transfer",
      name: `${names(row.in)} for ${names(row.out)}`,
      detail: `GW${row.gameweek}, over ${review.transfers!.shown === 3 ? "3 GWs" : "1 GW"}${row.cost ? `, before a −${row.cost} hit` : ""}`,
      value: `${signed(gain)} ${Math.abs(gain) === 1 ? "pt" : "pts"}`,
      club: row.in[0]?.club ?? "",
    });
  }
  return bests;
}

function chartOf(weeks: SeasonReview["weeks"]): CardWeek[] {
  // One bar is no chart: the page draws none either.
  if (!weeks || weeks.compared < 2) return [];
  const over = new Map(weeks.rows.map((w) => [w.gameweek, w.over]));
  const first = weeks.rows[0].gameweek;
  const last = weeks.rows[weeks.rows.length - 1].gameweek;
  return Array.from({ length: last - first + 1 }, (_, i) => ({ gameweek: first + i, over: over.get(first + i) ?? null }));
}

function noteOf(review: SeasonReview): string {
  return [
    review.small
      ? `Worked out with hindsight, from only ${count(review.counted, "gameweek")}: too few to call any of it a habit.`
      : "Worked out with hindsight, and a few points either way is mostly chance.",
    review.missing > 0 && (review.captains || review.transfers) ? `Captains and transfers leave out ${count(review.missing, "gameweek")} FPL didn't give.` : "",
  ]
    .filter(Boolean)
    .join(" ");
}

/** The card of a review, without the parts left out. */
export function seasonCard(review: SeasonReview, { season, example = false, without = new Set() }: { season: string; example?: boolean; without?: ReadonlySet<CardPartId> }): SeasonCard {
  const { weeks } = review;
  const stats: CardStat[] = [];
  if (review.total !== null) stats.push({ id: "total", value: number(review.total), label: "points" });
  if (review.rank !== null) stats.push({ id: "rank", value: number(review.rank), label: "overall rank" });
  if (weeks && weeks.over !== null) stats.push({ id: "over", value: signed(weeks.over), label: "against the average" });
  const shown = <T extends { id: CardPartId }>(parts: T[]) => parts.filter((p) => !without.has(p.id));
  return {
    example,
    title: `My FPL season ${season.replace("-", "/")}`,
    team: without.has("team") ? null : drawnName(review.team) || null,
    counted: review.counted === 1 ? `Gameweek ${review.through}` : `${review.counted} gameweeks, up to Gameweek ${review.through}`,
    stats: shown(stats),
    figures: shown(
      review.headline.flatMap((h): CardFigure[] =>
        h.value === null ? [] : [{ id: h.key, label: LABELS[h.key], value: signed(h.value), tone: headlineTone(h), text: figureText(h.key, review) }],
      ),
    ),
    bests: shown(bestsOf(review)),
    chart: without.has("chart") ? [] : chartOf(weeks),
    note: noteOf(review),
  };
}

/** Everything this season's card has, as the list the visitor unticks. Pass the card with nothing left out. */
export function cardOptions(card: SeasonCard): CardOption[] {
  return [
    ...(card.team === null ? [] : [{ id: "team" as const, label: "Team name", text: card.team }]),
    ...card.stats.map((s) => ({ id: s.id, label: { total: "Points", rank: "Overall rank", over: "Against the average" }[s.id], text: s.value })),
    ...card.figures.map((f) => ({ id: f.id, label: f.label, text: f.value })),
    ...card.bests.map((b) => ({ id: b.id, label: b.label, text: `${b.name}, ${b.value}` })),
    ...(card.chart.length ? [{ id: "chart" as const, label: "Chart", text: "each gameweek against the average" }] : []),
  ];
}

/** Whether there is anything on the card but a name. */
export const hasFigures = (card: SeasonCard) => card.stats.length + card.figures.length + card.bests.length + card.chart.length > 0;

/** The picture in words. */
export function cardAlt(card: SeasonCard): string {
  const played = card.chart.filter((w) => w.over !== null);
  return [
    card.example ? "An example with a made-up team." : "",
    `${card.title}${card.team ? `, ${card.team}` : ""}: ${card.counted}.`,
    ...card.stats.map((s) => (s.id === "rank" ? `Overall rank ${s.value}.` : `${s.value} ${s.id === "total" ? "points" : "points against the game's average"}.`)),
    ...card.figures.map((f) => `${f.label} ${f.value}: ${f.text}.`),
    ...card.bests.map((b) => `${b.label}: ${b.name}, ${b.value}. ${b.detail}.`),
    played.length ? `A chart of each gameweek against the game's average: ${played.map((w) => `Gameweek ${w.gameweek} ${signed(w.over!)}`).join(", ")}.` : "",
    card.note,
    "fantasyplstats.com",
  ]
    .filter(Boolean)
    .join(" ");
}
