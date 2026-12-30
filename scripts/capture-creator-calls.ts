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
// against FPL's players and the transcript. A second model reads the episode
// too, and only a call both agree on, with nothing guessed, is kept
// (src/lib/creators/agree.ts). An episode with no clear call isn't read again. Calls already captured from the same episode
// are kept; a newer episode replaces a creator's call. With --force the new
// reading's word goes: a saved call it no longer finds is removed (src/lib/creators/settle.ts).
//
// Options:
//   --gameweek <n>        capture this gameweek (default: the next deadline)
//   --creator <ids>       only these creators (comma-separated ids from src/lib/creators/sources.ts)
//   --model <id>          the reader (default claude-sonnet-5-5)
//   --second-model <id>   the second reader (default claude-opus-5-5)
//   --whisper-model <m>   faster-whisper model (default base.en)
//   --work-dir <dir>      audio and transcripts cache; read/ holds each transcript as the model saw it (default .data/creators)
//   --content-dir <dir>   default content/creator-calls
//   --dry-run             print the file and write nothing
//   --force               re-read episodes already captured, and remove calls the new reading doesn't support.
//                         Two hosts of one show: read both together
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
  ACTIVE_CREATORS,
  agreeOn,
  CREATORS,
  CREATOR_CALLS_VERSION,
  DEFAULT_CREATOR_CALLS_DIR,
  bestEpisode,
  captureWindow,
  creatorCallsFileSchema,
  creatorCallsPath,
  directAudioUrl,
  creatorById,
  settleCalls,
  parseFeed,
  parseTranscript,
  teamEpisodes,
  callsToText,
  type CreatorCall,
  type CreatorCallsFile,
  type FeedItem,
  type Reading,
} from "../src/lib/creators";
import { checkTables, extractCall, SUBMIT_TOOL, type ExtractResult } from "../src/lib/creators/extract";
import { anthropicModel } from "../src/lib/recap/anthropic-model";
import { seasonOf } from "../src/lib/recap/context";
import { scriptedModel, type RecapModel } from "../src/lib/recap/model";
import { EpisodeTranscripts } from "./episode-transcript";

const { values } = parseArgs({
  options: {
    gameweek: { type: "string" },
    creator: { type: "string" },
    model: { type: "string", default: "claude-sonnet-5-5" },
    "second-model": { type: "string", default: "claude-opus-5-5" },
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
    const unknown = [...wanted].filter((id) => !ACTIVE_CREATORS.some((c) => c.id === id));
    if (unknown.length) throw new CaptureError(`Unknown creator id(s): ${unknown.join(", ")}.`);
  }
  const creators = ACTIVE_CREATORS.filter((c) => !wanted || wanted.has(c.id));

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
  const saved: readonly CreatorCall[] = existing?.calls ?? [];

  const workDir = path.resolve(values["work-dir"]!);
  mkdirSync(workDir, { recursive: true });
  // Names to help the transcriber spell players: the most-owned 150 and every club.
  const promptFile = path.join(workDir, "names.txt");
  const top = [...bootstrap.elements].sort((a, b) => Number(b.selected_by_percent) - Number(a.selected_by_percent)).slice(0, 150);
  writeFileSync(
    promptFile,
    `Fantasy Premier League team reveal. Players: ${top.map((e) => e.web_name).join(", ")}. Clubs: ${bootstrap.teams.map((t) => t.name).join(", ")}.`,
  );

  // One client for both readers: each signs in with the workflow's identity
  // token, and the token exchange refuses the same token a second time.
  let client: Anthropic | undefined;
  const readerFor = (id: string): RecapModel => values.fake
    ? scriptedModel("fake", [{ calls: [{ name: SUBMIT_TOOL, input: { mentioned: false, status: "provisional", transfersOut: [], transfersIn: [], captain: null, viceCaptain: null, chip: null, notes: "" } }] }])
    : anthropicModel(id, (client ??= new Anthropic()));
  const model = readerFor(values.model!);
  const secondModel = readerFor(values["second-model"]!);
  const tables = checkTables(bootstrap);
  const transcripts = new EpisodeTranscripts(workDir, promptFile, values["whisper-model"]!);

  const feeds = new Map<string, FeedItem[]>();
  const readings: Reading[] = [];
  const missing: string[] = [];
  const rejected: string[] = [];
  /** Creators whose episode gave no call that is clear enough, and why. */
  const held: { creatorId: string; reason: string }[] = [];
  for (const creator of creators) {
    if (!feeds.has(creator.feedUrl)) feeds.set(creator.feedUrl, parseFeed(await fetchText(creator.feedUrl)));
    const episode = bestEpisode(teamEpisodes(creator, feeds.get(creator.feedUrl)!, window.gameweek, window));
    if (!episode) {
      log(`${creator.name}: no team episode yet.`);
      if (!saved.some((c) => c.creatorId === creator.id)) missing.push(creator.id);
      continue;
    }
    if (!episode.item.audioUrl) {
      log(`${creator.name}: "${episode.item.title}" has no audio.`);
      continue;
    }
    const url = directAudioUrl(episode.item.audioUrl);
    if (!values.force && saved.some((c) => c.creatorId === creator.id && c.episode.url === url)) {
      log(`${creator.name}: already captured from "${episode.item.title}".`);
      continue;
    }
    const key = hashOf(episode.item.guid);
    // Kept with the transcripts, so an episode with no clear call isn't read
    // (and paid for) at every run until one reading happens to pass.
    const settledFile = path.join(workDir, "transcripts", `no-call-v1-gw${window.gameweek}-${creator.id}-${key}.json`);
    if (!values.force && existsSync(settledFile)) {
      log(`${creator.name}: no clear call in "${episode.item.title}", read before.`);
      continue;
    }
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
    const read = (reader: RecapModel) =>
      extractCall({ model: reader, creator, episode, episodeUrl: url, gameweek: window.gameweek, check: { ...tables, transcript } });
    const first = await read(model);
    const second = first.call ? await read(secondModel) : null;
    let call: CreatorCall | null = null;
    let reason = first.reason ?? "";
    if (first.call && second) {
      log(`${creator.name}, first reader: ${describe(first.call)} ${sureness(first.certainty)}`);
      if (second.call) {
        log(`${creator.name}, second reader: ${describe(second.call)} ${sureness(second.certainty)}`);
        const verdict = agreeOn(
          { call: first.call, certainty: first.certainty },
          { call: second.call, certainty: second.certainty },
          tables.names,
          CREATORS.flatMap((c) => [c.name, ...c.spokenAs]),
        );
        call = verdict.call;
        reason = verdict.held ?? "";
      } else {
        reason = `the second reader found no call (${second.reason})`;
      }
      if (!call) held.push({ creatorId: creator.id, reason });
    } else if (reason.startsWith("check failed")) {
      rejected.push(creator.id);
    }
    readings.push({ creatorId: creator.id, episodeUrl: url, call });
    log(call ? `${creator.name}: ${describe(call)}` : `${creator.name}: no call (${reason}).`);
    // Without speaker labels the next run may do better, so that isn't the last word.
    const labelled = parseTranscript(transcript).some((line) => line.speaker);
    if (!call && labelled && !values.fake && !values["dry-run"]) writeFileSync(settledFile, "{}\n");
  }

  // A shared pod can yield the same sentence, the same voice or the same moves
  // for two hosts, and a forced re-read can find a saved call wrong.
  const { calls, added, removed, refused } = settleCalls(saved, readings, { force: values.force! });
  const nameOf = (id: string) => creatorById(id)?.name ?? id;
  if (refused.length) {
    log(`Dropped ${refused.map(nameOf).join(", ")}: the same words, voice or moves as another creator's call from the same episode, so who said them is unclear.`);
    rejected.push(...refused);
  }
  for (const { creatorId, reason } of removed) log(`Removed ${nameOf(creatorId)}'s saved call: ${reason}.`);

  if (held.length) {
    const lines = held.map((h) => `- ${nameOf(h.creatorId)}: ${h.reason}`);
    log(`Held back, not published:\n${lines.join("\n")}`);
    const summary = process.env.GITHUB_STEP_SUMMARY;
    if (summary) appendFileSync(summary, `Held back, not published:\n${lines.join("\n")}\n\n`);
  }
  if (rejected.length) log(`Rejected by the checker: ${rejected.join(", ")}.`);
  const order = new Map(CREATORS.map((c, i) => [c.id, i]));
  const sorted = (list: readonly CreatorCall[]) => [...list].sort((a, b) => (order.get(a.creatorId) ?? 99) - (order.get(b.creatorId) ?? 99));
  if (JSON.stringify(sorted(calls)) === JSON.stringify(sorted(saved))) {
    console.log("Nothing new to save.");
    setOutputs({ status: "nothing-new", season, gameweek: window.gameweek });
    return 0;
  }
  const out: CreatorCallsFile = creatorCallsFileSchema.parse({
    version: CREATOR_CALLS_VERSION,
    season,
    gameweek: window.gameweek,
    deadline: window.to.toISOString(),
    updatedAt: now.toISOString(),
    model: values.fake ? model.id : `${model.id}, ${secondModel.id}`,
    calls: sorted(calls),
  });
  const json = `${JSON.stringify(out, null, 2)}\n`;
  if (values["pr-body"]) {
    const gone = removed.length ? `Removed after reading the episode again: ${removed.map((r) => `${nameOf(r.creatorId)} (${r.reason})`).join("; ")}.\n\n` : "";
    writeFileSync(values["pr-body"], gone + callsToText(out, missing));
  }
  if (values["dry-run"]) {
    console.log(json);
    console.log(`Dry run: nothing written (it would go to ${rel}).`);
  } else {
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, json);
    console.log(`Wrote ${rel} (new or updated: ${added.join(", ") || "none"}; removed: ${removed.map((r) => r.creatorId).join(", ") || "none"}).`);
  }
  setOutputs({ status: "captured", season, gameweek: window.gameweek, file: rel });
  return 0;
}

const sureness = (c?: ExtractResult["certainty"]) =>
  c ? `[voice ${c.speaker}, transfers ${c.transfers}, captain ${c.captain}, chip ${c.chip}${c.why ? `: ${c.why}` : ""}]` : "[certainty not given]";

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
