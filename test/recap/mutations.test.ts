import { describe, expect, it } from "vitest";
import type { RecapCard } from "../../src/lib/recap/cards";
import { fieldMutations, textMutations } from "./mutations";
import { checkWith, loadPublished } from "./published";

// False recaps the checker once let through, and every published recap with
// one thing changed. What still passes is listed in docs/recap-checks.md.

const published = loadPublished();
const gw16 = published.find((p) => p.name === "content gw16")!;
const codes = (issues: readonly { code: string }[]) => [...new Set(issues.map((i) => i.code))];

/** GW16's recap with its card of that type replaced. */
const withCard = (card: RecapCard) => checkWith(gw16, (d) => void (d.cards = d.cards.map((c) => (c.type === card.type ? card : c)))).issues;
const ALL = ["r1", "r2", "r3", "r4", "r5"];
/** GW16's recap with its notes replaced by one line, about a player when given. */
const note = (text: string, player?: { player: string; ref: string; points?: number }) =>
  withCard({ type: "notes", items: [{ ...player, text }, { text: "The average score was 68." }], evidence: ALL });
const line = (text: string) => note(text);
const HAALAND = { player: "Haaland", ref: "p411" };

describe("the published recaps", () => {
  it.each(published.map((p) => [p.name, p] as const))("%s passes unchanged", (_, p) => {
    expect(checkWith(p).issues).toEqual([]);
  });
});

describe("false cards that used to pass", () => {
  const match = (home: string, away: string, score: string, text?: string): RecapCard => ({ type: "matches", matches: [{ home, away, score }], ...(text ? { text } : {}), evidence: ["r1"] });
  const move = (extra: object): RecapCard => ({ type: "transfers", moves: [{ ...HAALAND, direction: "in", netTransfers: 117564, ...extra }], evidence: ["r3", "r5"] });

  it.each<[string, RecapCard, string, RegExp]>([
    ["a score reversed", match("Brentford", "Newcastle", "4-1"), "wrong-result", /Brentford 1-4 Newcastle/],
    ["the sides swapped", match("Newcastle", "Brentford", "1-4"), "wrong-result", /Brentford 1-4 Newcastle/],
    ["the winner changed in the line", match("Brentford", "Newcastle", "1-4", "Brentford beat Newcastle 4-1."), "wrong-result", /say that Brentford won/],
    ["net transfers the other way", { type: "transfers", moves: [{ player: "Van Hecke", ref: "p112", direction: "in", netTransfers: 451314, points: 3 }], evidence: ["r4"] }, "wrong-meaning", /out, not in/],
    ["a scoring run told as blanks", move({ run: { kind: "blanks", gameweeks: 5 } }), "wrong-meaning", /5 is gameweeks in a row with a goal/],
    ["a scoring run told as no minutes", move({ run: { kind: "no-minutes", gameweeks: 5 } }), "wrong-meaning", /with a goal/],
    ["a run as most captained told as scoring", move({ run: { kind: "scoring", gameweeks: 16 } }), "wrong-meaning", /as most captained/],
    ["a captain's doubled points as the player's own", { type: "players", title: "Big scores", players: [{ ...HAALAND, points: 26 }], evidence: ["r3"] }, "wrong-meaning", /doubled for a captain/],
    ["the same on the captaincy card", { type: "captaincy", ...HAALAND, points: 26, evidence: ["r3"] }, "wrong-meaning", /doubled for a captain/],
    ["another player as the most captained", { type: "captaincy", player: "Barnes", ref: "p453", points: 18, ownership: 22.7, evidence: ["r1"] }, "wrong-field", /most-captained player, and that was not Barnes: it was p411/],
    ["the ownership from before the transfers", { type: "players", title: "Big scores", players: [{ player: "Ødegaard", ref: "p15", points: 2, ownership: 14.4 }], evidence: ["r4"] }, "wrong-field", /20\.0%, not 14\.4%/],
    ["a haul in a title about blanks", { type: "players", title: "Popular picks that blanked", players: [{ ...HAALAND, points: 13 }], evidence: ["r3"] }, "wrong-field", /not true of Haaland/],
  ])("refuses %s", (_, card, code, message) => {
    const issues = withCard(card);
    expect(codes(issues)).toContain(code);
    expect(issues.map((i) => i.message).join("\n")).toMatch(message);
  });

  it.each([
    ["scored thirty points", HAALAND],
    ["scored a hundred points", HAALAND],
    ["scored one assist", HAALAND],
    ["scored 26 points", HAALAND],
    ["blanked", HAALAND],
    ["didn't play a minute, sat out", HAALAND],
    ["was the most-captained player", { player: "Barnes", ref: "p453" }],
    ["fell £0.1m in price", { player: "B.Fernandes", ref: "p426" }],
    ["rose £0.1m in price", { player: "Konsa", ref: "p31" }],
    ["was bought by 451,314 managers", { player: "Van Hecke", ref: "p112" }],
    ["scored in a sixth gameweek running", HAALAND],
    ["had his 5-gameweek run without a goal ended", HAALAND],
  ])("refuses the note: %s", (text, player) => {
    expect(note(text, player)).not.toEqual([]);
  });

  it("refuses points of 1 for a player on minus 1, and minus 13 for 13", () => {
    const minus = { ...gw16, recap: structuredClone(gw16.recap) };
    const row = (minus.recap.evidence.find((e) => e.id === "r4")!.result as { biggestNetTransfersOut: { player: string; points: number }[] }).biggestNetTransfersOut.find((r) => r.player === "Konsa")!;
    row.points = -1;
    const konsa = (points: number): RecapCard => ({ type: "transfers", moves: [{ player: "Konsa", ref: "p31", direction: "out", netTransfers: 389024, points }], evidence: ["r4"] });
    const check = (points: number) =>
      checkWith({ ...minus, options: { ...gw16.options, evidence: minus.recap.evidence } }, (d) => void (d.cards = d.cards.map((c) => (c.type === "transfers" ? konsa(points) : c)))).issues;
    expect(check(-1)).toEqual([]);
    expect(codes(check(1))).toEqual(["wrong-meaning"]);
    expect(note("finished with", { ...HAALAND, points: -13 })).not.toEqual([]);
  });

  it.each(["SALAH scored 18 points.", "Newcastle lost to Brentford.", "Brighton drew with Ipswich Town.", "Triple Captain was played by 374,590 managers.", "Hull City's win at Man City was the shock of the week."])("refuses the line: %s", (text) => {
    expect(line(text)).not.toEqual([]);
  });

  it.each(["Haaland blanks as Barnes and Brighton steal the show", "Ipswich Town thrash Brighton as Haaland delivers", "Brentford edge out Newcastle as Haaland delivers", "Barnes and Haaland blank as Brighton steal the show", "Barnes sits out as Haaland delivers"])("refuses the headline: %s", (headline) => {
    expect(checkWith(gw16, (d) => void (d.headline = headline)).issues).not.toEqual([]);
  });

  it("says something the writer can act on each time", () => {
    for (const issue of [...withCard(match("Brentford", "Newcastle", "4-1")), ...note("scored 26 points", HAALAND), ...line("Newcastle lost to Brentford.")]) {
      expect(issue.message.length).toBeGreaterThan(40);
      expect(issue.message).toMatch(/Copy|Give|Say|say/);
    }
  });
});

describe("true lines in other words", () => {
  it.each([
    "Newcastle beat Brentford 4-1.",
    "Newcastle won 1-4 at Brentford.",
    "Brentford were beaten 1-4 at home by Newcastle.",
    "Brighton thrashed Ipswich Town 4-0.",
    "Ipswich Town lost 4-0 at Brighton.",
    "Aston Villa won at Chelsea while Sunderland drew 2-2 with Crystal Palace.",
    "Arsenal edged Man Utd 3-2, with B.Fernandes (15 points) scoring twice in defeat.",
    "Man City could not keep out Hull City but still won 2-1.",
    "Haaland scored twice against Hull City.",
    "Haaland scored again, his fifth gameweek running with a goal.",
    "Haaland has scored in five straight gameweeks.",
    "Haaland was most captained for a 16th gameweek in a row, and hauled.",
    "Captains of Haaland banked 26 points, and a Triple Captain on him 39 points.",
    "Haaland (26 points as captain) kept the armband happy.",
    "Barnes hauled 18 points while Raya and Rogers blanked.",
    "Raya, Rogers and Ødegaard blanked.",
    "Calafiori did not play, and 40.1% of managers owned him.",
    "Barnes hauled after Haaland's owners had watched him do the same.",
    "Van Hecke lost 451,314 net transfers before scoring 3 points.",
    "451,314 net sales of Van Hecke came before he scored 3 points.",
    "Ødegaard drew 546,601 net transfers in and blanked.",
    "Ødegaard rose £0.1m to £6.7m before he blanked.",
    "Konsa fell £0.1m in price.",
    "Bench Boost was played by 374,590 managers and Triple Captain by 574,561.",
    "One of the picks of the week was Barnes.",
    "A third of the way through the gameweek nobody led Barnes.",
    "Isak, sold by many, blanked at home.",
    "Nobody who kept Barnes blanked.",
    "The defeat at Brighton left Ipswich Town empty-handed.",
  ])("accepts: %s", (text) => {
    expect(line(text)).toEqual([]);
  });

  it.each(["Haaland hauls again as Newcastle win at Brentford", "Brighton rout Ipswich Town while Raya blanks", "Barnes upstages Haaland as Arsenal beat Man Utd", "No blank for Haaland as Brighton run riot"])("accepts the headline: %s", (headline) => {
    expect(checkWith(gw16, (d) => void (d.headline = headline)).issues).toEqual([]);
  });
});

describe("every published card with one thing changed", () => {
  it.each(published.map((p) => [p.name, p] as const))("%s: every changed field is refused", (_, p) => {
    const mutations = fieldMutations(p);
    expect(mutations.length).toBeGreaterThan(50);
    expect(mutations.filter((m) => checkWith(p, m.edit).passed).map((m) => m.what)).toEqual([]);
  });

  it("refuses the changes to free text too, but for the two that docs/recap-checks.md explains", () => {
    const passed = published.flatMap((p) => textMutations(p).filter((m) => checkWith(p, m.edit).passed).map((m) => `${p.name} ${m.what}`));
    expect(passed).toEqual([
      expect.stringMatching(/gw10 .*Groß ended a run of hauls/),
      expect.stringMatching(/gw16 .*The rush for Ødegaard brought just 3 points/),
    ]);
  });
});
