// Measures the static export: how big each kind of page is, and what a first
// visit to one downloads. Run it after a build, before and after a change:
//
//   npm run size:report                        (reads out/)
//   npm run size:report -- <dir>               another export, such as a copy of an older build
//   npm run size:report -- --max-player-html 40  exit 1 if the average player page's HTML is over 40 KB (CI)
//
// For each kind of page: how many there are, the HTML (raw and gzipped), the
// RSC payload files next to it (what in-site navigation fetches), and the
// JavaScript and CSS the page's HTML asks for. KB is 1,024 bytes; gzip is
// zlib's default level, close to what a host sends.

import { readdirSync, readFileSync } from "node:fs";
import { join, relative, resolve, sep } from "node:path";
import { pathToFileURL } from "node:url";
import { gzipSync } from "node:zlib";
import { OLD_ADDRESS_MARK } from "../src/lib/old-addresses";

/** The kinds of page, in the order they're reported; the first match wins. */
const PAGE_TYPES: [type: string, pattern: RegExp][] = [
  ["home", /^\/$/],
  ["player", /^\/players\/\d+\/$/],
  ["players table and hub", /^\/players\//],
  ["match", /^\/matches\//],
  ["gameweek", /^\/gameweeks\/[^/]+\/\d+\/$/],
  ["club", /^\/teams\/[^/]+\/$/],
  ["recap", /^\/recap\/.+/],
  ["elite teams", /^\/creators\/teams\/$/],
  ["creator", /^\/creators\/(?!teams\/)[^/]+\/$/],
  ["top managers", /^\/creators\/teams\/top-managers\/$/],
  ["manager", /^\/creators\/teams\/[^/]+\/$/],
  ["tools", /^\/tools\//],
  ["fixtures", /^\/fixtures\//],
  // By what the page says, not its path: see sizeReport.
  ["old address", /^$/],
];

export const pageType = (path: string) => PAGE_TYPES.find(([, re]) => re.test(path))?.[0] ?? "other";

/** The files a page's HTML asks for before anything runs: scripts, stylesheets and preloaded fonts. */
export function pageAssets(html: string): { js: string[]; css: string[]; fonts: string[] } {
  const js = new Set<string>();
  const css = new Set<string>();
  const fonts = new Set<string>();
  for (const [tag] of html.matchAll(/<(?:script|link)\b[^>]*>/g)) {
    // Old browsers only: a browser with module support never downloads it.
    if (/\snomodule/i.test(tag)) continue;
    const file = /(?:src|href)="(\/_next\/[^"?]+)/.exec(tag)?.[1];
    if (!file) continue;
    if (file.endsWith(".js")) js.add(file);
    else if (file.endsWith(".css")) css.add(file);
    else if (file.endsWith(".woff2")) fonts.add(file);
  }
  return { js: [...js], css: [...css], fonts: [...fonts] };
}

interface Size {
  raw: number;
  gzip: number;
}

interface TypeReport {
  type: string;
  pages: number;
  html: Size;
  maxHtml: Size & { path: string };
  payloads: number;
  js: Size;
  css: Size;
  fonts: number;
  /** HTML, JavaScript and CSS gzipped, plus the preloaded fonts (already compressed). */
  firstVisit: number;
}

export interface SizeReport {
  bytes: number;
  files: number;
  types: TypeReport[];
}

export function sizeReport(dir: string): SizeReport {
  let bytes = 0;
  let files = 0;
  const sizes = new Map<string, Size>();
  const asset = (url: string): Size => {
    let size = sizes.get(url);
    if (!size) {
      const data = readFileSync(join(dir, url));
      size = { raw: data.length, gzip: gzipSync(data).length };
      sizes.set(url, size);
    }
    return size;
  };
  const total = (urls: string[]): Size =>
    urls.map(asset).reduce((sum, s) => ({ raw: sum.raw + s.raw, gzip: sum.gzip + s.gzip }), { raw: 0, gzip: 0 });

  const byType = new Map<string, TypeReport>();
  const walk = (folder: string) => {
    let html: Buffer | null = null;
    let payloads = 0;
    for (const entry of readdirSync(folder, { withFileTypes: true })) {
      const path = join(folder, entry.name);
      if (entry.isDirectory()) {
        walk(path);
        continue;
      }
      const data = readFileSync(path);
      files++;
      bytes += data.length;
      if (entry.name === "index.html") html = data;
      else if (entry.name === "index.txt" || entry.name.startsWith("__next.")) payloads += data.length;
    }
    if (!html) return;
    const rel = relative(dir, folder).split(sep).join("/");
    const path = rel ? `/${rel}/` : "/";
    const type = html.subarray(0, 200).includes(OLD_ADDRESS_MARK) ? "old address" : pageType(path);
    const size = { raw: html.length, gzip: gzipSync(html).length };
    const assets = pageAssets(html.toString("utf8"));
    const js = total(assets.js);
    const css = total(assets.css);
    const fonts = total(assets.fonts).raw;
    let t = byType.get(type);
    if (!t) {
      const zero = () => ({ raw: 0, gzip: 0 });
      t = { type, pages: 0, html: zero(), maxHtml: { ...zero(), path }, payloads: 0, js: zero(), css: zero(), fonts: 0, firstVisit: 0 };
      byType.set(type, t);
    }
    // Sums here; divided into averages below.
    t.pages++;
    t.html.raw += size.raw;
    t.html.gzip += size.gzip;
    if (size.raw > t.maxHtml.raw) t.maxHtml = { ...size, path };
    t.payloads += payloads;
    t.js.raw += js.raw;
    t.js.gzip += js.gzip;
    t.css.raw += css.raw;
    t.css.gzip += css.gzip;
    t.fonts += fonts;
    t.firstVisit += size.gzip + js.gzip + css.gzip + fonts;
  };
  walk(dir);

  const order = [...PAGE_TYPES.map(([type]) => type), "other"];
  const types = [...byType.values()]
    .sort((a, b) => order.indexOf(a.type) - order.indexOf(b.type))
    .map((t) => {
      const mean = (s: Size) => ({ raw: s.raw / t.pages, gzip: s.gzip / t.pages });
      return {
        ...t,
        html: mean(t.html),
        payloads: t.payloads / t.pages,
        js: mean(t.js),
        css: mean(t.css),
        fonts: t.fonts / t.pages,
        firstVisit: t.firstVisit / t.pages,
      };
    });
  return { bytes, files, types };
}

const kb = (n: number) => (n / 1024).toFixed(1);
const pair = (s: Size) => `${kb(s.raw)} / ${kb(s.gzip)}`;

/** The report as a Markdown table, to paste into a pull request. */
export function formatReport(r: SizeReport): string {
  return [
    `Total: ${(r.bytes / 1024 / 1024).toFixed(1)} MB in ${r.files.toLocaleString("en-GB")} files. Sizes are averages per page in KB, raw / gzip.`,
    "",
    "| Page | Pages | HTML | Largest HTML | RSC files (raw) | JS | CSS | Fonts | First visit (gzip) |",
    "| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |",
    ...r.types.map(
      (t) =>
        `| ${t.type} | ${t.pages} | ${pair(t.html)} | ${pair(t.maxHtml)} | ${kb(t.payloads)} | ${pair(t.js)} | ${pair(t.css)} | ${kb(t.fonts)} | ${kb(t.firstVisit)} |`,
    ),
  ].join("\n");
}

function main() {
  const args = process.argv.slice(2);
  let budget: number | null = null;
  const at = args.indexOf("--max-player-html");
  if (at !== -1) {
    budget = Number(args.splice(at, 2)[1]);
    if (!(budget > 0)) throw new Error("--max-player-html needs a size in KB, such as 40");
  }
  const report = sizeReport(resolve(args[0] ?? "out"));
  console.log(formatReport(report));
  if (budget === null) return;
  const player = report.types.find((t) => t.type === "player");
  if (!player) throw new Error("No player pages found, so there's nothing to check against the budget");
  if (player.html.raw > budget * 1024) {
    const message = `The average player page's HTML is ${kb(player.html.raw)} KB, over the ${budget} KB budget. There are hundreds of these pages, and each is also written as RSC payloads: pass repeated content to a client component as compact props, and put styles on the container.`;
    console.error(process.env.GITHUB_ACTIONS ? `::error::${message}` : message);
    process.exitCode = 1;
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) main();
