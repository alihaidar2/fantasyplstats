// Where everything on the "who to cheer for" picture goes: the season card's
// canvas, band, foot, colours and ways of fitting text (season-card-layout.ts),
// with this card's own middle: the two lists and the table. Pure and
// framework-free; the tests pass a stand-in for the canvas's measure.

import { CHEER_SIZES, type CheerCard, type CheerCardLine, type CheerCardRow } from "./cheer-card";
import { CAP, CARD_COLOURS, CARD_HEIGHT, CARD_WIDTH, fit, GAP, INNER, layoutBand, layoutFoot, PAD, readsRight, TILE_PAD, type Font, type Measure, type Op } from "./season-card-layout";

const S = CHEER_SIZES;
/** How much taller a line and a table row get when there is room to spare. */
const LINE_ROOM = 16;
const ROW_ROOM = 14;

export function layoutCheerCard(card: CheerCard, measure: Measure): Op[] {
  const ops: Op[] = [];
  const C = CARD_COLOURS;
  const text = (value: string, x: number, y: number, font: Font, fill: string, align: "left" | "center" | "right" = "left") =>
    void ops.push({ kind: "text", text: value, x, y, font, fill, align, rtl: readsRight(value), width: measure(value, font) });

  const lists = [
    { title: "Cheering for", lines: card.cheer },
    { title: "Hoping against", lines: card.fear },
  ].filter((l) => l.lines.length > 0);
  const lineCount = lists.reduce((n, l) => n + l.lines.length, 0);
  const rows = card.table.length;

  // ── How tall each part is: the room left goes to the rows and lines, and the band takes the rest ──
  const foot = layoutFoot(card.note, measure);
  const words = layoutBand({ ...card, stats: [] }, measure);
  let band = 44 + words.height + 42;
  let line: number = S.line;
  let row: number = S.row;
  const used = () => band + lists.length * (GAP + S.listHead) + lineCount * line + (rows ? GAP + S.tablePad + S.tableHead + rows * row : 0) + foot.height;
  const take = (most: number, shares: number) => (shares ? Math.min(most, Math.max(0, CARD_HEIGHT - used()) / shares) : 0);
  row += take(ROW_ROOM, rows);
  line += take(LINE_ROOM, lineCount);
  band += Math.max(0, CARD_HEIGHT - used());

  ops.push({ kind: "rect", x: 0, y: 0, w: CARD_WIDTH, h: CARD_HEIGHT, fill: C.bg });
  ops.push({ kind: "grass", x: 0, y: 0, w: CARD_WIDTH, h: band });
  ops.push(...words.place(band));
  let y = band;

  // ── The two lists ──
  for (const list of lists) {
    y += GAP;
    ops.push({ kind: "rect", x: PAD, y, w: INNER, h: S.listHead + list.lines.length * line, r: 28, fill: C.panel });
    const title = { size: 28, weight: 800, track: -0.01 };
    text(list.title, PAD + TILE_PAD, y + 36, title, C.fg);
    const about = fit(card.measure, [24, 23, 22], { weight: 500 }, INNER - 2 * TILE_PAD - measure(list.title, title) - 24, 1, measure);
    text(about.lines[0], CARD_WIDTH - PAD - TILE_PAD, y + 36, about.font, C.subtle, "right");
    y += S.listHead;
    for (const item of list.lines) {
      ops.push({ kind: "rect", x: PAD + TILE_PAD, y: y - 1, w: INNER - 2 * TILE_PAD, h: 2, fill: C.line });
      lineRow(item, y, line);
      y += line;
    }
  }

  function lineRow(item: CheerCardLine, top: number, h: number) {
    const middle = top + h / 2;
    const shirt = 54;
    ops.push({ kind: "shirt", x: PAD + TILE_PAD, y: middle - (shirt * 46) / 96, w: shirt, club: item.club });
    const value = { size: 44, weight: 850, track: -0.03 };
    text(item.value, CARD_WIDTH - PAD - TILE_PAD, middle + (44 * CAP) / 2, value, item.tone === "up" ? C.brand : C.danger, "right");
    const x = PAD + TILE_PAD + shirt + 22;
    const w = CARD_WIDTH - PAD - TILE_PAD - measure(item.value, value) - 24 - x;
    const main = fit(item.title, [34, 32, 30, 28], { weight: 750, track: -0.02 }, w, 1, measure);
    text(main.lines[0], x, middle - 8, main.font, C.fg);
    // The fullest wording that fits whole; only the shortest is ever cut.
    const sizes = [25, 24, 23];
    const whole = item.details.find((d) => measure(d, { size: sizes[sizes.length - 1], weight: 500 }) <= w) ?? item.details[item.details.length - 1];
    const detail = fit(whole, sizes, { weight: 500 }, w, 1, measure);
    text(detail.lines[0], x, middle + 25, detail.font, C.fg2);
  }

  // ── The table ──
  if (rows) {
    y += GAP;
    ops.push({ kind: "rect", x: PAD, y, w: INNER, h: S.tablePad + S.tableHead + rows * row, r: 28, fill: C.panel });
    y += S.tablePad / 2;
    const figure = { size: 28, weight: 750, track: -0.01 };
    const shown = card.table.filter((r): r is CheerCardRow => r !== null);
    const widest = (pick: (r: CheerCardRow) => string, head: string) => Math.max(measure(head, { size: 22, weight: 700 }), ...shown.map((r) => measure(pick(r), figure)));
    const totalWidth = card.columns[1] ? widest((r) => r.total, card.columns[1]) : 0;
    const weekWidth = card.columns[0] ? widest((r) => r.gameweek, card.columns[0]) : 0;
    const placeWidth = Math.max(...shown.map((r) => measure(r.place, figure)));
    const right = CARD_WIDTH - PAD - TILE_PAD;
    const weekRight = right - (totalWidth ? totalWidth + 36 : 0);
    const nameLeft = PAD + TILE_PAD + placeWidth + 22;
    const nameWidth = weekRight - (weekWidth ? weekWidth + 36 : 0) - nameLeft;
    const head = { size: 22, weight: 700 };
    text(card.tableTitle, PAD + TILE_PAD, y + 24, head, C.subtle);
    if (weekWidth) text(card.columns[0], weekRight, y + 24, head, C.subtle, "right");
    if (totalWidth) text(card.columns[1], right, y + 24, head, C.subtle, "right");
    y += S.tableHead;
    card.table.forEach((r, i) => {
      const middle = y + i * row + row / 2;
      const base = middle + (28 * CAP) / 2;
      if (r === null) return text("⋯", PAD + TILE_PAD + placeWidth / 2, base, { size: 28, weight: 700 }, C.subtle, "center");
      if (r.yours) ops.push({ kind: "rect", x: PAD + 10, y: middle - row / 2 + 2, w: INNER - 20, h: row - 4, r: 16, fill: C.bg });
      text(r.place, PAD + TILE_PAD + placeWidth, base, figure, r.place === "–" ? C.subtle : C.fg, "right");
      const name = fit(r.team, [28, 26, 24], { weight: r.yours ? 800 : 600, track: -0.01 }, nameWidth, 1, measure);
      text(name.lines[0], nameLeft, base, name.font, C.fg);
      if (weekWidth) text(r.gameweek, weekRight, base, { ...figure, weight: 600 }, C.fg2, "right");
      if (totalWidth) text(r.total || "–", right, base, figure, r.total ? C.fg : C.subtle, "right");
    });
    y += rows * row + S.tablePad / 2;
  }

  ops.push(...foot.place(y));
  return ops;
}
