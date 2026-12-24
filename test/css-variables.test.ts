import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { expect, it } from "vitest";

const SRC = path.resolve(__dirname, "../src");
const files = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((f) => (f.isDirectory() ? files(path.join(dir, f.name)) : /\.(css|tsx?)$/.test(f.name) ? [path.join(dir, f.name)] : []));

// A misspelt or removed variable fails silently in a browser: the shadow or colour is just gone.
it("every CSS variable the site uses is defined somewhere", () => {
  const source = files(SRC).map((f) => readFileSync(f, "utf8")).join("\n");
  const defined = new Set([...source.matchAll(/(--[\w-]+)["'\]]*\s*:/g), ...source.matchAll(/["'](--[\w-]+)["']/g)].map((m) => m[1]));
  // Radix sets its own on the elements it draws.
  const used = [...source.matchAll(/\((--[\w-]+)/g)].map((m) => m[1]).filter((v) => !v.startsWith("--radix-"));
  expect(used.length).toBeGreaterThan(100);
  expect([...new Set(used)].filter((v) => !defined.has(v))).toEqual([]);
});
