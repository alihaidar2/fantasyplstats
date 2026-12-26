import { describe, expect, it } from "vitest";
import {
  nextSavedPlan,
  parseSavedPlan,
  PLANNER_STORAGE_KEY,
  squadScript,
  squadState,
  type SavedPlan,
  type SavedTeam,
} from "../src/components/features/tools/planner-storage";
import { savedLine, someNames } from "../src/components/features/squad/squad-words";
import { liveTeams } from "../src/lib/stats/rivals";
import { deadlineSince, nearDeadlines, planAfterDeadline, squadInGameweek, squadReport, squadScore, type GameweekSquad } from "../src/lib/stats/saved-squad";
import { fieldedTeam, type TeamAnswer } from "../src/lib/stats/team-import";
import { buildToolsData } from "../src/lib/stats/tools-data";
import { addPlayer, addBlockReason, decodePlannerState, decodeToolsData, EMPTY_STATE, encodePlannerState, expectedTotal, resultingSquad, startTransfers, transferOut, type PlannerState } from "../src/lib/stats/tools";
import { buildSuspensionWatch } from "../src/lib/stats/players-hub/suspensions";
import { nextProjections } from "../src/lib/projection-pages";
import { buildScenario } from "./scenarios";

const SEASON = "2026-27";
const NOW = "2026-09-20T10:00:00.000Z";
const LATER = "2026-09-22T10:00:00.000Z";

const snapshot = await buildScenario("double-gameweek");
const data = decodeToolsData(JSON.parse(JSON.stringify(buildToolsData(snapshot, null, nextProjections(snapshot)))));

/** A full, legal squad, taking players in the order given. */
function fill(order = data.players): PlannerState {
  let state = EMPTY_STATE;
  for (const p of order) if (addBlockReason(state, p.id, data.byId) === null) state = addPlayer(state, p.id, data.byId);
  expect(state.squad).toHaveLength(15);
  return state;
}
const base = fill();
const plan: PlannerState = { ...base, captain: base.starters[5], vice: base.starters[6] };
const search = encodePlannerState(plan, SEASON);
const priced = (ids: readonly number[], add = 0) => ids.map((id) => [id, data.byId.get(id)!.price + add] as const);
/** The planner after swapping one starter for a player outside the squad. */
function withTransfer(): { state: PlannerState; out: number; in: number } {
  let state = startTransfers(plan, data.byId);
  const out = plan.starters.find((id) => id !== plan.captain && id !== plan.vice)!;
  state = transferOut(state, out);
  const p = data.players.find((q) => addBlockReason(state, q.id, data.byId) === null)!;
  return { state: { ...addPlayer(state, p.id, data.byId), freeTransfers: 0 }, out, in: p.id };
}
const team: SavedTeam = {
  gameweek: 3,
  freeHit: false,
  chip: null,
  cost: 4,
  picks: [...plan.starters, ...plan.squad.filter((id) => !plan.starters.includes(id))],
  captain: plan.captain,
};

describe("keeping a squad", () => {
  it("dates it when it changes, not when the planner is opened on it", () => {
    const first = nextSavedPlan(null, { season: SEASON, search, players: priced(plan.squad) }, NOW);
    expect(first).toMatchObject({ season: SEASON, search, at: NOW });
    expect(nextSavedPlan(first, { season: SEASON, search, players: priced(plan.squad, 3) }, LATER)).toBe(first);
    // A squad from before dates were kept stays undated until it changes.
    const old: SavedPlan = { season: SEASON, search };
    expect(nextSavedPlan(old, { season: SEASON, search, players: priced(plan.squad) }, LATER)).toBe(old);
  });

  it("remembers what a player cost when he was first saved", () => {
    const first = nextSavedPlan(null, { season: SEASON, search, players: priced(plan.squad) }, NOW);
    const { state, in: incoming, out } = withTransfer();
    const ids = [...plan.squad.filter((id) => id !== out), incoming];
    const next = nextSavedPlan(first, { season: SEASON, search: encodePlannerState(state, SEASON), players: priced(ids, 2) }, LATER);
    const prices = new Map(next.prices);
    expect(prices.get(plan.squad.find((id) => id !== out)!)).toBe(data.byId.get(plan.squad.find((id) => id !== out)!)!.price);
    expect(prices.get(incoming)).toBe(data.byId.get(incoming)!.price + 2);
    expect(prices.has(out)).toBe(false);
  });

  it("keeps an imported team while the squad is still its 15, whatever is planned", () => {
    const first = nextSavedPlan(null, { season: SEASON, search, players: priced(plan.squad), team }, NOW);
    expect(first.team).toEqual(team);
    const planned = nextSavedPlan(first, { season: SEASON, search: encodePlannerState(withTransfer().state, SEASON), players: [] }, LATER);
    expect(planned.team).toEqual(team);
    const other = encodePlannerState(fill([...data.players].reverse()), SEASON);
    expect(nextSavedPlan(first, { season: SEASON, search: other, players: [] }, LATER).team).toBeUndefined();
  });

  it("starts again in another season", () => {
    const first = nextSavedPlan(null, { season: "2025-26", search, players: [[plan.squad[0], 1]], team }, NOW);
    const next = nextSavedPlan(first, { season: SEASON, search, players: priced(plan.squad) }, LATER);
    expect(next).toMatchObject({ season: SEASON, at: LATER });
    expect(next.team).toBeUndefined();
    expect(new Map(next.prices).get(plan.squad[0])).toBe(data.byId.get(plan.squad[0])!.price);
  });

  it("reads back what it wrote, and drops what it can't use", () => {
    const kept = nextSavedPlan(null, { season: SEASON, search, players: priced(plan.squad), team }, NOW);
    expect(parseSavedPlan(JSON.stringify(kept))).toEqual(kept);
    expect(parseSavedPlan(JSON.stringify({ season: SEASON, search, at: "soon", prices: [[1, "x"], [2, 50]], team: { gameweek: 3 } }))).toEqual({ season: SEASON, search, prices: [[2, 50]] });
    for (const bad of [null, "", "{", "[]", "3", '{"season":1,"search":""}']) expect(parseSavedPlan(bad)).toBeNull();
  });
});

describe("the state put on the page before it paints", () => {
  /** Runs the page's inline script against a stored value, and returns the attribute it sets. */
  function runScript(stored: string | null, blocked = false): string | undefined {
    const dataset: { squad?: string } = {};
    const localStorage = {
      getItem: (key: string) => {
        if (blocked) throw new Error("blocked");
        return key === PLANNER_STORAGE_KEY ? stored : null;
      },
    };
    new Function("localStorage", "document", squadScript(SEASON))(localStorage, { documentElement: { dataset } });
    return dataset.squad;
  }
  const open = encodePlannerState(transferOut(startTransfers(plan, data.byId), plan.squad[0]), SEASON);
  const part = encodePlannerState(addPlayer(EMPTY_STATE, plan.squad[0], data.byId), SEASON);

  it.each([
    ["a full squad", { season: SEASON, search }, "full"],
    ["a full squad with a transfer planned", { season: SEASON, search: encodePlannerState(withTransfer().state, SEASON) }, "full"],
    ["a sale with no replacement yet", { season: SEASON, search: open }, "part"],
    ["one player", { season: SEASON, search: part }, "part"],
    ["another season's squad", { season: "2025-26", search }, "old"],
    ["a cleared squad", { season: SEASON, search: "" }, undefined],
  ])("%s", (_, saved, expected) => {
    expect(runScript(JSON.stringify(saved))).toBe(expected);
    expect(squadState(parseSavedPlan(JSON.stringify(saved)), SEASON) ?? undefined).toBe(expected);
  });

  it("does nothing with nothing saved, nonsense or blocked storage", () => {
    for (const stored of [null, "{", "3"]) expect(runScript(stored)).toBeUndefined();
    expect(runScript(null, true)).toBeUndefined();
  });
});

describe("how old a squad is", () => {
  const deadlines = nearDeadlines([
    { id: 2, deadline_time: "2026-09-10T10:00:00Z", is_current: false, is_next: false },
    { id: 3, deadline_time: "2026-09-21T10:00:00Z", is_current: true, is_next: false },
    { id: 4, deadline_time: "2026-09-26T10:00:00Z", is_current: false, is_next: true },
  ]);

  it("names the latest deadline passed since, even one the build hadn't seen pass", () => {
    expect(deadlines.map((d) => d.gameweek)).toEqual([3, 4]);
    expect(deadlineSince(NOW, deadlines, Date.parse(LATER))?.gameweek).toBe(3);
    expect(deadlineSince(NOW, deadlines, Date.parse("2026-09-27T10:00:00Z"))?.gameweek).toBe(4);
    expect(deadlineSince(LATER, deadlines, Date.parse(LATER))).toBeNull();
    expect(deadlineSince(undefined, deadlines, Date.parse(LATER))).toBeNull();
  });

  it("gives back the squad from before a Free Hit once its gameweek has gone, and only then", () => {
    const squad = fill();
    const out = squad.squad.find((id) => squad.starters.includes(id))!;
    const selling = transferOut({ ...startTransfers(squad, data.byId), bank: 1000 }, out);
    const incoming = data.players.find((p) => p.position === data.byId.get(out)!.position && addBlockReason(selling, p.id, data.byId) === null)!.id;
    const plan = addPlayer(selling, incoming, data.byId);
    const passed = { gameweek: 3, time: NOW };
    expect(resultingSquad(plan)).toContain(incoming);
    const back = planAfterDeadline({ ...plan, chip: "freehit" }, passed);
    expect(back).toMatchObject({ chip: "none", transfers: [] });
    expect(resultingSquad(back)).toEqual(squad.squad);
    expect(back.starters).toContain(out);
    // Another chip ends too, but its transfers may have been made.
    expect(planAfterDeadline({ ...plan, chip: "triple" }, passed)).toEqual({ ...plan, chip: "none" });
    const freeHit = { ...plan, chip: "freehit" as const };
    expect(planAfterDeadline(freeHit, null)).toBe(freeHit);
  });

  it("says when it was saved and what to do", () => {
    expect(savedLine(NOW, deadlines, Date.parse(LATER))).toBe(
      "Saved on 20 Sept, before the Gameweek 3 deadline: import your team again if it has changed.",
    );
    expect(savedLine(LATER, deadlines, Date.parse(LATER))).toBe("Saved on 22 Sept.");
    expect(savedLine(undefined, deadlines, Date.parse(LATER))).toBe("From the squad saved in this browser.");
  });

  it("shortens a long list of names", () => {
    expect(someNames(["A", "B", "C"])).toBe("A, B, C");
    expect(someNames(["A", "B", "C", "D"])).toBe("A, B and 2 more");
    expect(someNames([])).toBe("");
  });
});

describe("the home page's report", () => {
  it("adds up the lineup as the planner does and finds what matters", () => {
    const report = squadReport(plan, data, priced(plan.squad, -1))!;
    expect(report.expected).toEqual(expectedTotal(plan, data.byId));
    expect(report.gameweek).toBe(data.gameweeks[0]);
    expect(report.flagged).toEqual(plan.squad.filter((id) => data.byId.get(id)!.availability));
    expect(report.prices).toHaveLength(15);
    expect(report.prices![0].change).toBe(1);
    const inWeek = (id: number) => data.teams.get(data.byId.get(id)!.teamId)!.fixtures[0].length;
    expect(report.double).toEqual(plan.squad.filter((id) => inWeek(id) === 2));
    expect(report.blank).toEqual(plan.squad.filter((id) => inWeek(id) === 0));
  });

  it("counts a planned transfer, and says what it costs", () => {
    const { state, in: incoming } = withTransfer();
    expect(squadReport(state, data, undefined)).toMatchObject({ planned: 1, hit: 4, prices: null });
    const flagged = { ...data, oneBooking: new Set([incoming]) };
    expect(squadReport(state, flagged, undefined)!.nearBan).toEqual([incoming]);
  });

  it("follows a player to his new club, and says what four from a club means for the next transfer", () => {
    // The squad was saved before the moves: storage holds ids, and the club is the data's.
    expect(squadReport(plan, data, undefined)!.overLimit).toBeNull();
    const clubs = new Map<number, number[]>();
    for (const id of plan.squad) clubs.set(data.byId.get(id)!.teamId, [...(clubs.get(data.byId.get(id)!.teamId) ?? []), id]);
    const [club, there] = [...clubs].sort((a, b) => b[1].length - a[1].length)[0];
    const movers = plan.squad.filter((id) => data.byId.get(id)!.teamId !== club).slice(0, 4 - there.length);
    const team = data.teams.get(club)!;
    const byId = new Map(data.byId);
    for (const id of movers) byId.set(id, { ...byId.get(id)!, teamId: club, team: team.short });
    const teams = new Map(data.teams).set(club, { ...team, fixtures: [[], ...team.fixtures.slice(1)] });
    const report = squadReport(plan, { ...data, byId, teams, players: [...byId.values()] }, undefined)!;
    expect(report.overLimit).toBe(`4 ${team.short} players: your next transfer has to sell one of them.`);
    // His new club's blank is his.
    expect(report.blank).toEqual(expect.arrayContaining(movers));
  });

  it("has nothing to say about a squad that isn't whole", () => {
    expect(squadReport(addPlayer(EMPTY_STATE, plan.squad[0], data.byId), data, undefined)).toBeNull();
  });

  it("gets the players a yellow card from a ban from the suspension watch", () => {
    expect([...data.oneBooking!]).toEqual(buildSuspensionWatch(snapshot.bootstrap, snapshot.fixtures).oneAway.map((p) => p.id));
    const { oneBooking, ...older } = data;
    expect(oneBooking).toBeDefined();
    expect(squadReport(plan, older, undefined)!.nearBan).toBeNull();
  });
});

describe("the gameweek's points", () => {
  const GW = 3;
  const DEADLINE = "2026-09-21T10:00:00Z";
  const points = new Map(plan.squad.map((id, i) => [id, i + 1]));
  const sum = (ids: readonly number[]) => ids.reduce((n, id) => n + (points.get(id) ?? 0), 0);
  const squadFor = (state: PlannerState, saved: { at?: string; team?: SavedTeam }) => squadInGameweek(state, saved, GW, DEADLINE, data.byId);
  const bench = plan.squad.filter((id) => !plan.starters.includes(id));

  it("counts the squad as saved before the deadline: captain twice, bench not at all", () => {
    const { basis, team: counted } = squadFor(plan, { at: NOW }) as GameweekSquad;
    expect(basis).toBe("planned");
    const score = squadScore(counted, points);
    expect(score.points).toBe(sum(plan.starters) + points.get(plan.captain!)!);
    expect(score).toMatchObject({ captainTimes: 2, counted: 11, played: 11, bench: sum(bench), cost: 0 });
    // The rule is rival analysis's own.
    expect(score.points).toBe(liveTeams({ you: counted, rivals: [] }, points)[0].points);
  });

  it("follows the planned chip", () => {
    const transfers = startTransfers(plan, data.byId);
    const triple = squadFor({ ...transfers, chip: "triple" }, { at: NOW }) as GameweekSquad;
    expect(squadScore(triple.team, points)).toMatchObject({ points: sum(plan.starters) + 2 * points.get(plan.captain!)!, captainTimes: 3 });
    const boost = squadFor({ ...transfers, chip: "bench" }, { at: NOW }) as GameweekSquad;
    expect(squadScore(boost.team, points)).toMatchObject({ points: sum(plan.squad) + points.get(plan.captain!)!, counted: 15, bench: 0 });
  });

  it("counts planned transfers and their hit only when they were for this gameweek", () => {
    const { state, in: incoming, out } = withTransfer();
    const before = squadFor(state, { at: NOW }) as GameweekSquad;
    expect(before.team.cost).toBe(4);
    expect(before.team.picks.map(([id]) => id)).toContain(incoming);
    const after = squadFor({ ...state, chip: "triple" }, { at: LATER }) as GameweekSquad;
    expect(after).toMatchObject({ basis: "later", team: { cost: 0, chip: null } });
    expect(after.team.picks.find(([id]) => id === out)?.[1]).toBe(1);
    expect(after.team.picks.map(([id]) => id)).not.toContain(incoming);
    expect(squadScore(after.team, points).points).toBe(sum(plan.starters) + points.get(plan.captain!)!);
  });

  it("keeps the armband when it was moved to a player planned in after the deadline", () => {
    const { state, in: incoming, out } = withTransfer();
    const after = squadFor({ ...state, captain: incoming }, { at: LATER }) as GameweekSquad;
    expect(after.team.picks.find(([id]) => id === out)?.[1]).toBe(2);
    expect(squadScore(after.team, points)).toMatchObject({ points: sum(plan.starters) + points.get(out)!, captainTimes: 2 });
  });

  it("uses the imported team in its own gameweek, with its chip and hit", () => {
    const imported = squadFor(withTransfer().state, { at: LATER, team: { ...team, chip: "3xc" } }) as GameweekSquad;
    expect(imported.basis).toBe("imported");
    expect(squadScore(imported.team, points).points).toBe(sum(plan.starters) + 2 * points.get(plan.captain!)! - 4);
    // In the next gameweek it is only a squad saved a while ago.
    expect(squadInGameweek(plan, { at: LATER, team }, GW + 1, "2026-09-26T10:00:00Z", data.byId)).toMatchObject({ basis: "planned", team: { cost: 0 } });
  });

  it("gives no total for a Free Hit, whose squad an import doesn't have", () => {
    const answer: TeamAnswer = {
      id: 1, team: "Sample", season: SEASON, gameweek: GW, squadGameweek: GW - 1, freeHit: true, chip: "freehit",
      picks: team.picks, captain: team.captain, vice: null, bank: 0, value: 1000, transfers: 0, cost: 0,
    };
    expect(squadFor(plan, { at: LATER, team: fieldedTeam(answer) })).toBe("free-hit");
  });

  it("takes an undated squad as it is, and has no captain when there is none", () => {
    const found = squadFor({ ...plan, captain: null }, {}) as GameweekSquad;
    expect(found.basis).toBe("undated");
    expect(squadScore(found.team, points)).toMatchObject({ points: sum(plan.starters), captain: null, captainTimes: 1 });
  });

  it("has read the squad back from the planner's link", () => {
    expect(decodePlannerState(search, data.byId)).toMatchObject({ dropped: 0, state: { captain: plan.captain } });
  });
});
