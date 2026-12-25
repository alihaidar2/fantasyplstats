import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

// The build deletes the prefetch files of player, match, club, manager and creator
// pages (scripts/prune-export.ts), because no link prefetches them. The build
// checks the links in server-rendered markup; this checks the source, which
// covers the links client components draw.

const SRC = join(__dirname, "..", "src");
/** How the code spells a link to one of those pages. (r.path and link.path are recaps, gameweek.path a gameweek.) */
const TARGET = /(?:player|match|team|manager|creator)Path\(|\/(?:players|matches|teams)\/\$\{|\b(?!(?:recap|gameweek|link|r)\.path)\w+\.path\b/;

const files = (readdirSync(SRC, { recursive: true, encoding: "utf8" }) as string[])
  .filter((f) => f.endsWith(".tsx"))
  .map((f) => join(SRC, f));

describe("links to player, match, club, manager and creator pages", () => {
  it("never prefetch", () => {
    let checked = 0;
    const prefetching: string[] = [];
    for (const file of files) {
      for (const [, tag] of readFileSync(file, "utf8").matchAll(/<Link\b([\s\S]*?)<\/Link>/g)) {
        const href = /href=(\{[^\n]*?\}(?=[\s>])|"[^"]*")/.exec(tag)?.[1] ?? "";
        if (!TARGET.test(href)) continue;
        checked++;
        if (!tag.includes("prefetch={false}")) prefetching.push(`${relative(SRC, file)}: ${href}`);
      }
    }
    expect(prefetching).toEqual([]);
    expect(checked).toBeGreaterThan(15);
  });
});
