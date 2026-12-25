import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { formatReport, pageAssets, pageType, sizeReport } from "../scripts/size-report";

describe("size report", () => {
  it("sorts pages into kinds", () => {
    expect(["/", "/players/12/", "/players/", "/players/value/", "/matches/2026-27/3/", "/gameweeks/2026-27/4/", "/teams/arsenal/", "/teams/"].map(pageType)).toEqual([
      "home", "player", "players table and hub", "players table and hub", "match", "gameweek", "club", "other",
    ]);
  });

  it("lists what a page's HTML downloads, once each and without the script for old browsers", () => {
    const html =
      '<link rel="preload" href="/_next/static/media/a.woff2" as="font"/><link rel="stylesheet" href="/_next/static/chunks/a.css"/>' +
      '<link rel="preload" as="script" href="/_next/static/chunks/a.js"/><script src="/_next/static/chunks/a.js" async=""></script>' +
      '<script src="/_next/static/chunks/old.js" noModule=""></script><script>inline()</script>';
    expect(pageAssets(html)).toEqual({
      js: ["/_next/static/chunks/a.js"],
      css: ["/_next/static/chunks/a.css"],
      fonts: ["/_next/static/media/a.woff2"],
    });
  });

  it("averages each kind of page and totals the export", () => {
    const dir = mkdtempSync(join(tmpdir(), "size-"));
    mkdirSync(join(dir, "_next/static"), { recursive: true });
    writeFileSync(join(dir, "_next/static/a.js"), "x".repeat(500));
    for (const [id, pad] of [["1", 100], ["2", 300]] as const) {
      mkdirSync(join(dir, "players", id), { recursive: true });
      writeFileSync(join(dir, "players", id, "index.html"), `<script src="/_next/static/a.js"></script>${"y".repeat(pad)}`);
      writeFileSync(join(dir, "players", id, "index.txt"), "z".repeat(50));
    }
    const report = sizeReport(dir);
    expect(report.files).toBe(5);
    expect(report.bytes).toBe(500 + 2 * 42 + 400 + 100);
    const [player] = report.types;
    expect(player).toMatchObject({ type: "player", pages: 2, payloads: 50, html: { raw: 242 }, maxHtml: { path: "/players/2/", raw: 342 }, js: { raw: 500 } });
    expect(formatReport(report)).toContain("| player | 2 | 0.2 / 0.1 |");
  });
});
