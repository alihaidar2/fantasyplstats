// Creator calls and recaps on the `data` branch (docs/data-branch.md): their
// workflows publish there, because a workflow can't satisfy master's required
// check on a pull request it opened itself. Every job that reads them first
// brings the newer files into content/.

import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { creatorCallsFileSchema, DEFAULT_CREATOR_CALLS_DIR } from "../src/lib/creators/calls";
import { DEFAULT_RECAP_DIR, readRecapFile } from "../src/lib/recaps";
import { commitToDataBranch, type DataBranchOptions } from "./data-branch";

interface Published {
  season: string;
  gameweek: number;
  /** When it was written: the newer of two copies is used. */
  at: number;
}

export interface ContentKind {
  /** The folder on the data branch. */
  folder: string;
  /** The folder in the repository. */
  contentDir: string;
  /** The commit's message. */
  title: (gameweek: number) => string;
  /** Reads and validates <dir>/<rel>. Throws when the site would refuse it. */
  read: (dir: string, rel: string) => Published;
}

export const CREATOR_CALLS: ContentKind = {
  folder: "creator-calls",
  contentDir: DEFAULT_CREATOR_CALLS_DIR,
  title: (gameweek) => `Creator calls: Gameweek ${gameweek}`,
  read(dir, rel) {
    const file = creatorCallsFileSchema.parse(JSON.parse(readFileSync(path.join(dir, rel), "utf8")));
    return { season: file.season, gameweek: file.gameweek, at: Date.parse(file.updatedAt) };
  },
};

export const RECAPS: ContentKind = {
  folder: "recaps",
  contentDir: DEFAULT_RECAP_DIR,
  title: (gameweek) => `Recap: Gameweek ${gameweek}`,
  read(dir, rel) {
    const result = readRecapFile(dir, rel);
    if ("problems" in result) throw new Error(result.problems.join("; "));
    const { season, gameweek, generatedAt } = result.recap;
    return { season, gameweek, at: Date.parse(generatedAt) };
  },
};

export const CONTENT_KINDS: readonly ContentKind[] = [CREATOR_CALLS, RECAPS];

const relOf = ({ season, gameweek }: Pick<Published, "season" | "gameweek">) => `${season}/gw${String(gameweek).padStart(2, "0")}.json`;

/** Whether the data branch's checkout has this gameweek's file, and the site would use it. */
export const onDataBranch = (kind: ContentKind, dataDir: string, season: string, gameweek: number): boolean =>
  writtenAt(kind, path.join(dataDir, kind.folder), relOf({ season, gameweek })) > -Infinity;

function read(kind: ContentKind, dir: string, rel: string): Published {
  const file = kind.read(dir, rel);
  if (relOf(file) !== rel) throw new Error(`it holds gameweek ${file.gameweek} of ${file.season}`);
  return file;
}

/** When the file there was written. A missing or invalid one is older than any, so a good one can replace it. */
function writtenAt(kind: ContentKind, dir: string, rel: string): number {
  if (!existsSync(path.join(dir, rel))) return -Infinity;
  try {
    return read(kind, dir, rel).at;
  } catch {
    return -Infinity;
  }
}

function copy(from: string, to: string): void {
  mkdirSync(path.dirname(to), { recursive: true });
  writeFileSync(to, readFileSync(from));
}

export interface Pulled {
  copied: string[];
  /** Files left alone because they aren't valid, and why. */
  skipped: string[];
}

/** Copies each gameweek's file from a checkout of the data branch when it is newer than the one in `contentDir`. */
export function pullContent(kind: ContentKind, dataDir: string, contentDir: string): Pulled {
  const from = path.join(dataDir, kind.folder);
  const result: Pulled = { copied: [], skipped: [] };
  if (!existsSync(from)) return result;
  for (const season of readdirSync(from).sort()) {
    if (!/^\d{4}-\d{2}$/.test(season)) continue;
    for (const name of readdirSync(path.join(from, season)).filter((n) => n.endsWith(".json")).sort()) {
      const rel = `${season}/${name}`;
      try {
        if (read(kind, from, rel).at <= writtenAt(kind, contentDir, rel)) continue;
        copy(path.join(from, rel), path.join(contentDir, rel));
        result.copied.push(rel);
      } catch (error) {
        result.skipped.push(`${rel}: ${(error instanceof Error ? error.message : String(error)).replace(/\s+/g, " ").slice(0, 200)}`);
      }
    }
  }
  return result;
}

/** Commits one gameweek's file to the data branch. Null when the branch already has the same or a newer one. */
export async function publishContent(kind: ContentKind, options: DataBranchOptions, sourceFile: string): Promise<string | null> {
  const root = path.dirname(path.dirname(path.resolve(sourceFile)));
  const rel = path.relative(root, path.resolve(sourceFile)).split(path.sep).join("/");
  const file = read(kind, root, rel);
  return commitToDataBranch(options, (dir) => {
    const folder = path.join(dir, kind.folder);
    if (file.at <= writtenAt(kind, folder, rel)) return null;
    copy(sourceFile, path.join(folder, rel));
    return kind.title(file.gameweek);
  });
}
