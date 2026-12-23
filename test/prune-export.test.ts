import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { prefetchedLinks, pruneExport } from "../scripts/prune-export";
import { packPlayerGameweeks, unpackPlayerGameweeks, type PlayerGameweek } from "../src/lib/fpl";

describe("pruneExport", () => {
  it("removes __next._full.txt only where it duplicates index.txt, and counts what's left", () => {
    const dir = mkdtempSync(join(tmpdir(), "prune-"));
    const page = (path: string, index: string, full: string) => {
      mkdirSync(join(dir, path), { recursive: true });
      writeFileSync(join(dir, path, "index.html"), "<html></html>");
      writeFileSync(join(dir, path, "index.txt"), index);
      writeFileSync(join(dir, path, "__next._full.txt"), full);
    };
    page("players/1", "payload-1", "payload-1");
    page("matches/2026-27/2", "payload-2", "payload-2");
    page("odd", "payload-3", "something else");

    const result = pruneExport(dir);

    expect(result.removed).toBe(2);
    expect(result.removedBytes).toBe(18);
    expect(existsSync(join(dir, "players/1/__next._full.txt"))).toBe(false);
    expect(existsSync(join(dir, "players/1/index.txt"))).toBe(true);
    expect(existsSync(join(dir, "odd/__next._full.txt"))).toBe(true);
    expect(result.kept).toEqual([join(dir, "odd/__next._full.txt")]);
    expect(result.files).toBe(7);
  });
});

describe("prefetch files", () => {
  const link = (href: string, props = "") => `["$","$Lc",null,{"href":"${href}"${props},"className":"x","children":"X"}]`;
  const site = (home: string) => {
    const dir = mkdtempSync(join(tmpdir(), "prune-"));
    for (const [path, segment, payload] of [
      ["", "__next.__PAGE__.txt", home],
      ["players", "__next.players.__PAGE__.txt", "table"],
      ["players/1", "__next.players.$d$id.__PAGE__.txt", "one"],
      ["players/value", "__next.players.value.__PAGE__.txt", "value"],
      ["matches/2026-27/7", "__next.matches.$d$id.__PAGE__.txt", "seven"],
      ["gameweeks/3", "__next.gameweeks.$d$gw.__PAGE__.txt", "three"],
    ]) {
      mkdirSync(join(dir, path), { recursive: true });
      writeFileSync(join(dir, path, "index.txt"), payload);
      writeFileSync(join(dir, path, "__next._tree.txt"), "tree");
      writeFileSync(join(dir, path, segment), payload);
    }
    return dir;
  };

  it("finds the links that prefetch, and not plain links or prefetch={false}", () => {
    const payload = [
      link("/players/"),
      link("/players/1/", ',"prefetch":false'),
      link("/teams/arsenal/?x=1"),
      '["$","a",null,{"href":"/matches/2026-27/2/","children":"2"}]',
      '["$","$Lc","a \\"key\\"",{"className":"x","href":"/matches/2026-27/3/","children":["$","b",null,{}]}]',
    ].join(",");
    expect(prefetchedLinks(payload)).toEqual(["/players/", "/teams/arsenal/", "/matches/2026-27/3/"]);
  });

  it("removes them for players and matches, and keeps index.txt and other pages' files", () => {
    const dir = site(link("/players/1/", ',"prefetch":false') + link("/gameweeks/3/"));
    const result = pruneExport(dir);
    expect(result.prefetchRemoved).toBe(4);
    expect(result.prefetchRemovedBytes).toBe(4 + 3 + 4 + 5);
    expect(result.prefetched).toEqual([]);
    expect(result.files).toBe(14);
    expect(existsSync(join(dir, "players/1/index.txt"))).toBe(true);
    expect(existsSync(join(dir, "players/1/__next._tree.txt"))).toBe(false);
    expect(existsSync(join(dir, "players/__next._tree.txt"))).toBe(true);
    expect(existsSync(join(dir, "players/value/__next._tree.txt"))).toBe(true);
    expect(existsSync(join(dir, "gameweeks/3/__next._tree.txt"))).toBe(true);
  });

  it("keeps a kind's files when a page has a prefetching link to one", () => {
    const dir = site(link("/players/1/"));
    const result = pruneExport(dir);
    expect(result.prefetchRemoved).toBe(2);
    expect(existsSync(join(dir, "players/1/__next._tree.txt"))).toBe(true);
    expect(existsSync(join(dir, "matches/2026-27/7/__next._tree.txt"))).toBe(false);
    expect(result.prefetched).toEqual([`player: /players/1/ is prefetched by ${join(dir, "index.txt")}`]);
  });
});

describe("packed player history", () => {
  it("round-trips every field", () => {
    const rows: PlayerGameweek[] = [
      { gameweek: 1, points: 6, minutes: 90, goals: 1, assists: 0, xg: 0.42, xa: 0.1, bonus: 2, bps: 30, defensiveContribution: 4, price: 6.5, selected: 123456, transfersBalance: -789 },
      { gameweek: 2, points: 0, minutes: 0, goals: 0, assists: 0, xg: 0, xa: 0, bonus: 0, bps: 0, defensiveContribution: 0, price: 6.4, selected: 120000, transfersBalance: 0 },
    ];
    const packed = packPlayerGameweeks(rows);
    expect(packed[0]).toHaveLength(13);
    expect(unpackPlayerGameweeks(JSON.parse(JSON.stringify(packed)))).toEqual(rows);
  });
});
