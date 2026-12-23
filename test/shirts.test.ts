import { readFileSync } from "node:fs";
import { join } from "node:path";
import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { kitId, KITS, NEUTRAL_KIT_ID, SHIRT_VIEW_BOX, shirtSprite } from "../src/lib/shirts";

const sprite = shirtSprite();
const symbol = (id: string) => sprite.match(new RegExp(`<symbol id="${id}"[^>]*>(.*?)</symbol>`))?.[1];

/** sRGB to CIELAB (D65). */
function lab(...rgb: [number, number, number]): [number, number, number] {
  const [r, g, b] = rgb.map((v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4));
  const f = (t: number) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  const x = f((0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.95047);
  const y = f(0.2126 * r + 0.7152 * g + 0.0722 * b);
  const z = f((0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.08883);
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
}

describe("the clubs' shirts", () => {
  it("has a shirt for every club in the sample data", () => {
    const { teams } = JSON.parse(readFileSync(join(__dirname, "fixtures", "bootstrap-static.json"), "utf8")) as {
      teams: { short_name: string }[];
    };
    expect(teams.length).toBeGreaterThan(0);
    for (const team of teams) expect(kitId(team.short_name), team.short_name).toBe(team.short_name);
  });

  it("gives an unknown club the neutral shirt, which is in the sprite", () => {
    expect(kitId("XYZ")).toBe(NEUTRAL_KIT_ID);
    expect(kitId("toString")).toBe(NEUTRAL_KIT_ID);
    expect(symbol(NEUTRAL_KIT_ID)).toBeDefined();
  });

  it("draws one symbol per club, each different from every other", () => {
    const drawings = Object.keys(KITS).map((id) => symbol(id));
    expect(drawings.every(Boolean)).toBe(true);
    expect(new Set(drawings).size).toBe(drawings.length);
  });

  // Drawn at 24 px, the size of a dense row, and compared pixel by pixel: the
  // average distance in CIELAB, where about 2 is the least an eye can see on
  // large flat areas. The closest pair before December 2026 (Fulham and Leeds)
  // was 4.5. sharp comes with Next.js.
  it("tells every pair of clubs apart at 24 px", async () => {
    const ids = Object.keys(KITS);
    const pixels = await Promise.all(
      ids.map(async (id) => {
        const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${SHIRT_VIEW_BOX}" width="24" height="23">${symbol(id)}</svg>`;
        const data = await sharp(Buffer.from(svg)).ensureAlpha().raw().toBuffer();
        return Array.from({ length: data.length / 4 }, (_, i) => (data[i * 4 + 3] < 200 ? null : lab(data[i * 4], data[i * 4 + 1], data[i * 4 + 2])));
      }),
    );
    const distance = (a: number, b: number) => {
      const gaps = pixels[a].flatMap((p, i) => {
        const q = pixels[b][i];
        return p && q ? [Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2])] : [];
      });
      expect(gaps.length).toBeGreaterThan(200);
      return gaps.reduce((sum, gap) => sum + gap, 0) / gaps.length;
    };
    const tooClose = ids.flatMap((a, i) => ids.slice(i + 1).map((b, j) => ({ pair: `${a} and ${b}`, distance: distance(i, i + 1 + j) }))).filter((p) => p.distance < 15);
    expect(tooClose).toEqual([]);
  });

  it("is plain shapes only: no images, text, links or scripts, and an outline the page can colour", () => {
    expect(sprite).not.toMatch(/<(image|text|a|script|style|foreignObject)\b/i);
    expect(sprite).not.toMatch(/https?:(?!\/\/www\.w3\.org\/2000\/svg)/);
    expect(sprite.match(/stroke="currentColor"/g)).toHaveLength(Object.keys(KITS).length + 1);
  });

  it("stays small enough to ship as one file", () => {
    expect(sprite.length).toBeLessThan(16_000);
  });
});
