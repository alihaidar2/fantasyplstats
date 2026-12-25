// Keeps what FPL shows before the next deadline (docs/deadline-archive.md).
//
//   npm run archive:deadline                       # capture if one is due
//   npm run archive:deadline -- --force            # capture now
//   npm run archive:deadline -- --force --dry-run  # show the record, write nothing
//
// Two FPL requests at most: bootstrap-static, and fixtures only when a capture
// is due. The record goes to <dir>/deadlines/<season>/gw<NN>.json, where <dir>
// is a checkout of the `data` branch, with the site's own tools data from the
// same capture beside it (gw<NN>-tools.json). Run it as often as you like: before the
// deadline each capture replaces the gameweek's record and keeps its earlier
// captures of the fast-moving figures; after the deadline it writes nothing.
//
// Options:
//   --dir <dir>            the data branch checkout (default DEADLINE_ARCHIVE_DIR, or .data/deadline-archive)
//   --force                capture now, even when no capture is due (never after the deadline)
//   --dry-run              write nothing
//   --show <ids>           also print these players' rows (FPL ids, comma-separated)
//   --managers-file <file> the tracked managers' teams (default .data/managers.json; skipped when missing)
//   --calls-dir <dir>      the published creator calls (default content/creator-calls)
//   --snapshot <file>      the deploy's last snapshot (default .data/snapshot.json; skipped when missing)
//   --now <ISO time>       pretend it is this time (for testing the deadline guard)
//
// Exit codes: 0 when it captured or had nothing to do; 1 when something failed
// (FPL unreachable or its data invalid, or a capture that would no longer be a
// view from before the deadline). Under GitHub Actions it sets the outputs
// `status` (captured or skipped), `season`, `gameweek`, `file` (relative to
// --dir) and `again_in_seconds` (empty when the job should end).

import { appendFileSync } from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";
import { DEFAULT_CREATOR_CALLS_DIR, DEFAULT_MANAGER_TEAMS_FILE } from "../src/lib/creators";
import { ARCHIVE_PLAYER_FIELDS, DEFAULT_FPL_BASE_URL, DEFAULT_SNAPSHOT_FILE, createFplClient } from "../src/lib/fpl";
import { deadlineArchiveDir } from "./deadline-archive-store";
import { runDeadlineArchive } from "./deadline-archiver";

const { values } = parseArgs({
  options: {
    dir: { type: "string" },
    force: { type: "boolean", default: false },
    "dry-run": { type: "boolean", default: false },
    show: { type: "string" },
    "managers-file": { type: "string", default: DEFAULT_MANAGER_TEAMS_FILE },
    "calls-dir": { type: "string", default: DEFAULT_CREATOR_CALLS_DIR },
    snapshot: { type: "string", default: DEFAULT_SNAPSHOT_FILE },
    now: { type: "string" },
  },
});

function setOutputs(outputs: Record<string, string | number>): void {
  const file = process.env.GITHUB_OUTPUT;
  if (file) appendFileSync(file, Object.entries(outputs).map(([k, v]) => `${k}=${v}\n`).join(""));
}

const kb = (bytes: number) => `${(bytes / 1024).toFixed(1)} KB`;

async function main(): Promise<void> {
  const dir = deadlineArchiveDir(values.dir);
  let clock = () => new Date();
  if (values.now) {
    const fixed = new Date(values.now);
    if (Number.isNaN(fixed.getTime())) throw new Error(`--now must be an ISO time, like 2026-12-26T11:00:01Z (got "${values.now}").`);
    clock = () => fixed;
    console.log(`Pretending it is ${fixed.toISOString()}.`);
  }
  const actions = Boolean(process.env.GITHUB_ACTIONS);

  const result = await runDeadlineArchive({
    client: createFplClient({ baseUrl: process.env.FPL_BASE_URL || DEFAULT_FPL_BASE_URL }),
    clock,
    dir,
    dryRun: values["dry-run"],
    force: values.force,
    managersFile: path.resolve(values["managers-file"]!),
    callsDir: path.resolve(values["calls-dir"]!),
    snapshotFile: path.resolve(values.snapshot!),
    log: (line) => console.log(line),
    warn: (line) => console.log(actions ? `::warning::${line}` : `Warning: ${line}`),
  });

  const outputs: Record<string, string | number> = { status: result.status, again_in_seconds: result.againInSeconds ?? "" };
  if (result.season) outputs.season = result.season;
  if (result.gameweek) outputs.gameweek = result.gameweek;

  if (result.status === "skipped") {
    console.log(`Nothing written. ${result.reason}`);
    setOutputs(outputs);
    return;
  }

  const archive = result.archive!;
  outputs.file = path.relative(dir, result.file!);
  console.log(
    `${values["dry-run"] ? "Would write" : "Wrote"} ${result.file}: gameweek ${archive.gameweek} (${archive.season}), read at ${archive.generatedAt}, deadline ${archive.deadline}.`,
  );
  console.log(`Size: ${kb(result.bytes!)} as written, ${kb(result.gzipBytes!)} gzipped.`);
  console.log(
    `${archive.players.length} players, ${archive.teams.length} clubs, ${archive.fixtures.length} fixtures to come ` +
      `(${archive.fixtures.filter((f) => f.event === archive.gameweek).length} this gameweek); ` +
      `tracked managers: ${archive.managers ? `${archive.managers.managers} (gameweek ${archive.managers.gameweek} squads)` : "none"}; ` +
      `creator calls: ${archive.creators ? archive.creators.calls : "none"}.`,
  );
  console.log(
    result.tools
      ? `Tools data: ${path.relative(dir, result.toolsFile!)}, ${kb(result.toolsBytes!)} as written, ${kb(result.toolsGzipBytes!)} gzipped ` +
          `(${result.tools.players.length} players, gameweeks ${result.tools.gameweeks.join(", ")}, elite ownership: ${result.tools.elite ? "yes" : "no"}).`
      : "Tools data: none.",
  );
  console.log(
    archive.projections
      ? `Projections: ${archive.players.filter((p) => p.xPts !== null).length} players (model ${archive.projections.model}, match histories from ${archive.projections.historyAt}).`
      : "Projections: none in this capture (see the warning above).",
  );
  console.log(`Earlier captures kept: ${archive.series.map((c) => `${c.slot}h (${c.at})`).join(", ") || "none"}.`);
  if (values.show) {
    console.log(`Player fields (${ARCHIVE_PLAYER_FIELDS.length}): ${ARCHIVE_PLAYER_FIELDS.join(", ")}`);
    const wanted = new Set(values.show.split(",").map((s) => Number(s.trim())));
    for (const player of archive.players.filter((p) => wanted.has(p.id))) {
      console.log(JSON.stringify(ARCHIVE_PLAYER_FIELDS.map((field) => player[field])));
    }
  }
  if (result.againInSeconds !== null) console.log(`Next capture in ${Math.round(result.againInSeconds / 60)} minutes.`);
  setOutputs(outputs);
}

main().catch((error) => {
  const message = error instanceof Error ? error.message : String(error);
  console.error(process.env.GITHUB_ACTIONS ? `::error::Deadline archive failed: ${message}` : `Deadline archive failed: ${message}`);
  process.exitCode = 1;
});
