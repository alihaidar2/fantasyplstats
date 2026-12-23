// Counts what the top 1,000 managers and the proven managers own, captain and
// change in a gameweek, and keeps only the counts (docs/top-managers.md).
//
//   npm run fetch:top-managers                  # whatever is due: capture, prepare or nothing
//   npm run fetch:top-managers -- --sample 25   # a cheap check: 25 teams a group, writes nothing
//
// Two things can be due. After a deadline: read both groups' teams, once, and
// write <dir>/top-managers/<season>/gw<NN>.json (about 2,700 requests). Once
// a gameweek has settled: note who the top 1,000 are going into the next (20
// requests). The proven list is found once a season (2,500 requests).
// Anything else is one request (bootstrap-static) and an exit.
//
// Options:
//   --dir <dir>       the data branch checkout (default DEADLINE_ARCHIVE_DIR, or .data/deadline-archive)
//   --push            fetch the data branch into --dir first, then commit and push what was written (the workflow's way)
//   --members <file>  the groups' entry ids: working state, never published (default .data/top-managers-members.json)
//   --per-second <n>  requests started a second at most (default 5; also never more than 5 at once)
//   --force           capture the latest gameweek again
//   --dry-run         read everything, write nothing
//   --sample <n>      read only n teams a group, write nothing
//
// Exit codes: 0 when it did what was due or nothing was; 1 when FPL failed,
// refused, or too few teams could be read (nothing is written then).
// Under GitHub Actions it sets `status`, `season`, `gameweek` and `members_changed`.

import { appendFileSync, mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";
import { gzipSync } from "node:zlib";
import { createFplClient, DEFAULT_FPL_BASE_URL } from "../src/lib/fpl";
import { commitToDataBranch, syncDataBranch } from "./data-branch";
import { deadlineArchiveDir } from "./deadline-archive-store";
import { politeFetch, runTopManagers } from "./top-managers-run";

const { values } = parseArgs({
  options: {
    dir: { type: "string" },
    push: { type: "boolean", default: false },
    members: { type: "string", default: ".data/top-managers-members.json" },
    "per-second": { type: "string", default: "5" },
    force: { type: "boolean", default: false },
    "dry-run": { type: "boolean", default: false },
    sample: { type: "string" },
  },
});

const positive = (name: string, text: string) => {
  const n = Number(text);
  if (!(n > 0)) throw new Error(`--${name} must be a positive number (got "${text}").`);
  return n;
};

async function main(): Promise<void> {
  const actions = Boolean(process.env.GITHUB_ACTIONS);
  const started = Date.now();
  const dir = deadlineArchiveDir(values.dir);
  const push = values.push && !values["dry-run"] && !values.sample;
  const branch = { repo: process.cwd(), dir, log: (line: string) => console.log(actions ? `::warning::${line}` : line) };
  if (values.push) syncDataBranch(branch);
  const fetch = politeFetch(Math.min(5, positive("per-second", values["per-second"]!)));
  const result = await runTopManagers({
    client: createFplClient({ baseUrl: process.env.FPL_BASE_URL || DEFAULT_FPL_BASE_URL, fetch }),
    clock: () => new Date(),
    dir,
    membersFile: path.resolve(values.members!),
    force: values.force,
    dryRun: values["dry-run"],
    sample: values.sample ? Math.floor(positive("sample", values.sample)) : undefined,
    log: (line) => console.log(line),
    warn: (line) => console.log(actions ? `::warning::${line}` : `Warning: ${line}`),
  });

  const wrote = values["dry-run"] || values.sample ? "Would write" : "Wrote";
  for (const file of result.files) {
    console.log(`${wrote} ${file.path}: ${(file.text.length / 1024).toFixed(1)} KB, ${(gzipSync(file.text).length / 1024).toFixed(1)} KB gzipped.`);
  }
  for (const group of result.file?.groups ?? []) {
    console.log(
      `${group.id}: ${group.teams} teams (${group.missing} missing), ranks from ${group.ranked}, ${group.movers} with known transfers, ${group.players.length} players, chips ${JSON.stringify(group.chips)}.`,
    );
  }
  if (result.status !== "captured") console.log(result.reason);
  console.log(`${fetch.requests()} requests in ${Math.round((Date.now() - started) / 1000)} seconds.`);
  if (push && result.status === "captured") {
    // The counts are put on the branch's newest commit, however many tries it takes: FPL isn't asked again.
    const commit = await commitToDataBranch(branch, (to) => {
      for (const file of result.files) {
        mkdirSync(path.dirname(path.join(to, file.path)), { recursive: true });
        writeFileSync(path.join(to, file.path), file.text);
      }
      return `Gameweek ${result.gameweek}: top managers counted`;
    });
    console.log(commit ? `Pushed to the data branch (${commit}).` : "The data branch already has these counts.");
  }
  if (process.env.GITHUB_OUTPUT) {
    const outputs = { status: result.status, season: result.season ?? "", gameweek: result.gameweek ?? "", members_changed: result.membersChanged };
    appendFileSync(process.env.GITHUB_OUTPUT, Object.entries(outputs).map(([k, v]) => `${k}=${v}\n`).join(""));
  }
}

main().catch((error) => {
  const message = error instanceof Error ? error.message : String(error);
  console.error(process.env.GITHUB_ACTIONS ? `::error::Top managers failed: ${message}` : `Top managers failed: ${message}`);
  // Requests still queued would go on for minutes: end them with the run.
  process.exit(1);
});
