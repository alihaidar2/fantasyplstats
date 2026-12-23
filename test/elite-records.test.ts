import path from "node:path";
import { describe, expect, it } from "vitest";
import { loadCreatorCalls } from "../src/lib/creator-calls";
import type { CreatorCall, CreatorCallsFile } from "../src/lib/creators/calls";
import { captaincyRecords, captaincyWeeks, captainOf, type CaptaincyInputs } from "../src/lib/creators/captaincy";
import type { TrackedManager } from "../src/lib/creators/managers";
import { saidDidRecord, saidDidRecords, saidDidWeeks } from "../src/lib/creators/said-did";
import type { ManagerGameweek, ManagerTeams } from "../src/lib/creators/teams";
import { buildCaptaincyPage, buildManagerCaptaincy, buildSaidDidHistory, buildSaidDidSeason, captainCodes } from "../src/lib/elite-records";
import { loadManagerTeams } from "../src/lib/manager-teams";
import { buildFixtureSnapshot } from "./fixture-client";

const FIXTURE = path.join(__dirname, "fixtures", "managers.json");
const CALLS = path.join(__dirname, "fixtures", "creator-calls");
const NOW = new Date("2026-09-05T12:00:00Z");

interface Week {
  /** The squad: the captain first, then the vice. */
  squad: number[];
  chip?: string;
  /** The captain didn't play, so the vice has the armband. */
  viceTookOver?: boolean;
  final?: boolean;
}

const gameweek = ({ squad, chip, viceTookOver, final = true }: Week): ManagerGameweek => {
  const armband = chip === "3xc" ? 3 : 2;
  return {
    chip: chip ?? null,
    points: 0,
    totalPoints: 0,
    overallRank: null,
    transfers: 0,
    transferCost: 0,
    final,
    picks: squad.map((element, i) => ({
      element,
      position: i + 1,
      multiplier: viceTookOver ? [0, armband][i] ?? 1 : i === 0 ? armband : 1,
      captain: i === 0,
      vice: i === 1,
    })),
  };
};

const build = (managers: Record<string, (Week | null)[]>): ManagerTeams => ({
  version: 3,
  season: "2026-27",
  gameweek: Math.max(...Object.values(managers).map((w) => w.length)),
  generatedAt: "2026-09-05T12:00:00Z",
  settled: true,
  managers: Object.entries(managers).map(([id, weeks], i) => ({
    id,
    entryId: i + 1,
    season: [],
    past: [],
    gameweeks: Object.fromEntries(weeks.flatMap((w, g) => (w ? [[String(g + 1), gameweek(w)]] : []))),
  })),
});

// Points by player for gameweeks 1 to 4.
const POINTS: Record<number, number[]> = { 1: [10, 2, 6, 0], 2: [4, 6, 6, 9], 3: [1, 12, -1, 3] };
const inputs = (settled: number[], mostCaptained: [number, number][] = []): CaptaincyInputs => ({
  settled: new Set(settled),
  points: (id, gw) => POINTS[id]?.[gw - 1] ?? null,
  mostCaptained: new Map(mostCaptained),
});

describe("who captained", () => {
  it("is the player with the armband as fielded, and says whom the vice replaced", () => {
    expect(captainOf(gameweek({ squad: [1, 2, 3] }))).toEqual({ element: 1, replaced: null, triple: false });
    expect(captainOf(gameweek({ squad: [1, 2, 3], viceTookOver: true }))).toEqual({ element: 2, replaced: 1, triple: false });
    expect(captainOf(gameweek({ squad: [1, 2, 3], viceTookOver: true, chip: "3xc" }))).toEqual({ element: 2, replaced: 1, triple: true });
  });

  it("falls back to the captain they named when neither he nor the vice played", () => {
    const team = gameweek({ squad: [1, 2, 3] });
    const nobody = { ...team, picks: team.picks.map((p) => ({ ...p, multiplier: p.element === 3 ? 1 : 0 })) };
    expect(captainOf(nobody)).toEqual({ element: 1, replaced: null, triple: false });
    expect(captainOf({ ...team, picks: [] })).toBeNull();
  });
});

describe("the captaincy record", () => {
  const teams = build({
    a: [{ squad: [1, 2] }, { squad: [3, 1] }, { squad: [1, 2] }, { squad: [2, 1] }],
    b: [{ squad: [1, 2] }, { squad: [1, 2] }, { squad: [2, 1] }, { squad: [2, 1] }],
    c: [{ squad: [2, 1], chip: "3xc" }, { squad: [1, 2] }, null, { squad: [3, 1] }],
  });
  const weeks = captaincyWeeks(teams, inputs([1, 2, 3], [[1, 1], [2, 2], [3, 1]]));
  const records = captaincyRecords(teams, weeks);
  const record = (id: string) => records.find((r) => r.id === id)!;

  it("splits each gameweek's captains with what each scored, ties to the lower id", () => {
    expect(weeks.map((w) => w.split)).toEqual([
      [{ element: 1, points: 10, count: 2 }, { element: 2, points: 4, count: 1 }],
      [{ element: 1, points: 2, count: 2 }, { element: 3, points: 12, count: 1 }],
      [{ element: 1, points: 6, count: 1 }, { element: 2, points: 6, count: 1 }],
      [{ element: 2, points: null, count: 2 }, { element: 3, points: null, count: 1 }],
    ]);
    expect(weeks[2].cohort).toEqual({ element: 1, points: 6 });
  });

  it("counts a Triple Captain's points once", () => {
    expect(weeks[0].captains.find((c) => c.id === "c")).toMatchObject({ element: 2, triple: true, points: 4, vsCohort: -6 });
    expect(record("c")).toMatchObject({ scored: 2, points: 4 + 2, average: 3 });
  });

  it("adds up the weeks they differed from the group and from the game", () => {
    expect(record("a")).toMatchObject({
      scored: 3,
      points: 10 + 12 + 6,
      vsCohort: { weeks: 1, gain: 10 },
      vsGame: { weeks: 1, gain: 12 - 6 },
      best: { gameweek: 2, element: 3, against: 1, gain: 10 },
      worst: null,
    });
    // b's other captain in GW3 scored the same as the group's: a week they differed, for nothing.
    expect(record("b")).toMatchObject({ points: 10 + 2 + 6, vsCohort: { weeks: 1, gain: 0 }, vsGame: { weeks: 2, gain: -4 }, best: null, worst: null });
    expect(record("c")).toMatchObject({ vsCohort: { weeks: 1, gain: -6 }, worst: { gameweek: 1, element: 2, against: 1, gain: -6 } });
  });

  it("shows an unsettled gameweek without a result, and counts only its captain", () => {
    expect(weeks[3]).toMatchObject({ settled: false, cohort: { element: 2, points: null }, game: null });
    expect(weeks[3].captains.every((c) => c.points === null && c.vsCohort === null && c.vsGame === null)).toBe(true);
    expect(record("a").favourites).toEqual([{ element: 1, times: 2 }, { element: 2, times: 1 }, { element: 3, times: 1 }]);
  });

  it("leaves out a gameweek a manager has no team for", () => {
    expect(weeks[2].captains.map((c) => c.id)).toEqual(["a", "b"]);
    const none = captaincyWeeks(build({ a: [null, { squad: [1, 2] }] }), inputs([1, 2]));
    expect(none.map((w) => w.gameweek)).toEqual([2]);
  });

  it("doesn't score a team fetched before the gameweek settled, or a player with no history", () => {
    const early = build({ a: [{ squad: [1, 2], final: false }], b: [{ squad: [99, 2] }], c: [{ squad: [1, 2] }] });
    const [week] = captaincyWeeks(early, inputs([1]));
    expect(week.captains.map((c) => c.points)).toEqual([null, null, 10]);
    expect(captaincyRecords(early, [week]).map((r) => [r.scored, r.average, r.vsCohort.weeks])).toEqual([[0, null, 0], [0, null, 0], [1, 10, 0]]);
  });
});

describe("said and did over the season", () => {
  const managers: TrackedManager[] = [
    { id: "a", name: "A", entryId: 1, creatorId: "a" },
    { id: "b", name: "B", entryId: 2, creatorId: "b" },
    { id: "c", name: "C", entryId: 3 },
  ];
  const ref = (id: number) => ({ id, name: `P${id}` });
  const call = (creatorId: string, out: number[], ins: number[], captain: number | null, status: CreatorCall["status"] = "final"): CreatorCall => ({
    creatorId,
    status,
    episode: { title: "t", url: "https://example.com/a.mp3", published: "2026-08-20T00:00:00Z" },
    transfersOut: out.map(ref),
    transfersIn: ins.map(ref),
    captain: captain === null ? null : ref(captain),
    viceCaptain: null,
    chip: "none",
    notes: "",
    evidence: [{ at: "00:01", text: "three word quote" }],
  });
  const file = (gw: number, calls: CreatorCall[], season = "2026-27"): CreatorCallsFile => ({
    version: 1,
    season,
    gameweek: gw,
    deadline: "2026-08-21T17:30:00Z",
    updatedAt: "2026-08-21T12:00:00Z",
    model: "test",
    calls,
  });
  const teams = build({
    a: [{ squad: [1, 2, 3] }, { squad: [1, 2, 4] }, { squad: [1, 2, 8], chip: "wildcard" }, { squad: [2, 1, 9] }],
    b: [{ squad: [1, 2, 3] }, { squad: [1, 2, 3] }, { squad: [1, 2, 5] }, null],
    c: [{ squad: [1, 2, 3] }],
  });
  const files = [
    file(5, [call("a", [], [], 1)]), // the deadline hasn't passed: no team
    file(4, [call("a", [8], [7], 1, "provisional")]),
    file(3, [call("a", [4], [8], 1), call("b", [3], [5], null, "provisional")]), // a's Wildcard isn't compared
    file(2, [call("a", [3], [4], 1), call("nobody", [], [], 1)]),
    file(1, [call("a", [], [], 1)]), // nothing to compare Gameweek 1 with
    file(2, [call("b", [], [], 1)], "2025-26"),
  ];
  const weeks = saidDidWeeks(teams, files, managers);

  it("compares every call with that gameweek's own moves, skipping chip weeks and those with no team", () => {
    expect(weeks.map((w) => [w.gameweek, w.id, w.result.asSaid])).toEqual([[2, "a", true], [3, "b", true], [4, "a", false]]);
    expect(weeks[2].result).toMatchObject({ made: { in: [], out: [8] }, notMade: { in: [7], out: [] }, unannounced: { in: [9], out: [] }, captain: { said: 1, did: 2, same: false } });
  });

  it("sums each creator's calls, and splits them by final and provisional", () => {
    const [a, b, ...rest] = saidDidRecords(weeks, managers);
    expect(rest).toEqual([]);
    expect(a).toMatchObject({
      id: "a", compared: 2, asSaid: 1, made: 3, notMade: 1, unannounced: 1, captainKept: 1, captainChanged: 1,
      byStatus: { final: { compared: 1, asSaid: 1, made: 2, captainKept: 1 }, provisional: { compared: 1, asSaid: 0, made: 1, captainChanged: 1 } },
    });
    expect(b).toMatchObject({ id: "b", compared: 1, asSaid: 1, captainKept: 0, captainChanged: 0 });
    expect(saidDidRecord(weeks)).toMatchObject({ compared: 3, asSaid: 2, made: 5 });
    expect(saidDidRecord([])).toMatchObject({ compared: 0, byStatus: { final: { compared: 0 } } });
  });
});

describe("captain codes", () => {
  it("are three letters, unique, and skip initials and accents", () => {
    expect(captainCodes(["Haaland", "B.Fernandes", "João Pedro", "Ødegaard", "Calvert-Lewin", "Calafiori", "Son"])).toEqual(["HAA", "FER", "JOA", "ODE", "CAL", "CLF", "SON"]);
    const same = captainCodes(["Son", "Son", "Son"]);
    expect(new Set(same).size).toBe(3);
  });
});

describe("the records on the pages", () => {
  it("lists every manager's captains newest first, best rank first", async () => {
    const { snapshot } = await buildFixtureSnapshot(NOW);
    const teams = loadManagerTeams(FIXTURE);
    const page = buildCaptaincyPage(snapshot, teams)!;
    const points = (id: number, gw: number) => snapshot.summaries[id].history.filter((h) => h.round === gw).reduce((sum, h) => sum + h.total_points, 0);
    expect(page.gameweeks.map((g) => [g.gameweek, g.settled])).toEqual([[3, false], [2, true], [1, true]]);
    expect(page.lines.map((l) => l.name)).toEqual(["FPL Harry", "FPL General", "Pras"]);
    // GW3 is still being played: Saka for two of the three, no points. Gabriel for two of three before that.
    expect(page.gameweeks[0].cohort).toBe("SAK");
    expect(page.lines[1].cells[0]).toEqual({ text: "GAB", triple: false, differed: 0 });
    expect(page.gameweeks[1].cohort).toBe(`GAB ${points(4, 2)}`);
    expect(page.lines[1].cells[1]).toEqual({ text: `GAB ${points(4, 2)}`, triple: false, differed: null });
    expect(page.lines[1]).toMatchObject({ scored: 2, points: points(4, 1) + points(4, 2), favourites: "Gabriel 3", vsCohort: { weeks: 0, gain: "0" } });
    expect(page.lines[0]).toMatchObject({ points: points(12, 1) + points(12, 2), vsCohort: { weeks: 2 } });
    expect(page.key.map((k) => k.code)).toEqual(expect.arrayContaining(["GAB", "SAK"]));

    const harry = buildManagerCaptaincy(snapshot, teams, "fpl-harry")!;
    expect(harry.weeks.map((w) => [w.gameweek, w.captain.name, w.against?.player ?? null])).toEqual([[3, "Saka", null], [2, "Saka", "Gabriel"], [1, "Saka", "Gabriel"]]);
    expect(harry.weeks[0].points).toBeNull();

    expect(buildCaptaincyPage(snapshot, null)).toBeNull();
    expect(buildCaptaincyPage(snapshot, { ...teams!, season: "2025-26" })).toBeNull();
    expect(buildManagerCaptaincy(snapshot, teams, "nobody")).toBeNull();
  });

  it("adds both matches of a double gameweek", async () => {
    const { snapshot } = await buildFixtureSnapshot(NOW);
    const teams = loadManagerTeams(FIXTURE)!;
    const row = snapshot.summaries[4].history.find((h) => h.round === 2)!;
    const doubled = {
      ...snapshot,
      summaries: { ...snapshot.summaries, 4: { ...snapshot.summaries[4], history: [...snapshot.summaries[4].history, { ...row, total_points: 11 }] } },
    };
    const captain = (s: typeof snapshot) => buildManagerCaptaincy(s, teams, "fpl-general")!;
    expect(captain(doubled).weeks[1].points).toBe(row.total_points + 11);
    expect(captain(doubled).points).toBe(captain(snapshot).points + 11);
  });

  it("puts the sample calls beside the teams for both gameweeks that have them", async () => {
    const { snapshot } = await buildFixtureSnapshot(NOW);
    const teams = loadManagerTeams(FIXTURE);
    const calls = loadCreatorCalls(CALLS);
    const season = buildSaidDidSeason(snapshot, teams, calls)!;
    expect(season.gameweeks).toBe(2);
    expect(season.lines.map((l) => [l.name, l.compared])).toEqual(expect.arrayContaining([["FPL General", 2], ["Pras", 2], ["FPL Harry", 1]]));
    expect(season.total.compared).toBe(5);
    expect(season.total.provisional).toBeNull();
    const history = buildSaidDidHistory(snapshot, teams, calls, "fpl-general")!;
    expect(history.weeks.map((w) => w.gameweek)).toEqual([3, 2]);
    expect(history.weeks[0]).toMatchObject({ verdict: "Did what they said", captain: "Gabriel, as said" });
    expect(buildSaidDidSeason(snapshot, teams, [])).toBeNull();
    expect(buildSaidDidSeason(snapshot, null, calls)).toBeNull();
    expect(buildSaidDidHistory(snapshot, teams, calls, "mark-sutherns")).toBeNull();
  });
});
