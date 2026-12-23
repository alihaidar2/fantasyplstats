// Fetch the tracked managers' real teams into the file the build reads.
//
//   npm run fetch:managers             # skips when the file is still fresh
//   npm run fetch:managers -- --force  # fetch anyway
//
// The first run fetches every gameweek so far for every manager (about one
// request per manager per gameweek); later runs reuse the settled gameweeks in
// the previous file, so --force costs about two requests a manager.
//
// Options: --out <file> (default .data/managers.json), --snapshot <file>
// (default .data/snapshot.json: its gameweeks say which deadline has passed;
// without it, bootstrap-static is fetched). FPL_BASE_URL overrides the API
// root. The file is optional to the build, so a failure here leaves the
// previous file in place and exits non-zero without breaking anything else.

import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { parseArgs } from "node:util";
import { buildManagerTeams, DEFAULT_MANAGER_TEAMS_FILE, isFresh, latestStartedGameweek, managerTeamsSchema, MANAGER_IDS_SEASON, MANAGERS, serializeManagerTeams, type ManagerTeams } from "../src/lib/creators";
import { DEFAULT_FPL_BASE_URL, DEFAULT_SNAPSHOT_FILE, createFplClient, type Bootstrap } from "../src/lib/fpl";
import { seasonOf } from "../src/lib/recap/context";

function readJson(file: string): unknown {
  if (!existsSync(file)) return null;
  try {
    return JSON.parse(readFileSync(file, "utf8"));
  } catch {
    return null;
  }
}

async function main() {
  const { values } = parseArgs({
    options: {
      out: { type: "string", default: DEFAULT_MANAGER_TEAMS_FILE },
      snapshot: { type: "string", default: DEFAULT_SNAPSHOT_FILE },
      force: { type: "boolean", default: false },
    },
  });
  const out = resolve(values.out!);
  const client = createFplClient({ baseUrl: process.env.FPL_BASE_URL || DEFAULT_FPL_BASE_URL });
  const now = new Date();

  const snapshot = readJson(resolve(values.snapshot!)) as { bootstrap?: Bootstrap } | null;
  const bootstrap = snapshot?.bootstrap?.events ? snapshot.bootstrap : await client.getBootstrap();
  const season = seasonOf({ bootstrap, generatedAt: now.toISOString() });

  if (season !== MANAGER_IDS_SEASON) {
    const message = `The tracked managers' entry ids are for ${MANAGER_IDS_SEASON} and this is ${season}: nothing to fetch until they are updated (docs/new-season.md).`;
    console.log(process.env.GITHUB_ACTIONS ? `::warning::${message}` : message);
    return;
  }

  const parsed = managerTeamsSchema.safeParse(readJson(out));
  const previous: ManagerTeams | null = parsed.success ? parsed.data : null;
  // The build fails on a file it can't read, so an unreadable one (an older
  // version, a cut-off write) goes now: if the fetch below fails too, the
  // site builds without the page's data instead of not at all.
  if (!previous && existsSync(out)) {
    rmSync(out);
    console.log(`Removed ${out}: it isn't a valid teams file.`);
  }

  const gameweek = latestStartedGameweek(bootstrap.events, now);
  if (gameweek === null) {
    console.log("No deadline has passed yet this season: nothing to fetch.");
    return;
  }
  const event = bootstrap.events.find((e) => e.id === gameweek);
  const settled = Boolean(event?.finished && event.data_checked);
  // A manager added to the list since the file was written isn't in it yet, however fresh it is.
  const known = new Set(previous?.managers.map((m) => m.id));
  const added = MANAGERS.filter((m) => !known.has(m.id)).length;
  if (!values.force && added === 0 && isFresh(previous, { season, gameweek, settled, now })) {
    console.log(`Manager teams for Gameweek ${gameweek} are still fresh (${previous!.generatedAt}): nothing to fetch.`);
    return;
  }

  const { teams, requests, failed } = await buildManagerTeams({
    client,
    events: bootstrap.events,
    season,
    now,
    previous,
    log: (message) => console.log(message),
  });
  if (!teams) throw new Error(`No manager's team could be fetched (${requests} requests).`);

  mkdirSync(dirname(out), { recursive: true });
  const tmp = `${out}.tmp`;
  const text = serializeManagerTeams(teams);
  writeFileSync(tmp, text);
  renameSync(tmp, out);
  console.log(
    `Wrote ${out}: Gameweek ${teams.gameweek}, ${teams.managers.length} of ${MANAGERS.length} managers, ${requests} requests, ${Math.round(Buffer.byteLength(text) / 1024)} KB` +
      (failed.length ? `, ${failed.length} skipped (${failed.join(", ")})` : "") +
      ".",
  );
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
