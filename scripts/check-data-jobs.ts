// Checks that the scheduled data jobs did their work and opens, edits or
// closes one GitHub issue per problem (data-jobs.ts decides, by the rules of
// freshness-alert.ts). Also writes a short table to the run's summary: each
// job, its last success, what it last kept and what is due next.
//
//   npm run check:data-jobs -- --dry-run                             # say what it finds, change nothing
//   npm run check:data-jobs -- --dry-run --now 2026-12-26T09:00:00Z  # as if it were then
//
// It also starts the clock (docs/clock.md) when that should be running and
// isn't. This is the only workflow it starts.
//
// Two FPL requests (bootstrap-static and fixtures). A problem doesn't fail the run: the issue is the alert. When FPL
// is down or updating nothing can be judged, so nothing changes. The exit
// code is 1 only when the check itself breaks (the data branch or the GitHub
// API can't be read or written).
//
// Options:
//   --dry-run         open, edit and close nothing
//   --now <ISO time>  pretend it is this time (needs --dry-run)
//   --dir <dir>       a checkout of the data branch to read as it is (default: fetched from origin)
//
// Env: GITHUB_TOKEN and GITHUB_REPOSITORY (without them: no issues, pull
// requests or runs, and nothing is alerted), DEFAULT_BRANCH (default master),
// CLOCK (the repository variable: "off" leaves the clock alone).

import { execFileSync } from "node:child_process";
import { appendFileSync, existsSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { parseArgs } from "node:util";
import { creatorCallsPath, DEFAULT_CREATOR_CALLS_DIR } from "../src/lib/creators/calls";
import { DEFAULT_FPL_BASE_URL, clockNeeded, createFplClient, seasonOfEvents, type Bootstrap, type ClockJob, type ClockState } from "../src/lib/fpl";
import { loadRecaps, recapContentDir } from "../src/lib/recaps";
import { countDayDispatches, readSiteDataAt } from "./clock-inputs";
import { CLOCK_WORKFLOW, CLOCK_WORKFLOWS, toClockRuns } from "./clock-runner";
import { CREATOR_CALLS, onDataBranch, RECAPS } from "./content-branch";
import { syncDataBranch } from "./data-branch";
import {
  alertSpecFor,
  checkClock,
  checkCreatorCalls,
  checkDeadlineArchive,
  checkPriceRecord,
  checkRecap,
  nextDue,
  utc,
  type DataJob,
  type JobCheck,
  type KeptRecord,
} from "./data-jobs";
import { listDeadlineArchives, loadDeadlineArchive, loadDeadlineToolsData } from "./deadline-archive-store";
import { decideAlert, findAlertIssue } from "./freshness-alert";
import { applyAlertAction, githubApi, type WorkflowRun } from "./github-api";
import { lastPriceDay } from "./price-record-store";

const WORKFLOWS: Record<ClockJob | "clock", string> = { ...CLOCK_WORKFLOWS, clock: CLOCK_WORKFLOW };

const { values } = parseArgs({
  options: {
    "dry-run": { type: "boolean", default: false },
    now: { type: "string" },
    dir: { type: "string" },
  },
});
const dryRun = values["dry-run"];

function writeSummary(text: string): void {
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `### Data jobs\n\n${text}\n`);
}

function keptRecord(dir: string, season: string, gameweek: number): KeptRecord {
  let tools = false;
  try {
    tools = loadDeadlineToolsData(season, gameweek, dir) !== null;
  } catch (error) {
    console.log(error instanceof Error ? error.message : String(error));
  }
  try {
    return { record: loadDeadlineArchive(season, gameweek, dir), tools };
  } catch (error) {
    return { record: null, unreadable: error instanceof Error ? error.message : String(error), tools };
  }
}

async function main(): Promise<void> {
  const now = values.now ? new Date(values.now) : new Date();
  if (Number.isNaN(now.getTime())) throw new Error(`--now must be an ISO time (got "${values.now}").`);
  if (values.now && !dryRun) throw new Error("--now needs --dry-run.");

  const client = createFplClient({ baseUrl: process.env.FPL_BASE_URL || DEFAULT_FPL_BASE_URL });
  let bootstrap: Bootstrap;
  try {
    bootstrap = await client.getBootstrap();
  } catch (error) {
    // The freshness check alerts when this goes on for long.
    const message = `FPL can't be read, so nothing was checked and no issue was changed: ${error instanceof Error ? error.message : String(error)}`;
    console.log(process.env.GITHUB_ACTIONS ? `::warning title=Data jobs::${message}` : message);
    writeSummary(message);
    return;
  }
  const { events } = bootstrap;
  const season = seasonOfEvents(events);
  if (!season) {
    console.log("FPL lists no season yet: nothing to check.");
    writeSummary("FPL lists no season yet: nothing to check.");
    return;
  }

  let dir = values.dir && path.resolve(values.dir);
  if (!dir) {
    dir = path.join(mkdtempSync(path.join(tmpdir(), "data-branch-")), "data");
    const checkout = dir;
    syncDataBranch({ repo: process.cwd(), dir: checkout });
    process.on("exit", () => execFileSync("git", ["worktree", "remove", "--force", checkout], { stdio: "ignore" }));
  }

  const { GITHUB_TOKEN: token, GITHUB_REPOSITORY: repo } = process.env;
  const branch = process.env.DEFAULT_BRANCH || "master";
  const github = token && repo ? githubApi(repo, token) : null;
  // Pull requests are in the same list as issues.
  const open = github ? await github.listOpen() : [];
  const openPulls = open.filter((i) => i.pull_request).map((i) => i.title.trim());
  const runs = {} as Record<keyof typeof WORKFLOWS, WorkflowRun[]>;
  for (const [job, file] of Object.entries(WORKFLOWS) as [keyof typeof WORKFLOWS, string][]) {
    // A workflow that isn't on the default branch yet has no runs to list.
    runs[job] = github ? await github.runs(file, branch).catch((error) => (console.log(`${file}: ${(error as Error).message}`), [])) : [];
  }
  const priceWorkflowCreatedAt = github ? await github.workflowCreatedAt(WORKFLOWS.prices).catch(() => null) : null;

  const lastDay = lastPriceDay(season, undefined, dir)?.date ?? null;
  const recaps = loadRecaps(recapContentDir());
  const callsPublished = (gameweek: number) => 
    existsSync(creatorCallsPath(path.resolve(DEFAULT_CREATOR_CALLS_DIR), season, gameweek)) || onDataBranch(CREATOR_CALLS, dir, season, gameweek);
  const recapPublished = (gameweek: number) => recaps.some((r) => r.season === season && r.gameweek === gameweek) || onDataBranch(RECAPS, dir, season, gameweek);

  // The clock: is this a window it should be up for?
  const fixtures = await client.getFixtures().catch(() => null);
  const clockState: ClockState = { dataAt: await readSiteDataAt().catch(() => null), runs: Object.fromEntries(Object.keys(CLOCK_WORKFLOWS).map((job) => [job, toClockRuns(runs[job as ClockJob])])) };
  const game = fixtures && { events, fixtures };
  const workflowState = github ? await github.workflowState(CLOCK_WORKFLOW).catch(() => "missing") : "missing";
  const clock = checkClock({
    now,
    needed: game !== null && clockNeeded(game, clockState, now),
    off: process.env.CLOCK?.trim().toLowerCase() === "off" ? "the repository variable CLOCK says so" : workflowState !== "active" ? `its workflow is ${workflowState.replace("_", " ")}` : null,
    runs: runs.clock,
    dispatches: github ? await countDayDispatches(github, branch, now) : 0,
  });

  const checks: Record<DataJob, JobCheck> = {
    archive: checkDeadlineArchive({
      events,
      now,
      kept: (gameweek) => keptRecord(dir, season, gameweek),
      running: runs.archive.some((r) => r.status !== "completed"),
    }),
    prices: checkPriceRecord({ events, now, lastDay, workflowCreatedAt: priceWorkflowCreatedAt }),
    creators: checkCreatorCalls({ events, now, published: callsPublished, openPulls }),
    recap: await checkRecap({
      events,
      now,
      published: recapPublished,
      openPulls,
      lastKickoff: async (gameweek) => {
        const kickoffs = (fixtures ?? (await client.getFixtures())).filter((f) => f.event === gameweek && f.kickoff_time).map((f) => Date.parse(f.kickoff_time!));
        return kickoffs.length ? new Date(Math.max(...kickoffs)) : null;
      },
    }),
    clock,
  };

  // ─── Issues ───
  const runUrl = `${process.env.GITHUB_SERVER_URL || "https://github.com"}/${repo ?? ""}/actions/runs/${process.env.GITHUB_RUN_ID ?? ""}`;
  const failures: string[] = [];
  for (const [job, check] of Object.entries(checks) as [DataJob, JobCheck][]) {
    console.log(`${check.ok ? "OK" : "PROBLEM"} ${job}: ${check.message}`);
    const spec = alertSpecFor(job, check);
    const action = decideAlert({ ok: check.ok, message: check.message, ...(check.lapsed ? { offSeason: true } : {}) }, findAlertIssue(open, spec.title), runUrl, now, spec);
    if (action.kind === "none") continue;
    if (dryRun || !github) {
      console.log(`Would ${action.kind} the issue "${spec.title}"${action.kind === "update" && !action.comment ? " (its text only)" : ""}:\n${action.body}\n`);
      continue;
    }
    try {
      await applyAlertAction(github, action);
    } catch (error) {
      // One issue failing mustn't keep the others from being raised.
      failures.push(`${spec.title}: ${(error as Error).message}`);
    }
  }

  if (clock.restart) {
    if (dryRun || !github) console.log("Would start the clock.");
    else await github.dispatch(CLOCK_WORKFLOW, branch).then(
      () => console.log("Started the clock."),
      (error) => failures.push(`Starting the clock: ${(error as Error).message}`),
    );
  }

  // ─── Summary ───
  const lastSuccess = (list: WorkflowRun[]) => {
    const run = list.find((r) => r.conclusion === "success");
    return run ? `[${utc(run.updated_at)}](${run.html_url})` : "none seen";
  };
  const due = nextDue(events, now, lastDay);
  const lastArchive = listDeadlineArchives(season, dir).at(-1);
  const archived = lastArchive ? keptRecord(dir, season, lastArchive) : null;
  const calls = events.map((e) => e.id).filter(callsPublished).at(-1);
  const recap = events.map((e) => e.id).filter(recapPublished).at(-1);
  const row = (job: Exclude<DataJob, "clock">, name: string, kept: string) =>
    `| ${checks[job].ok ? "✅" : "⚠️"} ${name} | ${lastSuccess(runs[job])} | ${kept} | ${due[job]} |`;
  const table = [
    "| Job | Last successful run | Newest kept | Due next |",
    "| --- | --- | --- | --- |",
    row("archive", "Deadline archive", archived?.record ? `GW${lastArchive}, captured ${utc(archived.record.generatedAt)}` : "nothing"),
    row("prices", "Price record", lastDay ?? "nothing"),
    row("creators", "Creator calls", calls ? `GW${calls}` : "nothing"),
    row("recap", "Recap", recap ? `GW${recap}` : "nothing"),
    `| Deploy | ${lastSuccess(runs.deploy)} | see [Site freshness](https://fantasyplstats.com/health.json) | within 2 hours |`,
    `| ${clock.ok ? "✅" : "⚠️"} Clock | ${lastSuccess(runs.clock)} | ${clock.message}${clock.restart ? " Started." : ""} | [around deadlines and matches](https://github.com/${repo ?? ""}/blob/${branch}/docs/clock.md) |`,
  ].join("\n");
  const notes = Object.values(checks).filter((c) => !c.ok).map((c) => `- ⚠️ ${c.message} ${c.advice}`);
  const summary = [`Checked ${utc(now)}${dryRun ? " (dry run: no issue was changed)" : ""}.`, table, ...(notes.length ? [notes.join("\n")] : [])].join("\n\n");
  console.log(`\n${summary}`);
  writeSummary(summary);

  if (failures.length) throw new Error(`Couldn't update every issue. ${failures.join("; ")}`);
}

main().catch((error) => {
  const message = error instanceof Error ? error.message : String(error);
  console.error(process.env.GITHUB_ACTIONS ? `::error::Data jobs check failed: ${message}` : `Data jobs check failed: ${message}`);
  process.exitCode = 1;
});
