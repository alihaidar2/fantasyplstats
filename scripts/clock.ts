// The clock: starts the other workflows when they are due, while something
// timed is near (.github/workflows/clock.yml, docs/clock.md).
//
//   npm run clock -- --dry-run --max-minutes 3   # say what it would start, start nothing
//
// Options:
//   --dry-run          start nothing, and hand over to nobody
//   --max-minutes <n>  end after this long (default: RUNNER_LIMITS.budgetMinutes)
//
// Two FPL requests an hour (bootstrap-static and fixtures); when FPL is
// updating, the last snapshot in .data/ does instead. The exit code is 1 when
// it couldn't work; it then hands over to nobody.
//
// Env: GITHUB_TOKEN (actions: write) and GITHUB_REPOSITORY, DEFAULT_BRANCH
// (default master), HEALTH_URL.

import { appendFileSync, existsSync, readFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { z } from "zod";
import { DEFAULT_FPL_BASE_URL, DEFAULT_SNAPSHOT_FILE, createFplClient, eventSchema, fixtureSchema, type ClockGame, type ClockJob, type ClockState } from "../src/lib/fpl";
import { countDayDispatches, readSiteDataAt } from "./clock-inputs";
import { CLOCK_WORKFLOW, CLOCK_WORKFLOWS, RUNNER_LIMITS, runClock, toClockRuns } from "./clock-runner";
import { githubApi } from "./github-api";

const { values } = parseArgs({
  options: { "dry-run": { type: "boolean", default: false }, "max-minutes": { type: "string" } },
});
const dryRun = values["dry-run"];

const snapshotSchema = z.object({
  bootstrap: z.object({ events: z.array(eventSchema) }),
  fixtures: z.array(fixtureSchema.pick({ kickoff_time: true, team_h: true, team_a: true, event: true })),
});

async function main(): Promise<void> {
  const budgetMinutes = values["max-minutes"] === undefined ? RUNNER_LIMITS.budgetMinutes : Number(values["max-minutes"]);
  if (!(budgetMinutes > 0 && budgetMinutes <= RUNNER_LIMITS.budgetMinutes)) throw new Error(`--max-minutes must be from 1 to ${RUNNER_LIMITS.budgetMinutes}.`);
  const { GITHUB_TOKEN: token, GITHUB_REPOSITORY: repo } = process.env;
  if (!token || !repo) throw new Error("GITHUB_TOKEN and GITHUB_REPOSITORY are needed.");
  const branch = process.env.DEFAULT_BRANCH || "master";
  const github = githubApi(repo, token);
  const client = createFplClient({ baseUrl: process.env.FPL_BASE_URL || DEFAULT_FPL_BASE_URL });
  const jobs = Object.entries(CLOCK_WORKFLOWS) as [ClockJob, string][];
  const lines: string[] = [];
  const log = (line: string) => {
    lines.push(line);
    console.log(line);
  };

  const readGame = async (): Promise<ClockGame> => {
    try {
      const { events } = await client.getBootstrap();
      return { events, fixtures: await client.getFixtures() };
    } catch (error) {
      if (!existsSync(DEFAULT_SNAPSHOT_FILE)) throw error;
      const { bootstrap, fixtures } = snapshotSchema.parse(JSON.parse(readFileSync(DEFAULT_SNAPSHOT_FILE, "utf8")));
      log("FPL can't be read, so the fixtures are the last snapshot's.");
      return { events: bootstrap.events, fixtures };
    }
  };

  const readDataAt = () =>
    readSiteDataAt().catch((error) => {
      // The deploy checks the data's age itself, so not knowing costs a short run at most.
      log(`The site's data time can't be read: ${error instanceof Error ? error.message : String(error)}`);
      return null;
    });

  const missing = new Set<string>();
  const runsOf = async (file: string) => {
    try {
      return await github.runs(file, branch);
    } catch (error) {
      // Not on the default branch yet.
      if (!/HTTP 404/.test(String(error))) throw error;
      if (!missing.has(file)) log(`${file} isn't on ${branch} yet.`);
      missing.add(file);
      return [];
    }
  };

  try {
    const result = await runClock(
      {
        now: () => new Date(),
        sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
        readGame,
        readDataAt,
        readRuns: async () => {
          const runs: ClockState["runs"] = {};
          for (const [job, file] of jobs) runs[job] = toClockRuns(await runsOf(file));
          return runs;
        },
        countDispatches: () => countDayDispatches(github, branch, new Date()),
        switchedOff: async () => !dryRun && (await github.workflowState(CLOCK_WORKFLOW)) !== "active",
        successorQueued: async () => (await runsOf(CLOCK_WORKFLOW)).some((r) => r.status !== "completed" && String(r.id) !== process.env.GITHUB_RUN_ID),
        dispatch: ({ job, olderThan }) => github.dispatch(CLOCK_WORKFLOWS[job], branch, olderThan ? { only_if_older_than: olderThan } : undefined),
        handOver: () => github.dispatch(CLOCK_WORKFLOW, branch),
        log,
      },
      { dryRun, budgetMinutes },
    );
    log(`${result.started.length} ${dryRun ? "would have been " : ""}started.`);
  } finally {
    if (process.env.GITHUB_STEP_SUMMARY) {
      appendFileSync(process.env.GITHUB_STEP_SUMMARY, `### Clock${dryRun ? " (dry run)" : ""}\n\n\`\`\`\n${lines.join("\n")}\n\`\`\`\n`);
    }
  }
}

main().catch((error) => {
  const message = error instanceof Error ? error.message : String(error);
  console.error(process.env.GITHUB_ACTIONS ? `::error title=Clock::${message}` : message);
  process.exitCode = 1;
});
