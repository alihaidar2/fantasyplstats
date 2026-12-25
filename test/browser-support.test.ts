// The oldest browsers the site is for (smoke/README.md): Safari 16.4, Chrome
// and Edge 111, Firefox 128. Next.js compiles newer syntax for them but adds
// no missing functions, and the browsers in the smoke tests are too new to
// notice, so the functions that came later are kept out of the code here.

import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

/** Functions the oldest browsers don't have, and the Safari each came with. */
const TOO_NEW: [RegExp, string][] = [
  [/\bPromise\.(withResolvers|try)\b/, "17.4 and 18.2"],
  [/\b(Object|Map)\.groupBy\b/, "17.4"],
  [/\bAbortSignal\.any\b/, "17.4"],
  [/\bURL\.(canParse|parse)\b/, "17 and 18"],
  [/\bArray\.fromAsync\b/, "in Chrome 121"],
  [/\.checkVisibility\(/, "17.4"],
  [/\.(isSubsetOf|isSupersetOf|isDisjointFrom|symmetricDifference)\(/, "17"],
  [/\.(values|keys|entries)\(\)\s*\.(map|filter|take|drop|flatMap|reduce|toArray|forEach|some|every|find)\(/, "18.4"],
  [/\bIterator\.from\b/, "18.4"],
  [/\brequestIdleCallback\b/, "not in Safari"],
  [/\bRegExp\.escape\b/, "18.2"],
];

const ROOT = path.resolve(__dirname, "..");
const files = (dir: string): string[] =>
  readdirSync(path.join(ROOT, dir), { withFileTypes: true }).flatMap((f) => (f.isDirectory() ? files(`${dir}/${f.name}`) : /\.tsx?$/.test(f.name) ? [`${dir}/${f.name}`] : []));
/** Comments may name them. */
const code = (file: string) => readFileSync(path.join(ROOT, file), "utf8").replace(/\/\*[\s\S]*?\*\/|(^|\s)\/\/.*$/gm, "$1");

describe("code that runs in the browser", () => {
  // The components, and the calculations they share with the build.
  const browser = [...files("src/components"), ...files("src/hooks"), ...files("src/lib/stats")];

  it.each(TOO_NEW)("doesn't use %s (Safari %s)", (pattern) => {
    expect(browser.filter((file) => pattern.test(code(file)))).toEqual([]);
  });

  it("would notice", () => {
    expect(browser.length).toBeGreaterThan(100);
    expect(TOO_NEW.some(([pattern]) => pattern.test("const { promise } = Promise.withResolvers();"))).toBe(true);
    expect(TOO_NEW.some(([pattern]) => pattern.test("[...m.values()].map(f)"))).toBe(false);
  });
});
