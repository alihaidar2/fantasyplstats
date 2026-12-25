import { describe, expect, it, vi } from "vitest";
import { createHandlers, SEASON_LIMITS, type Client } from "../api/src/handlers";
import { createCache, createRateLimiter } from "../api/src/memory";
import { gradeMoves, movesSkipped } from "../src/lib/creators/score";
import type { ManagerTeams } from "../src/lib/creators/teams";
import { FplRequestError, type Entry, type EntryHistory, type EntryPicks } from "../src/lib/fpl";
import {
  buildSeasonReview,
  isSeasonAnswer,
  isSeasonData,
  moveWeeks,
  seasonBenchmark,
  seasonContext,
  toManagerTeams,
  type SeasonAnswer,
  type SeasonData,
  type SeasonPick,
  type SeasonReview,
} from "../src/lib/stats/season-review";

// Made-up players 1 to 20 and a made-up team: nobody's real season.
const SEASON = "2026-27";
const ME = 7;

/** Players 1 to 15 start the season; 16 to 20 are bought later. Player n scores n points in gameweek 1, and so on below. */
const POINTS: Record<number, number[]> = {
  1: [2, 2, 2, 2, 2],
  2: [6, 1, 1, 1, 1],
  3: [1, 1, 1, 1, 1],
  4: [2, 2, 2, 2, 2],
  5: [3, 3, 3, 3, 3],
  6: [8, 2, 2, 2, 2],
  7: [5, 12, 0, 3, 9],
  8: [10, 4, 15, 2, 6],
  9: [2, 2, 2, 2, 2],
  10: [13, 5, 2, 8, 2],
  11: [1, 9, 1, 1, 1],
  12: [0, 0, 0, 0, 0],
  13: [4, 1, 6, 1, 1],
  14: [2, 2, 2, 2, 2],
  15: [1, 1, 1, 1, 1],
  16: [0, 7, 3, 10, 4],
  17: [0, 2, 2, 2, 2],
  18: [5, 5, 5, 5, 5],
};

const data = (settled = 4): SeasonData => ({
  season: SEASON,
  generatedAt: "2026-09-20T10:00:00Z",
  // The game's most-captained player is 10 every week; the average score is 50.
  gameweeks: [1, 2, 3, 4, 5].map((gw) => [gw, gw <= settled ? 1 : 0, gw <= settled ? 50 : null, 10]),
  players: Object.entries(POINTS).map(([id, points]) => [Number(id), 1000 + Number(id), `P${id}`, "ABC", ...points]),
});

/** The fifteen in the named order, with one captain and one vice; `benched` starters were substituted for the players in `on`. */
const picks = (squad: number[], captain: number, vice: number, options: { triple?: boolean; boost?: boolean; out?: number[]; on?: number[]; armband?: number } = {}): SeasonPick[] => {
  const armband = options.armband ?? captain;
  return squad.map((id, i) => {
    const playing = options.boost || (i < 11 && !options.out?.includes(id)) || options.on?.includes(id);
    return [id, !playing ? 0 : id === armband ? (options.triple ? 3 : 2) : 1, id === captain ? 1 : id === vice ? 2 : 0];
  });
};

const SQUAD = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15];
/** Gameweek 3: 9 sold for 16. Gameweek 4: 11 and 14 sold for 17 and 18, a hit. */
const SQUAD_3 = SQUAD.map((id) => (id === 9 ? 16 : id));
const SQUAD_4 = SQUAD_3.map((id) => (id === 11 ? 17 : id === 14 ? 18 : id));

const answer = (over: Partial<SeasonAnswer> = {}): SeasonAnswer => ({
  id: ME,
  team: "Example United",
  season: SEASON,
  gameweek: 5,
  //      gw points cost total bench transfers rank
  weeks: [
    [1, 66, 0, 66, 7, 0, 900_000],
    [2, 48, 0, 114, 4, 0, 1_200_000],
    [3, 70, 0, 184, 9, 1, 800_000],
    [4, 40, 4, 220, 5, 2, 950_000],
    [5, 30, 0, 250, 3, 0, 990_000],
  ],
  chips: [["3xc", 3]],
  teams: [
    // Captain 10 (13 points): the most-captained, but 10's 13 is also the best of the eleven.
    [1, null, picks(SQUAD, 10, 8)],
    // Captain 8 (4); the crowd's 10 scored 5 and the best of the eleven, 7, scored 12.
    [2, null, picks(SQUAD, 8, 7)],
    // Triple Captain on 7, who didn't play (0): the armband went to the vice, 8 (15).
    [3, "3xc", picks(SQUAD_3, 7, 8, { triple: true, armband: 8, out: [7], on: [13] })],
    [4, null, picks(SQUAD_4, 10, 8)],
    [5, null, picks(SQUAD_4, 10, 8)],
  ],
  missing: 0,
  ...over,
});

const review = (a: SeasonAnswer = answer(), d: SeasonData = data(), benchmark: Parameters<typeof buildSeasonReview>[2] = null): SeasonReview => {
  const result = buildSeasonReview(a, seasonContext(d), benchmark);
  if (!result.ok) throw new Error(`no review: ${result.problem.kind}`);
  return result.review;
};

describe("the season review", () => {
  it("counts settled gameweeks only, and says which one is still being played", () => {
    const r = review();
    expect(r.counted).toBe(4);
    expect(r.through).toBe(4);
    expect(r.pending).toBe(5);
    expect(r.small).toBe(true);
    expect(r.verdict).toContain("Only 4 gameweeks are counted");
    expect(r.captains!.rows.map((row) => row.gameweek)).toEqual([1, 2, 3, 4]);
    expect(r.weeks!.rows.map((row) => row.gameweek)).toEqual([1, 2, 3, 4]);
  });

  it("sets each captain beside the best of the named eleven and the game's most-captained player", () => {
    const { rows } = review().captains!;
    expect(rows[0]).toMatchObject({ points: 13, extra: 13, triple: false, replaced: null });
    expect(rows[0].best).toMatchObject({ points: 13, gap: 0 });
    expect(rows[0].crowd).toMatchObject({ same: true, gap: 0, owned: true });

    // Gameweek 2: 8 scored 4, the crowd's 10 scored 5 and the eleven's best, 7, scored 12.
    expect(rows[1].captain.name).toBe("P8");
    expect(rows[1].best).toMatchObject({ player: { id: 7, name: "P7", code: 1007, club: "ABC" }, points: 12, gap: -8 });
    expect(rows[1].crowd).toMatchObject({ player: { id: 10 }, points: 5, gap: -1, same: false });
  });

  it("gives the armband to the vice-captain when the captain didn't play, and counts a Triple Captain twice more", () => {
    const row = review().captains!.rows[2];
    expect(row.captain.id).toBe(8);
    expect(row.replaced?.id).toBe(7);
    expect(row.triple).toBe(true);
    expect(row.points).toBe(15);
    expect(row.extra).toBe(30);
    // The crowd's 10 scored 2: tripled too, the armband would have added 4.
    expect(row.crowd!.gap).toBe(26);
    expect(row.best.gap).toBe(0);
  });

  it("doesn't look at the bench for the best captain, unless it was a Bench Boost", () => {
    // 13 is on the bench in gameweek 1 and outscores nobody there; give him the week's top score.
    const d = data();
    d.players.find((p) => p[0] === 13)![4] = 40;
    expect(review(answer(), d).captains!.rows[0].best.points).toBe(13);
    const boosted = answer();
    boosted.teams[0] = [1, "bboost", picks(SQUAD, 10, 8, { boost: true })];
    expect(review(boosted, d).captains!.rows[0].best).toMatchObject({ player: { id: 13 }, points: 40, gap: -27 });
  });

  it("adds the captains up against both, and says hindsight is hindsight", () => {
    const { captains } = review();
    expect(captains!.extra).toBe(13 + 4 + 30 + 8);
    expect(captains!.vsCrowd).toEqual({ weeks: 4, total: 25, differed: 2, won: 1, lost: 1 });
    // Gameweek 2 (4 against 12) and gameweek 4 (8 against 16's 10).
    expect(captains!.vsBest).toBe(-10);
    expect(captains!.hadBest).toBe(2);
    expect(captains!.text).toMatch(/hindsight/i);
  });

  it("grades transfers as score.ts does: bought minus sold over 1, 3 and 6 gameweeks, once settled", () => {
    const { transfers } = review();
    expect(transfers!.rows).toHaveLength(2);
    // Gameweek 3: 16 for 9. One gameweek: 3 - 2. Three gameweeks need gameweek 5, which isn't settled.
    expect(transfers!.rows[0]).toMatchObject({ gameweek: 3, cost: 0, chip: null, gains: { 1: 1, 3: null, 6: null } });
    expect(transfers!.rows[0].in.map((p) => p.id)).toEqual([16]);
    expect(transfers!.rows[0].out.map((p) => p.id)).toEqual([9]);
    // Gameweek 4: 17 and 18 for 11 and 14, for a hit. (2 + 5) - (1 + 2).
    expect(transfers!.rows[1]).toMatchObject({ gameweek: 4, cost: 4, gains: { 1: 4, 3: null, 6: null } });
    expect(transfers!.totals[1]).toEqual({ n: 2, total: 5 });
    expect(transfers!.totals[3]).toEqual({ n: 0, total: 0 });
    expect(transfers!.hits[1]).toBe(4);

    // With every gameweek settled, gameweek 3's move has its three gameweeks.
    const later = review(answer(), data(5)).transfers!;
    expect(later.rows[0].gains).toEqual({ 1: 1, 3: 3 + 10 + 4 - 6, 6: null });
    expect(later.totals[3]).toEqual({ n: 1, total: 11 });
  });

  it("uses the same function as the creators' calls for a move", () => {
    const context = seasonContext(data(5));
    const teams = toManagerTeams(answer(), context);
    const [move] = moveWeeks(teams.managers[0].gameweeks, 5, context);
    expect(move.gains).toEqual(gradeMoves(3, [{ id: 16 }], [{ id: 9 }], context)!.gains);
    expect(movesSkipped({ chip: "wildcard", in: [1], out: [2] })).toBe("chip");
  });

  it("doesn't grade a Wildcard or a Free Hit, and compares the week after a Free Hit with the squad before it", () => {
    const a = answer();
    a.teams[2] = [3, "freehit", picks([1, 2, 3, 4, 5, 6, 7, 8, 16, 17, 18, 12, 13, 14, 15], 8, 7)];
    a.teams[3] = [4, null, picks(SQUAD_3, 10, 8)];
    a.chips = [["freehit", 3]];
    const { rows } = review(a).transfers!;
    expect(rows[0]).toMatchObject({ gameweek: 3, chip: "Free Hit", gains: null });
    // Gameweek 4 against gameweek 2's squad: only 16 for 9.
    expect(rows[1].in.map((p) => p.id)).toEqual([16]);
    expect(rows[1].out.map((p) => p.id)).toEqual([9]);
    expect(rows[1].gains![1]).toBe(10 - 2);
  });

  it("says what a Triple Captain and a Bench Boost added", () => {
    expect(review().chips).toEqual([expect.objectContaining({ chip: "Triple Captain", gameweek: 3, points: 70, added: 15 })]);
    const a = answer({ chips: [["bboost", 1]] });
    a.teams[0] = [1, "bboost", picks(SQUAD, 10, 8, { boost: true })];
    a.teams[2] = [3, null, picks(SQUAD_3, 8, 7)];
    const [chip] = review(a).chips;
    // 12, 13, 14 and 15 in gameweek 1: 0 + 4 + 2 + 1.
    expect(chip).toMatchObject({ chip: "Bench Boost", gameweek: 1, added: 7 });
    expect(chip.text).toContain("7 points");
  });

  it("adds up the bench, the hits and the gameweeks against the game's average", () => {
    const r = review();
    expect(r.bench).toMatchObject({ total: 25, weeks: 4, worst: { gameweek: 3, points: 9 } });
    expect(r.hits).toMatchObject({ total: 4, weeks: 1 });
    expect(r.weeks!.rows[3]).toMatchObject({ gameweek: 4, points: 36, average: 50, over: -14, rank: 950_000, cost: 4 });
    expect(r.weeks).toMatchObject({ over: 66 + 48 + 70 + 36 - 200, beat: 2, compared: 4 });
  });

  it("ranks the four against their benchmarks, and leaves the bench out when it has none", () => {
    const r = review();
    const by = Object.fromEntries(r.headline.map((h) => [h.key, h]));
    expect(by.captaincy).toMatchObject({ value: 25, against: 25 });
    expect(by.transfers).toMatchObject({ value: 5, against: 5 });
    expect(by.bench).toMatchObject({ value: -25, against: null });
    expect(by.hits).toMatchObject({ value: -4, against: -4 });
    expect(r.verdict).toContain("Your biggest loss is hits: −4 against taking none.");
    expect(r.verdict).toContain("Your biggest gain is captaincy: +25 against the game's most-captained player.");
    expect(r.compare).toBeNull();
  });

  it("never rates the manager or calls any of it skill", () => {
    const text = JSON.stringify(review(answer(), data(5), benchmarkOf()));
    expect(text).not.toMatch(/skill|rating|out of 10|score of|grade [A-F]\b|lucky|unlucky/i);
  });

  it("is still a review when FPL gave no teams: the bench, hits, chips and gameweeks stand alone", () => {
    const r = review(answer({ teams: [], missing: 5 }));
    expect(r.captains).toBeNull();
    expect(r.transfers).toMatchObject({ rows: [], unread: 2 });
    expect(r.missing).toBe(5);
    expect(r.bench!.total).toBe(25);
    expect(r.hits.total).toBe(4);
    expect(r.weeks!.rows).toHaveLength(4);
    expect(r.headline.find((h) => h.key === "captaincy")).toMatchObject({ value: null, against: null });
  });

  it("leaves a gameweek's captain and moves out when its team is missing, and says moves can't be read", () => {
    const a = answer({ missing: 1 });
    a.teams = a.teams.filter(([gw]) => gw !== 3);
    const r = review(a);
    expect(r.captains!.rows.map((row) => row.gameweek)).toEqual([1, 2, 4]);
    // Gameweek 3's squad is unknown, so neither it nor gameweek 4 has a squad before it to compare with.
    expect(r.transfers!.rows).toEqual([]);
    expect(r.transfers!.unread).toBe(2);
  });

  it("has no bench figure when the record came from teams without one", () => {
    const a = answer();
    a.weeks = a.weeks.map(([gw, points, cost, total, , transfers, rank]) => [gw, points, cost, total, null, transfers, rank]);
    const r = review(a);
    expect(r.bench).toBeNull();
    expect(r.headline.find((h) => h.key === "bench")!.value).toBeNull();
  });

  it("refuses a team from another season, and one with nothing settled", () => {
    const context = seasonContext(data());
    expect(buildSeasonReview(answer({ season: "2025-26" }), context)).toEqual({ ok: false, problem: { kind: "season", season: "2025-26" } });
    expect(buildSeasonReview(answer(), seasonContext(data(0)))).toEqual({ ok: false, problem: { kind: "nothing_settled" } });
  });

  it("names a player the build doesn't have by his id, and leaves his week's moves ungraded", () => {
    const a = answer();
    a.teams[3] = [4, null, picks(SQUAD_3.map((id) => (id === 11 ? 99 : id)), 10, 8)];
    const row = review(a).transfers!.rows[1];
    expect(row.in[0]).toEqual({ id: 99, code: 0, name: "Player 99", club: "" });
    expect(row.gains).toBeNull();
  });
});

// ─── Against the tracked managers ───────────────────────────────────────────

/** Two made-up managers in the teams file's shape, from two answers. */
function benchmarkOf() {
  const context = seasonContext(data(5));
  const one = toManagerTeams(answer(), context);
  const other = answer();
  other.weeks = other.weeks.map(([gw, points, , total, , transfers, rank]) => [gw, points, 0, total, 10, transfers, rank]);
  other.teams = other.teams.map(([gw, , list]) => [gw, null, picks(list.map((p) => p[0]), 10, 8)]);
  other.chips = [];
  const two = toManagerTeams(other, context);
  const teams: ManagerTeams = { ...one, managers: [{ ...one.managers[0], id: "a" }, { ...two.managers[0], id: "b" }] };
  return seasonBenchmark(teams, context);
}

describe("the tracked managers' figures", () => {
  it("are worked out by the same rules, a gameweek", () => {
    const b = benchmarkOf()!;
    expect(b.managers).toBe(2);
    expect(b.through).toBe(5);
    // Manager a's captains: 13, 4, 15, 8, 2 (not doubled). Manager b captained 10 throughout: 13, 5, 2, 8, 2.
    expect(b.captain).toBeCloseTo((42 / 5 + 30 / 5) / 2);
    expect(b.captainVsGame).toBeCloseTo((-1 + 13) / 5 / 2);
    expect(b.bench).toBeCloseTo((28 / 5 + 10) / 2);
    expect(b.hits).toBeCloseTo(4 / 5 / 2);
    // Both made the same moves: gameweek 3's and gameweek 4's, each twice.
    expect(b.transfers[1]).toEqual({ n: 4, mean: 2.5 });
    expect(b.transfers[3]).toEqual({ n: 2, mean: 11 });
    expect(b.transfers[6]).toBeNull();
    expect(b.chips["3xc"]).toEqual({ n: 1, mean: 15, lowest: 15, highest: 15 });
  });

  it("is null for another season's file", () => {
    const context = seasonContext(data(5));
    expect(seasonBenchmark({ ...toManagerTeams(answer(), context), season: "2025-26" }, context)).toBeNull();
  });

  it("set the visitor's figures beside theirs, and give the bench a benchmark", () => {
    const b = benchmarkOf()!;
    const r = review(answer(), data(5), b);
    expect(r.compare!.managers).toBe(2);
    const labels = r.compare!.rows.map((row) => row.label);
    expect(labels).toEqual([
      "Captain's points a gameweek",
      "Captain against the most-captained, a gameweek",
      "Left on the bench a gameweek",
      "Spent on hits a gameweek",
      "Transfers: bought minus sold, first gameweek",
      "Transfers: bought minus sold, first 3 gameweeks",
      "Triple Captain added",
    ]);
    expect(r.compare!.rows[2]).toMatchObject({ you: "5.6", them: "7.8" });
    // 7.8 a gameweek over five is 39; the visitor left 28.
    const bench = r.headline.find((h) => h.key === "bench")!;
    // A quieter bench than theirs isn't a gain: it counts as nothing lost.
    expect(bench).toMatchObject({ value: -28, against: 0 });
    expect(bench.text).toContain("11 fewer than the tracked managers' average");
    const b2 = { ...b, bench: 2 };
    expect(review(answer(), data(5), b2).headline.find((h) => h.key === "bench")).toMatchObject({ value: -28, against: -18 });
  });
});

// ─── The files ──────────────────────────────────────────────────────────────

describe("the answer and the data file", () => {
  it("are recognised, and a host's error page isn't", () => {
    expect(isSeasonAnswer(answer())).toBe(true);
    expect(isSeasonAnswer({ ...answer(), teams: [[1, null, [[1, 2]]]] })).toBe(false);
    expect(isSeasonAnswer({ error: "rate_limited" })).toBe(false);
    expect(isSeasonData(data())).toBe(true);
    expect(isSeasonData({ season: SEASON })).toBe(false);
  });

  it("reads points by gameweek, and has none for an unknown player or gameweek", () => {
    const context = seasonContext(data());
    expect(context.points(8, 3)).toBe(15);
    expect(context.points(99, 3)).toBeNull();
    expect(context.points(8, 9)).toBeNull();
    expect([...context.settled]).toEqual([1, 2, 3, 4]);
    expect(context.latest).toBe(5);
    expect(context.averages.has(5)).toBe(false);
  });
});

// ─── GET /api/season/{id} ───────────────────────────────────────────────────

const GW = 4;
const entry = (extra: Partial<Entry> = {}): Entry => ({
  id: ME,
  name: "Example United",
  player_first_name: "Sam",
  player_last_name: "Sample",
  joined_time: "2026-07-20T10:00:00Z",
  current_event: GW,
  started_event: 1,
  leagues: { classic: [] },
  ...extra,
});
const history = (from = 1): EntryHistory => ({
  current: Array.from({ length: GW - from + 1 }, (_, i) => ({
    event: from + i,
    points: 50 + i,
    total_points: 50 * (i + 1),
    overall_rank: 1000 - i,
    event_transfers: i,
    event_transfers_cost: i === 2 ? 4 : 0,
    points_on_bench: 6,
  })),
  past: [],
  chips: [{ name: "bboost", event: 2 }],
});
const picksOf = (gw: number, extra: Partial<EntryPicks> = {}): EntryPicks => ({
  active_chip: gw === 2 ? "bboost" : null,
  entry_history: { event: gw, points: 50, total_points: 50 * gw, overall_rank: 1000, bank: 0, value: 1000, event_transfers: 0, event_transfers_cost: 0, points_on_bench: 3 },
  picks: SQUAD.map((element, i) => ({ element, position: i + 1, multiplier: i === 9 ? 2 : i < 11 ? 1 : 0, is_captain: i === 9, is_vice_captain: i === 7 })),
  ...extra,
});
const http = (status: number) => new FplRequestError(`HTTP ${status}`, "https://fpl.test/x/", status);

function setup(over: Partial<Client> = {}, options: Partial<Parameters<typeof createHandlers>[0]> = {}) {
  const client = {
    getEntry: vi.fn(over.getEntry ?? (async () => entry())),
    getLeagueStandings: vi.fn(async () => Promise.reject(new Error("not used"))),
    getEntryPicks: vi.fn(over.getEntryPicks ?? (async (_id: number, gw: number) => picksOf(gw))),
    getEntryHistory: vi.fn(over.getEntryHistory ?? (async () => history())),
  };
  return { client, api: createHandlers({ client: client as unknown as Client, ...options }) };
}

describe("GET /api/season/{id}", () => {
  it("answers with the record and every gameweek's team, in 2 requests and one a gameweek", async () => {
    const { api, client } = setup();
    const result = await api.season("a", String(ME));
    expect(result.status).toBe(200);
    expect(result.headers["Cache-Control"]).toBe("public, max-age=300");
    const body = result.body as SeasonAnswer;
    expect(isSeasonAnswer(body)).toBe(true);
    expect(body).toMatchObject({ id: ME, team: "Example United", season: SEASON, gameweek: GW, missing: 0, chips: [["bboost", 2]] });
    expect(body.weeks[2]).toEqual([3, 52, 4, 150, 6, 2, 998]);
    expect(body.teams.map((t) => t[0]).sort()).toEqual([1, 2, 3, 4]);
    expect(body.teams.find((t) => t[0] === 2)![1]).toBe("bboost");
    expect(body.teams[0][2][9]).toEqual([10, 2, 1]);
    expect(body.teams[0][2][7]).toEqual([8, 1, 2]);
    expect(client.getEntry).toHaveBeenCalledTimes(1);
    expect(client.getEntryHistory).toHaveBeenCalledTimes(1);
    expect(client.getEntryPicks).toHaveBeenCalledTimes(GW);
    // Nothing about the person: FPL's answer has the manager's name.
    expect(JSON.stringify(body)).not.toMatch(/Sam|Sample/);
  });

  it("names the eleven as it was at the deadline, with the multipliers that counted", async () => {
    // FPL's picks have 13 in the eleven for 7, who didn't play.
    const swapped = SQUAD.map((id) => (id === 7 ? 13 : id === 13 ? 7 : id));
    const { api } = setup({
      getEntryPicks: async (_id, gw) =>
        picksOf(gw, {
          picks: swapped.map((element, i) => ({ element, position: i + 1, multiplier: i < 11 ? 1 : 0, is_captain: false, is_vice_captain: false })),
          automatic_subs: [{ element_in: 13, element_out: 7 }],
        }),
    });
    const body = (await api.season("a", String(ME))).body as SeasonAnswer;
    expect(body.teams[0][2].map((p) => p[0])).toEqual(SQUAD);
    expect(body.teams[0][2][6]).toEqual([7, 0, 0]);
    expect(body.teams[0][2][12]).toEqual([13, 1, 0]);
  });

  it("keeps finished gameweeks, so a second look asks FPL only for the newest", async () => {
    let now = 0;
    const { api, client } = setup({}, { cache: createCache({ now: () => now }), seasonCache: createCache({ now: () => now }) });
    await api.season("a", String(ME));
    // Two hours on: the team, the history and the newest gameweek have lapsed; gameweeks 1 to 3 haven't.
    now = 2 * 60 * 60_000;
    await api.season("a", String(ME));
    expect(client.getEntry).toHaveBeenCalledTimes(2);
    expect(client.getEntryHistory).toHaveBeenCalledTimes(2);
    expect(client.getEntryPicks).toHaveBeenCalledTimes(GW + 1);
    expect(client.getEntryPicks).toHaveBeenLastCalledWith(ME, GW);
  });

  it("reads a kept history again when the newest gameweek's picks show the team's total has moved", async () => {
    let now = 0;
    let bonus = 0;
    const settled = (h: ReturnType<typeof history>) => ({ ...h, current: h.current.map((w) => (w.event === GW ? { ...w, total_points: w.total_points + bonus } : w)) });
    const { api, client } = setup(
      {
        getEntryHistory: async () => settled(history()),
        getEntryPicks: async (_id, gw) => {
          const picks = picksOf(gw);
          const total = history().current.find((w) => w.event === gw)!.total_points;
          return { ...picks, entry_history: { ...picks.entry_history, total_points: total + (gw === GW ? bonus : 0) } };
        },
      },
      { cache: createCache({ now: () => now }), seasonCache: createCache({ now: () => now }) },
    );
    const last = async () => ((await api.season("a", String(ME))).body as SeasonAnswer).weeks.at(-1)!;
    const before = (await last())[3];
    // Half an hour on, inside the hour a history is kept: bonus has been added.
    now = 30 * 60_000;
    bonus = 7;
    expect((await last())[3]).toBe(before + 7);
    expect(client.getEntryHistory).toHaveBeenCalledTimes(2);
    // Standing still, nothing more is asked.
    now += 11 * 60_000;
    await last();
    expect(client.getEntryHistory).toHaveBeenCalledTimes(2);
  });

  it("doesn't call the new gameweek's team missing while FPL hasn't opened it", async () => {
    const { api } = setup({ getEntryPicks: async (_id, gw) => (gw === GW ? Promise.reject(http(404)) : picksOf(gw)) });
    const body = (await api.season("a", String(ME))).body as SeasonAnswer;
    expect(body).toMatchObject({ missing: 0 });
    expect(body.teams).toHaveLength(GW - 1);
  });

  it("asks only for the gameweeks a late starter played", async () => {
    const { api, client } = setup({ getEntryHistory: async () => history(3) });
    const body = (await api.season("a", String(ME))).body as SeasonAnswer;
    expect(body.teams.map((t) => t[0]).sort()).toEqual([3, 4]);
    expect(client.getEntryPicks).toHaveBeenCalledTimes(2);
  });

  it("leaves out a gameweek FPL fails on, counts it and isn't cached by browsers", async () => {
    const { api } = setup({ getEntryPicks: async (_id, gw) => (gw === 2 ? Promise.reject(http(500)) : picksOf(gw)) });
    const result = await api.season("a", String(ME));
    const body = result.body as SeasonAnswer;
    expect(result.status).toBe(200);
    expect(body.missing).toBe(1);
    expect(body.teams.map((t) => t[0]).sort()).toEqual([1, 3, 4]);
    expect(result.headers["Cache-Control"]).toBe("no-store");
  });

  it("builds the record from the teams when the history fails", async () => {
    const { api, client } = setup({ getEntryHistory: async () => Promise.reject(http(500)), getEntry: async () => entry({ started_event: 2 }) });
    const body = (await api.season("a", String(ME))).body as SeasonAnswer;
    expect(client.getEntryPicks).toHaveBeenCalledTimes(3);
    expect(body.weeks.map((w) => w[0]).sort()).toEqual([2, 3, 4]);
    expect(body.weeks[0]).toEqual([expect.any(Number), 50, 0, expect.any(Number), 3, 0, 1000]);
    expect(body.chips).toEqual([["bboost", 2]]);
    expect(isSeasonAnswer(body)).toBe(true);
  });

  it("answers with the record alone when no team arrives, and fails when nothing does", async () => {
    const noTeams = setup({ getEntryPicks: async () => Promise.reject(http(500)) });
    const body = (await noTeams.api.season("a", String(ME))).body as SeasonAnswer;
    expect(body).toMatchObject({ teams: [], missing: GW });
    expect(body.weeks).toHaveLength(GW);

    const nothing = setup({ getEntryPicks: async () => Promise.reject(http(500)), getEntryHistory: async () => Promise.reject(http(500)) });
    const failed = await nothing.api.season("a", String(ME));
    expect(failed.status).toBe(502);
    expect(failed.body).toEqual({ error: "fpl_unavailable" });
  });

  it("stops waiting for slow gameweeks and answers with the rest", async () => {
    vi.useFakeTimers();
    try {
      const { api } = setup({ getEntryPicks: async (_id, gw) => (gw === 1 ? new Promise<EntryPicks>(() => {}) : picksOf(gw)) }, { timeoutMs: 1000 });
      const pending = api.season("a", String(ME));
      await vi.advanceTimersByTimeAsync(900);
      const body = (await pending).body as SeasonAnswer;
      expect(body.missing).toBe(1);
      expect(body.teams).toHaveLength(3);
    } finally {
      vi.useRealTimers();
    }
  });

  it("refuses a bad id before the rate limit, and has a smaller share of its own", async () => {
    const seasonLimiter = createRateLimiter(SEASON_LIMITS);
    const { api, client } = setup({}, { seasonLimiter });
    for (let i = 0; i < 50; i++) expect((await api.season("a", "not-an-id")).status).toBe(400);
    expect(client.getEntry).not.toHaveBeenCalled();
    for (let i = 0; i < SEASON_LIMITS.perCaller; i++) expect((await api.season("a", String(ME))).status).toBe(200);
    const limited = await api.season("a", String(ME));
    expect(limited.status).toBe(429);
    expect(limited.headers["Retry-After"]).toBe("60");
    // The other endpoints' share is untouched.
    expect((await api.team("a", String(ME))).status).toBe(200);
  });

  it("says so when the team doesn't exist or hasn't played, never with a 404", async () => {
    expect((await setup({ getEntry: async () => Promise.reject(http(404)) }).api.season("a", "5")).body).toEqual({ error: "not_found" });
    expect((await setup({ getEntry: async () => Promise.reject(http(404)) }).api.season("a", "5")).status).toBe(422);
    expect((await setup({ getEntry: async () => entry({ current_event: null }) }).api.season("a", "5")).body).toEqual({ error: "no_team_yet" });
  });
});
