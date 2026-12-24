import { describe, expect, it, vi } from "vitest";
import { cacheKeys, createHandlers, errorCode, nearestRivals, type Client, type HandlerOptions } from "../api/src/handlers";
import { callerOf, createCache, createRateLimiter } from "../api/src/memory";
import { FplRequestError, FplValidationError, type Entry, type EntryPicks, type LeagueStandings } from "../src/lib/fpl";
import {
  compareRivals,
  eliteGaps,
  errorCodeOf,
  isEntryAnswer,
  isRivalsAnswer,
  liveTeams,
  MAX_TEAMS,
  parseId,
  parseTeamInput,
  type RivalsAnswer,
  type RivalTeam,
} from "../src/lib/stats/rivals";

// Made-up teams throughout: no real manager is in the repository.

const ME = 7;
const GW = 5;

const league = (id: number, extra: Partial<Entry["leagues"]["classic"][number]> = {}) => ({
  id,
  name: `League ${id}`,
  league_type: "x",
  rank_count: 60,
  entry_rank: 30,
  ...extra,
});

const entryOf = (extra: Partial<Entry> = {}): Entry => ({
  id: ME,
  name: "My Team",
  player_first_name: "Sam",
  player_last_name: "Sample",
  current_event: GW,
  leagues: { classic: [league(314, { league_type: "s", rank_count: 11_000_000 }), league(100), league(50, { rank_count: 8, entry_rank: 0 })] },
  ...extra,
});

type Row = LeagueStandings["standings"]["results"][number];
/** Places `from` to `to`; the visitor is at 30, everyone else's id is 1000 + their place. */
const rowsOf = (from: number, to: number): Row[] =>
  Array.from({ length: to - from + 1 }, (_, i) => from + i).map((place) => ({
    entry: place === 30 ? ME : 1000 + place,
    entry_name: `Team ${place}`,
    rank: place,
    rank_sort: place,
    total: 1000 - place,
  }));

const standings = (rows: Row[]): LeagueStandings => ({
  league: { id: 100, name: "League 100", league_type: "x" },
  standings: { has_next: true, page: 1, results: rows },
});

const picksOf = (first: number, chip: string | null = null): EntryPicks => ({
  active_chip: chip,
  entry_history: { event: GW, points: 50, total_points: 970, overall_rank: 1, bank: 0, value: 1000, event_transfers: 0, event_transfers_cost: 0 },
  picks: Array.from({ length: 15 }, (_, i) => ({
    element: first + i,
    position: i + 1,
    multiplier: i === 0 ? 2 : i < 11 ? 1 : 0,
    is_captain: i === 0,
    is_vice_captain: i === 1,
  })),
});

const http = (status: number) => new FplRequestError(`HTTP ${status}`, "https://fpl.test/x/", status);

function setup(over: Partial<Client> = {}, options: Partial<HandlerOptions> = {}) {
  const client = {
    getEntry: vi.fn(over.getEntry ?? (async () => entryOf())),
    getLeagueStandings: vi.fn(over.getLeagueStandings ?? (async () => standings(rowsOf(1, 50)))),
    getEntryHistory: vi.fn(over.getEntryHistory ?? (async () => ({ current: [], past: [], chips: [] }))),
    getEntryPicks: vi.fn(over.getEntryPicks ?? (async (id: number) => picksOf(id === ME ? 1 : 5))),
  };
  return { client, api: createHandlers({ client, ...options }) };
}

describe("team id input", () => {
  it("accepts positive whole numbers only", () => {
    expect(parseId("5719863")).toBe(5719863);
    for (const bad of ["", "0", "007", "-1", "1.5", "1e3", " 7", "7 ", "abc", "7;8", "12345678901", null, undefined]) {
      expect(parseId(bad), String(bad)).toBeNull();
    }
  });

  it("takes a pasted FPL address too", () => {
    expect(parseTeamInput(" 42 ")).toBe(42);
    expect(parseTeamInput("https://fantasy.premierleague.com/entry/42/event/5")).toBe(42);
    expect(parseTeamInput("https://fantasy.premierleague.com/entry/42")).toBe(42);
    expect(parseTeamInput("https://fantasy.premierleague.com/leagues/42")).toBeNull();
  });
});

describe("GET /api/entry/{id}", () => {
  it("lists the leagues people made, smallest first, and counts FPL's own", async () => {
    const answer = await setup().api.entry("a", String(ME));
    expect(answer.status).toBe(200);
    expect(answer.headers["Cache-Control"]).toBe("public, max-age=300");
    expect(answer.body).toEqual({
      id: ME,
      team: "My Team",
      manager: "Sam Sample",
      leagues: [
        { id: 50, name: "League 50", size: 8, rank: null },
        { id: 100, name: "League 100", size: 60, rank: 30 },
      ],
      publicLeagues: 1,
    });
    expect(isEntryAnswer(answer.body)).toBe(true);
  });

  it("refuses a bad id without asking FPL", async () => {
    const { api, client } = setup();
    expect(await api.entry("a", "1/../2")).toMatchObject({ status: 400, body: { error: "bad_request" } });
    expect(client.getEntry).not.toHaveBeenCalled();
  });

  it("says when FPL has no such team, with a status the site's 404 page can't replace", async () => {
    const { api } = setup({ getEntry: async () => Promise.reject(http(404)) });
    const answer = await api.entry("a", "9");
    expect(answer).toMatchObject({ status: 422, body: { error: "not_found" } });
    expect(answer.headers["Cache-Control"]).toBe("no-store");
  });
});

describe("GET /api/rivals", () => {
  const ask = (api: ReturnType<typeof setup>["api"], leagueId = "100") => api.rivals("a", String(ME), leagueId);

  it("compares the nearest rivals, up to the cap, from one page of the table", async () => {
    const { api, client } = setup();
    const answer = await ask(api);
    const body = answer.body as RivalsAnswer;
    expect(answer.status).toBe(200);
    expect(isRivalsAnswer(body)).toBe(true);
    expect(body).toMatchObject({ gameweek: GW, league: { id: 100, size: 60 }, missing: 0, you: { entry: ME, rank: 30, total: 970 } });
    expect(body.rivals).toHaveLength(MAX_TEAMS - 1);
    expect(body.rivals.map((r) => r.rank)).toEqual([20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 31, 32, 33, 34, 35, 36, 37, 38, 39]);
    expect(client.getLeagueStandings).toHaveBeenCalledExactlyOnceWith(100, 1);
    expect(client.getEntryPicks).toHaveBeenCalledTimes(MAX_TEAMS);
  });

  it("sends each team's vice-captain, and FPL's own substitutions once it has made them", async () => {
    const made: EntryPicks = { ...picksOf(1), automatic_subs: [{ element_in: 12, element_out: 3 }] };
    const { api } = setup({ getEntryPicks: async (id) => (id === ME ? made : picksOf(id * 100)) });
    const body = (await ask(api)).body as RivalsAnswer;
    expect(isRivalsAnswer(body)).toBe(true);
    expect(body.you).toMatchObject({ vice: 2, subs: [[12, 3]] });
    expect(body.you.picks.map(([id]) => id)).toEqual(Array.from({ length: 15 }, (_, i) => i + 1));
    expect(body.rivals[0].vice).toBe(body.rivals[0].picks[1][0]);
    expect(body.rivals[0].subs).toBeUndefined();
    expect(isRivalsAnswer({ ...body, you: { ...body.you, vice: "2" } })).toBe(false);
    expect(isRivalsAnswer({ ...body, you: { ...body.you, subs: [[1]] } })).toBe(false);
  });

  it("asks for the page the visitor is on in a huge league", async () => {
    const { api, client } = setup({
      getEntry: async () => entryOf({ leagues: { classic: [league(100, { rank_count: 90_000, entry_rank: 175 })] } }),
      getLeagueStandings: async () => standings(rowsOf(151, 200)),
    });
    const body = (await ask(api)).body as RivalsAnswer;
    expect(client.getLeagueStandings).toHaveBeenCalledExactlyOnceWith(100, 4);
    // Not on the page FPL returned: their own rank and total stand in.
    expect(body.you).toMatchObject({ entry: ME, team: "My Team", rank: 175, total: 970 });
    expect(body.rivals).toHaveLength(MAX_TEAMS - 1);
  });

  it.each([
    // [your place, the league's size, pages read, the first and last rival]
    [51, 160, [2, 1], 41, 60],
    [49, 160, [1, 2], 39, 58],
    [100, 100, [2], 81, 99],
  ])("reads the page beside yours when you are %i of %i", async (place, size, pages, first, last) => {
    const { api, client } = setup({
      getEntry: async () => entryOf({ leagues: { classic: [league(100, { rank_count: size, entry_rank: place })] } }),
      getLeagueStandings: async (_, page = 1) => {
        const table = standings(rowsOf(page * 50 - 49, Math.min(size, page * 50)).map((r) => ({ ...r, entry: r.rank === place ? ME : 5000 + r.rank })));
        return { ...table, standings: { ...table.standings, page, has_next: size > page * 50 } };
      },
    });
    const body = (await ask(api)).body as RivalsAnswer;
    expect(client.getLeagueStandings.mock.calls.map((c) => c[1])).toEqual(pages);
    expect(body.rivals).toHaveLength(MAX_TEAMS - 1);
    const ranks = body.rivals.map((r) => r.rank);
    expect([Math.min(...ranks), Math.max(...ranks)]).toEqual([first, last]);
  });

  it("sends the team as named when automatic subs or the vice-captain changed what counted", async () => {
    const played = picksOf(1);
    // 12 came on for 3, and the captain didn't play: FPL lists 12 in 3's place and doubles the vice.
    const picks = played.picks.map((p) => ({ ...p, element: p.element === 3 ? 12 : p.element === 12 ? 3 : p.element, multiplier: p.position === 1 ? 0 : p.position === 2 ? 2 : p.multiplier }));
    const { api } = setup({ getEntryPicks: async (id) => (id === ME ? { ...played, picks, automatic_subs: [{ element_in: 12, element_out: 3 }] } : picksOf(1)) });
    const body = (await ask(api)).body as RivalsAnswer;
    expect(body.you.named).toEqual({ xi: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], captain: 1 });
    expect(body.rivals[0]).not.toHaveProperty("named");
    expect(isRivalsAnswer(body)).toBe(true);
  });

  it("returns only what the page needs: no managers' names", async () => {
    const body = (await ask(setup().api)).body as RivalsAnswer;
    expect(Object.keys(body.rivals[0]).sort()).toEqual(["chip", "cost", "entry", "picks", "rank", "team", "total", "vice"]);
    expect(JSON.stringify(body)).not.toContain("Sample");
  });

  it.each([
    ["public_league", "314", {}],
    ["not_in_league", "999", {}],
    ["no_table", "50", {}],
    ["bad_request", "x", {}],
    ["no_team_yet", "100", { getEntry: async () => entryOf({ current_event: null }) }],
    // FPL hides the teams for a while after a deadline; in Gameweek 1 it can only be a team that never played.
    ["fpl_updating", "100", { getEntryPicks: async () => Promise.reject(http(404)) }],
    ["no_team_yet", "100", { getEntry: async () => entryOf({ current_event: 1 }), getEntryPicks: async () => Promise.reject(http(404)) }],
    ["no_rivals", "100", { getLeagueStandings: async () => standings(rowsOf(30, 30)) }],
  ] as [string, string, Partial<Client>][])("explains %s (league %s)", async (error, id, over) => {
    expect((await ask(setup(over).api, id)).body).toEqual({ error });
  });

  it("leaves out a rival whose team can't be read, and doesn't let that answer be cached", async () => {
    const { api } = setup({ getEntryPicks: async (id) => (id === 1029 ? Promise.reject(http(500)) : picksOf(1)) });
    const answer = await ask(api);
    expect(answer.body).toMatchObject({ missing: 1 });
    expect((answer.body as RivalsAnswer).rivals).toHaveLength(MAX_TEAMS - 2);
    expect(answer.headers["Cache-Control"]).toBe("no-store");
  });

  it("reuses FPL's answers: a second visitor to the league costs only what is new", async () => {
    const { api, client } = setup();
    await ask(api);
    await ask(api);
    expect(client.getEntry).toHaveBeenCalledTimes(1);
    expect(client.getLeagueStandings).toHaveBeenCalledTimes(1);
    expect(client.getEntryPicks).toHaveBeenCalledTimes(MAX_TEAMS);
  });

  it("gives up after its time limit", async () => {
    const { api } = setup({ getLeagueStandings: () => new Promise(() => {}) }, { timeoutMs: 5 });
    expect(await ask(api)).toMatchObject({ status: 502, body: { error: "fpl_unavailable" } });
  });

  it("doesn't count requests with a bad id towards anyone's limit", async () => {
    const { api } = setup({}, { limiter: createRateLimiter({ perCaller: 1, total: 1 }) });
    for (let i = 0; i < 5; i++) expect((await api.entry("a", "nonsense")).status).toBe(400);
    expect((await api.rivals("a", String(ME), "x")).status).toBe(400);
    expect((await api.entry("a", String(ME))).status).toBe(200);
  });

  it("stops a caller who asks too often, without asking FPL", async () => {
    const { api, client } = setup({}, { limiter: createRateLimiter({ perCaller: 1 }) });
    await api.entry("a", String(ME));
    expect(await api.entry("a", String(ME))).toMatchObject({ status: 429, headers: { "Retry-After": "60" }, body: { error: "rate_limited" } });
    expect((await api.entry("b", String(ME))).status).toBe(200);
    expect(client.getEntry).toHaveBeenCalledTimes(1);
  });
});

describe("FPL's failures", () => {
  it("tells a refusal, an update and an outage apart", () => {
    expect(errorCode(http(403))).toBe("fpl_refused");
    expect(errorCode(http(429))).toBe("fpl_refused");
    expect(errorCode(http(503))).toBe("fpl_updating");
    expect(errorCode(http(200))).toBe("fpl_updating");
    expect(errorCode(http(500))).toBe("fpl_unavailable");
    expect(errorCode(new FplValidationError("u", "i"))).toBe("fpl_unavailable");
    expect(errorCode(new Error("network"))).toBe("fpl_unavailable");
  });

  it("logs the failure but nothing about the caller", async () => {
    const log = vi.fn();
    const { api } = setup({ getEntry: async () => Promise.reject(http(403)) }, { log });
    expect(await api.entry("203.0.113.9", "9")).toMatchObject({ status: 502, body: { error: "fpl_refused" } });
    expect(log).toHaveBeenCalledExactlyOnceWith("fpl_refused: HTTP 403");
  });

  it("reads anything but the API's own errors as unavailable", () => {
    expect(errorCodeOf({ error: "not_found" })).toBe("not_found");
    for (const body of [null, "<html>", {}, { error: "toString" }, { error: 5 }]) expect(errorCodeOf(body)).toBe("unavailable");
  });
});

describe("nearestRivals", () => {
  it("fills up from the other side at the top of the table", () => {
    const rows = rowsOf(1, 50).map((r) => (r.rank === 30 ? { ...r, entry: 1030 } : r.rank === 1 ? { ...r, entry: ME } : r));
    expect(nearestRivals(rows, ME, 1).map((r) => r.rank)).toEqual(Array.from({ length: 19 }, (_, i) => i + 2));
  });
});

describe("cache", () => {
  it("keeps leagues, pages, gameweeks and teams apart", () => {
    const keys = [cacheKeys.entry(1), cacheKeys.standings(1, 1, 5), cacheKeys.standings(1, 2, 5), cacheKeys.standings(1, 1, 6), cacheKeys.picks(1, 5), cacheKeys.picks(1, 6)];
    expect(new Set(keys).size).toBe(keys.length);
  });

  it("shares a load, expires it, forgets failures and stays small", async () => {
    let time = 0;
    const cache = createCache({ now: () => time, maxEntries: 2 });
    const load = vi.fn(async () => "value");
    await Promise.all([cache.get("a", 100, load), cache.get("a", 100, load)]);
    expect(load).toHaveBeenCalledTimes(1);
    time = 100;
    await cache.get("a", 100, load);
    expect(load).toHaveBeenCalledTimes(2);

    await expect(cache.get("b", 100, () => Promise.reject(new Error("no")))).rejects.toThrow("no");
    await expect(cache.get("b", 100, load)).resolves.toBe("value");
    await cache.get("c", 100, load);
    expect(cache.size()).toBe(2);
  });
});

describe("rate limiter", () => {
  it("counts each caller and everyone together, per window", () => {
    let time = 0;
    const limiter = createRateLimiter({ now: () => time, windowMs: 1000, perCaller: 2, total: 3 });
    expect([limiter.allow("a"), limiter.allow("a"), limiter.allow("a")]).toEqual([true, true, false]);
    expect([limiter.allow("b"), limiter.allow("c")]).toEqual([true, false]);
    time = 1000;
    expect(limiter.allow("a")).toBe(true);
  });

  it("reads the caller from X-Forwarded-For", () => {
    expect(callerOf("203.0.113.9:4411, 10.0.0.1")).toBe("203.0.113.9");
    expect(callerOf("2001:db8::1")).toBe("2001:db8::1");
    expect(callerOf(null)).toBe("unknown");
    expect(callerOf("x".repeat(500))).toHaveLength(64);
  });
});

describe("compareRivals", () => {
  const team = (entry: number, total: number, picks: [number, number][], chip: string | null = null): RivalTeam => ({
    entry,
    team: `T${entry}`,
    rank: entry,
    total,
    chip,
    picks,
  });
  const you = team(1, 100, [[10, 2], [11, 1], [12, 0]]);
  const rivals = [
    team(2, 120, [[10, 1], [20, 2], [21, 1]]),
    team(3, 90, [[20, 3], [21, 0], [12, 1]], "3xc"),
    team(4, 100, [[20, 1], [10, 2], [22, 1]]),
    team(5, 80, [[20, 2], [10, 1], [22, 0]]),
  ];
  const result = compareRivals({ you, rivals });

  it("finds what they have and what only you have", () => {
    expect(result.theyHave.map((p) => [p.id, p.owned])).toEqual([[20, 4], [21, 2], [22, 2]]);
    // 11 is nobody's; 12 is one of four's (25%); 10 is three of four's, so not a differential.
    expect(result.youHave.map((p) => [p.id, p.owned])).toEqual([[11, 0], [12, 1]]);
  });

  it("works out effective ownership and the captain split from the multipliers", () => {
    expect(result.ownership.find((p) => p.id === 20)).toMatchObject({ share: 100, effective: 200, captained: 3, yours: false });
    expect(result.captains).toEqual([
      { id: 20, rivals: 3, yours: false },
      { id: 10, rivals: 1, yours: true },
    ]);
  });

  it("sets each rival beside the visitor", () => {
    expect(result.lines[0]).toEqual({ entry: 2, team: "T2", rank: 2, chip: null, gap: 20, captain: 20, theirs: [20, 21], yours: [11, 12] });
  });

  it("lists the biggest gaps to the elite teams", () => {
    const gaps = eliteGaps(result, { managers: 10, owned: new Map([[20, 9], [11, 8], [30, 1]]) });
    // 20 (90% against 100%) and 30 (10% against 0%) are too close to list.
    expect(gaps.map((g) => [g.id, g.elite, g.rivals, g.yours])).toEqual([
      [11, 80, 0, true],
      [10, 0, 75, true],
      [21, 0, 50, false],
      [22, 0, 50, false],
      [12, 0, 25, true],
    ]);
  });
});

describe("liveTeams", () => {
  const team = (entry: number, picks: [number, number][], cost?: number): RivalTeam => ({ entry, team: `T${entry}`, rank: entry, total: 0, chip: null, cost, picks });
  const points = new Map([[10, 9], [11, 2], [12, 6], [20, 1]]);

  it("adds up the players by FPL's multipliers, less the transfer cost", () => {
    const rows = liveTeams({ you: team(1, [[10, 2], [11, 1], [12, 0]], 4), rivals: [team(2, [[10, 3], [20, 1], [99, 1]]), team(3, [[12, 1], [10, 1], [11, 0]])] }, points);
    expect(rows.map((r) => [r.entry, r.place, r.points, r.captain])).toEqual([
      [2, 1, 28, { id: 10, points: 9 }],
      [1, 2, 16, { id: 10, points: 9 }],
      // No armband: neither the captain nor the vice-captain played.
      [3, 3, 15, null],
    ]);
  });

  it("shares a place between level teams, yours first", () => {
    const rows = liveTeams({ you: team(5, [[12, 1]]), rivals: [team(2, [[12, 1]]), team(3, [[20, 1]])] }, points);
    expect(rows.map((r) => [r.entry, r.place, r.yours])).toEqual([[5, 1, true], [2, 1, false], [3, 3, false]]);
  });
});
