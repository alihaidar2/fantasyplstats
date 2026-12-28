import { describe, expect, it } from "vitest";
import { agreeOn, corroborated, publishableNote, soundsNamed } from "../src/lib/creators/agree";
import type { CreatorCall } from "../src/lib/creators/calls";
import { checkSubmission, checkTables, squadList } from "../src/lib/creators/extract";

const tables = checkTables({
  elements: [
    { id: 504, web_name: "Vuskovic", first_name: "Luka", second_name: "Vušković", known_name: "", team: 5 },
    { id: 334, web_name: "Muharemović", first_name: "Tarik", second_name: "Muharemović", known_name: "", team: 13 },
    { id: 327, web_name: "Bijol", first_name: "Jaka", second_name: "Bijol", known_name: "", team: 13 },
    { id: 346, web_name: "Calvert-Lewin", first_name: "Dominic", second_name: "Calvert-Lewin", known_name: "", team: 13 },
    { id: 411, web_name: "Haaland", first_name: "Erling", second_name: "Haaland", known_name: "", team: 15 },
    { id: 426, web_name: "B.Fernandes", first_name: "Bruno", second_name: "Borges Fernandes", known_name: "Bruno Fernandes", team: 16 },
    { id: 10, web_name: "Son", first_name: "Heung-min", second_name: "Son", known_name: "", team: 5 },
  ],
  teams: [
    { id: 5, name: "Brighton", short_name: "BHA" },
    { id: 13, name: "Leeds", short_name: "LEE" },
    { id: 15, name: "Man City", short_name: "MCI" },
    { id: 16, name: "Man Utd", short_name: "MUN" },
  ],
});
const player = (id: number) => tables.names.find((n) => n.kind === "player" && n.id === id) as Parameters<typeof soundsNamed>[1];
const ref = (id: number) => ({ id, name: tables.players.get(id)!.webName });

const call = (over: Partial<CreatorCall> = {}): CreatorCall => ({
  creatorId: "ltfpl-andy",
  status: "final",
  episode: { title: "My FPL Team", url: "https://example.com/a.mp3", published: "2026-12-28T09:59:00.000Z" },
  transfersOut: [ref(504)],
  transfersIn: [ref(334)],
  captain: ref(411),
  viceCaptain: null,
  chip: "none",
  notes: "He may roll the transfer instead.",
  evidence: [{ at: "12:41", text: "I'm very tempted to do Vuskevitch to Murremovitch.", speaker: "S4" }],
  ...over,
});
const clear = { speaker: "clear", transfers: "clear", captain: "clear", chip: "likely", why: "" } as const;
const agree = (a: Partial<CreatorCall>, b: Partial<CreatorCall>, unsure: Partial<Record<keyof typeof clear, string>> = {}) =>
  agreeOn({ call: call(a), certainty: clear }, { call: call(b), certainty: { ...clear, ...unsure } as typeof clear }, tables.names);

describe("soundsNamed", () => {
  it("knows a misheard name from a guess", () => {
    const quote = "I'm very tempted to do Vuskevitch to Murremovitch.";
    expect(soundsNamed(quote, player(504))).toBe(true);
    expect(soundsNamed(quote, player(334))).toBe(true);
    expect(soundsNamed(quote, player(327))).toBe(false);
  });

  it("takes first names, split names and initials", () => {
    expect(soundsNamed("my mindset is definitely to captain Bruno", player(426))).toBe(true);
    expect(soundsNamed("bringing in Calvert Lewin this week", player(346))).toBe(true);
    expect(soundsNamed("I've got DCL coming in", player(346))).toBe(true);
    expect(soundsNamed("I've already done Calv to him", player(346))).toBe(true);
    expect(soundsNamed("that is on the list for now", player(10))).toBe(false);
  });
});

describe("agreeOn", () => {
  it("keeps a call both readers agree on", () => {
    expect(agree({}, {})).toEqual({ held: null, call: call() });
    expect(agree({}, { status: "provisional" }).call?.status).toBe("provisional");
  });

  it("holds a call a reader had to guess at", () => {
    expect(agree({}, {}, { transfers: "guess", why: "Bijol or Muharemović" }).held).toMatch(/guess at the transfers: Bijol or Muharemović/);
    expect(agree({}, {}, { speaker: "guess" }).held).toMatch(/speaker/);
    expect(agree({}, {}, { chip: "guess" }).held).toMatch(/chip/);
    expect(agreeOn({ call: call(), certainty: clear }, { call: call(), certainty: undefined }, tables.names).held).toMatch(/had to guess/);
  });

  it("holds a call when the readers disagree on what matters", () => {
    expect(agree({}, { transfersIn: [ref(327)] }).held).toMatch(/who is bought \(Muharemović, or Bijol\)/);
    expect(agree({}, { captain: ref(426) }).held).toMatch(/captain \(Haaland or B\.Fernandes\)/);
    expect(agree({}, { chip: "freehit" }).held).toMatch(/chip/);
    expect(agree({}, { evidence: [{ at: "12:41", text: "Vuskevitch to Murremovitch", speaker: "S2" }] }).held).toMatch(/whose voice/);
  });

  it("holds a player no quote names, even when both readers say so", () => {
    expect(agree({ transfersIn: [ref(327)] }, { transfersIn: [ref(327)] }).held).toMatch(/sounds like Bijol/);
  });

  it("leaves out a guessed captain and keeps the rest", () => {
    expect(agree({}, {}, { captain: "guess" }).call).toMatchObject({ captain: null, transfersIn: [ref(334)] });
  });

  it("leaves out a captain or vice-captain only one reader heard", () => {
    const { call: kept } = agree({ viceCaptain: ref(426) }, { captain: null });
    expect(kept).toMatchObject({ captain: null, viceCaptain: null, transfersIn: [ref(334)] });
    expect(agree({ transfersIn: [], transfersOut: [] }, { transfersIn: [], transfersOut: [], captain: null }).held).toMatch(/captain isn't clear/);
  });

  it("claims no chip when one says none and the other says nothing", () => {
    expect(agree({}, { chip: null }).call?.chip).toBeNull();
  });

  it("uses the note that is fit to publish, or none", () => {
    expect(agree({ notes: "I guessed Bijol." }, {}).call?.notes).toBe("He may roll the transfer instead.");
    expect(agree({ notes: "I guessed Bijol." }, { notes: "S3 is Andy." }).call?.notes).toBe("");
  });
});

describe("corroborated", () => {
  it("drops the sentence with a player only one reader heard", () => {
    const note = "He may roll. Bijol and Haaland are in his draft. Leaning towards Haaland.";
    expect(corroborated(note, "Haaland is his captain, with Muharemović in the draft.", call())).toBe("He may roll. Leaning towards Haaland.");
    expect(corroborated(note, "Haaland and Bijol.", call())).toBe(note);
  });
});

describe("publishableNote", () => {
  const ok = (note: string) => publishableNote(note, tables.names, ["Andy"]);
  it("keeps plain notes about real players", () => {
    for (const note of ["Andy is on a Free Hit. Haaland or Bruno Fernandes is his captain.", "He'd sell Vušković if Calvert-Lewin's fit."]) expect(ok(note)).toBe(note);
  });
  it("drops misheard names, quotes and remarks on the transcript", () => {
    for (const note of ["His draft has Haaland, Bogal and Koipur.", 'He is "now committed" to Bruno.', "The captain line is garbled.", "He says so at 51:46."]) expect(ok(note)).toBe("");
  });
});

describe("the reader's rules", () => {
  const ctx = { ...tables, transcript: "[10:00] I'm on a free hit this week and Bruno is my captain" };
  const submitted = {
    mentioned: true, status: "final" as const, transfersOut: [], transfersIn: [], viceCaptain: null, notes: "", chip: "freehit" as const,
    captain: { player: "Bruno Fernandes", at: "10:00", quote: "Bruno is my captain" },
  };
  it("needs a quote for a chip", () => {
    expect(checkSubmission(submitted, ctx).errors.join()).toMatch(/Give chipQuote/);
    expect(checkSubmission({ ...submitted, chipQuote: { at: "10:00", quote: "I'm on a free hit this week" } }, ctx)).toMatchObject({ errors: [], call: { chip: "freehit" } });
    // The names of a Free Hit squad aren't transfers.
    const named = { ...submitted, chipQuote: { at: "10:00", quote: "I'm on a free hit this week" }, transfersIn: [{ player: "Haaland", at: "10:00", quote: "not said" }] };
    expect(checkSubmission(named, ctx)).toMatchObject({ errors: [], call: { transfersIn: [] } });
    expect(checkSubmission({ ...submitted, chip: "none" }, ctx).errors).toEqual([]);
  });
  it("lists the players by club", () => {
    expect(squadList(tables)).toContain("LEE: Muharemović, Bijol, Calvert-Lewin");
  });
});
