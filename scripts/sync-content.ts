// Moves creator calls and recaps between the `data` branch and content/
// (scripts/content-branch.ts).
//
//   npm run content:sync                      # bring newer files from the data branch into content/
//   npm run content:sync -- --publish <file>  # commit one gameweek's file to the data branch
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
import { CONTENT_KINDS, publishContent, pullContent } from "./content-branch";
import { syncDataBranch } from "./data-branch";

const { values } = parseArgs({ options: { publish: { type: "string" }, dir: { type: "string" } } });
const warn = (line: string) => console.log(process.env.GITHUB_ACTIONS ? `::warning::${line}` : line);

async function main(): Promise<void> {
  const repo = process.cwd();
  const dir = values.dir ? path.resolve(values.dir) : path.join(mkdtempSync(path.join(tmpdir(), "data-branch-")), "data");
  try {
    if (values.publish) {
      if (values.dir) throw new Error("--publish makes its own checkout: leave --dir out.");
      const file = path.resolve(values.publish);
      const kind = CONTENT_KINDS.find((k) => file.startsWith(path.resolve(k.contentDir) + path.sep));
      if (!kind) throw new Error(`${values.publish} is in neither ${CONTENT_KINDS.map((k) => k.contentDir).join(" nor ")}.`);
      const commit = await publishContent(kind, { repo, dir, log: warn }, file);
      console.log(commit ? `Published ${values.publish} to the data branch (${commit}).` : "The data branch already has this file, or a newer one.");
      return;
    }
    if (!values.dir) syncDataBranch({ repo, dir });
    for (const kind of CONTENT_KINDS) {
      const { copied, skipped } = pullContent(kind, dir, path.resolve(kind.contentDir));
      for (const line of skipped) warn(`Skipped ${kind.folder}/${line}`);
      console.log(copied.length ? `Newer ${kind.folder}: ${copied.join(", ")}.` : `No newer ${kind.folder} on the data branch.`);
    }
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
  console.error(process.env.GITHUB_ACTIONS ? `::error::Content sync failed: ${message}` : `Content sync failed: ${message}`);
  process.exitCode = 1;
});
