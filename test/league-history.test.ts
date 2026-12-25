import { describe, expect, it, vi } from "vitest";
import { createHandlers, HISTORY_TTL_MS, type Client } from "../api/src/handlers";
import { createCache } from "../api/src/memory";
import { FplRequestError, type Entry, type EntryHistory, type LeagueStandings } from "../src/lib/fpl";
import {
  chipsLeft,
  decodeHistories,
  duel,
  isLeagueHistoryAnswer,
  othersAverage,
  seasonSummaries,
  teamChips,
  titleRace,
  weeklyPoints,
  type LeagueHistoryAnswer,
  type TeamHistory,
  type TeamHistoryFile,
  type WeekTuple,
} from "../src/lib/stats/league-history";

// A made-up FPL: no network and no real manager.

const SEASON = "2026-27";

/** A team's season from its points and transfer costs, starting in gameweek `from`; null is a gameweek with no row. */
function season(entry: number, points: (number | null)[], { from = 1, costs = {}, bench = 5, chips = [] }: { from?: number; costs?: Record<number, number>; bench?: number; chips?: [string, number][] } = {}): TeamHistoryFile {
  let total = 0;
  return {
    entry,
    weeks: points.flatMap((p, i): WeekTuple[] => {
      if (p === null) return [];
      const gw = from + i;
      const cost = costs[gw] ?? 0;
      total += p - cost;
      return [[gw, p, cost, total, bench, cost / 4, 1000 + gw]];
    }),
    chips,
  };
}
const teamsOf = (...files: TeamHistoryFile[]): TeamHistory[] => [...decodeHistories({ teams: files }).values()];

describe("a league's season", () => {
  it("gives points after hits by gameweek, with gaps where a team has none", () => {
    const [late, gap] = teamsOf(season(1, [50, 60], { from: 3, costs: { 4: 8 } }), season(2, [40, null, 45, 50]));
    expect(weeklyPoints(late, 1, 4)).toEqual([null, null, 50, 52]);
    expect(weeklyPoints(gap, 1, 4)).toEqual([40, null, 45, 50]);
    expect(weeklyPoints(gap, 5, 4)).toEqual([]);
  });

  it("draws a team that joined late from its first gameweek, and shares places between level teams", () => {
    const race = titleRace(teamsOf(season(1, [50, 50, 50]), season(2, [50, 60, 40]), season(3, [90], { from: 3 })), 1, 3);
    expect(race.gameweeks).toEqual([1, 2, 3]);
    expect(race.lines.get(1)!.map((p) => p && [p.total, p.gap, p.place])).toEqual([[50, 0, 1], [100, 10, 2], [150, 0, 1]]);
    expect(race.lines.get(2)!.map((p) => p?.place)).toEqual([1, 1, 1]);
    expect(race.lines.get(3)!.map((p) => p && [p.total, p.gap, p.place])).toEqual([null, null, [90, 60, 3]]);
  });

  it("keeps the total through a gameweek with no row", () => {
    const race = titleRace(teamsOf(season(1, [50, null, 30]), season(2, [40, 40, 40])), 1, 3);
    expect(race.lines.get(1)!.map((p) => p?.total)).toEqual([50, 50, 80]);
  });

  it("counts only from the league's first gameweek", () => {
    const race = titleRace(teamsOf(season(1, [100, 10, 20]), season(2, [10, 20, 30])), 2, 3);
    expect(race.lines.get(1)!.map((p) => p?.total)).toEqual([10, 30]);
    expect(race.lines.get(2)!.map((p) => p?.place)).toEqual([1, 1]);
  });

  it("works for a league of one, and one with nothing played", () => {
    const [one] = teamsOf(season(1, [50, 40]));
    expect(titleRace([one], 1, 2).lines.get(1)!.map((p) => [p!.gap, p!.place])).toEqual([[0, 1], [0, 1]]);
    expect(seasonSummaries([one], 1, 2)[0]).toMatchObject({ played: 2, topped: 0 });
    expect(othersAverage(seasonSummaries([one], 1, 2), 1, (r) => r.bench)).toBeNull();
    expect(titleRace([one], 3, 2).gameweeks).toEqual([]);
  });

  it("sets two teams beside each other: gameweeks won after hits, level ones, and how the lead moved", () => {
    const teams = teamsOf(season(1, [50, 60, 50, 40, 70, 99]), season(2, [40, 62, 50, 50, 60, 0], { costs: { 2: 4 } }));
    const race = titleRace(teams, 1, 6);
    // Gameweek 6 is still being played, so it is listed but not counted.
    const result = duel(teams[0], teams[1], race, 5);
    expect([result.won, result.lost, result.level]).toEqual([3, 1, 1]);
    expect(result.weeks.map((w) => w.lead)).toEqual([10, 12, 12, 2, 12, 111]);
    expect(result.recent).toEqual({ weeks: 4, change: 2 });
    expect(duel(teams[0], teams[1], race, 3).recent).toBeNull();
  });

  it("compares only the gameweeks both teams played", () => {
    const teams = teamsOf(season(1, [50, 60, 50]), season(2, [70], { from: 3 }));
    const result = duel(teams[0], teams[1], titleRace(teams, 1, 3), 3);
    expect(result.weeks).toEqual([{ gameweek: 3, yours: 50, theirs: 70, lead: 90 }]);
    expect([result.won, result.lost]).toEqual([0, 1]);
  });

  it("sums the bench, hits and transfers, and finds the best and worst gameweeks", () => {
    const rows = seasonSummaries(teamsOf(season(1, [50, 70, 70, 10], { costs: { 3: 4 } }), season(2, [50, 40, 66, 99], { bench: 9 })), 1, 3);
    expect(rows[0]).toEqual({ entry: 1, played: 3, bench: 15, hits: 4, transfers: 1, best: { gameweek: 2, points: 70 }, worst: { gameweek: 1, points: 50 }, topped: 3 });
    expect(rows[1]).toMatchObject({ bench: 27, topped: 2, worst: { gameweek: 2, points: 40 } });
    expect(othersAverage(rows, 1, (r) => r.bench)).toBe(27);
    expect(seasonSummaries(teamsOf(season(1, [50])), 1, 0)[0]).toMatchObject({ played: 0, best: null, worst: null });
  });
});

describe("chips", () => {
  const [team] = teamsOf(season(1, [50, 60, 70], { costs: { 3: 4 }, chips: [["freehit", 3], ["wildcard", 2], ["a_new_chip", 1]] }));

  it("says what was played, and what is left in each half of the season", () => {
    expect(teamChips(team, 3, SEASON)).toEqual([{ state: "played", gameweek: 2, points: 60 }, { state: "played", gameweek: 3, points: 66 }, { state: "left" }, { state: "left" }]);
    expect(chipsLeft(team, 3, SEASON)!.map((c) => [c.name, c.from])).toEqual([["bboost", 4], ["3xc", 4], ["wildcard", 20], ["freehit", 20], ["bboost", 20], ["3xc", 20]]);
  });

  it("drops the first set once Gameweek 19's deadline has gone", () => {
    expect(teamChips(team, 19, SEASON, 0)!.map((c) => c.state)).toEqual(["played", "played", "lapsed", "lapsed"]);
    expect(chipsLeft(team, 19, SEASON)).toHaveLength(4);
    expect(chipsLeft(team, 38, SEASON)).toEqual([]);
  });

  it("says nothing in a season whose rules haven't been checked", () => {
    expect(teamChips(team, 3, "2027-28")).toBeNull();
    expect(chipsLeft(team, 3, "2027-28")).toBeNull();
  });
});

describe("GET /api/league-history", () => {
  const ME = 7;
  const http = (status: number) => new FplRequestError(`HTTP ${status}`, "https://fpl.test/x/", status);
  const historyOf = (): EntryHistory => ({
    current: [{ event: 1, points: 60, total_points: 56, overall_rank: 9, event_transfers: 2, event_transfers_cost: 4, points_on_bench: 3 }],
    past: [{ season_name: "2020/21", total_points: 1, rank: 1 }],
    chips: [{ name: "wildcard", event: 1 }],
  });

  function setup(size: number, over: Partial<Client> = {}, options: { timeoutMs?: number; now?: () => number } = {}) {
    const rows = Array.from({ length: size }, (_, i) => ({ entry: i === 0 ? ME : 100 + i, entry_name: `Team ${i}`, rank: i + 1, rank_sort: i + 1, total: 500 - i }));
    const entry: Entry = {
      id: ME,
      name: "My Team",
      player_first_name: "Sam",
      player_last_name: "Sample",
      current_event: 5,
      leagues: { classic: [{ id: 50, name: "League", league_type: "x", rank_count: size, entry_rank: 1 }] },
    };
    const standings: LeagueStandings = { league: { id: 50, name: "League", league_type: "x", start_event: 2 }, standings: { has_next: false, page: 1, results: rows } };
    const client = {
      getEntry: vi.fn(async () => entry),
      getLeagueStandings: vi.fn(async () => standings),
      getEntryPicks: vi.fn(() => Promise.reject(new Error("not needed"))),
      getEntryHistory: vi.fn(over.getEntryHistory ?? (async () => historyOf())),
    };
    return { client, api: createHandlers({ client, timeoutMs: options.timeoutMs, cache: createCache({ now: options.now }) }) };
  }
  const ask = (api: ReturnType<typeof setup>["api"], league = "50") => api.leagueHistory("a", String(ME), league);

  it("asks once per team in a full league, and answers with only what the page needs", async () => {
    const { api, client } = setup(30);
    const answer = await ask(api);
    const body = answer.body as LeagueHistoryAnswer;
    expect(answer.status).toBe(200);
    expect(isLeagueHistoryAnswer(body)).toBe(true);
    expect(body).toMatchObject({ gameweek: 5, from: 2, missing: 0 });
    expect(body.teams).toHaveLength(20);
    expect(body.teams[0]).toEqual({ entry: ME, weeks: [[1, 60, 4, 56, 3, 2, 9]], chips: [["wildcard", 1]] });
    expect(client.getEntryHistory).toHaveBeenCalledTimes(20);
    expect(client.getEntry.mock.calls.length + client.getLeagueStandings.mock.calls.length).toBe(2);
  });

  it("keeps seasons for an hour, longer than the table", async () => {
    let time = 0;
    const { api, client } = setup(3, {}, { now: () => time });
    await ask(api);
    time = HISTORY_TTL_MS - 1;
    await ask(api);
    expect(client.getEntryHistory).toHaveBeenCalledTimes(3);
    expect(client.getLeagueStandings).toHaveBeenCalledTimes(2);
    time = HISTORY_TTL_MS + 1;
    await ask(api);
    expect(client.getEntryHistory).toHaveBeenCalledTimes(6);
  });

  it("reads a season again when the gameweek settles, and only the teams whose total moved", async () => {
    let time = 0;
    const minutes = (n: number) => n * 60_000;
    // The table counts from Gameweek 2, so 56 points of each total are from before it.
    const week = (event: number, points: number, total_points: number) => ({ event, points, total_points, overall_rank: 9, event_transfers: 0, event_transfers_cost: 0, points_on_bench: 3 });
    const latest = new Map([[ME, 40], [101, 30], [102, 20]]);
    const { api, client } = setup(3, { getEntryHistory: async (id) => ({ ...historyOf(), current: [week(1, 56, 56), week(5, latest.get(id)!, 56 + latest.get(id)!)] }) }, { now: () => time });
    const league = await client.getLeagueStandings();
    const table = () => client.getLeagueStandings.mockResolvedValue({ ...league, standings: { ...league.standings, results: league.standings.results.map((r) => ({ ...r, total: latest.get(r.entry)! })) } });
    const points = async () => ((await ask(api)).body as LeagueHistoryAnswer).teams.map((t) => t.weeks.at(-1)![1]);
    table();
    expect(await points()).toEqual([40, 30, 20]);
    // An automatic substitution gives one team 6 more. The table says so once its 10 minutes are up.
    latest.set(101, 36);
    table();
    time = minutes(11);
    expect(await points()).toEqual([40, 36, 20]);
    expect(client.getEntryHistory).toHaveBeenCalledTimes(4);
    time = minutes(30);
    expect(await points()).toEqual([40, 36, 20]);
    expect(client.getEntryHistory).toHaveBeenCalledTimes(4);
  });

  it("doesn't read a season again for a table that lags behind it", async () => {
    let time = 0;
    // The table's totals (500, 499 and 498) are nothing like the seasons', and don't move.
    const { api, client } = setup(3, {}, { now: () => time });
    for (const minute of [0, 11, 22, 59]) {
      time = minute * 60_000;
      await ask(api);
    }
    expect(client.getEntryHistory).toHaveBeenCalledTimes(3);
  });

  it("leaves out a team FPL fails on, and doesn't let that answer be cached", async () => {
    const { api } = setup(4, { getEntryHistory: async (id) => (id === 102 ? Promise.reject(http(500)) : historyOf()) });
    const answer = await ask(api);
    expect(answer.body).toMatchObject({ missing: 1 });
    expect((answer.body as LeagueHistoryAnswer).teams.map((t) => t.entry)).toEqual([ME, 101, 103]);
    expect(answer.headers["Cache-Control"]).toBe("no-store");
  });

  it("answers with the teams it has when one is too slow", async () => {
    const { api } = setup(3, { getEntryHistory: (id) => (id === 101 ? new Promise(() => {}) : Promise.resolve(historyOf())) }, { timeoutMs: 50 });
    const answer = await ask(api);
    expect(answer.status).toBe(200);
    expect(answer.body).toMatchObject({ missing: 1 });
  });

  it("explains itself when no team can be read, and refuses what rivals refuses", async () => {
    const { api } = setup(3, { getEntryHistory: async () => Promise.reject(http(503)) });
    expect(await ask(api)).toMatchObject({ status: 503, body: { error: "fpl_updating" } });
    expect((await ask(api, "9")).body).toEqual({ error: "not_in_league" });
    expect((await ask(api, "x")).body).toEqual({ error: "bad_request" });
    expect((await ask(setup(1).api)).body).toEqual({ error: "no_rivals" });
  });

  it("rejects a body that isn't the API's", () => {
    for (const body of [null, {}, { gameweek: 1, from: 1, missing: 0, teams: [{ entry: 1, weeks: [[1, 2]], chips: [] }] }]) expect(isLeagueHistoryAnswer(body)).toBe(false);
  });
});
