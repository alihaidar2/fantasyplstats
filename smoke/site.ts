// The built site and the sample data it was built from.

import { existsSync, readFileSync, statSync } from "node:fs";
import { createServer, type Server } from "node:http";
import { extname, join, resolve, sep } from "node:path";
import type { AddressInfo } from "node:net";
import { seasonOf } from "../src/lib/recap/context";
import { buildClubs } from "../src/lib/stats/teams";
import { decodeToolsData } from "../src/lib/stats/tools";

const ROOT = resolve(__dirname, "..");
export const OUT = join(ROOT, "out");

const json = (path: string) => JSON.parse(readFileSync(join(ROOT, path), "utf8"));
const bootstrap = json("test/fixtures/bootstrap-static.json");

/** The current gameweek in the sample data. */
export const gameweek: number = bootstrap.events.find((e: { is_current: boolean }) => e.is_current).id;
/** A player with a recorded history, so his page has charts. */
export const player: { id: number; code: number; web_name: string } = bootstrap.elements[0];
/** The sample data's season, as matches' and gameweeks' addresses carry it. */
export const season = seasonOf({ bootstrap });
export const club = buildClubs(bootstrap.teams)[0];
export const matchId: number = json("test/fixtures/fixtures.json").find((f: { event: number }) => f.event === gameweek).id;
export const managerId: string = json("test/fixtures/managers.json").managers[0].id;
export const creatorId: string = json("test/fixtures/creator-calls/2026-27/gw04.json").calls[0].creatorId;
export const recap: { season: string; gameweek: number } = json("test/fixtures/recaps/2026-27/gw04.json");

/** What the planner and the comparison load. */
export const loadTools = () => decodeToolsData(json("out/tools/data.json"));

const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json",
  ".webmanifest": "application/manifest+json",
  ".xml": "application/xml",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
};

const isFile = (path: string) => existsSync(path) && statSync(path).isFile();

/** Serves out/ on a free port the way the host does: a folder's index.html, and 404.html with status 404. */
export async function serveSite(): Promise<{ server: Server; url: string }> {
  const server = createServer((req, res) => {
    let path = "";
    try {
      path = join(OUT, decodeURIComponent(new URL(req.url ?? "/", "http://localhost").pathname));
    } catch {
      // A malformed URL is a page that doesn't exist.
    }
    const file = [path, join(path, "index.html")].find((p) => p.startsWith(OUT + sep) && isFile(p));
    const served = file ?? join(OUT, "404.html");
    res.writeHead(file ? 200 : 404, { "Content-Type": TYPES[extname(served)] ?? "application/octet-stream" });
    res.end(readFileSync(served));
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  return { server, url: `http://127.0.0.1:${(server.address() as AddressInfo).port}` };
}
