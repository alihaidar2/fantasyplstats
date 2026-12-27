// Serves the built site (out/) with the API beside it, for trying
// /tools/rivals/ and the live scores on your own machine: `next dev` has no /api/. It calls
// the real FPL API from this process. Local use only.
//
//   npm run build && npm run serve:api -- 4316

import { createReadStream, existsSync, statSync } from "node:fs";
import { createServer, type ServerResponse } from "node:http";
import path from "node:path";
import type { Answer } from "../api/src/handlers";
import { createService } from "../api/src/service";

const root = path.join(__dirname, "..", "out");
const port = Number(process.argv[2] ?? 4316);
const service = createService(console.warn);
const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript",
  ".css": "text/css",
  ".json": "application/json",
  ".webmanifest": "application/manifest+json",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".woff2": "font/woff2",
  ".xml": "application/xml",
  ".txt": "text/plain; charset=utf-8",
};

function sendFile(res: ServerResponse, pathname: string) {
  let file = path.join(root, path.normalize(decodeURIComponent(pathname)));
  if (file.startsWith(root) && existsSync(file) && statSync(file).isDirectory()) file = path.join(file, "index.html");
  const found = file.startsWith(root + path.sep) && existsSync(file);
  if (!found) file = path.join(root, "404.html");
  res.writeHead(found ? 200 : 404, { "Content-Type": TYPES[path.extname(file)] ?? "application/octet-stream" });
  createReadStream(file).pipe(res);
}

function sendAnswer(res: ServerResponse, { status, headers, body }: Answer) {
  res.writeHead(status, headers);
  res.end(JSON.stringify(body));
}

createServer((req, res) => {
  const url = new URL(req.url ?? "/", "http://localhost");
  const entry = /^\/api\/entry\/([^/]+)$/.exec(url.pathname);
  const team = /^\/api\/team\/([^/]+)$/.exec(url.pathname);
  const season = /^\/api\/season\/([^/]+)$/.exec(url.pathname);
  if (season) void service.season("local", season[1]).then((a) => sendAnswer(res, a));
  else if (team) void service.team("local", team[1]).then((a) => sendAnswer(res, a));
  else if (entry) void service.entry("local", entry[1]).then((a) => sendAnswer(res, a));
  else if (url.pathname === "/api/live") void service.live().then((a) => sendAnswer(res, a));
  else if (url.pathname === "/api/news") void service.news().then((a) => sendAnswer(res, a));
  else if (url.pathname === "/api/rivals") {
    void service.rivals("local", url.searchParams.get("entry"), url.searchParams.get("league")).then((a) => sendAnswer(res, a));
  } else if (url.pathname === "/api/league-history") {
    void service.leagueHistory("local", url.searchParams.get("entry"), url.searchParams.get("league")).then((a) => sendAnswer(res, a));
  } else sendFile(res, url.pathname);
}).listen(port, "127.0.0.1", () => console.log(`http://localhost:${port}/tools/rivals/`));
