import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { cardAlt, cardOptions, drawnName, hasFigures, seasonCard, type CardPartId } from "../src/lib/stats/season-card";
import { CARD_COLOURS, CARD_HEIGHT, CARD_WIDTH, characters, layoutSeasonCard, readsRight, type Measure, type Op } from "../src/lib/stats/season-card-layout";
import { buildSeasonReview, headlineTone, seasonContext, signed, type SeasonAnswer, type SeasonData, type SeasonPick, type SeasonReview } from "../src/lib/stats/season-review";

// Made-up players and teams: nobody's real season.
const SEASON = "2026-27";
const LONG = "Muharemović-Papastathopoulos";
const WEEKS = 38;

const points = (id: number, gw: number) => ((id * 7 + gw * 5) % 17) - 1;
const data = (settled: number): SeasonData => ({
  season: SEASON,
  generatedAt: "2027-05-30T10:00:00Z",
  gameweeks: Array.from({ length: WEEKS }, (_, i) => [i + 1, i < settled ? 1 : 0, i < settled ? 50 : null, 3]),
  players: Array.from({ length: 60 }, (_, i) => [i + 1, 1000 + i, i % 9 === 0 ? LONG : `P${i + 1}`, "ABC", ...Array.from({ length: WEEKS }, (_, w) => points(i + 1, w + 1))]),
});

const team = (gw: number): [number, null, SeasonPick[]] => [gw, null, Array.from({ length: 15 }, (_, i) => [gw + i, i === 4 ? 2 : i < 11 ? 1 : 0, i === 4 ? 1 : i === 5 ? 2 : 0])];
const season = (settled: number, over: Partial<SeasonAnswer> = {}): SeasonAnswer => {
  const gws = Array.from({ length: settled }, (_, i) => i + 1);
  return {
    id: 1,
    team: "Sample Team",
    season: SEASON,
    gameweek: settled,
    weeks: gws.map((gw) => [gw, 50 + ((gw * 13) % 41) - 20, gw % 4 === 0 ? 4 : 0, gw * 51, gw % 9, 1, 8_765_432 + gw]),
    chips: [],
    teams: gws.map(team),
    missing: 0,
    ...over,
  };
};
const review = (settled: number, over: Partial<SeasonAnswer> = {}): SeasonReview => {
  const result = buildSeasonReview(season(settled, over), seasonContext(data(settled)));
  if (!result.ok) throw new Error(result.problem.kind);
  return result.review;
};
const card = (r: SeasonReview, without: CardPartId[] = [], example = false) => seasonCard(r, { season: SEASON, example, without: new Set(without) });

/** A stand-in for the canvas, a little wider than Geist: an em for anything outside Latin, and capitals by their real width. */
const measure: Measure = (text, { size, track = 0 }) => {
  const [ems, length] = widths.get(text) ?? emsOf(text);
  return (ems + track * length) * size;
};
const widths = new Map<string, [ems: number, length: number]>();
function emsOf(text: string): [number, number] {
  const all = characters(text);
  const ems = all.reduce((sum, c) => sum + (/[\u1100-\u{10ffff}]/u.test(c) && !/[−…–’]/.test(c) ? 1.25 : /[MW]/.test(c) ? 0.95 : /[A-Z]/.test(c) ? 0.72 : /[\s.,:ijl'1]/.test(c) ? 0.34 : 0.6), 0);
  widths.set(text, [ems, all.length]);
  return [ems, all.length];
}

type Text = Extract<Op, { kind: "text" }>;
const box = (t: Text) => {
  const left = t.align === "left" ? t.x : t.align === "right" ? t.x - t.width : t.x - t.width / 2;
  return { left, right: left + t.width, top: t.y - t.font.size * 0.72, bottom: t.y + t.font.size * 0.2 };
};

/** Nothing runs off the picture, out of its panel or over anything else. */
function check(c: ReturnType<typeof card>, name = "") {
  const ops = layoutSeasonCard(c, measure);
  const texts = ops.filter((op): op is Text => op.kind === "text");
  const panels = ops.filter((op): op is Extract<Op, { kind: "rect" }> => op.kind === "rect" && op.fill === CARD_COLOURS.panel);
  const boxes = texts.map(box);
  const problems: string[] = [];
  texts.forEach((t, i) => {
    const b = boxes[i];
    if (b.left < 59 || b.right > CARD_WIDTH - 59 || b.top < 30 || b.bottom > CARD_HEIGHT - 20) problems.push(`"${t.text}" is off the picture`);
    if (t.font.size < 22) problems.push(`"${t.text}" is too small to read`);
    const panel = panels.find((p) => t.y > p.y && t.y < p.y + p.h && t.x >= p.x && t.x <= p.x + p.w);
    if (panel && (b.top < panel.y + 8 || b.bottom > panel.y + panel.h - 6 || b.right > panel.x + panel.w - 20)) problems.push(`"${t.text}" runs out of its panel`);
    boxes.forEach((q, j) => {
      if (j > i && b.left < q.right && q.left < b.right && b.top < q.bottom && q.top < b.bottom) problems.push(`"${t.text}" is over "${texts[j].text}"`);
    });
  });
  expect(problems, name).toEqual([]);
  return { ops, texts: texts.map((t) => t.text) };
}

const ALL: CardPartId[] = ["team", "total", "rank", "over", "captaincy", "transfers", "bench", "hits", "bestCaptain", "bestTransfer", "chart"];

describe("what the season card says", () => {
  it("has the page's own figures, read from the review", () => {
    const r = review(17);
    const c = card(r);
    expect(c.title).toBe("My FPL season 2026/27");
    expect(c.counted).toBe("17 gameweeks, up to Gameweek 17");
    expect(c.stats.map((s) => s.value)).toEqual(["867", "8,765,449", signed(r.weeks!.over!)]);
    expect(r.total).toBe(867);
    expect(c.figures.map((f) => [f.id, f.value, f.tone])).toEqual(r.headline.map((h) => [h.key, signed(h.value!), headlineTone(h)]));
    expect(c.figures.find((f) => f.id === "transfers")!.text).toContain("3 gameweeks");
    expect(c.chart.map((w) => w.over)).toEqual(r.weeks!.rows.map((w) => w.over));
  });

  it("picks the best captain and transfer from the page's rows", () => {
    const r = review(17);
    const [captain, transfer] = card(r).bests;
    const top = Math.max(...r.captains!.rows.map((row) => row.extra));
    const row = r.captains!.rows.find((x) => x.extra === top)!;
    expect(captain).toMatchObject({ label: "Best captain", name: row.captain.name, value: `${row.points} pts`, detail: `GW${row.gameweek}, counted twice` });
    const gain = Math.max(...r.transfers!.rows.map((x) => x.gains?.[3] ?? -99));
    const move = r.transfers!.rows.find((x) => x.gains?.[3] === gain)!;
    expect(transfer.name).toBe(`${move.in[0].name} for ${move.out[0].name}`);
    expect(transfer.value).toBe(`+${gain} pts`);
  });

  it("grades moves over one gameweek until any have three, and says so", () => {
    const r = review(2);
    expect(r.transfers!.shown).toBe(1);
    expect(card(r).figures.find((f) => f.id === "transfers")!.text).toContain("over 1 gameweek");
  });

  it("keeps the bench neutral unless it is past the tracked managers', as the page does", () => {
    const bench = { key: "bench" as const, label: "", basis: "", text: "", value: -40 };
    expect(headlineTone({ ...bench, against: null })).toBe("flat");
    expect(headlineTone({ ...bench, against: 0 })).toBe("flat");
    expect(headlineTone({ ...bench, against: -3 })).toBe("down");
  });

  it("leaves out what is unticked, and lists what can be", () => {
    const r = review(17);
    expect(cardOptions(card(r)).map((o) => o.id)).toEqual(ALL);
    const none = card(r, ALL);
    expect(hasFigures(none)).toBe(false);
    expect(cardAlt(card(r, ["team"]))).not.toContain("Sample Team");
    expect(check(card(r, ["team"])).texts.join()).not.toContain("Sample Team");
    const { texts } = check(card(r, ["hits", "rank", "chart"]));
    expect(texts).not.toContain("Hits");
    expect(texts).not.toContain("overall rank");
    expect(texts.join()).not.toContain("average each");
  });

  it("says it is an example in the picture and in its words, with or without the team's name", () => {
    for (const without of [[], ["team"], ALL.filter((id) => id !== "hits")] as CardPartId[][]) {
      const c = card(review(17), without, true);
      expect(check(c).texts).toContain("EXAMPLE: made-up team");
      expect(cardAlt(c)).toMatch(/^An example with a made-up team\./);
    }
    expect(check(card(review(17))).texts.join()).not.toMatch(/example/i);
  });

  it("carries the page's caution and the site's address, and never a rating", () => {
    for (const weeks of [1, 3, 17]) {
      const { texts } = check(card(review(weeks)));
      expect(texts).toContain("fantasyplstats.com");
      expect(texts.join(" ")).toMatch(/hindsight/i);
      expect(cardAlt(card(review(weeks)))).not.toMatch(/skill|rating|score of|lucky/i);
    }
    expect(card(review(3)).note).toContain("only 3 gameweeks");
  });
});

describe("where it goes", () => {
  it("fits every name: long, wide, emoji, right to left, one long word, and nothing at all", () => {
    const names = {
      wide: "Ｗ".repeat(20),
      "very long": "W".repeat(60),
      words: "The Extraordinarily Long Winded Wanderers",
      emoji: "⚽🔥 Big 👨‍👩‍👧‍👦 Boys 🇨🇦",
      "all emoji": "👨‍👩‍👧‍👦".repeat(20),
      arabic: "فريق الأحلام الكبير جدا",
      cjk: "東京足球俱樂部".repeat(3),
      newline: "A\nB\u202eC",
      blank: " \u200f ",
    };
    for (const [name, value] of Object.entries(names)) for (const weeks of [1, 17, 38]) check(card(review(weeks, { team: value })), name);
    expect(card(review(17, { team: names.blank })).team).toBeNull();
    expect(drawnName(names.newline)).toBe("A BC");
  });

  it("never cuts an emoji in half, and reads a right-to-left name from the right", () => {
    const { ops } = check(card(review(17, { team: "👨‍👩‍👧‍👦".repeat(60) })));
    const name = ops.filter((op): op is Text => op.kind === "text" && op.text.includes("👨"));
    expect(name).toHaveLength(2);
    for (const line of name) expect(line.text.replaceAll("👨‍👩‍👧‍👦", "")).toMatch(/^…?$/);
    expect(readsRight("فريق United")).toBe(true);
    expect(readsRight("⚽ קבוצה")).toBe(true);
    expect(readsRight("United فريق")).toBe(false);
  });

  it("fits whatever is left when parts are unticked", () => {
    for (const [r, example] of [[review(17, { missing: 2 }), true], [review(3), false]] as const) {
      const full = cardOptions(card(r)).map((o) => o.id);
      for (let mask = 0; mask < 2 ** full.length; mask++) {
        const c = card(r, full.filter((_, i) => mask & (1 << i)), example);
        if (hasFigures(c)) check(c, `mask ${mask}`);
      }
    }
  });

  it("fits a first gameweek, a whole season, no teams, no averages, no history and big figures", () => {
    check(card(review(1)));
    expect(card(review(1)).chart).toEqual([]);
    check(card(review(38)));
    const noTeams = card(review(17, { teams: [], missing: 17 }));
    expect(noTeams.figures.map((f) => f.id)).toEqual(["bench", "hits"]);
    expect(noTeams.bests).toEqual([]);
    check(noTeams);
    const noHistory = card(review(17, { weeks: [] }));
    expect(noHistory.stats).toEqual([]);
    check(noHistory);
    const big = review(38);
    big.headline.forEach((h) => (h.value = -1234));
    check(card({ ...big, total: 123_456, rank: 12_345_678 }));
  });

  it("leaves a gap in the chart for a gameweek FPL didn't give, and a mark for one on the average", () => {
    const a = season(8);
    a.weeks = a.weeks.filter((w) => w[0] !== 4 && w[0] !== 5).map((w) => (w[0] === 6 ? [6, 50, 0, 1, 0, 0, null] : w));
    const result = buildSeasonReview(a, seasonContext(data(8)));
    if (!result.ok) throw new Error();
    const c = card(result.review);
    expect(c.chart.map((w) => w.over === null)).toEqual([false, false, false, true, true, false, false, false]);
    const { ops } = check(c);
    const bars = ops.filter((op) => op.kind === "rect" && op.w > 40 && op.w <= 44);
    expect(bars).toHaveLength(6);
  });

  it("is drawn in the light theme's colours", () => {
    const css = readFileSync(path.resolve(__dirname, "../src/app/globals.css"), "utf8");
    for (const [name, colour] of Object.entries(CARD_COLOURS)) expect(new RegExp(`--${name}: (#[0-9a-f]+);`).exec(css)?.[1], name).toBe(colour);
  });
});
