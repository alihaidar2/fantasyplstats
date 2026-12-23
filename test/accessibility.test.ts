import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

// Guards for what an audit can lose without anyone noticing: the colours'
// contrast (WCAG AA) and the shell's landmarks, skip link and focus.

const SRC = join(__dirname, "..", "src");
const read = (file: string) => readFileSync(join(SRC, file), "utf8");
const css = read("app/globals.css");

/** Every component, page and stylesheet under src/, as paths. */
const sourceFiles = () =>
  (readdirSync(SRC, { recursive: true, encoding: "utf8" }) as string[]).filter((f) => /\.(tsx?|css)$/.test(f)).map((f) => join(SRC, f));

/** The --name: #hex pairs of the first rule that starts with `selector`. */
function colours(selector: string): Record<string, string> {
  const start = css.indexOf(`${selector} {`);
  expect(start, selector).toBeGreaterThan(-1);
  const rule = css.slice(start, css.indexOf("}", start));
  return Object.fromEntries([...rule.matchAll(/--([\w-]+):\s*(#[0-9a-f]{6})\b/gi)].map((m) => [m[1], m[2]]));
}

const channels = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));

function luminance(rgb: number[]): number {
  const [r, g, b] = rgb.map((v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: number[], b: number[]): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

/** `top` at `alpha` over `under`, as bg-gold/10 paints. */
const over = (top: string, under: string, alpha: number) =>
  channels(top).map((v, i) => v * alpha + channels(under)[i] * (1 - alpha));

const TEXT = 4.5;
const UI = 3;

/** [text, background] tokens that appear together. */
const TEXT_PAIRS: [string, string][] = [
  ...["fg", "fg2", "subtle", "nav-fg", "brand", "gold", "danger"].flatMap((t): [string, string][] => [
    [t, "bg"],
    [t, "panel"],
  ]),
  // The current menu link, plain chips and hovered rows.
  ...["fg", "fg2", "subtle", "nav-fg"].map((t): [string, string] => [t, "nav-active"]),
  // Brand chips, the settled pill and the best value in a comparison.
  ["brand", "badge-bg"],
  ["fg", "badge-bg"],
  ["on-brand", "brand"],
  // The planner's captain mark.
  ["panel", "fg"],
  // Wells and small player chips (text on sunk), quiet buttons and initials (on soft).
  ...["fg", "fg2", "subtle"].map((t): [string, string] => [t, "sunk"]),
  ["fg", "soft"],
  // A recap's transfers (the rise or fall, in a well) and the mark on the rival analysis's error card.
  ["brand", "sunk"],
  ["danger", "sunk"],
  ["panel", "gold"],
  ...["d2", "d3", "d4", "gk", "def", "mid", "fwd"].map((c): [string, string] => [`${c}-fg`, `${c}-bg`]),
  // The players table and hub: hovered rows, the pager and quiet buttons on the sunk fill,
  // the "?" availability flag, the template pitch's name plates and the players pages' links row.
  ...["fg", "fg2", "subtle", "brand", "danger"].map((t): [string, string] => [t, "sunk"]),
  ["fg", "gk-tint"],
  ["fg", "field"],
  ["fg2", "track"],
];

describe("colour contrast", () => {
  const light = colours(":root");
  const dark = colours(".dark");

  it.each([
    ["light", light],
    ["dark", dark],
  ])("meets WCAG AA in the %s theme", (_name, t) => {
    const ratio = (a: string, b: string) => {
      expect(t[a], a).toBeDefined();
      expect(t[b], b).toBeDefined();
      return contrast(channels(t[a]), channels(t[b]));
    };
    for (const [fg, bg] of TEXT_PAIRS) expect(ratio(fg, bg), `${fg} on ${bg}`).toBeGreaterThanOrEqual(TEXT);
    // The planner's notices: text on bg-gold/10.
    for (const text of ["fg", "subtle"]) {
      expect(contrast(channels(t[text]), over(t.gold, t.panel, 0.1)), `${text} on gold/10`).toBeGreaterThanOrEqual(TEXT);
    }
    // Focus rings and chart series only need to be seen, not read.
    for (const mark of ["brand", "viz-s1", "viz-s2", "viz-s3"]) {
      expect(ratio(mark, "panel"), `${mark} on panel`).toBeGreaterThanOrEqual(UI);
    }
    expect(ratio("brand", "bg"), "focus ring on the page").toBeGreaterThanOrEqual(UI);
    // A form field's edge (.field) is what shows where it is (WCAG 1.4.11): against its own fill and wherever it sits.
    for (const surface of ["field", "panel", "bg", "sunk"]) {
      expect(ratio("field-line", surface), `field-line on ${surface}`).toBeGreaterThanOrEqual(UI);
    }
  });

  it("draws form fields with that edge, not the hairline", () => {
    expect(/\.field \{\s*@apply ([^;]*);/.exec(css)?.[1]).toContain("border-field-line");
  });

  it("has the same dark colours for the toggle and the system setting", () => {
    expect(colours(":root:not(.light)")).toEqual(dark);
  });

  it("uses the design tokens, never Tailwind's raw palette", () => {
    // The redesign is finished: nothing is left on gray-*, emerald-* and the like, and globals.css no longer remaps them.
    const raw = /\b(?:bg|text|border|ring|fill|stroke|from|to|via|decoration|outline|divide|accent|shadow)-(?:gray|slate|zinc|neutral|stone|emerald|green|lime|teal|orange|amber|yellow|red|rose|pink|blue|sky|indigo|purple)-\d{2,3}\b/;
    const offenders = sourceFiles().filter((file) => raw.test(readFileSync(file, "utf8")));
    expect(offenders).toEqual([]);
    expect(css).not.toMatch(/--color-(?:gray|emerald|green|orange)-\d/);
  });

  it("sets nothing under 12 px", () => {
    const small = /text-\[(?:\d|1[01])(?:\.\d+)?px\]|font-size:\s*(?:\d|1[01])(?:\.\d+)?px/;
    const offenders = sourceFiles().filter((file) => small.test(readFileSync(file, "utf8")));
    expect(offenders).toEqual([]);
  });
});

describe("the shell", () => {
  const layout = read("app/layout.tsx");
  const nav = read("components/layout/site-nav.tsx");

  it("starts with a skip link to <main>, which can take focus", () => {
    const body = layout.slice(layout.indexOf("<body"));
    expect(body).toMatch(/^<body[^>]*>\s*<a\s+href="#main"/);
    expect(body).toMatch(/<main id="main" tabIndex=\{-1\}/);
    expect(layout).toMatch(/<html lang="en"/);
  });

  it("puts the top bar in one <header>, and names every <nav>", () => {
    expect(nav.match(/<header\b/g)).toHaveLength(1);
    const navs = [...nav.matchAll(/<nav\b([\s\S]*?)>\s*[<{]/g)];
    expect(navs).toHaveLength(3);
    for (const [, attributes] of navs) expect(attributes).toMatch(/aria-label="\w+"/);
  });

  it("keeps the focused control clear of the phone's fixed bars", () => {
    expect(css).toMatch(/@media \(width < 77\.5rem\) \{\s*html \{\s*scroll-padding:/);
  });

  it("gives each page one <h1>, in its band", () => {
    const files = (readdirSync(SRC, { recursive: true, encoding: "utf8" }) as string[]).filter((f) => f.endsWith(".tsx"));
    expect(files.filter((f) => /<h1\b/.test(read(f)))).toEqual(["components/layout/band.tsx"]);
  });
});

describe("focus rings", () => {
  // An element that takes focus from script only (a status line, <main>) may have none.
  it("are never removed without a replacement", () => {
    const files = (readdirSync(SRC, { recursive: true, encoding: "utf8" }) as string[]).filter((f) => f.endsWith(".tsx"));
    const bare = files.flatMap((f) =>
      [...read(f).matchAll(/"[^"\n]*\bfocus(?:-visible)?:outline-none[^"\n]*"/g)]
        .filter(([classes]) => !/focus-visible:ring-(?:2|\[3px\])/.test(classes))
        .map(([classes]) => `${relative(SRC, join(SRC, f))}: ${classes}`),
    );
    expect(bare).toEqual([]);
  });
});
