// Decide whether this workflow run should fetch, build and deploy.
// A scheduled run builds only when the previous snapshot's data is older than
// the limit for the day (MAX_DATA_AGE_MINUTES in src/lib/fpl/schedule.ts), so
// it doesn't matter which cron fired and a late or dropped run is caught up by
// the next one. A run the clock starts (docs/clock.md) says how old the data
// must be in ONLY_IF_OLDER_THAN. Every other trigger builds. Reads the previous snapshot
// (restored from the Actions cache, so the restore step must come first) for
// its generatedAt and fixture list; the decision makes no FPL requests.
//
// Env: EVENT_NAME (github.event_name), SCHEDULE (github.event.schedule),
// ONLY_IF_OLDER_THAN (the workflow_dispatch input: "", "limit" or an ISO time),
// GITHUB_OUTPUT (receives run=true|false). Options: --snapshot <file>.

import { appendFileSync, existsSync, readFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { z } from "zod";
import {
  DEFAULT_SNAPSHOT_FILE,
  fixtureSchema,
  planDispatchedRun,
  planScheduledRun,
  type RunDecision,
  type PreviousSnapshot,
} from "../src/lib/fpl";

// Only the fields the schedule needs, so a previous snapshot of an older
// version (such as one cached before a SNAPSHOT_VERSION bump) still counts.
const scheduleFixtures = z.array(fixtureSchema.pick({ kickoff_time: true, team_h: true, team_a: true }));

function readPrevious(file: string): PreviousSnapshot | null {
  if (!existsSync(file)) return null;
  try {
    const json = JSON.parse(readFileSync(file, "utf8"));
    return z.object({ generatedAt: z.iso.datetime(), fixtures: scheduleFixtures }).parse(json);
  } catch {
    return null;
  }
}

const { values } = parseArgs({
  options: { snapshot: { type: "string", default: DEFAULT_SNAPSHOT_FILE } },
});
const event = process.env.EVENT_NAME ?? "manual";
const decision: RunDecision =
  event === "schedule"
    ? planScheduledRun(process.env.SCHEDULE ?? "", new Date(), readPrevious(values.snapshot!))
    : event === "workflow_dispatch"
      ? planDispatchedRun(process.env.ONLY_IF_OLDER_THAN ?? "", new Date(), readPrevious(values.snapshot!))
      : { run: true, reason: `triggered by ${event}` };

console.log(`${decision.run ? "Running" : "Skipping"}: ${decision.reason}`);
if (process.env.GITHUB_OUTPUT) {
  appendFileSync(process.env.GITHUB_OUTPUT, `run=${decision.run}\n`);
}
if (process.env.GITHUB_STEP_SUMMARY && !decision.run) {
  appendFileSync(process.env.GITHUB_STEP_SUMMARY, `Skipped: ${decision.reason}\n`);
}
