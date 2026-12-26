// The clubs' generic shirts: one SVG sprite, served once at /shirts.svg
// (src/app/shirts.svg/route.ts) and drawn with <Shirt> (src/components/common/shirt.tsx).
// Plain colours with sleeves, stripes, a trim (collar, cuffs and a band above the hem) or one centre stripe: never a
// crest, a sponsor or a real kit's design. Pure data and strings; no imports,
// so the tests can read it.

export type KitPattern = "plain" | "sleeves" | "stripes" | "trim" | "centre";

export interface Kit {
  /** The shirt's main colour. */
  base: string;
  pattern: KitPattern;
  /** The pattern's colour. */
  second?: string;
  /** Sleeves in a third colour over a striped body, to tell two striped shirts apart. */
  sleeves?: string;
}

/**
 * A kit per club, by FPL short name. Clubs that share a colour are told apart
 * by where a second colour sits, in areas big enough to see at 24 px, and then
 * by shade. Reds: Arsenal (white sleeves), Liverpool (plain and deep), Man Utd
 * (black sleeves), Nott'm Forest (a white centre stripe) and Bournemouth
 * (black stripes). Blues: Chelsea (plain and deep, white trim), Everton (a
 * lighter blue, a white centre stripe), Ipswich (white sleeves) and Palace (red
 * stripes). Whites: Fulham (a black centre stripe), Leeds (yellow sleeves),
 * Spurs (navy sleeves), Brighton (blue stripes) and Newcastle (black sleeves
 * and stripes). Sky blues: Man City (white trim) and Coventry (navy sleeves).
 * Red and white stripes: Brentford (red sleeves) and Sunderland (black
 * sleeves). test/shirts.test.ts measures every pair at 24 px. Add a club here
 * when one is promoted: an unknown club gets the neutral shirt.
 */
export const KITS: Readonly<Record<string, Kit>> = {
  ARS: { base: "#e02020", pattern: "sleeves", second: "#fff" },
  AVL: { base: "#7a1f3d", pattern: "sleeves", second: "#9ccbee" },
  BOU: { base: "#d81f2a", pattern: "stripes", second: "#151515" },
  BRE: { base: "#fff", pattern: "stripes", second: "#d9242c", sleeves: "#d9242c" },
  BHA: { base: "#fff", pattern: "stripes", second: "#1557b8" },
  CHE: { base: "#12338f", pattern: "trim", second: "#fff" },
  COV: { base: "#79c5ee", pattern: "sleeves", second: "#1c2a55" },
  CRY: { base: "#1b4fa8", pattern: "stripes", second: "#c8283a" },
  EVE: { base: "#2f6fdd", pattern: "centre", second: "#fff" },
  FUL: { base: "#fff", pattern: "centre", second: "#1b1b1b" },
  HUL: { base: "#f39a1f", pattern: "stripes", second: "#1b1b1b" },
  IPS: { base: "#2456c8", pattern: "sleeves", second: "#fff" },
  LEE: { base: "#fff", pattern: "sleeves", second: "#f2c51d" },
  LIV: { base: "#a80f2a", pattern: "plain" },
  MCI: { base: "#8fc6ec", pattern: "trim", second: "#fff" },
  MUN: { base: "#e0311f", pattern: "sleeves", second: "#1b1b1b" },
  NEW: { base: "#fff", pattern: "stripes", second: "#1b1b1b", sleeves: "#1b1b1b" },
  NFO: { base: "#d8232a", pattern: "centre", second: "#fff" },
  SUN: { base: "#fff", pattern: "stripes", second: "#e0232d", sleeves: "#1b1b1b" },
  TOT: { base: "#fff", pattern: "sleeves", second: "#1c2a55" },
  // Clubs that have been in FPL's data recently, for a relegation and promotion summer.
  BUR: { base: "#7a1f3d", pattern: "trim", second: "#9ccbee" },
  LEI: { base: "#2456c8", pattern: "trim", second: "#f2c51d" },
  SOU: { base: "#d8232a", pattern: "stripes", second: "#fff", sleeves: "#d8232a" },
  WHU: { base: "#7a1f3d", pattern: "centre", second: "#9ccbee" },
  WOL: { base: "#f39a1f", pattern: "trim", second: "#1b1b1b" },
};

/** The shirt of a club with no kit above. */
export const NEUTRAL_KIT_ID = "none";
const NEUTRAL_KIT: Kit = { base: "#b9c6bd", pattern: "plain" };

/** The sprite's size: every shirt is drawn in this box (so width:height is 48:46). */
export const SHIRT_VIEW_BOX = "0 0 48 46";

/** The id of a club's symbol in the sprite: its short name, or the neutral shirt's. */
export function kitId(shortName: string): string {
  return Object.hasOwn(KITS, shortName) ? shortName : NEUTRAL_KIT_ID;
}

const BODY =
  "M15 4 6 8.5 1 18.5 8.5 23 12 19.5V42a2 2 0 0 0 2 2h20a2 2 0 0 0 2-2V19.5L39.5 23 47 18.5 42 8.5 33 4Q24 11 15 4Z";
const SLEEVES = "M15 4 6 8.5 1 18.5 8.5 23 12 19.5 13 6ZM33 4 42 8.5 47 18.5 39.5 23 36 19.5 35 6Z";

/** A kit's shapes, for a symbol of the sprite or a picture of its own. */
function kitShapes(kit: Kit): string {
  const second = kit.second ?? kit.base;
  const parts = [`<path d="${BODY}" fill="${kit.base}"/>`];
  if (kit.pattern === "stripes") {
    parts.push(`<path d="M15 5h4V44h-4zM22 8h4V44h-4zM29 6.5h4V44h-4z" fill="${second}"/>`);
    if (kit.sleeves) parts.push(`<path d="${SLEEVES}" fill="${kit.sleeves}"/>`);
  } else if (kit.pattern === "sleeves") {
    parts.push(`<path d="${SLEEVES}" fill="${second}"/>`);
  } else if (kit.pattern === "centre") {
    parts.push(`<path d="M19 7h10V44H19z" fill="${second}"/>`);
  } else if (kit.pattern === "trim") {
    parts.push(
      `<path d="M14.7 5.4Q24 13 33.3 5.4" fill="none" stroke="${second}" stroke-width="4"/>`,
      `<path d="M1.6 17.8 8.8 22.2M46.4 17.8 39.2 22.2" stroke="${second}" stroke-width="3.5"/>`,
      `<path d="M12 35h24v4H12z" fill="${second}"/>`,
    );
  }
  // The outline is currentColor: <Shirt> sets it, dark on the light theme and light on the dark one.
  parts.push(`<path d="${BODY}" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/>`);
  return parts.join("");
}

const kitSymbol = (id: string, kit: Kit) => `<symbol id="${id}" viewBox="${SHIRT_VIEW_BOX}">${kitShapes(kit)}</symbol>`;

/** A shirt as an SVG file of its own, for the share pictures (og.tsx), which can't point at the sprite. */
export function shirtSvg(kit: Kit | undefined, outline = "#0b1f1552"): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${SHIRT_VIEW_BOX}" color="${outline}">${kitShapes(kit ?? NEUTRAL_KIT)}</svg>`;
}

/** The sprite: a symbol per club, and the neutral shirt. */
export function shirtSprite(): string {
  const symbols = [...Object.entries(KITS), [NEUTRAL_KIT_ID, NEUTRAL_KIT] as const].map(([id, kit]) => kitSymbol(id, kit));
  return `<svg xmlns="http://www.w3.org/2000/svg">${symbols.join("")}</svg>`;
}
