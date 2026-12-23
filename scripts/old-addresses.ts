// Runs after `next build` (npm run build): writes a small page at each of the
// site's old addresses (src/lib/old-addresses.ts), so links from before
// December 2026 and from earlier seasons still lead somewhere true. It never
// replaces a page the build made.
//
//   tsx scripts/old-addresses.ts [dir]   (default: out)

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { DEFAULT_SNAPSHOT_FILE, parseSnapshot } from "../src/lib/fpl";
import { goneHtml, isMoved, movedHtml, oldAddresses, siteStyles, type OldAddress } from "../src/lib/old-addresses";
import { loadRecaps, recapContentDir } from "../src/lib/recaps";
import { archiveReminder, fillPlayerCodes, loadSeasonArchives } from "../src/lib/seasons";

export interface OldAddressResult {
  moved: number;
  gone: number;
  bytes: number;
  /** Addresses left alone because the build has a page there. */
  taken: string[];
  /** Addresses whose new page isn't in the build. */
  dead: string[];
}

export function writeOldAddresses(dir: string, addresses: readonly OldAddress[]): OldAddressResult {
  const result: OldAddressResult = { moved: 0, gone: 0, bytes: 0, taken: [], dead: [] };
  const styles = siteStyles(readFileSync(join(dir, "404.html"), "utf8"));
  const fileOf = (path: string) => join(dir, path, "index.html");
  const write = (path: string, text: string) => {
    mkdirSync(join(dir, path), { recursive: true });
    writeFileSync(fileOf(path), text);
    result.bytes += Buffer.byteLength(text);
  };
  // The pages that say something first, so a moved address can lead to one.
  for (const address of [...addresses].sort((a, b) => Number(isMoved(a)) - Number(isMoved(b)))) {
    if (existsSync(fileOf(address.path))) {
      result.taken.push(address.path);
      continue;
    }
    if (!isMoved(address)) {
      write(address.path, goneHtml(address, styles));
      result.gone++;
    } else if (existsSync(fileOf(address.to))) {
      write(address.path, movedHtml(address));
      result.moved++;
    } else {
      result.dead.push(address.path);
    }
  }
  return result;
}

function main() {
  const dir = resolve(process.argv[2] ?? "out");
  const archives = loadSeasonArchives();
  const snapshot = fillPlayerCodes(parseSnapshot(JSON.parse(readFileSync(resolve(DEFAULT_SNAPSHOT_FILE), "utf8"))), archives);
  const r = writeOldAddresses(dir, oldAddresses({ snapshot, archives, recaps: loadRecaps(recapContentDir()) }));
  console.log(
    `Old addresses: ${r.moved.toLocaleString("en-GB")} lead to their new page and ${r.gone.toLocaleString("en-GB")} say what they were ` +
      `(${(r.bytes / 1024).toFixed(0)} KB).`,
  );
  const warn = (message: string) => console.warn(process.env.GITHUB_ACTIONS ? `::warning::${message}` : `warning: ${message}`);
  if (r.taken.length) warn(`${r.taken.length} old addresses are now a page's own, so they show that page: ${r.taken.slice(0, 5).join(", ")}`);
  if (r.dead.length) warn(`${r.dead.length} old addresses have no new page to lead to: ${r.dead.slice(0, 5).join(", ")}`);
  const reminder = archiveReminder(snapshot, archives);
  if (reminder) warn(reminder);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) main();
