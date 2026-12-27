// The picture of "who to cheer for" a visitor can post in their league's chat
// from the Mini-league hub: what it says. Every figure is read from the hub's
// own lines and live table (league-live.ts) and none is worked out here, so
// the picture and the page can't disagree. cheer-card-layout.ts places it and
// the season card's painter draws it. Pure and framework-free.
//
// The picture is seen by people who aren't on the page, so it says when it
// was true, and it names rivals only by the team names FPL shows everyone in
// the league.

import { UK_TIME_ZONE } from "../fpl/schedule";
import { swingBrief, type Cheer, type CheerLine, type LiveLeague, type LiveRow } from "./league-live";
import { drawnName } from "./season-card";
import { ordinal } from "./words";

/** Everything a visitor can leave out. */
export type CheerPartId = "team" | "cheer" | "fear" | "table";

/** Where the gameweek is: nobody has kicked off, matches are left, or every match is at full time. */
export type CheerPhase = "before" | "playing" | "over";

export interface CheerCardLine {
  key: string;
  /** "Haaland goal", "ARS clean sheet". */
  title: string;
  /** Whose shirt goes beside it: a club's short name, or "" for the plain one. */
  club: string;
  /** What it does to the gaps, from the fullest wording to the shortest: the layout takes the first that fits. */
  details: string[];
  /** "+12" */
  value: string;
  tone: "up" | "down";
}

export interface CheerCardRow {
  /** "3", or "–" for a team with no place. */
  place: string;
  team: string;
  yours: boolean;
  /** This gameweek's points so far; "" before kick-off. */
  gameweek: string;
  /** The season's total; "" when it couldn't be read. */
  total: string;
}

export interface CheerCard {
  example: boolean;
  /** "Who I'm cheering for" */
  title: string;
  /** The visitor's team; null when it is left out, or has nothing in it that can be drawn. */
  team: string | null;
  /** "Gameweek 18, before kick-off" */
  counted: string;
  /** What the lists' figures are of: "gap to all 13 rivals, added up", "gap to Dave". */
  measure: string;
  cheer: CheerCardLine[];
  fear: CheerCardLine[];
  /** The table, or as much of it around the visitor as there is room for: null is where teams are left out. Empty when it is left out. */
  table: (CheerCardRow | null)[];
  /** The table's headings: what it is, the gameweek's points, then the total. Either figure's can be "". */
  columns: [string, string];
  tableTitle: string;
  note: string;
}

export interface CheerCardOption {
  id: CheerPartId;
  label: string;
  text: string;
}

export interface CheerCardInput {
  cheer: Cheer;
  league: LiveLeague;
  gameweek: number;
  phase: CheerPhase;
  /** When FPL was asked for the points (ms); null when that isn't known, as in the example. */
  at: number | null;
  /** A player's name and his club's short name. */
  name: (id: number) => string;
  club: (id: number) => string;
  example?: boolean;
  without?: ReadonlySet<CheerPartId>;
}

const number = (n: number) => n.toLocaleString("en-GB");
const signed = (n: number) => `${n > 0 ? "+" : n < 0 ? "−" : ""}${Math.abs(n)}`;
/** A name inside a line of other words, kept to itself, so one written from the right can't reorder the figures beside it. */
const alone = (name: string) => `\u2068${name}\u2069`;
/** A team's name as it can be drawn; one with nothing drawable in it gets a plain stand-in. */
const teamName = (name: string) => drawnName(name) || "A team";

/** "Sun 27 Dec, 15:42 UK time": the picture is read by people in other places, so it says whose clock. */
export function stoodAt(at: number): string {
  const parts = new Intl.DateTimeFormat("en-GB", { timeZone: UK_TIME_ZONE, weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(new Date(at));
  const of = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  return `${of("weekday")} ${of("day")} ${of("month")}, ${of("hour")}:${of("minute")} UK time`;
}

function lineOf(line: CheerLine, { name, club }: Pick<CheerCardInput, "name" | "club">): CheerCardLine {
  const short = club(line.players[0]);
  const swings = line.swings.map((s) => ({ ...s, team: alone(teamName(s.team)) }));
  const moved = line.place && line.place.from !== line.place.to ? `, ${line.place.to < line.place.from ? "up" : "down"} to ${ordinal(line.place.to)}` : "";
  const named = swingBrief(swings);
  const counted = swingBrief(swings, false);
  const mine = { none: "", yours: "", captain: " (my captain)", vice: " (my vice-captain)", triple: " (my Triple Captain)" }[line.role];
  return {
    key: line.key,
    title: line.kind === "cleanSheet" ? `${short} clean sheet` : `${name(line.players[0])} goal${mine}`,
    club: short,
    details: [...new Set([named + moved, counted + moved, named, counted])],
    value: signed(line.total),
    tone: line.total > 0 ? "up" : "down",
  };
}

const rowOf = (row: LiveRow, started: boolean): CheerCardRow => ({
  place: row.place === null ? "–" : String(row.place),
  team: teamName(row.team),
  yours: row.yours,
  gameweek: started ? String(row.points) : "",
  total: row.total === null ? "" : number(row.total),
});

const PHASE_WORDS: Record<CheerPhase, string> = { before: "before kick-off", playing: "matches still to play", over: "every match played" };

function noteOf({ phase, at, example }: Pick<CheerCardInput, "phase" | "at" | "example">, lines: boolean): string {
  return [
    example ? "Made-up points, for show." : at === null ? "" : `As it stood ${stoodAt(at)}.`,
    phase === "before" ? "Teams as locked at the deadline." : "Live points with provisional bonus.",
    lines ? "Each line is one goal or clean sheet, not a forecast." : "",
  ]
    .filter(Boolean)
    .join(" ");
}

/** The card of the hub's lines and table as they stand, without the parts left out. */
export function cheerCard(input: CheerCardInput): CheerCard {
  const { cheer, league, gameweek, phase, example = false, without = new Set() } = input;
  const started = phase !== "before";
  const mine = league.rows.find((r) => r.yours);
  const rivals = cheer.cheer[0]?.swings.length ?? cheer.fear[0]?.swings.length ?? 0;
  const lines = (list: readonly CheerLine[], id: CheerPartId) => (without.has(id) || phase === "over" ? [] : list.map((l) => lineOf(l, input)));
  const shown = { cheer: lines(cheer.cheer, "cheer"), fear: lines(cheer.fear, "fear") };
  // A table with nothing in it but names says nothing: before kick-off it needs the season's totals.
  const rows = without.has("table") || (!started && !league.totals) ? [] : league.rows.map((r) => rowOf(r, started));
  const table = tableWindow(rows, tableRoom([shown.cheer, shown.fear]));
  return {
    example,
    title: phase === "over" ? "My mini-league" : "Who I'm cheering for",
    team: without.has("team") || !mine ? null : drawnName(mine.team) || null,
    counted: `Gameweek ${gameweek}, ${PHASE_WORDS[phase]}`,
    measure: cheer.against ? `gap to ${alone(teamName(cheer.against.team))}` : rivals === 1 ? "gap to my rival" : `gap to all ${rivals} rivals, added up`,
    ...shown,
    table,
    columns: [started ? "GW" : "", league.totals ? "Total" : ""],
    tableTitle: !started ? "The table before kick-off" : phase === "over" ? "The table" : "The live table",
    note: noteOf(input, shown.cheer.length + shown.fear.length > 0),
  };
}

/** Everything this card has, as the list the visitor unticks. Pass the card with nothing left out. */
export function cheerCardOptions(card: CheerCard): CheerCardOption[] {
  const titles = (lines: readonly CheerCardLine[]) => lines.map((l) => l.title.replace(/ \(my .*\)$/, "")).join(", ");
  const mine = card.table.find((r) => r?.yours);
  const teams = card.table.filter((r) => r !== null).length;
  return [
    ...(card.team === null ? [] : [{ id: "team" as const, label: "My team's name", text: card.team }]),
    ...(card.cheer.length ? [{ id: "cheer" as const, label: "Cheering for", text: titles(card.cheer) }] : []),
    ...(card.fear.length ? [{ id: "fear" as const, label: "Hoping against", text: titles(card.fear) }] : []),
    ...(teams ? [{ id: "table" as const, label: card.table.includes(null) ? "The table around me" : "The table", text: mine && mine.place !== "–" ? `I am ${ordinal(Number(mine.place))}` : `${teams} teams` }] : []),
  ];
}

/** Whether there is anything on the card but a name. */
export const cheerCardHasFigures = (card: CheerCard) => card.cheer.length + card.fear.length + card.table.length > 0;

/** The heights the layout gives each part (cheer-card-layout.ts), here because how much of the table fits depends on them. */
// `body` is what is left of the picture under the tallest band (a name on two lines) and over the tallest foot (a note on three).
export const CHEER_SIZES = { line: 74, listHead: 48, row: 44, tableHead: 30, tablePad: 28, gap: 16, body: 872 } as const;

/** How many rows of the table there is room for under these lists. */
export function tableRoom(lists: readonly (readonly unknown[])[]): number {
  const S = CHEER_SIZES;
  const used = lists.filter((l) => l.length > 0).reduce((sum, l) => sum + S.listHead + l.length * S.line + S.gap, 0);
  return Math.max(0, Math.floor((S.body - used - S.gap - S.tablePad - S.tableHead) / S.row));
}

/**
 * The rows of a table that fit in `room` rows: all of it, or its top, or the
 * leader and those around the visitor. Null, which takes a row too, marks
 * where teams are left out.
 */
export function tableWindow<T extends { yours: boolean }>(rows: readonly T[], room: number): (T | null)[] {
  if (rows.length <= room) return [...rows];
  if (room < 3) return rows.filter((r) => r.yours).slice(0, room);
  const at = Math.max(0, rows.findIndex((r) => r.yours));
  if (at <= room - 2) return [...rows.slice(0, room - 1), null];
  // The leader, a gap, then the visitor in the middle of the rest; down to the foot of the table when that is near.
  const around = room - 3;
  const from = at - Math.floor(Math.max(0, around - 1) / 2);
  if (around < 1 || from + around >= rows.length) return [rows[0], null, ...rows.slice(rows.length - (room - 2))];
  return [rows[0], null, ...rows.slice(from, from + around), null];
}

/** The picture in words. */
export function cheerCardAlt(card: CheerCard): string {
  const plain = (text: string) => text.replace(/[\u2068\u2069]/g, "");
  const list = (title: string, lines: readonly CheerCardLine[]) => (lines.length ? `${title} (${plain(card.measure)}): ${lines.map((l) => `${l.title}, ${l.value} (${plain(l.details[0])})`).join("; ")}.` : "");
  return [
    card.example ? "An example with a made-up league." : "",
    `${card.title}${card.team ? `, ${card.team}` : ""}: ${card.counted}.`,
    list("Cheering for", card.cheer),
    list("Hoping against", card.fear),
    card.table.length
      ? `The table${card.table.includes(null) ? ", in part" : ""}: ${card.table
          .flatMap((r) => (r === null ? [] : [`${r.place === "–" ? "no place" : ordinal(Number(r.place))} ${r.team}${r.yours ? " (me)" : ""}${r.total ? `, ${r.total}` : r.gameweek ? `, ${r.gameweek}` : ""}`]))
          .join("; ")}.`
      : "",
    card.note,
    "fantasyplstats.com",
  ]
    .filter(Boolean)
    .join(" ");
}
