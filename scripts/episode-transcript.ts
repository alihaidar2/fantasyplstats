// An episode's transcript for scripts/capture-creator-calls.ts: what was said
// (scripts/transcribe.py) and which voice said it (scripts/diarize.py). Each
// step's result is cached in its own versioned file, so a change to one
// doesn't redo the other.
//
// Speaker labels are optional. If they can't be worked out (the model doesn't
// download, the script fails or takes too long) the transcript comes without
// them and the run goes on; the next run tries again.

import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { z } from "zod";
import { speakersFileName, speakersSchema, transcriptFileName, transcriptSchema, transcriptText } from "../src/lib/creators";

/** Finding the voices takes about 2 minutes for an hour of audio on 4 cores: past this, something is wrong. */
export const DIARIZE_TIMEOUT_MS = 15 * 60_000;

export interface TranscriptSteps {
  /** Downloads the episode if it isn't there yet, and returns the file. */
  audio: () => Promise<string>;
  /** Runs a Python script; true when it succeeded. */
  run: (script: string, args: string[], timeoutMs?: number) => boolean;
  log: (line: string) => void;
}

function readCached<T>(file: string, schema: z.ZodType<T>): T | null {
  if (!existsSync(file)) return null;
  try {
    return schema.parse(JSON.parse(readFileSync(file, "utf8")));
  } catch {
    return null;
  }
}

export class EpisodeTranscripts {
  /** Episodes whose voices couldn't be found, so a shared pod isn't tried again for each host. */
  private readonly unlabelled = new Set<string>();

  constructor(
    private readonly workDir: string,
    private readonly promptFile: string,
    private readonly whisperModel: string,
  ) {
    for (const dir of ["audio", "transcripts", "read"]) mkdirSync(path.join(workDir, dir), { recursive: true });
  }

  /** The transcript as text, with speaker labels when they could be worked out. Throws when it can't be transcribed. */
  async get(key: string, steps: TranscriptSteps): Promise<string> {
    // Each script writes beside the audio and its file is moved when complete
    // and valid: a result cut short by a failure or a cancelled run must not
    // be reused (or cached).
    const step = async <T>(name: string, schema: z.ZodType<T>, script: string, args: string[], timeoutMs?: number): Promise<T | null> => {
      const file = path.join(this.workDir, "transcripts", name);
      const cached = readCached(file, schema);
      if (cached) return cached;
      const partial = path.join(this.workDir, "audio", `${name}.part`);
      rmSync(partial, { force: true });
      if (!steps.run(script, [await steps.audio(), partial, ...args], timeoutMs)) return null;
      const result = readCached(partial, schema);
      if (result) renameSync(partial, file);
      return result;
    };

    const transcript = await step(transcriptFileName(key), transcriptSchema, "scripts/transcribe.py", [
      "--model",
      this.whisperModel,
      "--prompt-file",
      this.promptFile,
    ]);
    if (!transcript) throw new Error(`Transcription failed for episode ${key}.`);

    let speakers = null;
    if (!this.unlabelled.has(key)) {
      speakers = await step(speakersFileName(key), speakersSchema, "scripts/diarize.py", [], DIARIZE_TIMEOUT_MS);
      if (!speakers?.turns.length) {
        this.unlabelled.add(key);
        steps.log("Speaker labels unavailable for this episode: reading the transcript without them.");
      }
    }
    const text = transcriptText(transcript, speakers?.turns ?? null);
    // Not cached or reused: the lines as the model sees them, for whoever checks a call.
    writeFileSync(path.join(this.workDir, "read", `${key}.txt`), text);
    return text;
  }
}
