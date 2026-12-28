// Creator calls on the `data` branch (docs/data-branch.md): the capture
// workflow publishes there, because a workflow can't satisfy master's required
// check on a pull request it opened itself. Every job that reads the calls
// first brings the newer files into content/creator-calls/.

import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { creatorCallsFileSchema, creatorCallsPath, type CreatorCallsFile } from "../src/lib/creators/calls";
import { commitToDataBranch, type DataBranchOptions } from "./data-branch";

/** The folder on the data branch. */
export const CALLS_FOLDER = "creator-calls";

const parse = (text: string): CreatorCallsFile => creatorCallsFileSchema.parse(JSON.parse(text));
const updated = (file: string): number => (existsSync(file) ? Date.parse(parse(readFileSync(file, "utf8")).updatedAt) : -Infinity);

export interface Pulled {
  copied: string[];
  /** Files left alone because they aren't valid, and why. */
  skipped: string[];
}

/** Copies each gameweek's calls from a checkout of the data branch when they are newer than the ones in `contentDir`. */
export function pullCalls(dataDir: string, contentDir: string): Pulled {
  const from = path.join(dataDir, CALLS_FOLDER);
  const result: Pulled = { copied: [], skipped: [] };
  if (!existsSync(from)) return result;
  for (const season of readdirSync(from).sort()) {
    if (!/^\d{4}-\d{2}$/.test(season)) continue;
    for (const name of readdirSync(path.join(from, season)).filter((n) => n.endsWith(".json")).sort()) {
      const rel = `${season}/${name}`;
      try {
        const text = readFileSync(path.join(from, rel), "utf8");
        const file = parse(text);
        if (creatorCallsPath("", file.season, file.gameweek) !== `/${rel}`) throw new Error(`it holds gameweek ${file.gameweek} of ${file.season}`);
        const target = path.join(contentDir, rel);
        if (Date.parse(file.updatedAt) <= updated(target)) continue;
        mkdirSync(path.dirname(target), { recursive: true });
        writeFileSync(target, text);
        result.copied.push(rel);
      } catch (error) {
        result.skipped.push(`${rel}: ${(error instanceof Error ? error.message : String(error)).replace(/\s+/g, " ").slice(0, 200)}`);
      }
    }
  }
  return result;
}

/** Commits one gameweek's calls to the data branch. Null when the branch already has the same or a newer capture. */
export function publishCalls(options: DataBranchOptions, sourceFile: string): Promise<string | null> {
  const text = readFileSync(sourceFile, "utf8");
  const file = parse(text);
  return commitToDataBranch(options, (dir) => {
    const target = creatorCallsPath(path.join(dir, CALLS_FOLDER), file.season, file.gameweek);
    if (Date.parse(file.updatedAt) <= updated(target)) return null;
    mkdirSync(path.dirname(target), { recursive: true });
    writeFileSync(target, text);
    return `Creator calls: Gameweek ${file.gameweek}`;
  });
}
