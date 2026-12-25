// Captures what free-podcast FPL creators say they're doing before the next
// deadline (PLAN.md step 7a) and writes content/creator-calls/<season>/gw<NN>.json.
//
//   npm run creators:capture                          # next deadline, every creator
//   npm run creators:capture -- --dry-run             # print the file, write nothing
//   npm run creators:capture -- --creator pras,zophar --gameweek 16
//   npm run creators:capture -- --fake --dry-run      # plumbing check: no model calls
//
// For each creator it reads their podcast feed, picks their newest team
// episode published since the previous deadline (a "final" episode over a
// "provisional" one), downloads the audio, transcribes it
// (scripts/transcribe.py: ffmpeg and faster-whisper), labels who is speaking
// (scripts/diarize.py; the run goes on without labels if that fails), and has a
// model read the creator's moves, which src/lib/creators/extract.ts checks
// against FPL's players and the transcript. Calls already captured from the same episode
// are kept; a newer episode replaces a creator's call.
//
// Options:
//   --gameweek <n>        capture this gameweek (default: the next deadline)
//   --creator <ids>       only these creators (comma-separated ids from src/lib/creators/sources.ts)
//   --model <id>          the reader (default claude-sonnet-5-5)
//   --whisper-model <m>   faster-whisper model (default base.en)
//   --work-dir <dir>      audio and transcripts cache; read/ holds each transcript as the model saw it (default .data/creators)
//   --content-dir <dir>   default content/creator-calls
//   --dry-run             print the file and write nothing
//   --force               re-read episodes already captured
//   --fake                scripted model that finds no calls (needs --dry-run or another --content-dir)
//   --due-within-hours <n> do nothing (status not-due) unless the deadline is within n hours
//   --pr-body <file>      also write the gameweek's calls as Markdown, for a pull request
//   --select-only         just say which gameweek is due (status due, season, gameweek): no feeds, no model
//
// Exit codes: 0 when it ran (calls the checker rejected are listed but don't
// fail the run); 1 when something failed (FPL, a feed, a download, the transcriber).
// Under GitHub Actions it sets the outputs `status` (captured, nothing-new, not-due or due),
// `season`, `gameweek` and `file`.
//
// Credentials for the model are whatever the Anthropic SDK resolves (see
// src/lib/recap/anthropic-model.ts).

import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";
import Anthropic from "@anthropic-ai/sdk";
import { createFplClient } from "../src/lib/fpl";
import {
  CREATORS,
  CREATOR_CALLS_VERSION,
  DEFAULT_CREATOR_CALLS_DIR,
  bestEpisode,
  captureWindow,
  creatorCallsFileSchema,
  creatorCallsPath,
  directAudioUrl,
  creatorById,
  mergeCall,
  sharedQuoteConflicts,
  sharedSpeakerConflicts,
  parseFeed,
  teamEpisodes,
  callsToText,
  type CreatorCall,
  type CreatorCallsFile,
  type FeedItem,
} from "../src/lib/creators";
import { checkTables, extractCall, SUBMIT_TOOL } from "../src/lib/creators/extract";
import { anthropicModel } from "../src/lib/recap/anthropic-model";
import { seasonOf } from "../src/lib/recap/context";
import { scriptedModel, type RecapModel } from "../src/lib/recap/model";
import { EpisodeTranscripts } from "./episode-transcript";

const { values } = parseArgs({
  options: {
    gameweek: { type: "string" },
    creator: { type: "string" },
    model: { type: "string", default: "claude-sonnet-5-5" },
    "whisper-model": { type: "string", default: "base.en" },
    "work-dir": { type: "string", default: ".data/creators" },
    "content-dir": { type: "string", default: DEFAULT_CREATOR_CALLS_DIR },
    "dry-run": { type: "boolean", default: false },
    force: { type: "boolean", default: false },
    fake: { type: "boolean", default: false },
    "due-within-hours": { type: "string" },
    "pr-body": { type: "string" },
    "select-only": { type: "boolean", default: false },
  },
});

class CaptureError extends Error {}

const log = (line: string) => console.error(line);

function setOutputs(outputs: Record<string, string | number>): void {
  const file = process.env.GITHUB_OUTPUT;
  if (file) appendFileSync(file, Object.entries(outputs).map(([k, v]) => `${k}=${v}\n`).join(""));
}

async function fetchText(url: string): Promise<string> {
  const res = await fetch(url, { headers: { "User-Agent": "FantasyPLStats/1.0 (+https://fantasyplstats.com)" } });
  if (!res.ok) throw new CaptureError(`${url}: HTTP ${res.status}`);
  return res.text();
}

async function download(url: string, file: string): Promise<void> {
  const res = await fetch(url, { headers: { "User-Agent": "FantasyPLStats/1.0 (+https://fantasyplstats.com)" } });
  if (!res.ok || !res.body) throw new CaptureError(`Download failed (HTTP ${res.status}): ${url}`);
  writeFileSync(file, Buffer.from(await res.arrayBuffer()));
}

function runPython(script: string, args: string[], timeout?: number): boolean {
  const run = spawnSync("python3", [script, ...args], { stdio: ["ignore", "inherit", "inherit"], timeout });
  if (run.status !== 0) log(`${script} failed (${run.error?.message ?? run.signal ?? `exit ${run.status}`}).`);
  return run.status === 0;
}

const hashOf = (text: string) => createHash("sha1").update(text).digest("hex").slice(0, 12);

async function main(): Promise<number> {
  const contentDir = path.resolve(values["content-dir"]!);
  if (values.fake && !values["dry-run"] && contentDir === path.resolve(DEFAULT_CREATOR_CALLS_DIR)) {
    throw new CaptureError(`--fake never writes to ${DEFAULT_CREATOR_CALLS_DIR}/: add --dry-run or --content-dir.`);
  }
  let gameweek: number | undefined;
  if (values.gameweek?.trim()) {
    gameweek = Number(values.gameweek);
    if (!Number.isInteger(gameweek) || gameweek < 1 || gameweek > 38) throw new CaptureError(`--gameweek must be 1 to 38.`);
  }
  const wanted = values.creator ? new Set(values.creator.split(",").map((s) => s.trim())) : null;
  if (wanted) {
    const unknown = [...wanted].filter((id) => !CREATORS.some((c) => c.id === id));
    if (unknown.length) throw new CaptureError(`Unknown creator id(s): ${unknown.join(", ")}.`);
  }
  const creators = CREATORS.filter((c) => !wanted || wanted.has(c.id));

  const now = new Date();
  const bootstrap = await createFplClient({ baseUrl: process.env.FPL_BASE_URL || undefined }).getBootstrap();
  const window = captureWindow(bootstrap.events, now, gameweek);
  if (!window) {
    console.log("Nothing to capture: no upcoming deadline.");
    setOutputs({ status: "nothing-new" });
    return 0;
  }
  const dueWithin = values["due-within-hours"]?.trim();
  if (dueWithin) {
    const hours = Number(dueWithin);
    if (!Number.isFinite(hours) || hours <= 0) throw new CaptureError("--due-within-hours must be a positive number.");
    const left = (window.to.getTime() - now.getTime()) / 3_600_000;
    if (left > hours) {
      console.log(`Gameweek ${window.gameweek}'s deadline is ${Math.round(left)} hours away, more than ${hours}: nothing to do yet.`);
      setOutputs({ status: "not-due", gameweek: window.gameweek });
      return 0;
    }
  }
  const season = seasonOf({ bootstrap, generatedAt: now.toISOString() });
  if (values["select-only"]) {
    console.log(`Gameweek ${window.gameweek} (${season}) is due: deadline ${window.to.toISOString()}.`);
    setOutputs({ status: "due", season, gameweek: window.gameweek });
    return 0;
  }
  const file = creatorCallsPath(contentDir, season, window.gameweek);
  const rel = path.relative(process.cwd(), file);
  log(`Gameweek ${window.gameweek} (${season}): episodes from ${window.from.toISOString()} to ${window.to.toISOString()}.`);

  const existing: CreatorCallsFile | null = existsSync(file)
    ? creatorCallsFileSchema.parse(JSON.parse(readFileSync(file, "utf8")))
    : null;
  let calls: CreatorCall[] = existing?.calls ?? [];

  const workDir = path.resolve(values["work-dir"]!);
  mkdirSync(workDir, { recursive: true });
  // Names to help the transcriber spell players: the most-owned 150 and every club.
  const promptFile = path.join(workDir, "names.txt");
  const top = [...bootstrap.elements].sort((a, b) => Number(b.selected_by_percent) - Number(a.selected_by_percent)).slice(0, 150);
  writeFileSync(
    promptFile,
    `Fantasy Premier League team reveal. Players: ${top.map((e) => e.web_name).join(", ")}. Clubs: ${bootstrap.teams.map((t) => t.name).join(", ")}.`,
  );

  const model: RecapModel = values.fake
    ? scriptedModel("fake", [{ calls: [{ name: SUBMIT_TOOL, input: { mentioned: false, status: "provisional", transfersOut: [], transfersIn: [], captain: null, viceCaptain: null, chip: null, notes: "" } }] }])
    : anthropicModel(values.model!, new Anthropic());
  const tables = checkTables(bootstrap);
  const transcripts = new EpisodeTranscripts(workDir, promptFile, values["whisper-model"]!);

  const feeds = new Map<string, FeedItem[]>();
  const captured: string[] = [];
  const missing: string[] = [];
  const rejected: string[] = [];
  for (const creator of creators) {
    if (!feeds.has(creator.feedUrl)) feeds.set(creator.feedUrl, parseFeed(await fetchText(creator.feedUrl)));
    const episode = bestEpisode(teamEpisodes(creator, feeds.get(creator.feedUrl)!, window.gameweek, window));
    if (!episode) {
      log(`${creator.name}: no team episode yet.`);
      if (!calls.some((c) => c.creatorId === creator.id)) missing.push(creator.id);
      continue;
    }
    if (!episode.item.audioUrl) {
      log(`${creator.name}: "${episode.item.title}" has no audio.`);
      continue;
    }
    const url = directAudioUrl(episode.item.audioUrl);
    if (!values.force && calls.some((c) => c.creatorId === creator.id && c.episode.url === url)) {
      log(`${creator.name}: already captured from "${episode.item.title}".`);
      continue;
    }
    const key = hashOf(episode.item.guid);
    const audio = path.join(workDir, "audio", `${key}.mp3`);
    const transcript = await transcripts.get(key, {
      audio: async () => {
        if (!existsSync(audio)) {
          log(`${creator.name}: downloading "${episode.item.title}".`);
          await download(url, audio);
        }
        return audio;
      },
      run: runPython,
      log,
    });
    const result = await extractCall({
      model,
      creator,
      episode,
      episodeUrl: url,
      gameweek: window.gameweek,
      check: { ...tables, transcript },
    });
    if (result.call) {
      calls = mergeCall(calls, result.call);
      captured.push(creator.id);
      log(`${creator.name}: ${describe(result.call)}`);
    } else {
      log(`${creator.name}: no call (${result.reason}).`);
      if (result.reason?.startsWith("check failed")) rejected.push(creator.id);
    }
  }

  // A shared pod can yield the same sentence, or the same voice, for two hosts:
  // drop both (see sharedQuoteConflicts and sharedSpeakerConflicts).
  const conflicts = [...new Set([...sharedQuoteConflicts(calls), ...sharedSpeakerConflicts(calls)])];
  if (conflicts.length) {
    const names = conflicts.map((id) => creatorById(id)?.name ?? id).join(", ");
    log(`Dropped ${names}: their calls quote the same words or the same voice from one episode, so who said them is unclear.`);
    calls = calls.filter((c) => !conflicts.includes(c.creatorId));
    for (const id of conflicts) {
      if (captured.includes(id)) captured.splice(captured.indexOf(id), 1);
      if (!rejected.includes(id)) rejected.push(id);
    }
  }

  if (rejected.length) log(`Rejected by the checker: ${rejected.join(", ")}.`);
  if (captured.length === 0) {
    console.log("Nothing new to save.");
    setOutputs({ status: "nothing-new", season, gameweek: window.gameweek });
    return 0;
  }
  const order = new Map(CREATORS.map((c, i) => [c.id, i]));
  const out: CreatorCallsFile = creatorCallsFileSchema.parse({
    version: CREATOR_CALLS_VERSION,
    season,
    gameweek: window.gameweek,
    deadline: window.to.toISOString(),
    updatedAt: now.toISOString(),
    model: model.id,
    calls: [...calls].sort((a, b) => (order.get(a.creatorId) ?? 99) - (order.get(b.creatorId) ?? 99)),
  });
  const json = `${JSON.stringify(out, null, 2)}\n`;
  if (values["pr-body"]) writeFileSync(values["pr-body"], callsToText(out, missing));
  if (values["dry-run"]) {
    console.log(json);
    console.log(`Dry run: nothing written (it would go to ${rel}).`);
  } else {
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, json);
    console.log(`Wrote ${rel} (${captured.length} new or updated: ${captured.join(", ")}).`);
  }
  setOutputs({ status: "captured", season, gameweek: window.gameweek, file: rel });
  return 0;
}

function describe(call: CreatorCall): string {
  const names = (ps: { name: string }[]) => ps.map((p) => p.name).join(", ") || "none";
  return `${call.status}: out ${names(call.transfersOut)}; in ${names(call.transfersIn)}; captain ${call.captain?.name ?? "not stated"}; chip ${call.chip ?? "not stated"}.`;
}

main().then(
  (code) => {
    process.exitCode = code;
  },
  (error) => {
    console.error(error instanceof Error ? `${error.name}: ${error.message}` : error);
    process.exitCode = 1;
  },
);
