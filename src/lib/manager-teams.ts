// The tracked managers' real teams for pages: .data/managers.json, written by
// `npm run fetch:managers` (src/lib/creators/teams.ts). Optional: with no file
// the site builds without the page's data. A file that is there but invalid
// fails the build, like the snapshot.
//
// Relative imports, not `@/`, so the Vitest tests can import this file.
// Server-only: it reads the file system.

import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { z } from "zod";
import { DEFAULT_MANAGER_TEAMS_FILE, managerTeamsSchema, type ManagerTeams } from "./creators/teams";

/** Points the build at another file. CI builds once with none and once with test/fixtures/managers.json. */
export const MANAGER_TEAMS_FILE_ENV = "MANAGER_TEAMS_FILE";

export function managerTeamsFile(env: Record<string, string | undefined> = process.env, cwd: string = process.cwd()): string {
  return path.resolve(cwd, env[MANAGER_TEAMS_FILE_ENV]?.trim() || DEFAULT_MANAGER_TEAMS_FILE);
}

/** The teams file, or null when there is none. Throws when it is there but not valid. */
export function loadManagerTeams(file: string): ManagerTeams | null {
  if (!existsSync(file)) return null;
  let json: unknown;
  try {
    json = JSON.parse(readFileSync(file, "utf8"));
  } catch (error) {
    throw new Error(`Manager teams at ${file} are not valid JSON (${error instanceof Error ? error.message : error}). Run \`npm run fetch:managers -- --force\`, or delete the file.`);
  }
  const parsed = managerTeamsSchema.safeParse(json);
  if (!parsed.success) {
    throw new Error(`Manager teams at ${file} don't match the schema:\n${z.prettifyError(parsed.error)}\nRun \`npm run fetch:managers -- --force\`, or delete the file.`);
  }
  return parsed.data;
}
