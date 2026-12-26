import { describe, expect, it, vi } from "vitest";
import { cacheKeys, createHandlers, type Client } from "../api/src/handlers";
import { FplRequestError, type Entry, type EntryPicks } from "../src/lib/fpl";
import { IMPORT_ERRORS, importedLines, isTeamAnswer, planFromTeam, problemText, seasonOfJoined, type TeamAnswer } from "../src/lib/stats/team-import";
import { EMPTY_STATE, checkSquad, type PlayerLookup, type PositionId } from "../src/lib/stats/tools";

const ME = 7;
const GW = 5;
const SEASON = "2026-27";

const entryOf = (extra: Partial<Entry> = {}): Entry => ({
  id: ME,
  name: "My Team",
  player_first_name: "Sam",
  player_last_name: "Sample",
  joined_time: "2026-07-20T10:00:00Z",
  current_event: GW,
  leagues: { classic: [] },
  ...extra,
});

/** Players 1 to 15 in FPL's order (GK, 4 DEF, 4 MID, 2 FWD, then the bench: GK, DEF, MID, FWD, DEF), shifted by `first`. */
const POSITIONS: PositionId[] = [1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 1, 2, 3, 4];
const picksOf = (first: number, extra: Partial<EntryPicks> = {}, captain = 9, vice = 5): EntryPicks => ({
  active_chip: null,
  entry_history: { event: GW, points: 50, total_points: 970, overall_rank: 1, bank: 14, value: 1012, event_transfers: 1, event_transfers_cost: 0 },
  picks: POSITIONS.map((_, i) => ({
    element: first + i,
    position: i + 1,
    multiplier: i === captain ? 2 : i < 11 ? 1 : 0,
    is_captain: i === captain,
    is_vice_captain: i === vice,
  })),
  ...extra,
});

/** Every id from 1 to 15, 101 to 115 and so on is a player of the position his place in the squad says. */
const players = (firsts: number[]): PlayerLookup =>
  new Map(
    firsts.flatMap((first) =>
      POSITIONS.map((position, i) => [
        first + i,
        { id: first + i, name: `P${first + i}`, teamId: i + 1, team: `C${i + 1}`, position, price: 50, availability: null },
      ]),
    ),
  ) as PlayerLookup;

const http = (status: number) => new FplRequestError(`HTTP ${status}`, "https://fpl.test/x/", status);

function setup(over: Partial<Client> = {}) {
  const client = {
    getEntry: vi.fn(over.getEntry ?? (async () => entryOf())),
    getLeagueStandings: vi.fn(async () => Promise.reject(new Error("not used"))),
    getEntryPicks: vi.fn(over.getEntryPicks ?? (async () => picksOf(1))),
  };
  return { client, api: createHandlers({ client: client as unknown as Client }) };
}

const teamOf = async (over: Partial<Client> = {}) => (await setup(over).api.team("a", String(ME))).body as TeamAnswer;

describe("GET /api/team/{id}", () => {
  it("answers with the squad in order, the captain, the bank and the season, in two FPL requests", async () => {
    const { api, client } = setup();
    const answer = await api.team("a", String(ME));
    expect(answer.status).toBe(200);
    expect(answer.body).toEqual({
      id: ME,
      team: "My Team",
      season: SEASON,
      gameweek: GW,
      squadGameweek: GW,
      freeHit: false,
      chip: null,
      picks: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15],
      captain: 10,
      vice: 6,
      bank: 14,
      value: 1012,
      transfers: 1,
      cost: 0,
    });
    expect(isTeamAnswer(answer.body)).toBe(true);
    expect(client.getEntry).toHaveBeenCalledTimes(1);
    expect(client.getEntryPicks).toHaveBeenCalledTimes(1);
    expect(client.getEntryPicks).toHaveBeenCalledWith(ME, GW);
    // Nothing FPL doesn't publish.
    expect(JSON.stringify(answer.body)).not.toMatch(/selling|freeTransfers|manager|Sample/i);
  });

  it("shares the cache with rival analysis and reuses its own answers", async () => {
    const { api, client } = setup();
    await api.entry("a", String(ME));
    await api.team("a", String(ME));
    await api.team("b", String(ME));
    expect(client.getEntry).toHaveBeenCalledTimes(1);
    expect(client.getEntryPicks).toHaveBeenCalledTimes(1);
    expect(cacheKeys.picks(ME, GW)).toBe(`picks:${ME}:gw:${GW}`);
  });

  it("after a Free Hit gives the squad of the gameweek before, and says so", async () => {
    const getEntryPicks = vi.fn(async (_id: number, gw: number) =>
      gw === GW
        ? picksOf(101, { active_chip: "freehit" })
        : picksOf(1, { entry_history: { ...picksOf(1).entry_history, event: GW - 1, bank: 3 } }),
    );
    const { api, client } = setup({ getEntryPicks });
    const body = (await api.team("a", String(ME))).body as TeamAnswer;
    expect(body).toMatchObject({ gameweek: GW, squadGameweek: GW - 1, freeHit: true, chip: "freehit", bank: 3 });
    expect(body.picks[0]).toBe(1);
    expect(client.getEntryPicks).toHaveBeenCalledTimes(2);
    expect(importedLines(body)[0]).toBe(
      `Your team as it was at the Gameweek ${GW - 1} deadline. Transfers made since then aren't public: add them yourself.`,
    );
    expect(importedLines(body).join(" ")).toMatch(/Free Hit in Gameweek 5/);
  });

  it("keeps another chip's squad: only a Free Hit is undone", async () => {
    const body = await teamOf({ getEntryPicks: async () => picksOf(1, { active_chip: "bboost" }) });
    expect(body).toMatchObject({ squadGameweek: GW, freeHit: false, chip: "bboost" });
  });

  it("puts FPL's automatic substitutions back, so the team is as it was set", async () => {
    // Player 12 (the reserve goalkeeper) came on for 1, and 13 for 3.
    const swapped = picksOf(1);
    const at = (id: number) => swapped.picks.find((p) => p.element === id)!;
    [at(1).position, at(12).position] = [12, 1];
    [at(3).position, at(13).position] = [13, 3];
    const body = await teamOf({
      getEntryPicks: async () => ({ ...swapped, automatic_subs: [{ element_in: 12, element_out: 1 }, { element_in: 13, element_out: 3 }] }),
    });
    expect(body.picks).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15]);
  });

  it.each([
    ["bad_request", 400, "abc", {}],
    ["bad_request", 400, "0", {}],
    ["not_found", 422, "7", { getEntry: async () => Promise.reject(http(404)) }],
    ["no_team_yet", 422, "7", { getEntry: async () => entryOf({ current_event: null }) }],
    ["fpl_updating", 503, "7", { getEntryPicks: async () => Promise.reject(http(404)) }],
    ["no_team_yet", 422, "7", { getEntry: async () => entryOf({ current_event: 1 }), getEntryPicks: async () => Promise.reject(http(404)) }],
    ["no_team_yet", 422, "7", { getEntry: async () => entryOf({ current_event: 1 }), getEntryPicks: async () => picksOf(1, { active_chip: "freehit" }) }],
    ["fpl_updating", 503, "7", { getEntry: async () => Promise.reject(http(503)) }],
    ["fpl_updating", 503, "7", { getEntryPicks: async () => Promise.reject(http(200)) }],
    ["fpl_refused", 502, "7", { getEntry: async () => Promise.reject(http(403)) }],
    ["fpl_unavailable", 502, "7", { getEntryPicks: async () => Promise.reject(new Error("socket")) }],
  ] as [string, number, string, Partial<Client>][])("answers %s (%i) and never 404", async (code, status, id, over) => {
    const answer = await setup(over).api.team("a", id);
    expect(answer.body).toEqual({ error: code });
    expect(answer.status).toBe(status);
    expect(answer.headers["Cache-Control"]).toBe("no-store");
    expect(IMPORT_ERRORS[code as keyof typeof IMPORT_ERRORS]).toBeTruthy();
  });

  it("asks FPL nothing for a bad id", async () => {
    const { api, client } = setup();
    await api.team("a", "12abc");
    expect(client.getEntry).not.toHaveBeenCalled();
  });
});

describe("the season of a team", () => {
  it("runs from July to June, and is unknown without a date", () => {
    expect(seasonOfJoined("2026-07-01T00:00:00Z")).toBe("2026-27");
    expect(seasonOfJoined("2027-02-11T09:30:00Z")).toBe("2026-27");
    expect(seasonOfJoined("2027-07-15T09:30:00Z")).toBe("2027-28");
    for (const none of [null, undefined, "", "soon"]) expect(seasonOfJoined(none)).toBeNull();
  });
});

describe("loading a team into the planner", () => {
  const current = { ...EMPTY_STATE, freeTransfers: 3 };

  it("loads a team that has five from one club after real-life moves, and calls it complete", async () => {
    const lookup = new Map(players([1])) as unknown as Map<number, { teamId: number; team: string }>;
    for (const id of [2, 3, 6, 7, 10]) lookup.set(id, { ...lookup.get(id)!, teamId: 9, team: "C9" });
    lookup.set(9, { ...lookup.get(9)!, teamId: 16, team: "C16" });
    const result = planFromTeam(await teamOf(), lookup as unknown as PlayerLookup, SEASON, current);
    if (!result.ok) throw new Error(result.problem.kind);
    const check = checkSquad(result.state, lookup as unknown as PlayerLookup);
    expect(check.complete).toBe(true);
    expect(check.issues).toEqual([expect.objectContaining({ code: "club-limit", severity: "warning", message: expect.stringMatching(/sell 2 from C9 together/) })]);
  });

  it("sets the eleven, the bench in order, the captain, the vice-captain and the bank", async () => {
    const answer = await teamOf();
    const lookup = players([1]);
    const result = planFromTeam(answer, lookup, SEASON, current);
    if (!result.ok) throw new Error(result.problem.kind);
    expect(result.state).toEqual({
      mode: "transfers",
      squad: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15],
      transfers: [],
      starters: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
      captain: 10,
      vice: 6,
      bank: 14,
      // FPL doesn't publish free transfers: the visitor's own setting stays.
      freeTransfers: 3,
      chip: "none",
    });
    // The bench is the rest of the squad, in the manager's order.
    expect(result.state.squad.filter((id) => !result.state.starters.includes(id))).toEqual([12, 13, 14, 15]);
    expect(checkSquad(result.state, lookup).issues.filter((i) => i.severity === "error")).toEqual([]);
  });

  it("loads nothing when a player isn't in the build's data", async () => {
    const lookup = new Map(players([1]));
    lookup.delete(4);
    lookup.delete(14);
    const result = planFromTeam(await teamOf(), lookup, SEASON, current);
    expect(result).toEqual({ ok: false, problem: { kind: "unknown_players", count: 2 } });
    if (!result.ok) expect(problemText(result.problem, SEASON)).toMatch(/^2 players in that team aren't in this page's data yet/);
  });

  it("loads nothing from another season, whose ids name other players", async () => {
    const answer = await teamOf({ getEntry: async () => entryOf({ joined_time: "2027-07-20T10:00:00Z" }) });
    const result = planFromTeam(answer, players([1]), SEASON, current);
    expect(result).toEqual({ ok: false, problem: { kind: "season", season: "2027-28" } });
    if (!result.ok) expect(problemText(result.problem, SEASON)).toMatch(/2027\/28 season .* 2026\/27 season's players/);
  });

  it("loads a team whose season FPL doesn't give, once every player is known", async () => {
    const answer = await teamOf({ getEntry: async () => entryOf({ joined_time: undefined }) });
    expect(answer.season).toBeNull();
    expect(planFromTeam(answer, players([1]), SEASON, current).ok).toBe(true);
  });

  it.each([
    ["14 players", (a: TeamAnswer) => ({ ...a, picks: a.picks.slice(0, 14) })],
    ["a player twice", (a: TeamAnswer) => ({ ...a, picks: [...a.picks.slice(0, 14), 2] })],
    ["a captain on the bench", (a: TeamAnswer) => ({ ...a, captain: 15 })],
    ["one player as captain and vice-captain", (a: TeamAnswer) => ({ ...a, vice: a.captain })],
    ["a bank below zero", (a: TeamAnswer) => ({ ...a, bank: -1 })],
  ])("loads nothing from an answer with %s", async (_name, spoil) => {
    expect(planFromTeam(spoil(await teamOf()), players([1]), SEASON, current)).toEqual({ ok: false, problem: { kind: "not_a_squad" } });
  });

  it("rejects a body that isn't the API's answer", async () => {
    const answer = await teamOf();
    expect(isTeamAnswer({ ...answer, picks: ["1"] })).toBe(false);
    expect(isTeamAnswer({ ...answer, bank: "14" })).toBe(false);
    expect(isTeamAnswer({ error: "not_found" })).toBe(false);
    expect(isTeamAnswer("<html>")).toBe(false);
  });
});
