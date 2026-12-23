import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { kitId, KITS, NEUTRAL_KIT_ID, shirtSprite } from "../src/lib/shirts";

const sprite = shirtSprite();
const symbol = (id: string) => sprite.match(new RegExp(`<symbol id="${id}"[^>]*>(.*?)</symbol>`))?.[1];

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

  it("tells look-alike clubs apart by more than a shade", () => {
    const shape = (id: string) => `${KITS[id].pattern}/${KITS[id].second ?? ""}/${KITS[id].sleeves ?? ""}`;
    for (const [a, b] of [
      ["CHE", "EVE"],
      ["CHE", "IPS"],
      ["LIV", "NFO"],
      ["LIV", "MUN"],
      ["MCI", "COV"],
      ["BRE", "SUN"],
      ["FUL", "TOT"],
    ]) {
      expect(shape(a), `${a} and ${b}`).not.toBe(shape(b));
    }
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
