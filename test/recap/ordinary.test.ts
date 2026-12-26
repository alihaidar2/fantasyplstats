import { describe, expect, it } from "vitest";
import { checkWith, loadPublished } from "./published";

// Ordinary football sentences with the words a claim about managers uses
// (all, both, none, most, kept, dropped, gave, picked ...). Refusing one
// costs the writer its only retry. The claims themselves, which must stay
// refused, are in picks.test.ts and at the end here.

const gw16 = loadPublished().find((p) => p.name === "content gw16")!;
const line = (text: string) =>
  checkWith(gw16, (d) => {
    d.cards = d.cards.map((c) => (c.type === "notes" ? { type: "notes", items: [{ text }, { text: "The average score was 68." }], evidence: ["r1", "r2", "r3", "r4", "r5"] } : c));
  }).issues;

describe("ordinary sentences", () => {
  it.each([
    // The nine the combined hunt found refused.
    "Both kept clean sheets at home.",
    "None of them kept clean sheets.",
    "All four kept clean sheets.",
    "Both dropped points at home.",
    "Every side dropped points.",
    "Both were heavily bought before the deadline.",
    "Neither was widely owned.",
    "The big names gave little.",
    "Many sold him and paid for it.",
    // both, neither
    "Both sides kept it tight until late on.",
    "Both keepers kept their sides in it.",
    "Both teams gave the ball away cheaply.",
    "Both picked up a booking.",
    "Both picked up bonus points.",
    "Both went without a goal.",
    "Both went for the winner late on.",
    "Neither kept a clean sheet.",
    "Neither side gave much away.",
    "Neither has been picked by many.",
    "Both were dropped by plenty of managers beforehand.",
    "Both of them kept Haaland quiet for an hour.",
    "Both had a goal and an assist.",
    // all, none, every, each, everyone, nobody
    "All of them picked up bonus.",
    "All four gave their owners something to cheer.",
    "All three went with the favourites and came away empty-handed.",
    "None of the big names picked up bonus.",
    "None of them gave their owners a return.",
    "None were widely owned.",
    "Every defender kept his place.",
    "Every side kept a clean sheet but one.",
    "Every goal had a story behind it.",
    "Each gave his owners a return.",
    "Each of them went close before the break.",
    "Everyone at Brighton picked up points.",
    "Everybody had a hand in it.",
    "Nobody gave Gomez a chance of this before the season.",
    "Nobody picked up Barnes at the far post.",
    "Nobody kept him quiet.",
    "No one gave Brighton any trouble.",
    "The rest gave their owners next to nothing.",
    "The others kept things ticking over.",
    "The other two dropped to the bench late on.",
    // most, many, some, few
    "Most of the big names dropped points.",
    "Most gave their owners little.",
    "Most of the hauls went to low-owned names.",
    "Most kept the faith and were paid back.",
    "Many bought Ødegaard and got little back.",
    "Many managers sold Isak in time.",
    "Some kept faith and were rewarded.",
    "Several picked up bonus points.",
    "Few gave him a chance.",
    "Few saw it coming.",
    "Many kept Haaland and were rewarded.",
    "Half of all managers had De Cuyper.",
    "Both have Haaland to thank.",
    "Nobody had Haaland under control.",
    "Everyone who had Barnes was rewarded.",
    "Few kept clean sheets this weekend.",
    // the biggest and the best
    "The best teams kept clean sheets.",
    "The top teams dropped points.",
    "The leading sides gave nothing away.",
    "The better teams went for goals.",
    "The biggest names picked the wrong week to blank.",
    "The big names were bought in numbers.",
    "Good teams dropped points everywhere.",
  ])("accepts: %s", (text) => {
    expect(line(text)).toEqual([]);
  });
});

describe("the claims beside them", () => {
  it.each([
    "Everyone kept him.",
    "Both picked Barnes.",
    "All of them dropped Haaland.",
    "Every manager gave Haaland the armband.",
    "Everyone gave him the armband.",
    "None of them had Barnes.",
    "Nobody else kept Barnes.",
    "The others picked Gomez.",
    "Most of them went for Barnes.",
    "Most sold Haaland.",
    "Most gave Barnes the armband.",
    "Hardly anyone captained Barnes.",
    "Everyone had Haaland.",
    "The top managers kept Barnes.",
    "The best managers all had him.",
    "The big names gave Barnes the armband.",
    "Smart squads went with Gomez.",
    "Haaland was dropped by all of them.",
    "Barnes was picked by the top managers.",
    // More were buying B.Fernandes out than in, and Ødegaard in than out.
    "Many bought B.Fernandes before the deadline.",
    "Many managers sold Ødegaard before the deadline.",
  ])("refuses: %s", (text) => {
    expect(line(text).map((i) => i.code)).toContain("pick-claim");
  });
});
