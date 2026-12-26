// Captured creator calls for pages: content/creator-calls/<season>/gw<NN>.json,
// one file per gameweek (src/lib/creators/calls.ts), each proposed by the
// Creator calls workflow and approved in a pull request. Read and validated at
// build time; an invalid file fails the build. With no files (or no folder)
// the site builds without them.
//
// Relative imports, not `@/`, so the Vitest tests can import this file.
// Server-only: it reads the file system.

import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { z } from "zod";
import { creatorCallsFileSchema, DEFAULT_CREATOR_CALLS_DIR, type CreatorCallsFile } from "./creators/calls";

/**
 * Points the build at another folder. CI builds once with none and once with
 * test/fixtures/creator-calls/, so the page is built without a sample ever
 * sitting in content/.
 */
export const CREATOR_CALLS_DIR_ENV = "CREATOR_CALLS_CONTENT_DIR";

/** The folder for this build: $CREATOR_CALLS_CONTENT_DIR, else content/creator-calls, resolved against `cwd`. */
export function creatorCallsContentDir(
  env: Record<string, string | undefined> = process.env,
  cwd: string = process.cwd(),
): string {
  const configured = env[CREATOR_CALLS_DIR_ENV]?.trim();
  return path.resolve(cwd, configured || DEFAULT_CREATOR_CALLS_DIR);
}

export class CreatorCallsContentError extends Error {
  constructor(problems: string[], dir: string) {
    super(
      `Invalid creator calls in ${dir}:\n${problems.map((p) => `  - ${p}`).join("\n")}\n` +
        "Every .json file must be <season>/gw<NN>.json (e.g. 2026-27/gw04.json) and match " +
        "creatorCallsFileSchema in src/lib/creators/calls.ts.",
    );
    this.name = "CreatorCallsContentError";
  }
}

const SEASON_DIR = /^\d{4}-\d{2}$/;
const GAMEWEEK_FILE = /^gw(\d{1,2})\.json$/;

function listFiles(dir: string, prefix = ""): string[] {
  const files: string[] = [];
  for (const entry of readdirSync(path.join(dir, prefix), { withFileTypes: true })) {
    const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.isDirectory()) files.push(...listFiles(dir, rel));
    else files.push(rel);
  }
  return files;
}

/**
 * Reads and validates every calls file under `dir`, newest first (season,
 * then gameweek). A missing folder means none. Throws a
 * CreatorCallsContentError listing every problem if a file is misplaced,
 * invalid or in the wrong folder for its season and gameweek. Files that
 * aren't .json are ignored, and a gameweek with no calls left (a forced
 * re-read can remove the last one) counts as none.
 */
export function loadCreatorCalls(dir: string): CreatorCallsFile[] {
  if (!existsSync(dir)) return [];
  if (!statSync(dir).isDirectory()) throw new CreatorCallsContentError(["it is not a folder"], dir);

  const problems: string[] = [];
  const files: CreatorCallsFile[] = [];
  for (const rel of listFiles(dir).filter((f) => f.endsWith(".json")).sort()) {
    const parts = rel.split("/");
    const match = parts.length === 2 ? GAMEWEEK_FILE.exec(parts[1]) : null;
    if (!match || !SEASON_DIR.test(parts[0])) {
      problems.push(`${rel}: expected <season>/gw<NN>.json, e.g. 2026-27/gw04.json`);
      continue;
    }
    let json: unknown;
    try {
      json = JSON.parse(readFileSync(path.join(dir, rel), "utf8"));
    } catch (error) {
      problems.push(`${rel}: not valid JSON (${error instanceof Error ? error.message : error})`);
      continue;
    }
    const parsed = creatorCallsFileSchema.safeParse(json);
    if (!parsed.success) {
      problems.push(`${rel}: does not match the schema:\n      ${z.prettifyError(parsed.error).split("\n").join("\n      ")}`);
      continue;
    }
    const file = parsed.data;
    if (file.season !== parts[0]) problems.push(`${rel}: its season is ${file.season}, but it is in the ${parts[0]} folder`);
    else if (file.gameweek !== Number(match[1])) problems.push(`${rel}: it holds gameweek ${file.gameweek}, not ${Number(match[1])}`);
    else if (files.some((f) => f.season === file.season && f.gameweek === file.gameweek)) {
      problems.push(`${rel}: gameweek ${file.gameweek} of ${file.season} already has a file`);
    } else files.push(file);
  }
  if (problems.length) throw new CreatorCallsContentError(problems, dir);
  return files.filter((f) => f.calls.length > 0).sort((a, b) => b.season.localeCompare(a.season) || b.gameweek - a.gameweek);
}
