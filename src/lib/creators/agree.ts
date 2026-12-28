// Whether a call is clear enough to publish without a person reading it.
// Two models read the episode separately. The call is kept only when
//   - neither rates the voice, the transfers or the chip as a guess (a guessed captain is left out),
//   - they agree on the creator's voice, the transfers, the captain and the chip,
//   - every player bought or sold sounds like a word in a quote.
// Anything else is held: the site shows no call for that creator, never a wrong one.

import type { NameEntry } from "../recap/context";
import { fold } from "../recap/names";
import type { CreatorCall, PlayerRef } from "./calls";
import type { SubmittedCalls } from "./extract";

export interface ReadCall {
  call: CreatorCall;
  /** How sure the reader was. A reader that doesn't say is taken to have guessed. */
  certainty: SubmittedCalls["certainty"];
}

export type Verdict = { call: CreatorCall; held: null } | { call: null; held: string };

const letters = (text: string) => fold(text).toLowerCase().replace(/[^a-z0-9]/g, "");
const wordsOf = (text: string) => fold(text).toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);

function distance(a: string, b: string): number {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) {
      next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    row = next;
  }
  return row[b.length];
}

/** How alike a misheard long name and the real one must be: "Murremovitch" and Muharemović are 0.67, unrelated words below 0.4. */
export const SOUNDS_LIKE = 0.5;

/** Everyday words that begin some player's surname. */
const NOT_SHORT_NAMES = new Set(
  "and are bar bed ben big bit bow bra bro buy can car dan day did don for free get got had ham har has her him his how kin let man mar may men mid mit new not now one our out own per pop ram ran red rob rod see she sou sun ten the tim too two van war was way who why will win won you".split(" "),
);

/** Whether some one to three words of the text could be this player's name, as a transcriber might have heard it. */
export function soundsNamed(text: string, player: Extract<NameEntry, { kind: "player" }>): boolean {
  const full = `${player.firstName} ${player.secondName}`;
  const initials = wordsOf(full).map((w) => w[0]).join("");
  const names = new Set(
    [player.webName, player.secondName, player.knownName ?? "", full, ...wordsOf(player.webName), ...wordsOf(full)]
      .map(letters)
      .filter((n) => n.length >= 3),
  );
  const surnames = [player.webName, player.secondName].flatMap(wordsOf);
  const words = wordsOf(text);
  for (let i = 0; i < words.length; i++) {
    for (let n = 1; n <= 3 && i + n <= words.length; n++) {
      const heard = words.slice(i, i + n).join("");
      if (initials.length >= 3 && heard === initials) return true;
      if (heard.length < 3) continue;
      // "Tav" for Tavernier, "Szobo" for Szoboszlai.
      if (n === 1 && !NOT_SHORT_NAMES.has(heard) && surnames.some((s) => s.length > heard.length && s.startsWith(heard))) return true;
      for (const name of names) {
        // Short names, and words run together, sit close to ordinary speech, so they have to be closer.
        const needed = name.length <= 4 ? (n > 1 ? 1 : 0.75) : name.length <= 6 || n > 1 ? 0.6 : SOUNDS_LIKE;
        if (1 - distance(heard, name) / Math.max(heard.length, name.length) >= needed) return true;
      }
    }
  }
  return false;
}

/** Capitalised words a note may use besides the names of players, clubs and creators. */
const NOTE_WORDS = new Set(
  "free hit hits wildcard bench boost triple captain captaincy vice gameweek gameweeks gw fpl xi i he she they it his her their this that if no not the a an on in out for with but and or all premier league european christmas new year monday tuesday wednesday thursday friday saturday sunday".split(" "),
);
/** Words that open a sentence and name nobody. */
const NOTE_OPENERS = new Set(
  "also after another any as at bench both but could chip considering draft either even fallback free from game had happy has having here his if in is it keeping later leaning likely long may might money names no none not on one only options other otherwise planning plans playing possible possibly rolling says second selling sees seems since so some starting still team there thinking this though three to transfer transfers two unless unsure wants weighing when while will with would".split(" "),
);
/** Remarks about the reading rather than the plan, and anything quoted from the episode. */
const ABOUT_THE_READING = /["“”]|\d{1,3}:\d{2}|\bS\d{1,2}\b|transcri|garbl|guess|unclear|misheard|spell|speaker|\blabel|\bclip\b/i;

/** The note if it is fit to publish, otherwise nothing. A note is a comment: losing one costs little. */
export function publishableNote(note: string, names: readonly NameEntry[], creatorNames: readonly string[] = []): string {
  const text = note.trim();
  if (!text || ABOUT_THE_READING.test(text)) return "";
  const known = new Set(NOTE_WORDS);
  const add = (name: string) => wordsOf(name).forEach((w) => known.add(w));
  for (const n of names) {
    if (n.kind === "player") [n.webName, n.firstName, n.secondName, n.knownName ?? ""].forEach(add);
    else if (n.kind === "team") [n.name, n.shortName].forEach(add);
  }
  creatorNames.forEach(add);
  // The first word of a sentence is capitalised whatever it is.
  for (const sentence of text.split(/(?<=[.!?:;])\s+/)) {
    for (const word of sentence.split(/\s+/).slice(1)) {
      if (!/^[^\p{L}]*\p{Lu}/u.test(word)) continue;
      if (wordsOf(word.replace(/['’]s\b/g, "")).some((w) => !known.has(w) && !/^\d+$/.test(w))) return "";
    }
  }
  return text;
}

const sentencesOf = (text: string) => text.trim().split(/(?<=[.!?])\s+(?=\p{Lu})/u);

/**
 * The note up to the first sentence naming someone the other reader didn't. A
 * real player's name can still be the wrong player, and nothing else checks a
 * note. What follows is left out too: it may lean on the sentence that went.
 */
export function corroborated(note: string, other: string, call: CreatorCall): string {
  const heard = new Set(wordsOf([other, ...[...call.transfersOut, ...call.transfersIn, call.captain, call.viceCaptain].map((p) => p?.name ?? "")].join(" ")));
  const sentences = sentencesOf(note);
  const stop = sentences.findIndex(
    (sentence) =>
      !sentence
        .split(/\s+/)
        .filter((word, i) => /^[^\p{L}]*\p{Lu}/u.test(word) && !(i === 0 && NOTE_OPENERS.has(wordsOf(word)[0])))
        .flatMap((word) => wordsOf(word.replace(/['’]s\b/g, "")))
        .every((w) => NOTE_WORDS.has(w) || heard.has(w)),
  );
  return (stop < 0 ? sentences : sentences.slice(0, stop)).join(" ");
}

const ids = (players: readonly PlayerRef[]) => players.map((p) => p.id).sort((a, b) => a - b).join();
const list = (players: readonly PlayerRef[]) => players.map((p) => p.name).join(", ") || "none";
const voice = (call: CreatorCall) => call.evidence.find((q) => q.speaker)?.speaker ?? null;
/** "None" and "doesn't say" are the same to a reader of the page: no chip is claimed. */
const playedChip = (call: CreatorCall) => (call.chip === "none" ? null : call.chip);

export function agreeOn(first: ReadCall, second: ReadCall, names: readonly NameEntry[], creatorNames: readonly string[] = []): Verdict {
  const held = (reason: string): Verdict => ({ call: null, held: reason });
  const readers = [first.certainty, second.certainty];
  for (const part of ["speaker", "transfers", "chip"] as const) {
    const guess = readers.find((c) => !c || c[part] === "guess");
    if (guess !== undefined || readers.includes(undefined)) return held(`a reader had to guess at the ${part}${guess?.why ? `: ${guess.why}` : ""}`);
  }

  const a = first.call;
  const b = second.call;
  if (voice(a) !== voice(b)) return held(`the readers disagree on whose voice it is (${voice(a) ?? "no label"} or ${voice(b) ?? "no label"})`);
  for (const [what, x, y] of [
    ["sold", a.transfersOut, b.transfersOut],
    ["bought", a.transfersIn, b.transfersIn],
  ] as const) {
    if (ids(x) !== ids(y)) return held(`the readers disagree on who is ${what} (${list(x)}, or ${list(y)})`);
  }
  if (a.captain && b.captain && a.captain.id !== b.captain.id) return held(`the readers disagree on the captain (${a.captain.name} or ${b.captain.name})`);
  if (playedChip(a) !== playedChip(b)) return held(`the readers disagree on the chip (${a.chip ?? "not stated"} or ${b.chip ?? "not stated"})`);

  const players = new Map(names.flatMap((n) => (n.kind === "player" ? [[n.id, n] as const] : [])));
  const quotes = [...a.evidence, ...b.evidence].map((q) => q.text);
  for (const p of [...a.transfersOut, ...a.transfersIn]) {
    const entry = players.get(p.id);
    if (!entry || !quotes.some((q) => soundsNamed(q, entry))) return held(`no quote has a word that sounds like ${p.name}`);
  }

  const noteFor = (note: string, other: string) => corroborated(publishableNote(note, names, creatorNames), `${other} ${creatorNames.join(" ")}`, a);
  // A captain only one of them heard isn't published, nor is a vice-captain.
  const sureOfCaptain = readers.every((c) => c?.captain !== "guess");
  const captain = sureOfCaptain && a.captain && b.captain ? a.captain : null;
  const viceCaptain = a.viceCaptain && a.viceCaptain.id === b.viceCaptain?.id ? a.viceCaptain : null;
  if (!captain && !playedChip(a) && a.transfersIn.length + a.transfersOut.length === 0 && (a.captain || b.captain)) {
    return held("the captain isn't clear, and there is nothing else to report");
  }
  return {
    held: null,
    call: {
      ...a,
      status: a.status === "final" && b.status === "final" ? "final" : "provisional",
      captain,
      viceCaptain,
      chip: a.chip === b.chip ? a.chip : null,
      notes: noteFor(a.notes, b.notes) || noteFor(b.notes, a.notes),
    },
  };
}
