// Rehearses next August: serves a made-up FPL API for the coming season, or
// for the gap before it, so the real scripts and a real build can be run on
// it (docs/new-season.md). The data comes from this season's snapshot through
// test/new-season.ts. It never calls FPL and writes nothing but --out.
//
//   npx tsx scripts/rehearse-season.ts --state new --port 4405
//   FPL_BASE_URL=http://localhost:4405/api npm run fetch
//
// States: `new` (Gameweek 1 is next), `playing` (its first match is on), `over` (the last match has been
// played), `updating` (FPL answers with its "game is being updated" page).
// --snapshot <file>  this season's snapshot (default .data/snapshot.json; copy it first, since fetch overwrites it)
// --out <file>       also write the state's snapshot

import { createServer } from "node:http";
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { parseArgs } from "node:util";
import { DEFAULT_SNAPSHOT_FILE, parseSnapshot } from "../src/lib/fpl";
import { fillPlayerCodes, loadSeasonArchives } from "../src/lib/seasons";
import { kickedOff, nextSeason, seasonOver } from "../test/new-season";

const { values } = parseArgs({
  options: {
    state: { type: "string", default: "new" },
    snapshot: { type: "string", default: DEFAULT_SNAPSHOT_FILE },
    port: { type: "string" },
    out: { type: "string" },
  },
});
if (!["new", "playing", "over", "updating"].includes(values.state!)) throw new Error(`Unknown state ${values.state}: new, playing, over or updating.`);

const now = fillPlayerCodes(parseSnapshot(JSON.parse(readFileSync(resolve(values.snapshot!), "utf8"))), loadSeasonArchives());
const snapshot =
  values.state === "over" ? seasonOver(now) : values.state === "playing" ? kickedOff(nextSeason(now).snapshot).snapshot : nextSeason(now).snapshot;
if (values.out) writeFileSync(resolve(values.out), JSON.stringify(snapshot));

function answer(path: string, gameweek: string | null): unknown {
  const [, what, id, part] = /^\/api\/([\w-]+)\/(?:(\d+)\/)?(?:(\w+)\/)?$/.exec(path) ?? [];
  if (what === "bootstrap-static") return snapshot.bootstrap;
  if (what === "fixtures") return gameweek ? snapshot.fixtures.filter((f) => f.event === Number(gameweek)) : snapshot.fixtures;
  if (what === "element-summary") return snapshot.summaries[id];
  if (what === "dream-team") return snapshot.dreamTeams[id] ?? { top_player: null, team: [] };
  if (what === "event-status") return snapshot.live?.status ?? { status: [], leagues: "" };
  if (what === "event" && part === "live") return { elements: Number(id) === snapshot.live?.gameweek ? snapshot.live.elements : [] };
  return undefined;
}

if (values.port) {
  createServer((req, res) => {
    if (values.state === "updating") {
      res.writeHead(503, { "Content-Type": "text/html" });
      res.end("<html><body>The game is being updated.</body></html>");
      return;
    }
    const url = new URL(req.url ?? "/", "http://localhost");
    const body = answer(url.pathname, url.searchParams.get("event"));
    res.writeHead(body === undefined ? 404 : 200, { "Content-Type": "application/json" });
    res.end(JSON.stringify(body ?? { detail: "Not found." }));
  }).listen(Number(values.port), "127.0.0.1", () => console.log(`Serving ${values.state} at http://localhost:${values.port}/api (${process.pid})`));
}
