// Where everything on the season card goes: a list of boxes and lines of text
// for a canvas 1080 x 1350, worked out with a function that measures text.
// The browser passes the canvas's own (season-card-draw.ts) and the tests a
// stand-in, so what fits is checked without drawing. Pure and framework-free.
//
// One shape only. 4:5 is shown whole in a chat and in a feed, and a square
// would need smaller words for the same lines: they are read on a phone.

import type { CardBest, CardFigure, CardWeek, SeasonCard } from "./season-card";
import { signed } from "./season-review";

export const CARD_WIDTH = 1080;
export const CARD_HEIGHT = 1350;

/** The light theme's tokens (globals.css), whatever the visitor's theme: the picture goes to other people. A test keeps them equal. */
export const CARD_COLOURS = {
  bg: "#eef4ef",
  panel: "#ffffff",
  line: "#cbd9cf",
  fg: "#12261b",
  fg2: "#3a4f44",
  subtle: "#56685e",
  grass: "#116b3d",
  brand: "#0d6b3c",
  danger: "#b92c22",
} as const;
const WHITE = "#ffffff";
const ON_GRASS = "rgb(255 255 255 / 0.9)";
/** The example's label, on the grass: the dark theme's gold. */
export const EXAMPLE_FILL = "#e9b23a";

export interface Font {
  size: number;
  weight: number;
  /** Letter spacing in ems. */
  track?: number;
}
export type Measure = (text: string, font: Font) => number;

export type Op =
  | { kind: "rect"; x: number; y: number; w: number; h: number; r?: number; fill: string }
  /** The band's mown grass. */
  | { kind: "grass"; x: number; y: number; w: number; h: number }
  /** The site's mark: three bars on a rounded square. */
  | { kind: "mark"; x: number; y: number; size: number; fill: string; bars: string }
  | { kind: "shirt"; x: number; y: number; w: number; club: string }
  /** One line of text. `y` is its baseline and `x` its left, middle or right. */
  | { kind: "text"; text: string; x: number; y: number; font: Font; fill: string; align: "left" | "center" | "right"; rtl: boolean; width: number };

// ─── Text ───────────────────────────────────────────────────────────────────

const RTL = /[\p{Script=Arabic}\p{Script=Hebrew}\p{Script=Syriac}\p{Script=Thaana}\p{Script=Nko}]/u;
/** Whether a text reads from the right: its first letter decides, as in HTML's dir="auto". */
export const readsRight = (text: string) => RTL.test(/\p{L}/u.exec(text)?.[0] ?? "");

/** What a reader sees as single characters: an emoji of several code points is one. */
export function characters(text: string): string[] {
  if (typeof Intl !== "undefined" && "Segmenter" in Intl) return Array.from(new Intl.Segmenter("en", { granularity: "grapheme" }).segment(text), (s) => s.segment);
  return Array.from(text);
}

/** The text, or as much of its start as fits before an ellipsis. */
export function shorten(text: string, font: Font, width: number, measure: Measure): string {
  if (measure(text, font) <= width) return text;
  const all = characters(text);
  while (all.length > 1) {
    all.pop();
    const cut = `${all.join("").trimEnd()}…`;
    if (measure(cut, font) <= width) return cut;
  }
  return "…";
}

/** Lines broken at spaces, or null when a word is too wide for one. */
function wrapWords(text: string, font: Font, width: number, measure: Measure): string[] | null {
  const lines: string[] = [];
  for (const word of text.split(" ")) {
    const last = lines[lines.length - 1];
    if (last !== undefined && measure(`${last} ${word}`, font) <= width) lines[lines.length - 1] = `${last} ${word}`;
    else if (measure(word, font) <= width) lines.push(word);
    else return null;
  }
  return lines;
}

/** Lines broken between any two characters. */
function wrapAnywhere(text: string, font: Font, width: number, measure: Measure): string[] {
  const lines = [""];
  for (const c of characters(text)) {
    const last = lines[lines.length - 1];
    if (last === "" || measure(last + c, font) <= width) lines[lines.length - 1] += c;
    else lines.push(c.trimStart());
  }
  return lines.map((l) => l.trimEnd());
}

/** The largest of the sizes at which a text fits: on one line, then broken at its spaces, then anywhere, and cut short if nothing else does. */
export function fit(text: string, sizes: readonly number[], font: Omit<Font, "size">, width: number, maxLines: number, measure: Measure): { font: Font; lines: string[] } {
  const fonts = sizes.map((size) => ({ ...font, size }));
  const whole = fonts.find((f) => measure(text, f) <= width);
  if (whole) return { font: whole, lines: [text] };
  if (maxLines > 1) {
    for (const wrap of [wrapWords, wrapAnywhere]) {
      for (const f of fonts) {
        const lines = wrap(text, f, width, measure);
        if (lines && lines.length <= maxLines) return { font: f, lines };
      }
    }
  }
  const smallest = fonts[fonts.length - 1];
  if (maxLines === 1) return { font: smallest, lines: [shorten(text, smallest, width, measure)] };
  const lines = wrapAnywhere(text, smallest, width, measure);
  return { font: smallest, lines: [...lines.slice(0, maxLines - 1), shorten(lines.slice(maxLines - 1).join(""), smallest, width, measure)] };
}

// ─── The card ───────────────────────────────────────────────────────────────

export const PAD = 60;
export const INNER = CARD_WIDTH - 2 * PAD;
export const GAP = 16;
export const TILE_PAD = 28;
/** Geist's capitals and figures are about this share of the size. */
export const CAP = 0.71;

const TILE_HEIGHT = 164;
const BEST_HEIGHT = 86;
const CHART_HEIGHT = 178;
const NOTE_LINE = 30;
/** How much taller each part gets when others are left out. */
const TILE_ROOM = 60;
const BEST_ROOM = 24;
const CHART_ROOM = 190;

/** What the green band at the top of a picture says. */
export interface CardBand {
  example: boolean;
  /** The small line beside the site's mark; the big line when there is no team. */
  title: string;
  /** The big line: a team's name, or null to put the title there. */
  team: string | null;
  /** The line under it. */
  counted: string;
  /** Figures across the band's foot. */
  stats: readonly { value: string; label: string }[];
}

const textOp = (measure: Measure, ops: Op[]) => (value: string, x: number, y: number, font: Font, fill: string, align: "left" | "center" | "right" = "left") =>
  void ops.push({ kind: "text", text: value, x, y, font, fill, align, rtl: readsRight(value), width: measure(value, font) });

/** The band's words: how tall they are, and where they go in a band of a given height (in its middle). Shared by every picture. */
export function layoutBand(card: CardBand, measure: Measure): { height: number; place: (band: number) => Op[] } {
  const C = CARD_COLOURS;
  const heading = card.team ?? card.title;
  const nameFont = { weight: 850, track: -0.035 };
  const oneLine = fit(heading, [104, 96, 88, 80, 72, 64], nameFont, INNER, 1, measure);
  // Two lines only for a name that would be cut short on one.
  const name = oneLine.lines[0] === heading ? oneLine : fit(heading, [60, 56, 52, 48], nameFont, INNER, 2, measure);
  const nameLine = name.font.size * 1.06;
  const nameHeight = (name.lines.length - 1) * nameLine + name.font.size * CAP;
  const topRow = 48;
  const statsHeight = card.stats.length ? 44 + 64 * CAP + 16 + 28 : 0;
  const height = topRow + 40 + nameHeight + 26 + 30 + statsHeight;
  const place = (band: number) => {
    const ops: Op[] = [];
    const text = textOp(measure, ops);
    // The band's words are placed from its top, then moved down to its middle.
    let y = (band - height) / 2;
    const top = y;
    ops.push({ kind: "mark", x: PAD, y, size: topRow, fill: WHITE, bars: C.grass });
    let right = CARD_WIDTH - PAD;
    if (card.example) {
      const label = "EXAMPLE: made-up team";
      const font = { size: 28, weight: 800 };
      const w = measure(label, font) + 40;
      right -= w;
      ops.push({ kind: "rect", x: right, y: top - 2, w, h: 52, r: 16, fill: EXAMPLE_FILL });
      text(label, right + 20, top + 24 + (28 * CAP) / 2, font, C.fg);
    }
    const over = card.team === null ? "fantasyplstats.com" : card.title;
    const overWidth = right - (card.example ? 24 : 0) - (PAD + topRow + 18);
    const overFont = fit(over, [32, 30, 28, 26], { weight: 700, track: -0.01 }, overWidth, 1, measure);
    text(overFont.lines[0], PAD + topRow + 18, top + topRow / 2 + (32 * CAP) / 2, overFont.font, WHITE);
    y += topRow + 40 + name.font.size * CAP;
    name.lines.forEach((line, i) => text(line, PAD, y + i * nameLine, name.font, WHITE));
    y += (name.lines.length - 1) * nameLine + 26 + 28;
    text(card.counted, PAD, y, { size: 30, weight: 500 }, ON_GRASS);
    if (card.stats.length) {
      y += 2 + 44 + 64 * CAP;
      // As wide as their words need, so a long rank takes room from a short total.
      const gap = 40;
      const natural = card.stats.map((s) => Math.max(measure(s.value, { size: 64, weight: 850, track: -0.04 }), measure(s.label, { size: 28, weight: 500 })));
      const scale = Math.min(1, (INNER - gap * (natural.length - 1)) / natural.reduce((a, b) => a + b, 0));
      const spare = scale < 1 ? 0 : (INNER - gap * (natural.length - 1) - natural.reduce((a, b) => a + b, 0)) / 3;
      let x = PAD;
      card.stats.forEach((s, i) => {
        const w = natural[i] * scale;
        text(s.value, x, y, fit(s.value, [64, 58, 52, 46, 40], { weight: 850, track: -0.04 }, w, 1, measure).font, WHITE);
        const label = fit(s.label, [28, 26, 24, 22], { weight: 500 }, w, 1, measure);
        text(label.lines[0], x, y + 16 + 28 * 0.8, label.font, ON_GRASS);
        x += w + gap + spare;
      });
    }
    return ops;
  };
  return { height, place };
}

/** The foot: the site's mark and address, and a note beside them. Shared by every picture. */
export function layoutFoot(noteText: string, measure: Measure): { height: number; place: (y: number) => Op[] } {
  const C = CARD_COLOURS;
  const site = { size: 44, weight: 850, track: -0.035 };
  const siteWidth = 46 + 16 + measure("fantasyplstats.com", site);
  const note = fit(noteText, [24, 23, 22], { weight: 500 }, INNER - siteWidth - 40, 3, measure);
  const place = (top: number) => {
    const ops: Op[] = [];
    const text = textOp(measure, ops);
    const y = top + 24;
    ops.push({ kind: "mark", x: PAD, y, size: 46, fill: C.grass, bars: WHITE });
    text("fantasyplstats.com", PAD + 46 + 16, y + 23 + (site.size * CAP) / 2, site, C.brand);
    // Beside the address, and level with its middle when it is shorter.
    const noteTop = y + Math.max(0, 46 - note.lines.length * NOTE_LINE) / 2;
    note.lines.forEach((line, i) => text(line, PAD + siteWidth + 40, noteTop + 22 + i * NOTE_LINE, note.font, C.subtle));
    return ops;
  };
  return { height: 24 + Math.max(46, note.lines.length * NOTE_LINE) + 28, place };
}

export function layoutSeasonCard(card: SeasonCard, measure: Measure): Op[] {
  const ops: Op[] = [];
  const C = CARD_COLOURS;
  const text = textOp(measure, ops);

  // ── How tall each part is ──
  const rows: CardFigure[][] = [];
  for (let i = 0; i < card.figures.length; i += 2) rows.push(card.figures.slice(i, i + 2));
  const foot = layoutFoot(card.note, measure);
  const footer = foot.height;
  const words = layoutBand(card, measure);
  const bandText = words.height;
  let band = 44 + bandText + 42;

  const parts = [rows.length > 0, card.bests.length > 0, card.chart.length > 0].filter(Boolean).length;
  const between = parts * GAP;
  let tile = TILE_HEIGHT;
  let best = BEST_HEIGHT;
  let chart = card.chart.length ? CHART_HEIGHT : 0;
  const used = () => band + between + Math.max(0, rows.length - 1) * GAP + rows.length * tile + card.bests.length * best + chart + footer;
  // The room left goes to the chart, then the tiles and rows, and the band takes the rest.
  const take = (most: number, shares: number) => (shares ? Math.min(most, Math.max(0, CARD_HEIGHT - used()) / shares) : 0);
  chart += take(CHART_ROOM, card.chart.length ? 1 : 0);
  tile += take(TILE_ROOM, rows.length);
  best += take(BEST_ROOM, card.bests.length);
  band += Math.max(0, CARD_HEIGHT - used());

  // ── The band ──
  ops.push({ kind: "rect", x: 0, y: 0, w: CARD_WIDTH, h: CARD_HEIGHT, fill: C.bg });
  ops.push({ kind: "grass", x: 0, y: 0, w: CARD_WIDTH, h: band });
  ops.push(...words.place(band));
  let y = band;

  // ── The four figures ──
  if (rows.length) {
    y += GAP;
    rows.forEach((row, r) => {
      if (r > 0) y += GAP;
      const w = (INNER - (row.length - 1) * GAP) / row.length;
      const words = row.map((f) => fit(f.text, [28, 27, 26, 25, 24], { weight: 500 }, w - 2 * TILE_PAD, 2, measure));
      // The figures of a row stand on one line, however long the words under them are.
      const lines = Math.max(...words.map((t) => t.lines.length));
      row.forEach((f, i) => figure(f, words[i], PAD + i * (w + GAP), y, w, tile, lines));
      y += tile;
    });
  }

  function figure(f: CardFigure, words: { font: Font; lines: string[] }, x: number, top: number, w: number, h: number, lines: number) {
    ops.push({ kind: "rect", x, y: top, w, h, r: 28, fill: C.panel });
    const inner = w - 2 * TILE_PAD;
    const height = 72 * CAP + 18 + lines * 33;
    const base = top + (h - height) / 2 + 72 * CAP;
    const unit = { size: 30, weight: 700 };
    const label = { size: 32, weight: 750, track: -0.02 };
    const labelWidth = measure(f.label, label);
    const value = fit(f.value, [72, 64, 56, 48, 40], { weight: 850, track: -0.04 }, inner - labelWidth - measure("pts", unit) - 34, 1, measure);
    text(value.lines[0], x + TILE_PAD, base, value.font, f.tone === "up" ? C.brand : f.tone === "down" ? C.danger : C.fg);
    text("pts", x + TILE_PAD + measure(value.lines[0], value.font) + 10, base, unit, C.subtle);
    text(f.label, x + w - TILE_PAD, base, label, C.fg, "right");
    words.lines.forEach((line, i) => text(line, x + TILE_PAD, base + 18 + 24 + i * 33, words.font, C.fg2));
  }

  // ── The best captain and transfer ──
  if (card.bests.length) {
    y += GAP;
    ops.push({ kind: "rect", x: PAD, y, w: INNER, h: best * card.bests.length, r: 28, fill: C.panel });
    card.bests.forEach((b, i) => {
      if (i > 0) ops.push({ kind: "rect", x: PAD + TILE_PAD, y: y - 1, w: INNER - 2 * TILE_PAD, h: 2, fill: C.line });
      bestRow(b, y);
      y += best;
    });
  }

  function bestRow(b: CardBest, top: number) {
    const middle = top + best / 2;
    const shirt = 58;
    ops.push({ kind: "shirt", x: PAD + TILE_PAD, y: middle - (shirt * 46) / 96, w: shirt, club: b.club });
    const value = { size: 44, weight: 850, track: -0.03 };
    text(b.value, CARD_WIDTH - PAD - TILE_PAD, middle + (44 * CAP) / 2, value, C.fg, "right");
    const x = PAD + TILE_PAD + shirt + 22;
    const w = CARD_WIDTH - PAD - TILE_PAD - measure(b.value, value) - 24 - x;
    const main = fit(b.name, [36, 34, 32, 30], { weight: 750, track: -0.02 }, w, 1, measure);
    text(main.lines[0], x, middle - 4, main.font, C.fg);
    const detail = fit(`${b.label}: ${b.detail}`, [26, 25, 24], { weight: 500 }, w, 1, measure);
    text(detail.lines[0], x, middle + 31, detail.font, C.fg2);
  }

  // ── Each gameweek ──
  if (card.chart.length) {
    y += GAP;
    weeks(card.chart, y, chart);
    y += chart;
  }

  function weeks(all: readonly CardWeek[], top: number, h: number) {
    ops.push({ kind: "rect", x: PAD, y: top, w: INNER, h, r: 28, fill: C.panel });
    text("Each gameweek against the game's average", PAD + TILE_PAD, top + 40, { size: 26, weight: 700, track: -0.01 }, C.fg);
    const scores = all.flatMap((w) => (w.over === null ? [] : [w.over]));
    const high = Math.max(0, ...scores);
    const low = Math.min(0, ...scores);
    // Room over and under the bars for the labels of the tallest.
    const label = { size: 24, weight: 750 };
    const from = top + 58 + (high > 0 ? 26 : 0);
    const to = top + h - 22 - (low < 0 ? 26 : 0);
    const unit = (to - from) / Math.max(1, high - low);
    const zero = from + high * unit;
    const axis = { size: 24, weight: 500 };
    const first = `GW${all[0].gameweek}`;
    const last = `GW${all[all.length - 1].gameweek}`;
    const left = PAD + TILE_PAD + measure(first, axis) + 16;
    const width = CARD_WIDTH - PAD - TILE_PAD - measure(last, axis) - 16 - left;
    ops.push({ kind: "rect", x: left, y: zero - 1, w: width, h: 2, fill: C.line });
    text(first, PAD + TILE_PAD, zero + 9, axis, C.subtle);
    text(last, CARD_WIDTH - PAD - TILE_PAD, zero + 9, axis, C.subtle, "right");
    const step = width / all.length;
    const bar = Math.min(44, step * 0.74);
    all.forEach((week, i) => {
      if (week.over === null) return;
      const x = left + i * step + (step - bar) / 2;
      // A gameweek on the average still has a mark: only a missing one has none.
      const tall = Math.max(4, Math.abs(week.over) * unit);
      ops.push({ kind: "rect", x, y: week.over > 0 ? zero - tall : week.over < 0 ? zero : zero - 2, w: bar, h: tall, r: Math.min(6, tall / 2), fill: week.over > 0 ? C.brand : week.over < 0 ? C.danger : C.subtle });
    });
    for (const extreme of [high, low]) {
      const i = extreme === 0 ? -1 : all.findIndex((w) => w.over === extreme);
      if (i < 0) continue;
      text(signed(extreme), left + (i + 0.5) * step, extreme > 0 ? zero - extreme * unit - 8 : zero - extreme * unit + 26, label, extreme > 0 ? C.brand : C.danger, "center");
    }
  }

  // ── The foot ──
  ops.push(...foot.place(y));
  return ops;
}
