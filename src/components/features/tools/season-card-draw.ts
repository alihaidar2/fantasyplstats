// Draws the site's shareable pictures (the season card and the Mini-league
// hub's "who to cheer for") on a canvas, in the browser, and gives them back
// as a PNG. Loaded only when a visitor asks for a picture (picture-maker.tsx).
// What goes where is the layout files'; this only paints it.

import type { CheerCard } from "@/lib/stats/cheer-card";
import { layoutCheerCard } from "@/lib/stats/cheer-card-layout";
import { CARD_COLOURS, CARD_HEIGHT, CARD_WIDTH, layoutSeasonCard, type Font, type Measure, type Op } from "@/lib/stats/season-card-layout";
import type { SeasonCard } from "@/lib/stats/season-card";

/** The site draws with the fonts it has if these take longer. */
const FONT_WAIT_MS = 4000;
/** The outline of a shirt on the light theme (--kit-edge in globals.css). */
const KIT_EDGE = "rgb(11 31 21 / 0.32)";

const later = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

let sprite: Promise<string> | null = null;

/** The clubs' shirts as pictures, from the sprite the pages use. A shirt that can't be drawn is left out. */
async function loadShirts(clubs: readonly string[]): Promise<Map<string, HTMLImageElement>> {
  const shirts = new Map<string, HTMLImageElement>();
  if (clubs.length === 0) return shirts;
  sprite ??= fetch("/shirts.svg").then((r) => (r.ok ? r.text() : ""));
  const svg = await sprite.catch(() => "");
  // Asked for again next time.
  if (!svg) sprite = null;
  await Promise.all(
    clubs.map(async (club) => {
      const symbol = [...svg.matchAll(/<symbol id="([^"]*)" viewBox="([^"]*)">(.*?)<\/symbol>/g)];
      const found = symbol.find((s) => s[1] === club) ?? symbol.find((s) => s[1] === "none");
      if (!found) return;
      const image = new Image();
      image.src = `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="192" height="184" color="${KIT_EDGE}" viewBox="${found[2]}">${found[3]}</svg>`)}`;
      try {
        await image.decode();
        shirts.set(club, image);
      } catch {
        // The words beside it say who it is.
      }
    }),
  );
  return shirts;
}

function paint(context: CanvasRenderingContext2D, op: Op, family: string, shirts: ReadonlyMap<string, HTMLImageElement>) {
  const box = (x: number, y: number, w: number, h: number, r: number, fill: string) => {
    context.fillStyle = fill;
    context.beginPath();
    if (r && "roundRect" in context) context.roundRect(x, y, w, h, r);
    else context.rect(x, y, w, h);
    context.fill();
  };
  switch (op.kind) {
    case "rect":
      return box(op.x, op.y, op.w, op.h, op.r ?? 0, op.fill);
    case "grass": {
      box(op.x, op.y, op.w, op.h, 0, CARD_COLOURS.grass);
      for (let x = op.x; x < op.x + op.w; x += 240) box(x, op.y, 120, op.h, 0, "rgb(21 119 69 / 0.31)");
      return;
    }
    case "mark": {
      box(op.x, op.y, op.size, op.size, op.size * 0.31, op.fill);
      const u = op.size / 32;
      context.strokeStyle = op.bars;
      context.lineWidth = 5 * u;
      context.lineCap = "round";
      context.beginPath();
      for (const [x, y] of [[8, 18], [16, 13], [24, 8]]) {
        context.moveTo(op.x + x * u, op.y + 24 * u);
        context.lineTo(op.x + x * u, op.y + y * u);
      }
      return context.stroke();
    }
    case "shirt": {
      const shirt = shirts.get(op.club);
      if (shirt) context.drawImage(shirt, op.x, op.y, op.w, (op.w * 46) / 48);
      return;
    }
    case "text":
      setFont(context, op.font, family);
      context.fillStyle = op.fill;
      context.textAlign = op.align;
      context.direction = op.rtl ? "rtl" : "ltr";
      return context.fillText(op.text, op.x, op.y);
  }
}

function setFont(context: CanvasRenderingContext2D, font: Font, family: string) {
  context.font = `${font.weight} ${font.size}px ${family}`;
  // Older Safaris have no letter spacing here: the words are a little wider there, and measured so.
  if ("letterSpacing" in context) context.letterSpacing = `${(font.track ?? 0) * font.size}px`;
}

/**
 * Any of the site's pictures: `layout` places it given the canvas's own measure, and `words` is the text
 * it will draw, for the fonts to be fetched first. Null when the browser can't make a picture (no canvas,
 * or it is blocked).
 */
export async function drawPicture(layout: (measure: Measure) => Op[], words: string): Promise<Blob | null> {
  const canvas = document.createElement("canvas");
  canvas.width = CARD_WIDTH;
  canvas.height = CARD_HEIGHT;
  const context = canvas.getContext("2d");
  if (!context) return null;

  // The page's own font stack: Geist, its Latin Extended half, then the system's fonts for everything else.
  const family = getComputedStyle(document.body).fontFamily;
  // A canvas doesn't wait for a font, and doesn't ask for one it isn't drawing with yet.
  await Promise.race([document.fonts.load(`700 40px ${family}`, `${words} −… Gameweek 0123456789`).catch(() => []), later(FONT_WAIT_MS)]);

  const ops = layout((text, font) => {
    setFont(context, font, family);
    return context.measureText(text).width;
  });
  const clubs = [...new Set(ops.flatMap((op) => (op.kind === "shirt" ? [op.club] : [])))];
  const shirts = await Promise.race([loadShirts(clubs), later(FONT_WAIT_MS).then(() => new Map<string, HTMLImageElement>())]);
  for (const op of ops) paint(context, op, family, shirts);
  return new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
}

export const drawSeasonCard = (card: SeasonCard): Promise<Blob | null> =>
  drawPicture((measure) => layoutSeasonCard(card, measure), [card.title, card.team, ...card.bests.map((b) => b.name)].filter(Boolean).join(" "));

/** The Mini-league hub's picture, by the same painter. */
export const drawCheerCard = (card: CheerCard): Promise<Blob | null> =>
  drawPicture(
    (measure) => layoutCheerCard(card, measure),
    [card.title, card.team, ...[...card.cheer, ...card.fear].flatMap((l) => [l.title, ...l.details]), ...card.table.map((r) => r?.team)].filter(Boolean).join(" "),
  );
