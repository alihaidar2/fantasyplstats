import { existsSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  callsToText,
  creatorCallSchema,
  parseTranscript,
  sharedQuoteConflicts,
  sharedSpeakerConflicts,
  speakerAt,
  speakersFileName,
  transcriptFileName,
  transcriptText,
  type CreatorCall,
  type CreatorFeed,
  type SpeakerTurn,
  type Transcript,
} from "../src/lib/creators";
import { checkSubmission, checkTables, extractCall, SUBMIT_TOOL, systemPrompt, type SubmittedCalls } from "../src/lib/creators/extract";
import { scriptedModel } from "../src/lib/recap/model";
import { EpisodeTranscripts } from "../scripts/episode-transcript";

// Everything here is made up: no real transcript or audio is ever committed.

/** A segment whose words are `step` seconds apart from `start`. */
function segment(start: number, text: string, step = 0.5): Transcript["segments"][number] {
  const words = text.split(" ").map((w, i): [number, number, string] => [start + i * step, start + (i + 1) * step, ` ${w}`]);
  return { start, end: start + words.length * step, text, words };
}
const transcript = (...segments: Transcript["segments"]): Transcript => ({ version: 2, segments });

describe("speakerAt", () => {
  const turns: SpeakerTurn[] = [
    [0, 10, 4],
    [9, 20, 7],
  ];

  it("takes the voice heard for most of the time", () => {
    expect(speakerAt(2, 3, turns)).toBe(4);
    expect(speakerAt(9.5, 12, turns)).toBe(7);
  });

  it("keeps the current voice when two talk at once", () => {
    expect(speakerAt(9.2, 9.8, turns, 4)).toBe(4);
    expect(speakerAt(9.2, 9.8, turns, 7)).toBe(7);
  });

  it("takes a voice just next to the words, but not one far away", () => {
    expect(speakerAt(20.2, 20.6, turns)).toBe(7);
    expect(speakerAt(25, 26, turns)).toBeNull();
    expect(speakerAt(0, 1, [])).toBeNull();
  });
});

describe("transcriptText", () => {
  it("numbers the voices in the order they are first heard, and keeps their labels", () => {
    const t = transcript(segment(0, "welcome to the show"), segment(10, "thanks for having me"), segment(20, "over to your team"));
    const turns: SpeakerTurn[] = [
      [0, 3, 5],
      [10, 13, 2],
      [20, 23, 5],
    ];
    expect(transcriptText(t, turns)).toBe("[00:00] S1: welcome to the show\n[00:10] S2: thanks for having me\n[00:20] S1: over to your team\n");
  });

  it("cuts a segment that straddles two speakers, each part with its own time", () => {
    const t = transcript(segment(60, "So what are you doing this week? I am selling Jackson for a new striker"));
    const turns: SpeakerTurn[] = [
      [60, 63.5, 0],
      [63.5, 70, 1],
    ];
    expect(transcriptText(t, turns)).toBe("[01:00] S1: So what are you doing this week?\n[01:03] S2: I am selling Jackson for a new striker\n");
  });

  it("moves a change of voice that lands a word or two off to where the sentence starts", () => {
    const t = transcript(segment(0, "What are you doing this week? I am selling Jackson for a striker"));
    // Two words late, then one word early.
    for (const change of [4, 2.5]) {
      const turns: SpeakerTurn[] = [
        [0, change, 0],
        [change, 7, 1],
      ];
      expect(transcriptText(t, turns), String(change)).toBe("[00:00] S1: What are you doing this week?\n[00:03] S2: I am selling Jackson for a striker\n");
    }
  });

  it("leaves a change with no sentence end nearby where it is", () => {
    const t = transcript(segment(0, "one two three four five six seven eight nine ten"));
    const turns: SpeakerTurn[] = [
      [0, 2.5, 0],
      [2.5, 5, 1],
    ];
    expect(transcriptText(t, turns)).toBe("[00:00] S1: one two three four five\n[00:02] S2: six seven eight nine ten\n");
  });

  it("doesn't cut a line for a short interjection", () => {
    const t = transcript(segment(0, "I am selling Jackson yeah for a new striker"));
    const turns: SpeakerTurn[] = [
      [0, 2, 0],
      [2, 2.5, 1],
      [2.5, 5, 0],
    ];
    expect(transcriptText(t, turns)).toBe("[00:00] S1: I am selling Jackson yeah for a new striker\n");
  });

  it("labels a segment with no word times by the voice heard most in it", () => {
    const t = transcript({ start: 0, end: 10, text: "no word times here", words: [] });
    const turns: SpeakerTurn[] = [
      [0, 3, 0],
      [3, 10, 1],
    ];
    expect(transcriptText(t, turns)).toBe("[00:00] S1: no word times here\n");
    expect(parseTranscript(transcriptText(transcript(segment(100, "nobody was found speaking here")), turns))[0].speaker).toBeNull();
  });

  it("writes plain lines without turns", () => {
    const t = transcript(segment(0, "welcome to the show"), segment(6000, "goodbye"));
    for (const turns of [null, []]) expect(transcriptText(t, turns)).toBe("[00:00] welcome to the show\n[100:00] goodbye\n");
  });
});

describe("parseTranscript", () => {
  it("reads lines with and without labels", () => {
    expect(parseTranscript("[77:24] S2: I'll sell Jackson\n[100:05] No label here\nstray\n[00:01] S1 is not: a label")).toEqual([
      { at: "77:24", speaker: "S2", text: "I'll sell Jackson" },
      { at: "100:05", speaker: null, text: "No label here" },
      { at: null, speaker: null, text: "stray" },
      { at: "00:01", speaker: null, text: "S1 is not: a label" },
    ]);
  });
});

const tables = checkTables({
  elements: [
    { id: 1, web_name: "Jackson", first_name: "Nicolas", second_name: "Jackson", known_name: "", team: 1 },
    { id: 2, web_name: "Thiago", first_name: "Igor", second_name: "Thiago", known_name: "", team: 2 },
    { id: 3, web_name: "Haaland", first_name: "Erling", second_name: "Haaland", known_name: "", team: 3 },
  ],
  teams: [
    { id: 1, name: "Aston Villa", short_name: "AVL" },
    { id: 2, name: "Brentford", short_name: "BRE" },
    { id: 3, name: "Man City", short_name: "MCI" },
  ],
});

const LABELLED = [
  "[10:00] S1: Over to you Sam, what is your plan?",
  "[10:05] S2: Thanks Alex. I will be doing Jackson to",
  "[10:09] S2: Tiago this week, and captain Harland.",
  "[10:15] S1: I think that is a good move.",
  "[10:20] S1: My own team is rolling the transfer.",
  "[20:00] S2: I think that is a good move.",
  "[21:00] what a goal that was",
].join("\n");
const ctx = { ...tables, transcript: LABELLED };
const pick = (player: string, quote: string, at = "00:00") => ({ player, quote, at });
const submission = (over: Partial<SubmittedCalls> = {}): SubmittedCalls => ({
  mentioned: true,
  speaker: "S2",
  status: "final",
  transfersOut: [pick("Jackson", "I will be doing Jackson to")],
  transfersIn: [pick("Thiago", "doing Jackson to Tiago this week")],
  captain: pick("Haaland", "captain Harland"),
  viceCaptain: null,
  chip: null,
  notes: "",
  ...over,
});
const errorsOf = (over: Partial<SubmittedCalls>) => checkSubmission(submission(over), ctx).errors.join(" ");

describe("checkSubmission with speaker labels", () => {
  it("matches quotes with the labels left out, also across one speaker's lines, and records the voice", () => {
    const { errors, call } = checkSubmission(submission({ captain: pick("Haaland", "and captain Harland") }), ctx);
    expect(errors).toEqual([]);
    expect(call?.evidence).toEqual([
      { at: "10:05", text: "I will be doing Jackson to", speaker: "S2" },
      { at: "10:05", text: "doing Jackson to Tiago this week", speaker: "S2" },
      { at: "10:09", text: "and captain Harland", speaker: "S2" },
    ]);
  });

  it("accepts a quote copied with its timestamp and label", () => {
    const { errors, call } = checkSubmission(
      submission({ captain: null, transfersIn: [pick("Thiago", "[10:05] S2: I will be doing Jackson to [10:09] S2: Tiago this week")] }),
      ctx,
    );
    expect(errors).toEqual([]);
    expect(call?.evidence[1]).toEqual({ at: "10:05", text: "I will be doing Jackson to Tiago this week", speaker: "S2" });
  });

  it("rejects a quote that runs across two speakers' lines", () => {
    expect(errorsOf({ captain: pick("Haaland", "captain Harland. I think that is") })).toMatch(
      /runs across two speakers' lines \(S2 at 10:09, S1 at 10:15\)/,
    );
    // Also into a line whose voice is unknown.
    expect(errorsOf({ captain: pick("Haaland", "a good move what a goal") })).toMatch(/S2 at 20:00, no label at 21:00/);
  });

  it("rejects another speaker's words", () => {
    expect(errorsOf({ captain: pick("Haaland", "My own team is rolling") })).toMatch(/is said by S1, not by S2/);
    expect(errorsOf({ captain: pick("Haaland", "what a goal that was") })).toMatch(/said by a voice with no label, not by S2/);
  });

  it("finds the creator's own line when someone else says the same words", () => {
    const { call } = checkSubmission(submission({ transfersOut: [], transfersIn: [], captain: pick("Haaland", "that is a good move", "10:15") }), ctx);
    expect(call?.evidence).toEqual([{ at: "20:00", text: "that is a good move", speaker: "S2" }]);
  });

  it("needs a label from the transcript", () => {
    expect(errorsOf({ speaker: null })).toMatch(/this transcript has speaker labels/);
    expect(errorsOf({ speaker: "S9" })).toMatch(/"S9" is not a label in the transcript/);
    expect(checkSubmission(submission({ mentioned: false, speaker: null }), ctx)).toEqual({ errors: [], call: null });
  });

  it("works without labels as before, and uses the time only to choose between repeats", () => {
    const plain = { ...tables, transcript: LABELLED.replace(/ S\d:/g, "") };
    const { errors, call } = checkSubmission(
      submission({ speaker: undefined, captain: pick("Haaland", "that is a good move", "19:58") }),
      plain,
    );
    expect(errors).toEqual([]);
    expect(call?.evidence.map((e) => [e.at, "speaker" in e])).toEqual([
      ["10:05", false],
      ["10:05", false],
      ["20:00", false],
    ]);
  });
});

describe("the prompt", () => {
  const creator: CreatorFeed = { id: "sam", name: "Sam", spokenAs: ["Sam"], feedUrl: "https://feeds.example.com/x", titlePatterns: [] };

  it("explains the labels only when the transcript has them", async () => {
    expect(systemPrompt(creator, 16)).toMatch(/doesn't say who/);
    expect(systemPrompt(creator, 16, true)).toMatch(/speaker label/);
    expect(systemPrompt(creator, 16, true)).not.toMatch(/doesn't say who/);

    const episode = {
      creatorId: "sam",
      kind: "final" as const,
      item: { title: "Pod", guid: "g", published: new Date("2026-12-18T20:00:00Z"), audioUrl: null, durationSeconds: null },
    };
    for (const [text, expected] of [
      [LABELLED, /speaker label/],
      [LABELLED.replace(/ S\d:/g, ""), /doesn't say who/],
    ] as const) {
      const model = scriptedModel("test", [{ calls: [{ name: SUBMIT_TOOL, input: submission({ mentioned: false }) }] }]);
      await extractCall({ model, creator, episode, episodeUrl: "https://a.b/x.mp3", gameweek: 16, check: { ...tables, transcript: text } });
      expect(model.requests[0].system).toMatch(expected);
    }
  });
});

describe("sharedSpeakerConflicts", () => {
  const call = (creatorId: string, speaker: string | undefined, text: string, url = "https://a.b/pod.mp3"): CreatorCall =>
    creatorCallSchema.parse({
      creatorId,
      status: "provisional",
      episode: { title: "Pod", url, published: "2026-12-14T09:00:00.000Z" },
      transfersOut: [],
      transfersIn: [],
      captain: null,
      viceCaptain: null,
      chip: null,
      notes: "",
      evidence: [{ at: "10:00", text, ...(speaker ? { speaker } : {}) }],
    });

  it("finds two creators given the same voice, even with different quotes", () => {
    const calls = [call("pras", "S2", "selling Jackson"), call("lateriser", "S1", "rolling it"), call("zophar", "S2", "captain is Haaland")];
    expect(sharedQuoteConflicts(calls)).toEqual([]);
    expect(sharedSpeakerConflicts(calls)).toEqual(["pras", "zophar"]);
  });

  it("ignores other episodes, one creator's own quotes, and calls without labels", () => {
    const twice = call("pras", "S1", "selling Jackson");
    twice.evidence.push({ at: "11:00", text: "captain is Haaland", speaker: "S1" });
    expect(sharedSpeakerConflicts([twice, call("zophar", "S1", "rolling it", "https://a.b/other.mp3")])).toEqual([]);
    expect(sharedSpeakerConflicts([call("pras", undefined, "one"), call("zophar", undefined, "two")])).toEqual([]);
  });

  it("shows the label beside the quote in the pull request", () => {
    const file = { version: 1 as const, season: "2026-27", gameweek: 16, deadline: "2026-12-19T11:00:00Z", updatedAt: "2026-12-18T00:00:00Z", model: "m" };
    const text = callsToText({ ...file, calls: [call("pras", "S2", "selling Jackson"), call("zophar", undefined, "rolling it")] });
    expect(text).toContain('- 10:00 (S2): "selling Jackson"');
    expect(text).toContain('- 10:00: "rolling it"');
  });
});

describe("EpisodeTranscripts", () => {
  let dir: string;
  beforeEach(() => {
    dir = mkdtempSync(path.join(tmpdir(), "episode-transcripts-"));
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  const TRANSCRIBED = JSON.stringify(transcript(segment(0, "selling Jackson this week")));
  const VOICES = JSON.stringify({ version: 1, model: "test", turns: [[0, 5, 3]] });
  /** Stands in for the Python scripts: writes each one's output, or fails when it is null. */
  function steps(outputs: { transcribe?: string | null; diarize?: string | null }) {
    const ran: string[] = [];
    const logs: string[] = [];
    return {
      ran,
      logs,
      audio: async () => "episode.mp3",
      log: (line: string) => void logs.push(line),
      run: (script: string, args: string[]) => {
        const name = path.basename(script, ".py") as "transcribe" | "diarize";
        ran.push(name);
        const output = outputs[name] ?? null;
        if (output !== null) writeFileSync(args[1], output);
        return output !== null;
      },
    };
  }
  const open = () => new EpisodeTranscripts(dir, "names.txt", "base.en");

  it("labels the transcript and caches both parts under versioned names", async () => {
    const first = steps({ transcribe: TRANSCRIBED, diarize: VOICES });
    expect(await open().get("abc", first)).toBe("[00:00] S1: selling Jackson this week\n");
    expect(first.logs).toEqual([]);
    expect([transcriptFileName("abc"), speakersFileName("abc")]).toEqual(["abc.v2.json", "abc.speakers-v1.json"]);
    expect(readdirSync(path.join(dir, "transcripts")).sort()).toEqual(["abc.speakers-v1.json", "abc.v2.json"]);
    // The next run uses them and runs nothing.
    const second = steps({});
    expect(await open().get("abc", second)).toBe("[00:00] S1: selling Jackson this week\n");
    expect(second.ran).toEqual([]);
  });

  it("never reuses a transcript from before labels", async () => {
    const files = open();
    writeFileSync(path.join(dir, "transcripts", "abc.txt"), "[00:00] an old transcript\n");
    writeFileSync(path.join(dir, "transcripts", "abc.v2.json"), JSON.stringify({ version: 1, segments: [] }));
    const s = steps({ transcribe: TRANSCRIBED, diarize: VOICES });
    expect(await files.get("abc", s)).toContain("S1: selling");
    expect(s.ran).toEqual(["transcribe", "diarize"]);
  });

  it("goes on without labels when the speaker model fails, says so, and tries again next run", async () => {
    const files = open();
    const failing = steps({ transcribe: TRANSCRIBED, diarize: null });
    expect(await files.get("abc", failing)).toBe("[00:00] selling Jackson this week\n");
    expect(failing.logs.join()).toMatch(/Speaker labels unavailable/);
    // The next host of the same pod doesn't wait for it again.
    expect(await files.get("abc", failing)).toBe("[00:00] selling Jackson this week\n");
    expect(failing.ran).toEqual(["transcribe", "diarize"]);
    // A later run does, without transcribing again.
    const later = steps({ diarize: VOICES });
    expect(await open().get("abc", later)).toBe("[00:00] S1: selling Jackson this week\n");
    expect(later.ran).toEqual(["diarize"]);
  });

  it("treats unreadable output as a failure and keeps none of it", async () => {
    expect(await open().get("abc", steps({ transcribe: TRANSCRIBED, diarize: '{"version": 1, "tur' }))).toBe("[00:00] selling Jackson this week\n");
    expect(existsSync(path.join(dir, "transcripts", speakersFileName("abc")))).toBe(false);
    await expect(open().get("xyz", steps({ transcribe: null, diarize: VOICES }))).rejects.toThrow(/Transcription failed/);
  });
});
