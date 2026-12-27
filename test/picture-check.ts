// What every picture's layout must hold to, checked without a canvas: a
// stand-in for its measure, and a check that nothing runs off the picture,
// out of its panel or over anything else. Shared by the season card's tests
// and the Mini-league hub's.

import { expect } from "vitest";
import { CARD_COLOURS, CARD_HEIGHT, CARD_WIDTH, characters, type Measure, type Op } from "../src/lib/stats/season-card-layout";

/** A stand-in for the canvas, a little wider than Geist: an em for anything outside Latin, and capitals by their real width. */
export const measure: Measure = (text, { size, track = 0 }) => {
  const [ems, length] = widths.get(text) ?? emsOf(text);
  return (ems + track * length) * size;
};
const widths = new Map<string, [ems: number, length: number]>();
function emsOf(text: string): [number, number] {
  const all = characters(text);
  const ems = all.reduce((sum, c) => sum + (/[\u2066-\u2069]/.test(c) ? 0 : /[\u1100-\u{10ffff}]/u.test(c) && !/[−…–’]/.test(c) ? 1.25 : /[MW]/.test(c) ? 0.95 : /[A-Z]/.test(c) ? 0.72 : /[\s.,:ijl'1]/.test(c) ? 0.34 : 0.6), 0);
  widths.set(text, [ems, all.length]);
  return [ems, all.length];
}

export type Text = Extract<Op, { kind: "text" }>;
const box = (t: Text) => {
  const left = t.align === "left" ? t.x : t.align === "right" ? t.x - t.width : t.x - t.width / 2;
  return { left, right: left + t.width, top: t.y - t.font.size * 0.72, bottom: t.y + t.font.size * 0.2 };
};

/** Nothing runs off the picture, out of its panel or over anything else. */
export function checkOps(ops: Op[], name = "") {
  const texts = ops.filter((op): op is Text => op.kind === "text");
  const panels = ops.filter((op): op is Extract<Op, { kind: "rect" }> => op.kind === "rect" && op.fill === CARD_COLOURS.panel);
  const boxes = texts.map(box);
  const problems: string[] = [];
  texts.forEach((t, i) => {
    const b = boxes[i];
    if (b.left < 59 || b.right > CARD_WIDTH - 59 || b.top < 30 || b.bottom > CARD_HEIGHT - 20) problems.push(`"${t.text}" is off the picture`);
    if (t.font.size < 22) problems.push(`"${t.text}" is too small to read`);
    const panel = panels.find((p) => t.y > p.y && t.y < p.y + p.h && t.x >= p.x && t.x <= p.x + p.w);
    if (panel && (b.top < panel.y + 8 || b.bottom > panel.y + panel.h - 6 || b.right > panel.x + panel.w - 20)) problems.push(`"${t.text}" runs out of its panel`);
    boxes.forEach((q, j) => {
      if (j > i && b.left < q.right && q.left < b.right && b.top < q.bottom && q.top < b.bottom) problems.push(`"${t.text}" is over "${texts[j].text}"`);
    });
  });
  expect(problems, name).toEqual([]);
  return { ops, texts: texts.map((t) => t.text) };
}
