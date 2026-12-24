// Reads the top managers' group files (src/lib/creators/top-managers.ts) from
// a checkout of the `data` branch: the same folder as the deadline archive
// (scripts/deadline-archive-store.ts says how to make one). The site reads
// them through src/lib/top-managers.ts, which uses this too.

import { existsSync, readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { z } from "zod";
import { TOP_MANAGERS_FOLDER, topManagersFileSchema, topManagersPath, type TopManagersFile } from "../src/lib/creators/top-managers";

/** One gameweek's file, or null when there is none. Throws when it is there but not valid. */
export function loadTopManagers(dir: string, season: string, gameweek: number): TopManagersFile | null {
  const file = topManagersPath(dir, season, gameweek);
  if (!existsSync(file)) return null;
  let json: unknown;
  try {
    json = JSON.parse(readFileSync(file, "utf8"));
  } catch (error) {
    throw new Error(`${file} is not JSON: ${error instanceof Error ? error.message : String(error)}`);
  }
  const parsed = topManagersFileSchema.safeParse(json);
  if (!parsed.success) throw new Error(`${file} isn't a valid top managers file:\n${z.prettifyError(parsed.error)}`);
  if (parsed.data.season !== season || parsed.data.gameweek !== gameweek) {
    throw new Error(`${file} holds ${parsed.data.season} gameweek ${parsed.data.gameweek}.`);
  }
  return parsed.data;
}

/** The gameweeks of `season` with a file, in order. */
export function listTopManagers(dir: string, season: string): number[] {
  const folder = path.join(dir, TOP_MANAGERS_FOLDER, season);
  if (!existsSync(folder)) return [];
  return readdirSync(folder)
    .map((name) => /^gw(\d{2})\.json$/.exec(name)?.[1])
    .filter((n): n is string => n !== undefined)
    .map(Number)
    .sort((a, b) => a - b);
}
