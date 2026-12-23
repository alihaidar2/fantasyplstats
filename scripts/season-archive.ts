// Writes content/seasons/<season>.json from the snapshot: what this season's
// FPL ids meant, which is what keeps its addresses true once FPL starts the
// next season (src/lib/seasons.ts, docs/new-season.md). Run it at the end of
// the season, after `npm run fetch`, and commit the file. Running it again
// only adds to it. No network.
//
//   npm run season:archive [-- --snapshot <file>] [--dir content/seasons]

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { DEFAULT_SNAPSHOT_FILE, parseSnapshot } from "../src/lib/fpl";
import { seasonOf } from "../src/lib/recap/context";
import { buildSeasonArchive, DEFAULT_SEASONS_DIR, fillPlayerCodes, loadSeasonArchives, seasonArchiveText } from "../src/lib/seasons";

const { values } = parseArgs({
  options: { snapshot: { type: "string", default: DEFAULT_SNAPSHOT_FILE }, dir: { type: "string", default: DEFAULT_SEASONS_DIR } },
});
const dir = resolve(values.dir!);
const archives = existsSync(dir) ? loadSeasonArchives(dir) : [];
const snapshot = fillPlayerCodes(parseSnapshot(JSON.parse(readFileSync(resolve(values.snapshot!), "utf8"))), archives);
const archive = buildSeasonArchive(snapshot, archives.find((a) => a.season === seasonOf(snapshot)) ?? null);
mkdirSync(dir, { recursive: true });
const file = join(dir, `${archive.season}.json`);
writeFileSync(file, seasonArchiveText(archive));
console.log(
  `Wrote ${file}: ${archive.players.length} players, ${archive.clubs.length} clubs, ${archive.matches.length} matches ` +
    `(${archive.matches.filter((m) => m[4] !== null).length} played), as of ${archive.updatedAt}.`,
);
