// Records the day's FPL prices on the `data` branch (docs/data-branch.md).
//
//   npm run record:prices -- --dry-run   # show the record, write and push nothing
//   npm run record:prices                # what the workflow runs: commit and push
//
// One FPL request (bootstrap-static), and none when the day is already kept.
// It checks the data branch out in its own folder, adds the day to
// prices/<season>/<YYYY-MM>.json and pushes, starting again from the newest
// commit if the push is refused.
//
// Options:
//   --dry-run         write and push nothing
//   --force           read FPL even when the day is kept (only a fuller read replaces it)
//   --dir <dir>       where to check the data branch out (default: a new temporary folder)
//   --now <ISO time>  pretend it is this time (testing only: use it with --dry-run)
//
// Exit code 1 when FPL or the branch couldn't be read or written.

import { execFileSync } from "node:child_process";
import { appendFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { parseArgs } from "node:util";
import { gzipSync } from "node:zlib";
import { DEFAULT_FPL_BASE_URL, createFplClient } from "../src/lib/fpl";
import { recordPrices } from "./price-recorder";

const { values } = parseArgs({
  options: {
    "dry-run": { type: "boolean", default: false },
    force: { type: "boolean", default: false },
    dir: { type: "string" },
    now: { type: "string" },
  },
});

const kb = (text: string | Buffer) => `${(Buffer.byteLength(text) / 1024).toFixed(1)} KB`;

async function main(): Promise<void> {
  let clock = () => new Date();
  if (values.now) {
    const fixed = new Date(values.now);
    if (Number.isNaN(fixed.getTime())) throw new Error(`--now must be an ISO time (got "${values.now}").`);
    if (!values["dry-run"]) throw new Error("--now needs --dry-run: a record must carry the time it was really made.");
    clock = () => fixed;
  }
  const dir = values.dir ? path.resolve(values.dir) : path.join(mkdtempSync(path.join(tmpdir(), "data-branch-")), "data");
  const { status, reason, write, commit } = await recordPrices({
    client: createFplClient({ baseUrl: process.env.FPL_BASE_URL || DEFAULT_FPL_BASE_URL }),
    clock,
    dryRun: values["dry-run"],
    force: values.force,
    branch: {
      repo: process.cwd(),
      dir,
      log: (line) => console.log(process.env.GITHUB_ACTIONS ? `::warning::${line}` : line),
    },
  });

  // The temporary checkout has done its job.
  if (!values.dir) execFileSync("git", ["worktree", "remove", "--force", dir], { stdio: "ignore" });

  const lines: string[] = [];
  if (status === "skipped") lines.push(`Nothing written. ${reason}`);
  else if (write?.text) {
    const { day } = write;
    const names = day.changes.map((c) => `${c.id}: ${c.from / 10} → ${c.to / 10}`);
    lines.push(
      `${values["dry-run"] ? "Would write" : "Wrote"} ${day.date} to ${write.file}, read at ${day.at}${commit ? ` (${commit})` : ""}.`,
      `${day.players.length} players, transfers for gameweek ${day.gameweek ?? "none"}; ${day.locked.length} price-locked, ${day.calibrating.length} calibrating.`,
      day.since ? `${day.changes.length} price changes since ${day.since}${names.length ? ` (player id: from → to): ${names.join(", ")}` : ""}.` : "The season's first record: nothing to compare with yet.",
      `The month's file: ${kb(write.text)} as written, ${kb(gzipSync(write.text))} gzipped.`,
    );
  }
  console.log(lines.join("\n"));
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `### Price record\n\n${lines.join("\n\n")}\n`);
}

main().catch((error) => {
  const message = error instanceof Error ? error.message : String(error);
  console.error(process.env.GITHUB_ACTIONS ? `::error::Price record failed: ${message}` : `Price record failed: ${message}`);
  process.exitCode = 1;
});
