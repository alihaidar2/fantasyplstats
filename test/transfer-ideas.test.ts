import { describe, expect, it } from "vitest";
import type { Availability } from "../src/lib/fpl";
import {
  checkSquad,
  decodeToolsData,
  defaultStarters,
  EMPTY_STATE,
  encodePlannerState,
  resultingSquad,
  transferOut,
  transferSummary,
  type PlannerState,
  type PositionId,
  type ToolPlayer,
  type ToolsData,
  type ToolTeam,
} from "../src/lib/stats/tools";
import { buildToolsData } from "../src/lib/stats/tools-data";
import {
  applyIdea,
  BENCH_FACTOR,
  canSuggest,
  CROWD_REASON_SHARE,
  ELITE_REASON_SHARE,
  fixtureRecordLine,
  IN_WEIGHTS,
  MAX_ALTERNATIVES,
  MAX_IDEAS,
  MIN_RECORD_MATCHES,
  OUT_WEIGHTS,
  planIdeas,
  transferIdeas,
  type TransferSuggestion,
  expectedGain,
  formatGain,
} from "../src/lib/stats/transfer-ideas";
import { projectSnapshot } from "../src/lib/stats/projections";
import { buildFixtureSnapshot } from "./fixture-client";

// ─── A hand-built league ────────────────────────────────────────────────────
//
// 20 clubs that have played 16 matches, with six middling fixtures ahead.
// Every player starts every match with form 4, so nobody has a problem until
// a test gives him one. Ids encode the position: 1xx goalkeepers, 2xx
// defenders, 3xx midfielders, 4xx forwards; 11–40 at clubs 1–20.

const GWS = [17, 18, 19, 20, 21, 22];
const PRICE: Record<PositionId, number> = { 1: 45, 2: 50, 3: 70, 4: 75 };

/** One match per gameweek at these difficulties; an array is that gameweek's matches (none in a blank). */
const weeks = (...ds: (number | number[])[]): ToolTeam["fixtures"] =>
  ds.map((d) => [d].flat().map((difficulty) => ({ opponent: "OPP", home: true, difficulty })));

interface League {
  gameweeks?: number[];
  played?: number | null;
  players?: Record<number, Partial<ToolPlayer>>;
  fixtures?: Record<number, ToolTeam["fixtures"]>;
  elite?: ToolsData["elite"];
  recentMatches?: number | null;
}

function league({
  gameweeks = GWS,
  played = 16,
  players = {},
  fixtures = {},
  elite = null,
  recentMatches = null,
}: League = {}): ToolsData {
  const teams = new Map<number, ToolTeam>();
  for (let id = 1; id <= 20; id++) {
    teams.set(id, {
      id,
      short: `T${id}`,
      name: `Team ${id}`,
      fixtures: (fixtures[id] ?? weeks(3, 3, 3, 3, 3, 3)).slice(0, gameweeks.length),
      ...(played === null ? {} : { played }),
    });
  }
  const all: ToolPlayer[] = [];
  for (const position of [1, 2, 3, 4] as const) {
    for (let n = 1; n <= 20; n++) {
      const id = position * 100 + n;
      const p: ToolPlayer = {
        id,
        name: `P${id}`,
        fullName: `Player ${id}`,
        teamId: n,
        team: `T${n}`,
        position,
        price: PRICE[position],
        points: 64,
        form: 4,
        selected: 5,
        minutes: 1440,
        starts: 16,
        goals: 0,
        assists: 0,
        xg: 0,
        xa: 0,
        xgi: 0,
        bonus: 0,
        defensiveContribution: 0,
        cleanSheets: 0,
        saves: 0,
        availability: null,
        ...players[id],
      };
      all.push({ ...p, team: `T${p.teamId}` });
    }
  }
  return {
    generatedAt: "",
    season: "2026-27",
    gameweeks,
    teams,
    players: all,
    byId: new Map(all.map((p) => [p.id, p])),
    elite,
    recentMatches,
    fixtureRecord: [],
  };
}

/** Clubs 1–15, one player each. */
const SQUAD = [101, 102, 203, 204, 205, 206, 207, 308, 309, 310, 311, 312, 413, 414, 415];
const injured: Availability = { status: "injured", chance: 0, news: "Knee injury - Expected back 17 Jan" };
const doubtful: Availability = { status: "doubtful", chance: 75, news: "Knock - 75% chance of playing" };
const HARD = weeks(4, 4, 3, 4, 3, 3);

const ideasFor = (data: ToolsData, bank = 0, squad = SQUAD, starters?: number[]) =>
  transferIdeas({ squad, bank, starters }, data);
const texts = (s: TransferSuggestion, about: "out" | "in") =>
  s.reasons.filter((r) => r.about === about).map((r) => r.text);
const outs = (r: ReturnType<typeof transferIdeas>) => r.ideas.map((i) => i.out.id);
const allIns = (r: ReturnType<typeof transferIdeas>) =>
  r.ideas.flatMap((i) => [i.in.id, ...i.alternatives.map((a) => a.in.id)]);

describe("transfer ideas: when there are any", () => {
  it("says nothing for a squad with nothing wrong", () => {
    expect(ideasFor(league(), 50)).toEqual({ ideas: [], stuck: [] });
  });

  it("needs a full squad", () => {
    const data = league({ players: { 308: { availability: injured } } });
    expect(ideasFor(data).ideas).toHaveLength(1);
    expect(ideasFor(data, 0, SQUAD.slice(0, 14))).toEqual({ ideas: [], stuck: [] });
    expect(ideasFor(data, 0, [...SQUAD.slice(0, 14), 9999])).toEqual({ ideas: [], stuck: [] });
  });

  it("has none once the season is over", () => {
    const data = league({ gameweeks: [], players: { 308: { availability: injured } } });
    expect(ideasFor(data)).toEqual({ ideas: [], stuck: [] });
  });

  it("names a player with a problem but no replacement, instead of forcing one", () => {
    const data = league({ players: { 308: { availability: injured, price: 40 } } });
    const r = ideasFor(data);
    expect(r.ideas).toEqual([]);
    expect(r.stuck.map((p) => p.id)).toEqual([308]);
  });
});

describe("transfer ideas: legal moves only", () => {
  it("keeps to the position, the bank and players not in the squad", () => {
    const data = league({
      players: {
        308: { availability: injured, price: 60 },
        // The best midfielders cost more than 60 + 5; one owned midfielder is better still.
        316: { price: 66, form: 9 },
        317: { price: 65, form: 5 },
        309: { price: 60, form: 9 },
      },
    });
    const [idea] = ideasFor(data, 5).ideas;
    expect(idea.in.id).toBe(317);
    expect(idea.costChange).toBe(5);
    expect(idea.bankAfter).toBe(0);
    expect(idea.alternatives).toEqual([]);
    // One tenth more and the better one is affordable.
    expect(ideasFor(data, 6).ideas[0].in.id).toBe(316);
  });

  it("frees money when the replacement is cheaper", () => {
    const data = league({ players: { 308: { availability: injured, price: 100 } } });
    const [idea] = ideasFor(data, 3).ideas;
    expect(idea.costChange).toBe(-30);
    expect(idea.bankAfter).toBe(33);
  });

  it("allows at most three from a club after the move", () => {
    const players: League["players"] = {
      101: { teamId: 16 },
      203: { teamId: 16 },
      413: { teamId: 16 },
      308: { availability: injured },
      316: { form: 9 },
    };
    expect(allIns(ideasFor(league({ players })))).not.toContain(316);
    // Two there is fine, and so is replacing one of the three.
    expect(allIns(ideasFor(league({ players: { ...players, 413: {} } })))).toContain(316);
    expect(
      ideasFor(league({ players: { ...players, 413: {}, 308: { availability: injured, teamId: 16 } } })).ideas[0].in.id,
    ).toBe(316);
  });

  it("only brings in available players who start and have no problem of their own", () => {
    const data = league({
      players: {
        308: { availability: injured },
        313: { form: 9, availability: doubtful },
        314: { form: 9, starts: 5 },
        316: { form: 1 },
        317: { form: 9 },
        318: { form: 4.5 },
      },
      fixtures: { 17: HARD },
    });
    const ins = allIns(ideasFor(data));
    expect(ins[0]).toBe(318);
    for (const id of [313, 314, 316, 317]) expect(ins).not.toContain(id);
  });

  it("never brings back a player already transferred out", () => {
    const data = league({ players: { 308: { availability: injured }, 316: { form: 9 } } });
    const input = { squad: SQUAD, bank: 0 };
    expect(transferIdeas(input, data).ideas[0].in.id).toBe(316);
    expect(allIns(transferIdeas({ ...input, excluded: [316] }, data))).not.toContain(316);
  });

  it("leaves a player who can play alone unless the replacement ranks higher and fixes the problem", () => {
    // Hard fixtures and few starts, but nobody who could come in is near his form (320 sets the scale and has a hard run too).
    const star = league({ players: { 308: { form: 10, starts: 4 }, 320: { form: 10 } }, fixtures: { 8: HARD, 20: HARD } });
    expect(ideasFor(star)).toMatchObject({ ideas: [], stuck: [{ id: 308 }] });
    // Every other club's run is hardly easier (3.25 against 3.5).
    const fixtures = Object.fromEntries(Array.from({ length: 20 }, (_, i) => [i + 1, weeks(4, 3, 3, 3)]));
    const flat = league({ players: { 308: { form: 3, starts: 4 } }, fixtures: { ...fixtures, 8: weeks(4, 4, 3, 3) } });
    expect(ideasFor(flat)).toMatchObject({ ideas: [], stuck: [{ id: 308 }] });
  });
});

describe("transfer ideas: more than three from a club after a real-life move", () => {
  // T16 has 101, 203, 204 and 413 of the squad.
  const four: NonNullable<League["players"]> = { 101: { teamId: 16 }, 203: { teamId: 16 }, 204: { teamId: 16 }, 413: { teamId: 16 } };

  it("suggests only the full club's players out, each move legal on its own", () => {
    const data = league({ players: { ...four, 203: { teamId: 16, form: 0.5 }, 308: { availability: injured }, 217: { form: 9 }, 216: { form: 9.5 }, 317: { form: 9 }, 417: { form: 9 } } });
    const found = ideasFor(data);
    expect(outs(found)[0]).toBe(203);
    expect(outs(found).every((id) => [101, 203, 204, 413].includes(id))).toBe(true);
    // 413 has nothing wrong with him but his club: a replacement who ranks higher is still found.
    expect(outs(found)).toContain(413);
    expect(texts(found.ideas[0], "out")[0]).toBe("One of your 4 T16 players: your next transfers have to take the club back to 3");
    // Nobody from the club comes in, however good.
    expect(allIns(found)).not.toContain(216);
    // The injured player elsewhere waits, and isn't called stuck.
    expect(found.waiting?.map((p) => p.id)).toEqual([308]);
    expect(found.stuck).toEqual([]);
    // Every idea leaves three.
    for (const idea of found.ideas) {
      const after = SQUAD.map((id) => (id === idea.out.id ? idea.in.id : id));
      expect(after.filter((id) => data.byId.get(id)!.teamId === 16)).toHaveLength(3);
    }
  });

  it("has a player who left the league go first", () => {
    const gone: Availability = { status: "unavailable", chance: 0, news: "Has joined a club abroad" };
    const data = league({ players: { ...four, 413: { teamId: 16, availability: gone }, 203: { teamId: 16, form: 0.5 }, 217: { form: 9 } } });
    const found = ideasFor(data);
    expect(outs(found)[0]).toBe(413);
    expect(found.ideas[0].in.availability).toBeNull();
  });

  it("offers one of the sales at a time when two are needed", () => {
    const data = league({ players: { ...four, 205: { teamId: 16 }, 217: { form: 9 }, 218: { form: 8 } } });
    const found = ideasFor(data);
    expect(found.ideas.length).toBeGreaterThan(0);
    expect(found.ideas.every((i) => i.out.teamId === 16 && i.in.teamId !== 16)).toBe(true);
    // The first made, the next ideas are for the four that are left.
    const next = SQUAD.map((id) => (id === found.ideas[0].out.id ? found.ideas[0].in.id : id));
    const second = ideasFor(data, 0, next);
    expect(second.ideas.every((i) => i.out.teamId === 16)).toBe(true);
    expect(texts(second.ideas[0], "out")[0]).toMatch(/One of your 4 T16 players/);
  });

  it("changes nothing for any other squad", () => {
    expect(ideasFor(league({ players: { 308: { availability: injured } } })).waiting).toBeUndefined();
  });
});

describe("transfer ideas: who goes out", () => {
  it("weighs each problem above all the smaller ones together", () => {
    const { unavailable, doubtful: doubt, fixtures, form, minutes } = OUT_WEIGHTS;
    expect(unavailable).toBeGreaterThan(doubt + fixtures + form + minutes);
    expect(doubt).toBeGreaterThan(fixtures + form + minutes);
    expect(fixtures).toBeGreaterThan(form + minutes);
    expect(form).toBeGreaterThan(minutes);
  });

  it("orders ideas by the problem, and gives each reason with its number", () => {
    const data = league({
      players: {
        203: { starts: 4 },
        308: { form: 1.2 },
        310: { starts: 4 },
        413: { availability: doubtful },
        414: { availability: injured },
      },
      fixtures: { 10: HARD },
    });
    const r = ideasFor(data);
    expect(outs(r)).toEqual([414, 413, 310, 308, 203]);
    expect(r.ideas.map((i) => texts(i, "out"))).toEqual([
      ["Injured: Knee injury - Expected back 17 Jan (0% chance of playing)"],
      ["Doubtful: Knock - 75% chance of playing"],
      ["3 of the next 4 fixtures are rated hard (average difficulty 3.75)", "Started 4 of 16 matches"],
      ["Form 1.2 over 30 days; the 10 regular midfielders closest in price average 4.0"],
      ["Started 4 of 16 matches"],
    ]);
    expect(r.ideas.some((i) => i.fixturesOnly)).toBe(false);
  });

  it("puts a hard run on its own after every other idea, and marks it", () => {
    const fixtures = { 8: HARD, 9: weeks(5, 4, 4, 4), 3: weeks(3, [], 3, 3) };
    const alone = ideasFor(league({ fixtures }), 50);
    // Among themselves, the hardest run first (a blank counts as 6), then the id.
    expect(outs(alone)).toEqual([309, 203, 308]);
    expect(alone.ideas.map((i) => i.fixturesOnly)).toEqual([true, true, true]);
    expect(alone.ideas.map((i) => texts(i, "out"))).toEqual([
      ["4 of the next 4 fixtures are rated hard (average difficulty 4.25)"],
      ["No match in GW18"],
      ["3 of the next 4 fixtures are rated hard (average difficulty 3.75)"],
    ]);

    // Poor form alone weighs less than a hard run, yet comes first; a run next to another problem keeps its weight.
    const mixed = ideasFor(league({ players: { 308: { form: 1 }, 311: { form: 1 } }, fixtures }));
    expect(outs(mixed)).toEqual([308, 311, 309, 203]);
    expect(mixed.ideas.map((i) => i.fixturesOnly)).toEqual([false, false, true, true]);
    expect(texts(mixed.ideas[0], "out")).toHaveLength(2);
    // The replacement's run must still be clearly easier, and nobody with a hard run comes in.
    expect(allIns(mixed)).not.toContain(303);
    expect(allIns(mixed)).not.toContain(309);

    // It takes one of the five places only when the other ideas leave one.
    const many = Object.fromEntries([204, 205, 206, 310, 311].map((id) => [id, { form: 1 }]));
    expect(outs(ideasFor(league({ players: many, fixtures })))).toEqual([204, 205, 206, 310, 311]);

    // With nobody better to bring in he isn't named as stuck: a hard run alone isn't a problem to be stuck with.
    const everyone = Object.fromEntries(Array.from({ length: 20 }, (_, i) => [i + 1, HARD]));
    expect(ideasFor(league({ fixtures: everyone }))).toEqual({ ideas: [], stuck: [] });

    // A reserve goalkeeper's run doesn't matter; another bench player's still does.
    const starters = SQUAD.filter((id) => ![102, 207, 308, 415].includes(id));
    expect(outs(ideasFor(league({ fixtures: { 2: HARD, 8: HARD } }), 0, SQUAD, starters))).toEqual([308]);
  });

  it("counts a blank as bad, names it, and lets a double off", () => {
    const run = (fixtures: ToolTeam["fixtures"]) => {
      const r = ideasFor(league({ players: { 308: { starts: 4 } }, fixtures: { 8: fixtures } }));
      const reasons = texts(r.ideas[0], "out");
      expect(reasons.at(-1)).toBe("Started 4 of 16 matches");
      return reasons.length > 1 ? reasons.slice(0, -1) : undefined;
    };
    expect(run(weeks(3, [], 3, 3))).toEqual(["No match in GW18"]);
    expect(run(weeks(4, [], [], 3))).toEqual([
      "No match in GW18 and GW19; 1 of the next 2 fixtures is rated hard (average difficulty 3.5)",
    ]);
    expect(run(weeks(4, [4, 4], 4, 3))).toBeUndefined();
    // Easy matches around a blank are still a fair run, and gameweeks 5 and 6 don't count.
    expect(run(weeks(2, [], 2, 2))).toBeUndefined();
    expect(run(weeks(3, 3, 3, 3, 5, 5))).toBeUndefined();
  });

  it("puts a bench player's problem after a starter's, and ignores a reserve goalkeeper who doesn't play", () => {
    const data = league({ players: { 102: { form: 0, starts: 0 }, 308: { form: 0 }, 309: { form: 1 } } });
    const starters = SQUAD.filter((id) => ![102, 207, 308, 415].includes(id));
    expect(BENCH_FACTOR).toBeLessThan(1);
    expect(outs(ideasFor(data, 0, SQUAD, starters))).toEqual([309, 308]);
    const out = league({ players: { 102: { availability: injured } } });
    expect(outs(ideasFor(out, 0, SQUAD, starters))).toEqual([102]);
    // With no XI given, everyone is judged alike.
    expect(outs(ideasFor(data))).toEqual([102, 308, 309]);
  });

  it("doesn't judge form or starts in the first weeks", () => {
    const players = { 308: { form: 0, starts: 0 } };
    expect(ideasFor(league({ played: 3, players }))).toEqual({ ideas: [], stuck: [] });
    expect(ideasFor(league({ played: 4, players })).ideas).toHaveLength(1);
  });

  it("reads a file without matches played: form still counts, starts don't", () => {
    const r = ideasFor(league({ played: null, players: { 308: { form: 0 }, 309: { starts: 1 } } }));
    expect(outs(r)).toEqual([308]);
    expect(texts(r.ideas[0], "in").join()).not.toMatch(/Started/);
  });
});

describe("transfer ideas: who comes in", () => {
  const hurt = { 308: { availability: injured } };
  const topFor = (extra: League) => ideasFor(league({ ...extra, players: { ...hurt, ...extra.players } })).ideas[0].in.id;

  it("ranks by form, fixtures, starts, value and doubles, with ties broken by id", () => {
    expect(topFor({})).toBe(301);
    expect(topFor({ players: { 317: { form: 6 } } })).toBe(317);
    expect(topFor({ fixtures: { 17: weeks(2, 2, 3, 3) } })).toBe(317);
    expect(topFor({ players: Object.fromEntries([1, 2, 3, 4, 5, 6, 7, 13, 14, 15, 16].map((n) => [300 + n, { starts: 12 }])) })).toBe(317);
    expect(topFor({ players: { 317: { points: 90 } } })).toBe(317);
    expect(topFor({ fixtures: { 17: weeks(3, [3, 3], 3, 3) } })).toBe(317);
  });

  it("gives the numbers behind a replacement", () => {
    const data = league({
      players: { ...hurt, 317: { form: 6.24, points: 91, starts: 15 } },
      fixtures: { 17: weeks(2, [2, 3], 3, 4) },
    });
    expect(texts(ideasFor(data).ideas[0], "in")).toEqual([
      "Form 6.2 over 30 days",
      "2 of the next 5 fixtures are rated easy (average difficulty 2.8)",
      "Two matches in GW18",
      "Started 15 of 16 matches",
      "13.0 points per £1m this season",
    ]);
  });

  it("suggests one replacement per player out, with the next two behind it", () => {
    const r = ideasFor(league({ players: { ...hurt, 309: { availability: injured } } }));
    expect(outs(r)).toEqual([308, 309]);
    // Two different replacements, though the same one ranks first for both.
    expect(r.ideas.map((i) => i.in.id)).toEqual([301, 302]);
    expect(r.ideas[0].alternatives.map((a) => a.in.id)).toEqual([302, 303]);
    for (const i of r.ideas) {
      expect(i.alternatives).toHaveLength(MAX_ALTERNATIVES);
      expect(i.alternatives.every((a) => a.out.id === i.out.id)).toBe(true);
    }
  });

  it("stops at the longest list", () => {
    const players = Object.fromEntries(SQUAD.map((id) => [id, { availability: injured }]));
    expect(ideasFor(league({ players })).ideas).toHaveLength(MAX_IDEAS);
  });

  it("doesn't depend on the order of the players or the squad", () => {
    const data = league({ players: { ...hurt, 413: { form: 0 } }, fixtures: { 5: HARD } });
    const shuffled = { ...data, players: [...data.players].reverse() };
    expect(ideasFor(shuffled, 0, [...SQUAD].reverse())).toEqual(ideasFor(data));
  });
});

describe("transfer ideas: the end of the season", () => {
  it("counts only the gameweeks left", () => {
    const three = ideasFor(league({ gameweeks: [36, 37, 38], fixtures: { 8: weeks(4, 4, 3) } }));
    expect(texts(three.ideas[0], "out")).toEqual(["2 of the next 3 fixtures are rated hard (average difficulty 3.67)"]);
    const one = ideasFor(league({ gameweeks: [38], players: { 308: { starts: 4 } }, fixtures: { 8: weeks(4) } }));
    expect(texts(one.ideas[0], "out")[0]).toBe("The next fixture is rated hard (average difficulty 4)");
    expect(texts(one.ideas[0], "in")).toContain("The next fixture has difficulty 3");
  });
});

describe("transfer ideas: elite ownership", () => {
  const players = { 308: { availability: injured } };
  const elite = (owned: [number, number][]) => ({ gameweek: 16, managers: 18, owned: new Map(owned) });

  it("is a reason when enough of them own the replacement", () => {
    const r = ideasFor(league({ players, elite: elite([[301, 14], [302, 1], [320, 4]]) }));
    expect(ELITE_REASON_SHARE).toBe(0.25);
    expect(r.ideas[0].in.id).toBe(301);
    expect(texts(r.ideas[0], "in").at(-1)).toBe("14 of 18 elite teams own him");
    // 4 of 18 is under a quarter: it still counts in the ranking, but isn't given as a reason.
    expect(r.ideas[0].alternatives.map((a) => a.in.id)).toEqual([320, 302]);
    expect(texts(r.ideas[0].alternatives[0], "in").join()).not.toMatch(/elite/);
  });

  it("ranks a replacement higher the more of them own him, at three times the share", () => {
    expect(IN_WEIGHTS.elite).toBe(3);
    const top = (owned: [number, number][], extra: League["players"] = {}) =>
      ideasFor(league({ players: { ...players, ...extra }, elite: elite(owned) })).ideas[0].in.id;
    expect(top([])).toBe(301);
    expect(top([[320, 1]])).toBe(320);
    // 317's form is worth 4 x (1 - 4/6) = 1.33 more than the others': 7 of 18 (1.17) isn't enough, 9 of 18 (1.5) is.
    const form = { 317: { form: 6 } };
    expect(top([[320, 7]], form)).toBe(317);
    expect(top([[320, 9]], form)).toBe(320);
    // More managers than there are can't count for more than all of them.
    expect(top([[320, 40], [319, 18]])).toBe(319);
  });

  it("also raises the bar for selling a player they own", () => {
    // Poor form, but so widely owned that nobody ranks above him: named, not swapped.
    const data = { players: { 308: { form: 1.9 } } };
    expect(outs(ideasFor(league(data)))).toEqual([308]);
    expect(ideasFor(league({ ...data, elite: elite([[308, 18]]) }))).toMatchObject({ ideas: [], stuck: [{ id: 308 }] });
  });

  it("is left out when the file has none, and the order is then the four older parts' alone", () => {
    const r = ideasFor(league({ players: { ...players, 317: { form: 6 }, 316: { points: 90 } } }));
    expect(JSON.stringify(r)).not.toMatch(/elite/);
    expect(allIns(r)).toEqual([317, 316, 301]);
  });

  it("is optional in the data file, as are the matches played", async () => {
    const { snapshot } = await buildFixtureSnapshot(new Date("2026-11-21T12:00:00Z"));
    const plain = buildToolsData(snapshot);
    expect(plain).not.toHaveProperty("elite");
    expect(decodeToolsData(JSON.parse(JSON.stringify(plain))).elite).toBeNull();

    const file = JSON.parse(JSON.stringify(buildToolsData(snapshot, { gameweek: 3, managers: 3, owned: [[1, 2]] })));
    const data = decodeToolsData(file);
    expect(data.elite).toEqual({ gameweek: 3, managers: 3, owned: new Map([[1, 2]]) });
    for (const team of data.teams.values()) {
      const played = snapshot.fixtures.filter((f) => f.started && [f.team_h, f.team_a].includes(team.id)).length;
      expect(team.played).toBe(played);
    }

    // A file from before either was added, and one with an unusable elite field.
    const old = { ...plain, teams: plain.teams.map(([id, short, name]) => [id, short, name]) };
    expect([...decodeToolsData(old).teams.values()].every((t) => t.played === undefined)).toBe(true);

    // A file from before transfers, recent minutes and the ratings' record were added.
    const { recentMatches, fixtureRecord, ...rest } = plain;
    expect([recentMatches, fixtureRecord?.length]).toEqual([3, expect.any(Number)]);
    const decodedOld = decodeToolsData({
      ...rest,
      fields: plain.fields.slice(0, 23),
      players: plain.players.map((t) => t.slice(0, 23)),
    });
    expect(decodedOld.recentMatches).toBeNull();
    expect(decodedOld.fixtureRecord).toEqual([]);
    expect(decodedOld.players.every((p) => p.transfersIn === undefined && p.recentMinutes === undefined)).toBe(true);
    // Its ideas are the ones today's file gives, less the two sentences it has no figures for.
    const current = decodeToolsData(plain);
    const squad = ([1, 2, 3, 4] as const).flatMap((position, i) =>
      current.players
        .filter((p) => p.position === position && p.starts > 0)
        .sort((x, y) => x.form - y.form || x.id - y.id)
        .slice(0, [2, 5, 5, 3][i]),
    );
    const summary = (data: ToolsData) =>
      transferIdeas({ squad: squad.map((p) => p.id), bank: 1000 }, data).ideas.map((i) => [
        i.out.id,
        i.in.id,
        ...i.alternatives.map((alt) => alt.in.id),
        ...i.reasons.filter((r) => !r.text.startsWith("Bought by")).map((r) => r.text.replace(/ \(\d+ of the last \d+ minutes\)/, "")),
      ]);
    expect(summary(current).length).toBeGreaterThan(0);
    expect(summary(decodedOld)).toEqual(summary(current));
    expect(decodeToolsData({ ...file, elite: { managers: 0, owned: [] } }).elite).toBeNull();
  });
});

describe("transfer ideas: the weights", () => {
  it("are the ones docs/transfer-ideas-evidence.md gives", () => {
    expect(IN_WEIGHTS).toEqual({ form: 4, fixtures: 3, minutes: 2, value: 1, double: 0.5, elite: 3 });
    expect(OUT_WEIGHTS).toEqual({ unavailable: 16, doubtful: 8, fixtures: 4, form: 2, minutes: 1 });
  });
});

describe("transfer ideas: the crowd's buying and recent minutes", () => {
  const players = { 308: { availability: injured } };

  it("gives heavy buying as a reason without changing the order", () => {
    const moves = {
      301: { transfersIn: 1000, transfersOut: 4000 },
      302: { transfersIn: 39960, transfersOut: 32567 },
      303: { transfersIn: 2000, transfersOut: 500 },
      320: { transfersIn: 250000, transfersOut: 220432 },
    };
    const without = ideasFor(league({ players }));
    const r = ideasFor(league({ players: { ...players, ...moves } }));
    expect(allIns(r)).toEqual(allIns(without));
    expect(allIns(r)).toEqual([301, 302, 303]);
    expect(CROWD_REASON_SHARE).toBe(0.25);
    const [sold, bought, few] = [r.ideas[0], ...r.ideas[0].alternatives].map((s) => texts(s, "in").join("|"));
    // More sold than bought, and under a quarter of the position's most (29,568 net), say nothing.
    expect(sold).not.toMatch(/Bought/);
    expect(bought).toMatch(/\|Bought by 39,960 managers since the last deadline, sold by 32,567$/);
    expect(few).not.toMatch(/Bought/);
    expect(JSON.stringify(without)).not.toMatch(/Bought/);
  });

  it("shows minutes in the club's latest matches next to the starts, and judges by the starts alone", () => {
    const recent = { 308: { starts: 4, recentMinutes: 270 }, 301: { recentMinutes: 0 }, 302: { recentMinutes: 300 } };
    const without = ideasFor(league({ players: { 308: { starts: 4 } } }));
    const r = ideasFor(league({ players: recent, recentMatches: 3 }));
    expect(allIns(r)).toEqual(allIns(without));
    expect(texts(r.ideas[0], "out")).toEqual(["Started 4 of 16 matches (270 of the last 270 minutes)"]);
    expect(texts(r.ideas[0], "in")).toContain("Started 16 of 16 matches (0 of the last 270 minutes)");
    expect(texts(r.ideas[0].alternatives[0], "in")).toContain("Started 16 of 16 matches (270 of the last 270 minutes)");
    // Without the number of matches the minutes cover, or without the minutes, the sentence is the old one.
    const plain = ideasFor(league({ players: recent }));
    expect(texts(plain.ideas[0], "out")).toEqual(["Started 4 of 16 matches"]);
    expect(texts(r.ideas[0].alternatives[1], "in")).toContain("Started 16 of 16 matches");
  });
});

describe("transfer ideas: what the difficulty ratings have meant", () => {
  const row = (difficulty: number, matches: number, goalsFor: number, cleanSheets: number) => ({
    difficulty,
    matches,
    goalsFor,
    cleanSheets,
  });

  it("is one sentence over the ratings with enough matches", () => {
    expect(MIN_RECORD_MATCHES).toBe(30);
    expect(fixtureRecordLine([row(2, 89, 178, 29), row(3, 141, 185, 42), row(4, 73, 71, 14), row(5, 17, 19, 1)])).toBe(
      "This season, teams with a fixture rated 2 have scored 2.0 goals a match and kept a clean sheet in 33%; " +
        "rated 3, 1.3 and 30%; rated 4, 1.0 and 19%. These are today's ratings, which FPL revises.",
    );
  });

  it("waits until two ratings have enough matches", () => {
    expect(fixtureRecordLine([row(2, 29, 60, 10), row(3, 60, 80, 18), row(4, 29, 30, 5)])).toBeNull();
    expect(fixtureRecordLine([])).toBeNull();
    expect(fixtureRecordLine(undefined)).toBeNull();
  });
});

describe("transfer ideas in the planner", () => {
  const data = league({ players: { 308: { availability: injured }, 309: { form: 0 } } });
  const built = (squad = SQUAD): PlannerState => ({
    ...EMPTY_STATE,
    squad,
    starters: defaultStarters(squad, data.byId),
    captain: 310,
    vice: 413,
  });

  it("suggests with the money Plan transfers would start with", () => {
    // 2×45 + 5×50 + 5×70 + 3×75 = 915, so £8.5m is left.
    expect(planIdeas(built(), data).ideas[0]).toMatchObject({ costChange: 0, bankAfter: 85 });
    const planned: PlannerState = { ...built(), mode: "transfers", bank: 12 };
    expect(planIdeas(planned, data).ideas[0].bankAfter).toBe(12);
  });

  it("applies an idea from squad mode, keeping the squad, XI and captain", () => {
    const state = built();
    const [idea] = planIdeas(state, data).ideas;
    const next = applyIdea(state, idea.out.id, idea.in.id, data.byId);
    expect(next.mode).toBe("transfers");
    expect(next.squad).toEqual(SQUAD);
    expect(next.transfers).toEqual([{ out: 308, in: idea.in.id }]);
    expect(next.starters).toEqual(state.starters.map((id) => (id === 308 ? idea.in.id : id)));
    expect(next).toMatchObject({ captain: 310, vice: 413 });
    expect(transferSummary(next, data.byId)).toMatchObject({ made: 1, hitCost: 0, bankAfter: idea.bankAfter });
    expect(checkSquad(next, data.byId).complete).toBe(true);
    expect(encodePlannerState(next)).toContain(`out=308&in=${idea.in.id}`);
  });

  it("goes on from the squad after transfers, and the second one costs a hit", () => {
    const first = planIdeas(built(), data).ideas[0];
    const once = applyIdea(built(), first.out.id, first.in.id, data.byId);
    const [second] = planIdeas(once, data).ideas;
    expect(second.out.id).toBe(309);
    expect([first.in.id, 308]).not.toContain(second.in.id);
    const twice = applyIdea(once, second.out.id, second.in.id, data.byId);
    expect(transferSummary(twice, data.byId)).toMatchObject({ made: 2, hitCost: 4, bankAfter: second.bankAfter });
    expect(planIdeas(twice, data)).toEqual({ ideas: [], stuck: [] });
  });

  it("replaces a planned replacement in his own transfer", () => {
    const pool = league({ players: { 301: { availability: injured } } });
    const state: PlannerState = { ...built(), mode: "transfers", transfers: [{ out: 308, in: 301 }] };
    const [idea] = planIdeas(state, pool).ideas;
    expect(idea.out.id).toBe(301);
    expect(idea.in.id).not.toBe(308);
    const next = applyIdea(state, 301, idea.in.id, pool.byId);
    expect(next.transfers).toEqual([{ out: 308, in: idea.in.id }]);
    expect(resultingSquad(next)).toHaveLength(15);
    expect(transferSummary(next, pool.byId).bankAfter).toBe(idea.bankAfter);
  });

  it("waits while a sold player has no replacement, and refuses a move that isn't legal", () => {
    const open = transferOut({ ...built(), mode: "transfers" }, 308);
    expect(canSuggest(open)).toBe(false);
    expect(planIdeas(open, data)).toEqual({ ideas: [], stuck: [] });
    const state = built();
    expect(applyIdea(open, 309, 301, data.byId)).toBe(open);
    expect(applyIdea(state, 308, 309, data.byId)).toBe(state);
    expect(applyIdea(state, 308, 201, data.byId)).toBe(state);
    expect(applyIdea(state, 308, 9999, data.byId)).toBe(state);
  });
});

describe("transfer ideas on real figures", () => {
  it("only ever suggests legal transfers, whatever the squad", async () => {
    const { snapshot } = await buildFixtureSnapshot(new Date("2026-11-21T12:00:00Z"));
    const data = decodeToolsData(buildToolsData(snapshot));
    const need: Record<PositionId, number> = { 1: 2, 2: 5, 3: 5, 4: 3 };
    let seen = 0;
    for (let start = 0; start < 25; start++) {
      // A different legal squad each time: walk the players from another place.
      const left = { ...need };
      const clubs = new Map<number, number>();
      const squad: number[] = [];
      for (let i = 0; i < data.players.length; i++) {
        const p = data.players[(start * 17 + i * 7) % data.players.length];
        if (squad.includes(p.id) || left[p.position] === 0 || (clubs.get(p.teamId) ?? 0) >= 3) continue;
        left[p.position]--;
        clubs.set(p.teamId, (clubs.get(p.teamId) ?? 0) + 1);
        squad.push(p.id);
      }
      if (squad.length < 15) continue;
      const state: PlannerState = { ...EMPTY_STATE, squad, mode: "transfers", bank: start };
      const r = planIdeas(state, data);
      for (const s of r.ideas.flatMap((i) => [i, ...i.alternatives])) {
        seen++;
        const next = applyIdea(state, s.out.id, s.in.id, data.byId);
        expect(next).not.toBe(state);
        const errors = checkSquad(next, data.byId).issues.filter((i) => i.severity === "error");
        expect(errors).toEqual([]);
        expect(s.bankAfter).toBeGreaterThanOrEqual(0);
        expect(transferSummary(next, data.byId).bankAfter).toBe(s.bankAfter);
        expect(s.in.availability).toBeNull();
        expect(s.in.position).toBe(s.out.position);
      }
    }
    expect(seen).toBeGreaterThan(0);
  });
});

describe("expected points on transfer ideas", () => {
  it("gives the gain to one decimal place, and none without both figures", () => {
    expect(expectedGain({ xp3: 9.84 }, { xp3: 12.03 })).toBe(2.2);
    expect(expectedGain({ xp3: 5 }, { xp3: 3.76 })).toBe(-1.2);
    // A difference that rounds to nothing isn't a loss.
    expect(Object.is(expectedGain({ xp3: 5.04 }, { xp3: 5 }), 0)).toBe(true);
    expect(expectedGain({}, { xp3: 5 })).toBeNull();
    expect(expectedGain({ xp3: 5 }, {})).toBeNull();
    expect([formatGain(2.1), formatGain(-0.4), formatGain(0)]).toEqual(["+2.1", "-0.4", "0.0"]);
  });

  it("shows them on every idea without changing which ideas are found or their order", async () => {
    const { snapshot } = await buildFixtureSnapshot(new Date("2026-11-21T12:00:00Z"));
    const plain = decodeToolsData(buildToolsData(snapshot));
    const withFigures = decodeToolsData(buildToolsData(snapshot, null, projectSnapshot(snapshot)));
    expect(withFigures.projections).not.toBeNull();
    const need: Record<PositionId, number> = { 1: 2, 2: 5, 3: 5, 4: 3 };
    const swaps = (r: ReturnType<typeof planIdeas>) =>
      r.ideas.map((i) => [i.out.id, i.in.id, i.fixturesOnly, ...i.alternatives.map((a) => a.in.id)]);
    let seen = 0;
    let negative = 0;
    for (let start = 0; start < 25; start++) {
      const left = { ...need };
      const clubs = new Map<number, number>();
      const squad: number[] = [];
      for (let i = 0; i < plain.players.length; i++) {
        const p = plain.players[(start * 17 + i * 7) % plain.players.length];
        if (squad.includes(p.id) || left[p.position] === 0 || (clubs.get(p.teamId) ?? 0) >= 3) continue;
        left[p.position]--;
        clubs.set(p.teamId, (clubs.get(p.teamId) ?? 0) + 1);
        squad.push(p.id);
      }
      if (squad.length < 15) continue;
      const state: PlannerState = { ...EMPTY_STATE, squad, mode: "transfers", bank: start };
      const before = planIdeas(state, plain);
      const after = planIdeas(state, withFigures);
      expect(swaps(after)).toEqual(swaps(before));
      expect(after.stuck.map((p) => p.id)).toEqual(before.stuck.map((p) => p.id));
      for (const s of before.ideas.flatMap((i) => [i, ...i.alternatives])) {
        expect(s.expectedGain).toBeNull();
        expect(s.reasons.some((r) => /expected points/.test(r.text))).toBe(false);
      }
      for (const s of after.ideas.flatMap((i) => [i, ...i.alternatives])) {
        seen++;
        const gain = Math.round((s.in.xp3! - s.out.xp3!) * 10) / 10;
        expect(s.expectedGain).toBeCloseTo(gain, 10);
        if (gain < 0) negative++;
        const reason = s.reasons.filter((r) => /expected points/.test(r.text));
        expect(reason).toEqual([
          { about: "in", text: `${s.in.xp3!.toFixed(1)} expected points over the next 3 gameweeks, against ${s.out.xp3!.toFixed(1)} for ${s.out.name}` },
        ]);
      }
    }
    expect(seen).toBeGreaterThan(20);
    // The rules don't look at them, so some ideas go against them: those are the ones the panel marks.
    expect(negative).toBeGreaterThan(0);
  });
});
