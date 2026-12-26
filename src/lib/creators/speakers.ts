// Puts speaker labels on a podcast transcript. scripts/transcribe.py says what
// was said when, scripts/diarize.py says which voice spoke when, and this lays
// one over the other: "[77:24] S2: I'll be doing Jackson to Thiago".
//
// The labels are worked out each time a transcript is read, not saved in it,
// so the two slow steps can be cached separately and either can be missing.
//
// No Next.js, React or `@/` imports, so a script or an Azure Function can reuse this.

import { z } from "zod";

/** What scripts/transcribe.py writes. Bump when its output changes, so cached files aren't reused. */
export const TRANSCRIPT_VERSION = 2;
/** What scripts/diarize.py writes. Bump when its model or output changes. */
export const SPEAKERS_VERSION = 1;

/**
 * Names of an episode's cached files. Version 1 was plain text, `<key>.txt`,
 * with no times to match voices against: it is never read again.
 */
export const transcriptFileName = (key: string) => `${key}.v${TRANSCRIPT_VERSION}.json`;
export const speakersFileName = (key: string) => `${key}.speakers-v${SPEAKERS_VERSION}.json`;

/** [start, end, text], times in seconds. */
const timedTextSchema = z.tuple([z.number(), z.number(), z.string()]);

export const transcriptSchema = z.object({
  version: z.literal(TRANSCRIPT_VERSION),
  segments: z.array(
    z.object({
      start: z.number(),
      end: z.number(),
      text: z.string(),
      words: z.array(timedTextSchema),
    }),
  ),
});
export type Transcript = z.infer<typeof transcriptSchema>;

export const speakersSchema = z.object({
  version: z.literal(SPEAKERS_VERSION),
  model: z.string(),
  /** [start, end, speaker]: seconds, and a number per voice. Turns overlap when people talk at once. */
  turns: z.array(z.tuple([z.number(), z.number(), z.number().int().min(0)])),
});
export type SpeakerTurn = z.infer<typeof speakersSchema>["turns"][number];

/** A speaker label: S1, S2, ... in the order the voices are first heard. */
export const SPEAKER_LABEL = /^S\d{1,2}$/;

/**
 * A voice heard for less than this inside someone else's line (a "yeah" or a
 * laugh talked over) doesn't get a line of its own.
 */
export const MIN_RUN_SECONDS = 0.7;
/** A word outside every turn takes the nearest voice, if one is this close. */
export const MAX_GAP_SECONDS = 1;
/**
 * Word times are only good to a few tenths of a second, so a change of voice
 * can land a word or two off. If a sentence starts or ends this many words
 * away, the change is moved there.
 */
export const MAX_SNAP_WORDS = 2;

type Word = z.infer<typeof timedTextSchema>;
interface Run {
  speaker: number | null;
  words: Word[];
}

/** The voice heard most between `start` and `end`; `previous` wins a tie, as people finish their sentences. */
export function speakerAt(start: number, end: number, turns: readonly SpeakerTurn[], previous: number | null = null): number | null {
  const heard = new Map<number, number>();
  let nearest: { speaker: number; gap: number } | null = null;
  for (const [from, to, speaker] of turns) {
    const overlap = Math.min(end, to) - Math.max(start, from);
    if (overlap > 0) heard.set(speaker, (heard.get(speaker) ?? 0) + overlap);
    else if (-overlap <= MAX_GAP_SECONDS && (!nearest || -overlap < nearest.gap)) nearest = { speaker, gap: -overlap };
  }
  let best: number | null = null;
  for (const [speaker, time] of heard) {
    const most = best === null ? 0 : heard.get(best)!;
    if (time > most + 1e-6 || (Math.abs(time - most) <= 1e-6 && speaker === previous)) best = speaker;
  }
  return best ?? nearest?.speaker ?? null;
}

const seconds = (run: Run) => run.words[run.words.length - 1][1] - run.words[0][0];
const endsSentence = (word: Word) => /[.?!]["')]*$/.test(word[2].trim());

/** Joins neighbouring runs of the same voice. */
function joined(runs: readonly Run[]): Run[] {
  const out: Run[] = [];
  for (const run of runs) {
    const last = out.at(-1);
    if (last && last.speaker === run.speaker) last.words.push(...run.words);
    else out.push({ speaker: run.speaker, words: [...run.words] });
  }
  return out;
}

/** One segment cut where the voice changes. */
function runsOf(segment: Transcript["segments"][number], turns: readonly SpeakerTurn[], previous: number | null): Run[] {
  const words: Word[] = segment.words.length ? segment.words : [[segment.start, segment.end, segment.text]];
  let last = previous;
  let runs = joined(
    words.map((word) => {
      last = speakerAt(word[0], word[1], turns, last);
      return { speaker: last, words: [word] };
    }),
  );
  // Give the shortest interjection to the longer of its neighbours until none are left.
  while (runs.length > 1) {
    const i = runs.reduce((min, run, j) => (seconds(run) < seconds(runs[min]) ? j : min), 0);
    if (seconds(runs[i]) >= MIN_RUN_SECONDS) break;
    const neighbours = [runs[i - 1], runs[i + 1]].filter((run) => run !== undefined);
    runs[i].speaker = neighbours.reduce((a, b) => (seconds(b) > seconds(a) ? b : a)).speaker;
    runs = joined(runs);
  }
  for (let i = 1; i < runs.length; i++) {
    const [before, after] = [runs[i - 1].words, runs[i].words];
    // How many words to hand to the next voice (from the end of this one), or back from it.
    for (let n = 0; n <= MAX_SNAP_WORDS; n++) {
      if (n < before.length ? endsSentence(before[before.length - 1 - n]) : n === before.length && i === 1) {
        after.unshift(...before.splice(before.length - n, n));
        break;
      }
      if (n > 0 && n < after.length && endsSentence(after[n - 1])) {
        before.push(...after.splice(0, n));
        break;
      }
    }
  }
  return joined(runs.filter((run) => run.words.length));
}

const stamp = (time: number) =>
  `${String(Math.floor(time / 60)).padStart(2, "0")}:${String(Math.floor(time % 60)).padStart(2, "0")}`;

/**
 * The transcript as text, a line per segment: "[mm:ss] text", or with turns
 * "[mm:ss] S1: text", cut into two lines where the voice changes mid-segment.
 * A line whose voice nothing identified keeps no label.
 */
export function transcriptText(transcript: Transcript, turns: readonly SpeakerTurn[] | null): string {
  const lines: string[] = [];
  const labels = new Map<number, string>();
  let previous: number | null = null;
  for (const segment of transcript.segments) {
    if (!turns?.length) {
      lines.push(`[${stamp(segment.start)}] ${segment.text.trim()}`);
      continue;
    }
    for (const run of runsOf(segment, turns, previous)) {
      previous = run.speaker;
      const text = run.words.map((word) => word[2]).join("").trim();
      if (!text) continue;
      if (run.speaker !== null && !labels.has(run.speaker)) labels.set(run.speaker, `S${labels.size + 1}`);
      const label = run.speaker === null ? "" : `${labels.get(run.speaker)}: `;
      lines.push(`[${stamp(run.words[0][0])}] ${label}${text}`);
    }
  }
  return `${lines.join("\n")}\n`;
}

export interface TranscriptLine {
  /** "mm:ss", or null for a line with no timestamp. */
  at: string | null;
  /** "S1", or null when the line has no label. */
  speaker: string | null;
  text: string;
}

/** Reads transcriptText's lines back, with or without labels. */
export function parseTranscript(text: string): TranscriptLine[] {
  return text.split("\n").map((line) => {
    const m = line.match(/^\[(\d{1,3}:\d{2})\]\s*(?:(S\d{1,2}): )?(.*)$/);
    return m ? { at: m[1], speaker: m[2] ?? null, text: m[3] } : { at: null, speaker: null, text: line };
  });
}
