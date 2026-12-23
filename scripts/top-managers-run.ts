// The work behind `npm run fetch:top-managers` (scripts/fetch-top-managers.ts),
// with the FPL client, the clock and the folders passed in so the tests can
// run it without a network. See docs/top-managers.md.

import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import path from "node:path";
import {
  createTeamReader,
  findProven,
  membersSchema,
  planTopManagers,
  PROVEN_RULE,
  readGroup,
  readPoints,
  readTopEntries,
  serializeTopManagers,
  TOP_GROUP_SIZE,
  TOP_MANAGERS_VERSION,
  TOP_PLAYER_FIELDS,
  topManagersPath,
  type TopManagersClient,
  type TopManagersFile,
  type TopMembers,
} from "../src/lib/creators/top-managers";
import { seasonOfEvents, type Bootstrap } from "../src/lib/fpl";
import { loadTopManagers } from "./top-managers-store";

/** The first match kicks off about 90 minutes after a deadline; ranks read later than this may already include its points. */
export const RANKS_HOLD_MINUTES = 80;
/** FPL saying no this many times ends the run. */
export const MAX_REFUSALS = 3;

/**
 * A fetch that starts at most `perSecond` requests a second and gives up for
 * good once FPL has refused (403 or 429) three times. The client on top still
 * holds it to five at once.
 */
export function politeFetch(
  perSecond: number,
  options: { fetch?: typeof fetch; sleep?: (ms: number) => Promise<void>; now?: () => number } = {},
): typeof fetch & { requests: () => number; refusals: () => number } {
  const { fetch: fetchImpl = globalThis.fetch, sleep = (ms) => new Promise((r) => setTimeout(r, ms)), now = Date.now } = options;
  let nextStart = 0;
  let requests = 0;
  let refusals = 0;
  const polite = async (...args: Parameters<typeof fetch>): Promise<Response> => {
    const at = Math.max(now(), nextStart);
    nextStart = at + 1000 / perSecond;
    if (at > now()) await sleep(at - now());
    if (refusals >= MAX_REFUSALS) throw new Error(`FPL has refused ${refusals} requests: stopped asking`);
    requests++;
    const response = await fetchImpl(...args);
    if (response.status === 403 || response.status === 429) refusals++;
    return response;
  };
  return Object.assign(polite, { requests: () => requests, refusals: () => refusals });
}

export interface TopManagersRunArgs {
  client: TopManagersClient & { getBootstrap(): Promise<Bootstrap> };
  clock: () => Date;
  /** A checkout of the data branch: which gameweeks are kept already, and last week's file to finish. */
  dir: string;
  /** Where new files go; the same layout. Default `dir`. */
  outDir?: string;
  /** The members file (entry ids: never published). */
  membersFile: string;
  force?: boolean;
  /** Write nothing. */
  dryRun?: boolean;
  /** Read only this many teams a group, for a cheap check. Implies nothing is written. */
  sample?: number;
  log?: (line: string) => void;
  warn?: (line: string) => void;
}

export interface TopManagersRunResult {
  status: "captured" | "prepared" | "skipped";
  reason: string;
  season?: string;
  gameweek?: number;
  /** Files made, relative to the output folder, with their text. */
  files: { path: string; text: string }[];
  file?: TopManagersFile;
  /** The members file changed and should be kept for the next run. */
  membersChanged: boolean;
}

export function loadMembers(file: string): TopMembers | null {
  if (!existsSync(file)) return null;
  try {
    const parsed = membersSchema.safeParse(JSON.parse(readFileSync(file, "utf8")));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

function write(target: string, content: string) {
  mkdirSync(path.dirname(target), { recursive: true });
  writeFileSync(`${target}.tmp`, content);
  renameSync(`${target}.tmp`, target);
}

/** One run. Safe to repeat: a gameweek already kept is left alone, and nothing is written unless a whole group could be read. */
export async function runTopManagers(args: TopManagersRunArgs): Promise<TopManagersRunResult> {
  const { client, clock, dir, outDir = dir, membersFile, force = false, sample } = args;
  const dryRun = args.dryRun || sample !== undefined;
  const log = args.log ?? (() => {});
  const warn = args.warn ?? log;

  const { events } = await client.getBootstrap();
  const now = clock();
  const season = seasonOfEvents(events);
  if (!season) return { status: "skipped", reason: "Can't tell which season this is: gameweek 1 has no deadline.", files: [], membersChanged: false };

  const saved = loadMembers(membersFile);
  const members = saved?.season === season ? saved : null;
  const plan = planTopManagers({ events, now, members, force, captured: (gw) => existsSync(topManagersPath(dir, season, gw)) });
  if (plan.action === "skip") return { status: "skipped", reason: plan.reason, season, files: [], membersChanged: false };
  log(plan.reason);
  const { gameweek } = plan;

  // Who is in each group.
  let proven = members?.provenRule === PROVEN_RULE ? members.proven : null;
  if (!proven) {
    log(`Finding the proven managers (${PROVEN_RULE}): one request for each team in the pool. This happens once a season, or when the saved list is lost.`);
    proven = await findProven(client, sample);
    log(`${proven.length} proven managers found.`);
  }
  let top = members?.top.find((t) => t.gameweek === gameweek);
  if (!top) top = { gameweek, takenAt: now.toISOString(), ids: await readTopEntries(client, sample ?? TOP_GROUP_SIZE) };
  // A list noted late stays late, however many runs it takes to use it.
  const ranked = Date.parse(top.takenAt) - Date.parse(plan.deadline) > RANKS_HOLD_MINUTES * 60_000 ? "after" : "before";
  if (ranked === "after") {
    warn(`The top ${top.ids.length} weren't noted before Gameweek ${gameweek} began, so later ranks are used: they are partly a result of the gameweek. The file says so.`);
  }
  const nextMembers: Omit<TopMembers, "attempt"> = {
    version: 1,
    season,
    provenRule: PROVEN_RULE,
    proven,
    top: [...(members?.top ?? []).filter((t) => t.gameweek === gameweek - 1), top],
  };
  const keepMembers = (attempt: TopMembers["attempt"]) => {
    if (!dryRun) write(membersFile, `${JSON.stringify({ ...nextMembers, attempt })}\n`);
  };

  if (plan.action === "prepare") {
    keepMembers(null);
    return { status: "prepared", reason: `${top.ids.length} top managers and ${proven.length} proven ones noted for Gameweek ${gameweek}.`, season, gameweek, files: [], membersChanged: !dryRun };
  }

  // One team first: until FPL opens the new teams, everyone's is a 404.
  const read = createTeamReader(client, events);
  if (!(await read(top.ids[0], gameweek)) && !(await read(top.ids[1], gameweek))) {
    keepMembers(members?.attempt ?? null);
    return { status: "skipped", reason: `FPL hasn't opened Gameweek ${gameweek}'s teams yet.`, season, gameweek, files: [], membersChanged: !dryRun };
  }
  // Kept before the long part, so a run that fails on it doesn't have to find everyone again, or try again at once.
  keepMembers({ gameweek, at: now.toISOString() });
  const pick = (ids: number[]) => (sample ? ids.slice(0, sample) : ids);
  const groups = [
    await readGroup(read, "top1000", pick(top.ids), gameweek, { ranked }),
    await readGroup(read, "proven", pick(proven), gameweek, { ranked: "past" }),
  ];
  const isSettled = (gw: number) => events.some((e) => e.id === gw && e.finished && e.data_checked);
  if (isSettled(gameweek)) {
    groups[0].points = await readPoints(read, pick(top.ids), gameweek);
    groups[1].points = await readPoints(read, pick(proven), gameweek);
  }
  const file: TopManagersFile = {
    version: TOP_MANAGERS_VERSION,
    season,
    gameweek,
    deadline: plan.deadline,
    capturedAt: now.toISOString(),
    fields: [...TOP_PLAYER_FIELDS],
    groups,
  };
  const files = [{ path: topManagersPath(".", season, gameweek).replace(/^\.\//, ""), text: serializeTopManagers(file) }];

  // Last gameweek has settled by now: add what the same teams scored in it. A bonus, so a failure only warns.
  try {
    const before = isSettled(gameweek - 1) ? loadTopManagers(dir, season, gameweek - 1) : null;
    if (before?.groups.some((g) => g.points === null)) {
      const thenTop = members?.top.find((t) => t.gameweek === gameweek - 1)?.ids;
      for (const group of before.groups) {
        if (group.points) continue;
        const ids = group.id === "proven" ? proven : thenTop;
        if (ids) group.points = await readPoints(read, pick(ids), gameweek - 1);
        else log(`Nobody noted who was in "${group.id}" for Gameweek ${gameweek - 1}: its average points stay empty.`);
      }
      files.push({ path: topManagersPath(".", season, gameweek - 1).replace(/^\.\//, ""), text: serializeTopManagers(before) });
    }
  } catch (error) {
    warn(`Gameweek ${gameweek - 1}'s average points couldn't be added (${error instanceof Error ? error.message : String(error)}).`);
  }

  if (!dryRun) for (const f of files) write(path.join(outDir, f.path), f.text);
  return { status: "captured", reason: plan.reason, season, gameweek, files, file, membersChanged: !dryRun };
}
