// Moves creator calls between the `data` branch and content/creator-calls/
// (scripts/creator-calls-branch.ts).
//
//   npm run creators:sync                      # bring newer calls from the data branch into content/
//   npm run creators:sync -- --publish <file>  # commit one gameweek's file to the data branch
//
// Options:
//   --dir <dir>  a checkout of the data branch to read as it is (default: fetched from origin)
//
// Exit code 1 when the branch can't be read or written. A file that isn't
// valid is skipped with a warning, so it never stops a deploy.

import { execFileSync } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { parseArgs } from "node:util";
import { DEFAULT_CREATOR_CALLS_DIR } from "../src/lib/creators/calls";
import { publishCalls, pullCalls } from "./creator-calls-branch";
import { syncDataBranch } from "./data-branch";

const { values } = parseArgs({ options: { publish: { type: "string" }, dir: { type: "string" } } });
const warn = (line: string) => console.log(process.env.GITHUB_ACTIONS ? `::warning::${line}` : line);

async function main(): Promise<void> {
  const repo = process.cwd();
  const dir = values.dir ? path.resolve(values.dir) : path.join(mkdtempSync(path.join(tmpdir(), "data-branch-")), "data");
  try {
    if (values.publish) {
      if (values.dir) throw new Error("--publish makes its own checkout: leave --dir out.");
      const commit = await publishCalls({ repo, dir, log: warn }, values.publish);
      console.log(commit ? `Published ${values.publish} to the data branch (${commit}).` : "The data branch already has these calls, or newer ones.");
      return;
    }
    if (!values.dir) syncDataBranch({ repo, dir });
    const { copied, skipped } = pullCalls(dir, path.resolve(DEFAULT_CREATOR_CALLS_DIR));
    for (const line of skipped) warn(`Creator calls skipped: ${line}`);
    console.log(copied.length ? `Newer creator calls: ${copied.join(", ")}.` : "No newer creator calls on the data branch.");
  } finally {
    if (!values.dir) {
      try {
        execFileSync("git", ["worktree", "remove", "--force", dir], { stdio: "ignore" });
      } catch {
        // There was no checkout to remove.
      }
    }
  }
}

main().catch((error) => {
  const message = error instanceof Error ? error.message : String(error);
  console.error(process.env.GITHUB_ACTIONS ? `::error::Creator calls sync failed: ${message}` : `Creator calls sync failed: ${message}`);
  process.exitCode = 1;
});
