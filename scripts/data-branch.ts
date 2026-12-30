// Writes to the `data` branch (docs/data-branch.md) from a workflow, so that
// two jobs pushing at once can't lose each other's commits: every attempt
// starts from the branch's newest commit, the push is never forced, and a
// refused one (someone else pushed first) starts again from the new tip.
//
// The deadline archive does the same from its own workflow file, in bash. That
// one was written first and is left alone; anything new should use this.

import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

export const DATA_BRANCH = "data";
export const PUSH_ATTEMPTS = 5;

const PRICES_LINE =
  "- `prices/<season>/<YYYY-MM>.json`: every player's price after each night's changes, written by the Price record workflow.";
const TOP_MANAGERS_LINE =
  "- `top-managers/<season>/gw<NN>.json`: how many of the top 1,000 and proven managers own, start, captain, buy and sell each player, written by the Top managers workflow. Counts only.";
const CREATOR_CALLS_LINE =
  "- `creator-calls/<season>/gw<NN>.json`: what FPL creators said before each deadline, written by the Creator calls workflow. The site publishes the newer of this and `content/creator-calls/` on `master`.";
const RECAPS_LINE =
  "- `recaps/<season>/gw<NN>.json`: the AI recap of each gameweek, written by the Recap workflow. The site publishes the newer of this and `content/recaps/` on `master`.";
const README_LINES = [
  "# fantasyplstats data",
  "",
  "Data kept by workflows, not code. This branch shares no history with `master`, is never merged and is never deployed.",
  "",
  "- `deadlines/<season>/gw<NN>.json`: what FPL showed before each gameweek's deadline, written by the Deadline archive workflow. See `docs/deadline-archive.md` on `master`.",
  PRICES_LINE,
  TOP_MANAGERS_LINE,
  CREATOR_CALLS_LINE,
  RECAPS_LINE,
  "",
  "`docs/data-branch.md` on `master` describes everything here. Don't edit these files by hand or rewrite this branch's history: each commit is one capture.",
  "",
];

export interface DataBranchOptions {
  /** The repository's checkout, whose `origin` is pushed to. */
  repo: string;
  /** Where to check the data branch out, beside the code. Whatever is there and uncommitted is thrown away. */
  dir: string;
  branch?: string;
  log?: (line: string) => void;
  sleep?: (ms: number) => Promise<void>;
}

function git(cwd: string, args: string[]): string {
  return execFileSync("git", ["-C", cwd, ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
}

const reasonOf = (error: unknown) => {
  const stderr = (error as { stderr?: unknown }).stderr;
  return (typeof stderr === "string" && stderr.trim()) || (error instanceof Error ? error.message : String(error));
};

/** Whether origin has the branch. Throws when origin can't be asked. */
function branchExists(repo: string, branch: string): boolean {
  try {
    git(repo, ["ls-remote", "--exit-code", "--heads", "origin", `refs/heads/${branch}`]);
    return true;
  } catch (error) {
    if ((error as { status?: number }).status === 2) return false;
    throw new Error(`Couldn't reach the repository to look for the ${branch} branch: ${reasonOf(error)}`);
  }
}

/** Brings `dir` to the branch's newest commit, or to an empty branch of that name when there is none yet. */
export function syncDataBranch({ repo, dir, branch = DATA_BRANCH }: DataBranchOptions): void {
  if (branchExists(repo, branch)) {
    git(repo, ["fetch", "-q", "--no-tags", "--depth=1", "origin", `+refs/heads/${branch}:refs/remotes/origin/${branch}`]);
    if (existsSync(dir)) {
      git(dir, ["checkout", "-q", "--force", "--detach", `origin/${branch}`]);
      git(dir, ["clean", "-fdq"]);
    } else {
      git(repo, ["worktree", "add", "-q", "--detach", dir, `origin/${branch}`]);
    }
  } else if (!existsSync(dir)) {
    git(repo, ["worktree", "add", "-q", "--detach", dir]);
    git(dir, ["checkout", "-q", "--orphan", `${branch}-first-commit`]);
    git(dir, ["rm", "-rfq", "."]);
  }
}

/** Says what each folder is in the branch's README, once. */
function describeInReadme(dir: string): void {
  const file = path.join(dir, "README.md");
  if (existsSync(file)) {
    const text = readFileSync(file, "utf8");
    if (["`prices/", "`top-managers/", "`creator-calls/", "`recaps/"].every((folder) => text.includes(folder))) return;
  }
  writeFileSync(file, README_LINES.join("\n"));
}

/**
 * Runs `write` on an up-to-date checkout and pushes what it changed. `write`
 * is called again for each attempt, on the branch as it then stands, and
 * returns the commit's message, or null when there is nothing to write.
 * Returns the new commit, or null when nothing changed.
 */
export async function commitToDataBranch(options: DataBranchOptions, write: (dir: string) => string | null): Promise<string | null> {
  const { dir, branch = DATA_BRANCH, log = () => {}, sleep = (ms) => new Promise((r) => setTimeout(r, ms)) } = options;
  let refused = "";
  for (let attempt = 1; attempt <= PUSH_ATTEMPTS; attempt++) {
    syncDataBranch(options);
    const message = write(dir);
    if (message === null) return null;
    describeInReadme(dir);
    git(dir, ["add", "-A"]);
    if (git(dir, ["status", "--porcelain"]) === "") return null;
    git(dir, ["commit", "-q", "-m", message]);
    try {
      git(dir, ["push", "-q", "origin", `HEAD:refs/heads/${branch}`]);
      return git(dir, ["rev-parse", "--short", "HEAD"]);
    } catch (error) {
      refused = reasonOf(error);
      log(`The push to ${branch} was refused (attempt ${attempt} of ${PUSH_ATTEMPTS}): ${refused.split("\n")[0]}`);
      if (attempt < PUSH_ATTEMPTS) await sleep(attempt * 5_000);
    }
  }
  throw new Error(
    `Couldn't push to the ${branch} branch. If a ruleset protects it, let GitHub Actions push to it; also check Settings → Actions → General → Workflow permissions. ${refused}`,
  );
}
