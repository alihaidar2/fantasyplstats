// Runs after `next build` (npm run build): removes the copies of each page's
// data that the browser never asks for, then reports the size of out/.
//
// For every page the static export writes the RSC payload as index.txt (what
// the client router fetches on navigation) and again, byte for byte, as
// __next._full.txt, which this version of the client never requests (its
// bundle has no reference to it; it fetches index.txt and the per-segment
// __next.<segment>.txt files). With ~1,100 pages by the end of a season that
// copy is about a sixth of out/, so it goes. A __next._full.txt that is not
// identical to its index.txt is kept, with a warning, in case a later Next.js
// version starts using it differently. (Next.js 16.5 stopped writing the file,
// so today this finds nothing.)
//
// It also removes the prefetch files (__next._tree.txt and the per-segment
// __next.<segment>.txt) of the pages there are hundreds of: players, matches,
// clubs, managers and creators. The client router only asks for those ahead of a click,
// for a <Link> that prefetches, and every link to these pages is either a plain
// <a> or has prefetch={false}: a click then fetches index.txt, which stays.
// test/prefetch-links.test.ts checks the source for that, and this script
// checks the exported pages: if one links to such a page with a prefetching
// <Link>, that kind of page keeps its files, with a warning. A missing file
// would not break the link anyway: the router treats the 404 as "not
// prefetched" and fetches index.txt on the click.
//
// The deployed site has a 250 MB limit (Azure Static Web Apps, free plan), so
// the report warns from WARN_BYTES on, on GitHub as an annotation.
//
//   tsx scripts/prune-export.ts [dir]   (default: out)

import { appendFileSync, readdirSync, readFileSync, statSync, unlinkSync } from "node:fs";
import { join, relative, resolve, sep } from "node:path";
import { pathToFileURL } from "node:url";

export const DUPLICATE_PAYLOAD = "__next._full.txt";
export const WARN_BYTES = 200 * 1024 * 1024;

/** Pages no link prefetches, by their folder in the export. */
export const NOT_PREFETCHED: { name: string; folder: RegExp }[] = [
  { name: "player", folder: /^players\/\d+$/ },
  { name: "match", folder: /^matches\/[^/]+\/\d+$/ },
  { name: "club", folder: /^teams\/[^/]+$/ },
  { name: "creator", folder: /^creators\/(?!teams$)[^/]+$/ },
  { name: "manager", folder: /^creators\/teams\/(?!top-managers$)[^/]+$/ },
];

const kindOf = (folder: string) => NOT_PREFETCHED.find((k) => k.folder.test(folder))?.name ?? null;

/**
 * The pages a payload links to with a <Link> that prefetches: a client
 * component ("$L1f") whose props have an href and no prefetch: false. Props
 * are read up to the first nested value; children come last.
 */
export function prefetchedLinks(payload: string): string[] {
  const links: string[] = [];
  for (const [, props] of payload.matchAll(/\["\$","\$L[0-9a-f]+",(?:null|"(?:[^"\\]|\\.)*"),\{([^[\]{}]*)/g)) {
    const href = /(?:^|,)"href":"(\/[^"?#]*)/.exec(props)?.[1];
    if (href && !props.includes('"prefetch":false')) links.push(href);
  }
  return links;
}

export interface PruneResult {
  removed: number;
  removedBytes: number;
  /** Duplicates kept because they differ from their index.txt. */
  kept: string[];
  /** Prefetch files removed from the pages no link prefetches. */
  prefetchRemoved: number;
  prefetchRemovedBytes: number;
  /** "player: linked from <page>", for kinds that kept their prefetch files. */
  prefetched: string[];
  files: number;
  bytes: number;
}

export function pruneExport(dir: string): PruneResult {
  const result: PruneResult = { removed: 0, removedBytes: 0, kept: [], prefetchRemoved: 0, prefetchRemovedBytes: 0, prefetched: [], files: 0, bytes: 0 };
  const keepKinds = new Set<string>();
  const prefetchFiles: { path: string; size: number; kind: string }[] = [];
  const walk = (folder: string) => {
    const kind = kindOf(relative(dir, folder).split(sep).join("/"));
    const entries = readdirSync(folder, { withFileTypes: true });
    for (const entry of entries) {
      const path = join(folder, entry.name);
      if (entry.isDirectory()) {
        walk(path);
        continue;
      }
      const size = statSync(path).size;
      if (entry.name === DUPLICATE_PAYLOAD) {
        const index = join(folder, "index.txt");
        let same = false;
        try {
          same = readFileSync(index).equals(readFileSync(path));
        } catch {
          same = false;
        }
        if (same) {
          unlinkSync(path);
          result.removed++;
          result.removedBytes += size;
          continue;
        }
        result.kept.push(path);
      }
      if (entry.name === "index.txt") {
        for (const href of prefetchedLinks(readFileSync(path, "utf8"))) {
          const target = kindOf(href.replace(/^\/|\/$/g, ""));
          if (!target || keepKinds.has(target)) continue;
          keepKinds.add(target);
          result.prefetched.push(`${target}: ${href} is prefetched by ${path}`);
        }
      }
      if (kind && entry.name.startsWith("__next.") && entry.name !== DUPLICATE_PAYLOAD) {
        prefetchFiles.push({ path, size, kind });
      }
      result.files++;
      result.bytes += size;
    }
  };
  walk(dir);
  for (const { path, size, kind } of prefetchFiles) {
    if (keepKinds.has(kind)) continue;
    unlinkSync(path);
    result.prefetchRemoved++;
    result.prefetchRemovedBytes += size;
    result.files--;
    result.bytes -= size;
  }
  return result;
}

const mb = (bytes: number) => `${(bytes / 1024 / 1024).toFixed(1)} MB`;

function main() {
  const dir = resolve(process.argv[2] ?? "out");
  const r = pruneExport(dir);
  const summary =
    `out/: ${mb(r.bytes)} in ${r.files.toLocaleString("en-GB")} files, after removing ` +
    `${r.removed.toLocaleString("en-GB")} duplicate page payloads (${mb(r.removedBytes)}) and ` +
    `${r.prefetchRemoved.toLocaleString("en-GB")} prefetch files no link asks for (${mb(r.prefetchRemovedBytes)}).`;
  console.log(summary);
  for (const path of r.kept) {
    console.warn(`warning: ${path} differs from its index.txt, so it was kept`);
  }
  for (const reason of r.prefetched) {
    const message = `Prefetch files kept for every ${reason}. Give that link prefetch={false}.`;
    console.warn(process.env.GITHUB_ACTIONS ? `::warning::${message}` : `warning: ${message}`);
  }
  if (r.bytes >= WARN_BYTES) {
    const message = `out/ is ${mb(r.bytes)}, close to Azure Static Web Apps' 250 MB limit.`;
    console.warn(process.env.GITHUB_ACTIONS ? `::warning::${message}` : `warning: ${message}`);
  }
  if (process.env.GITHUB_STEP_SUMMARY) {
    appendFileSync(process.env.GITHUB_STEP_SUMMARY, `### Static site\n\n${summary}\n`);
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) main();
