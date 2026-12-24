import { describe, expect, it } from "vitest";
import {
  buildLeaders,
  decodeLeadersView,
  DEFAULT_LEADERS_VIEW,
  encodeLeadersView,
  leadersOf,
  minutesFloor,
  RECENT_SUMS,
  SUMS,
  type LeaderRow,
  type LeadersView,
  type LeaderStat,
} from "../src/lib/stats/leaders";
import { valueMinutesThreshold } from "../src/lib/stats/players-hub";
import { buildFixtureSnapshot } from "./fixture-client";
import { buildScenario, SCENARIO_NAMES } from "./scenarios";

const view = (part: Partial<LeadersView> = {}): LeadersView => ({ ...DEFAULT_LEADERS_VIEW, ...part });

type Sums = Partial<Record<(typeof SUMS)[number], number>>;
const sums = (s: Sums) => SUMS.map((k) => s[k] ?? 0);
const row = (code: number, name: string, season: Sums, { position = 4, price = 50, recent }: { position?: number; price?: number; recent?: Sums } = {}): LeaderRow =>
  recent ? [code, name, 0, position, price, sums(season), sums(recent)] : [code, name, 0, position, price, sums(season)];
const board = (rows: LeaderRow[]) => ({ rows, floors: { season: 180, recent: 90 } });
const names = (rows: LeaderRow[], stat: LeaderStat, v = view(), size = 5) => leadersOf(board(rows), stat, v, size).leaders.map((l) => l.row[1]);

describe("the view in the address", () => {
  it("is empty for the default, survives a round trip and ignores what it doesn't know", () => {
    expect(encodeLeadersView(DEFAULT_LEADERS_VIEW)).toBe("");
    const all = view({ recent: true, per90: true, position: 2 });
    expect(encodeLeadersView(all)).toBe("over=last5&per=90&pos=def");
    expect(decodeLeadersView("?over=last5&per=90&pos=def")).toEqual(all);
    expect(decodeLeadersView("?over=last6&per=45&pos=manager")).toEqual(DEFAULT_LEADERS_VIEW);
  });
});

describe("a list", () => {
  it("gives level players one place, fewer minutes first, and counts those who don't fit", () => {
    const rows = [
      row(1, "A", { minutes: 900, goals: 5 }),
      row(2, "B", { minutes: 900, goals: 4 }),
      row(3, "C", { minutes: 300, goals: 4 }),
      row(4, "D", { minutes: 900, goals: 3 }),
      row(5, "E", { minutes: 800, goals: 3 }),
      row(6, "F", { minutes: 950, goals: 3 }),
      row(7, "G", { minutes: 950, goals: 0 }),
    ];
    const { leaders, more } = leadersOf(board(rows), "goals", view(), 4);
    expect(leaders.map((l) => [l.row[1], l.place, l.tied])).toEqual([["A", 1, false], ["C", 2, true], ["B", 2, true], ["E", 4, true]]);
    expect(more).toBe(2);
    // Nobody is listed for nothing, and no tie is cut when the list is long enough.
    expect(leadersOf(board(rows), "goals", view(), 10)).toMatchObject({ leaders: { length: 6 }, more: 0 });
  });

  it("ranks per 90 only over the floor, and leaves out what has no such version", () => {
    const rows = [row(1, "Cameo", { minutes: 179, goals: 3 }), row(2, "Regular", { minutes: 180, goals: 2 }), row(3, "Other", { minutes: 900, goals: 5 })];
    const { leaders } = leadersOf(board(rows), "goals", view({ per90: true }), 5);
    expect(leaders.map((l) => [l.row[1], l.value])).toEqual([["Regular", 1], ["Other", 0.5]]);
    expect(names(rows, "minutes", view({ per90: true }))).toEqual([]);
    expect(names(rows, "value", view({ per90: true }))).toEqual([]);
  });

  it("splits players into those above their xG and those below", () => {
    const rows = [row(1, "Hot", { minutes: 900, goals: 6, xg: 350 }), row(2, "Cold", { minutes: 900, goals: 1, xg: 420 }), row(3, "Even", { minutes: 900, goals: 2, xg: 200 })];
    expect(leadersOf(board(rows), "over", view(), 5).leaders.map((l) => [l.row[1], l.value])).toEqual([["Hot", 2.5]]);
    expect(leadersOf(board(rows), "under", view(), 5).leaders.map((l) => [l.row[1], l.value])).toEqual([["Cold", -3.2]]);
  });

  it("filters by position and reads the recent sums when asked", () => {
    const rows = [row(1, "Keeper", { minutes: 900, saves: 50 }, { position: 1, recent: { minutes: 450, saves: 10 } }), row(2, "Back", { minutes: 900, cleanSheets: 9, points: 60 }, { position: 2 })];
    expect(names(rows, "saves", view({ position: 2 }))).toEqual([]);
    expect(leadersOf(board(rows), "saves", view({ recent: true }), 5).leaders[0].value).toBe(10);
    expect(names(rows, "cleanSheets", view({ recent: true }))).toEqual([]);
    expect(names(rows, "points", view({ recent: true }))).toEqual([]);
    expect(leadersOf(board(rows), "value", view(), 5).leaders[0].value).toBe(12);
  });

  it("uses the value rankings' minutes rule", () => {
    for (const n of [0, 1, 3, 16, 38]) expect(minutesFloor(n)).toBe(valueMinutesThreshold(n));
  });
});

const STATS: LeaderStat[] = ["points", "value", "bonus", "minutes", "goals", "assists", "xg", "xa", "over", "under", "cleanSheets", "defensive", "saves"];

describe("the page's data", () => {
  it("has FPL's season totals and no recent view while the season is short", async () => {
    const { snapshot } = await buildFixtureSnapshot();
    const data = buildLeaders(snapshot)!;
    expect(data.recent).toBeNull();
    const most = Math.max(...snapshot.bootstrap.elements.map((e) => e.goals_scored));
    expect(leadersOf(data, "goals", view(), 1).leaders[0].value).toBe(most);
    expect(data.rows).toHaveLength(snapshot.bootstrap.elements.filter((e) => e.minutes > 0).length);
    expect(data.rows.every((r) => r.length === 6)).toBe(true);
  });

  it("adds up the last five gameweeks, saves from the matches included", async () => {
    const { snapshot } = await buildFixtureSnapshot();
    const s = structuredClone(snapshot);
    const e = s.bootstrap.elements.find((x) => x.element_type === 1 && x.minutes > 0)!;
    const [first] = s.summaries[e.id].history;
    const rounds = [1, 2, 3, 4, 5, 6, 7];
    for (const x of Object.values(s.summaries)) x.history = [];
    s.summaries[e.id] = { history: rounds.map((round) => ({ ...first, round, minutes: 90, total_points: round, expected_goals: "0.10" })) };
    const fixtures = rounds.map((event) => ({ event, stats: [{ identifier: "saves", h: [{ element: e.id, value: event }], a: [] }] }));
    const data = buildLeaders({ ...s, fixtures })!;
    expect(data.recent).toEqual({ from: 3, to: 7 });
    const recent = data.rows.find((r) => r[0] === e.code)![6]!;
    expect(recent).toHaveLength(RECENT_SUMS.length);
    const at = (k: (typeof RECENT_SUMS)[number]) => recent[RECENT_SUMS.indexOf(k)];
    expect([at("minutes"), at("points"), at("xg"), at("saves")]).toEqual([450, 25, 50, 25]);
    expect(data.rows.filter((r) => r[6])).toHaveLength(1);
  });

  it("is null before anyone has played", async () => {
    const { snapshot } = await buildFixtureSnapshot();
    expect(buildLeaders({ ...snapshot, bootstrap: { ...snapshot.bootstrap, elements: snapshot.bootstrap.elements.map((e) => ({ ...e, minutes: 0 })) } })).toBeNull();
  });

  it.each(SCENARIO_NAMES)("ranks every list without a broken figure: %s", async (name) => {
    const data = buildLeaders(await buildScenario(name))!;
    for (const stat of STATS) {
      for (const per90 of [false, true]) {
        const { leaders } = leadersOf(data, stat, view({ per90 }), 10);
        expect(leaders.every((l, i) => Number.isFinite(l.value) && l.value !== 0 && (i === 0 || l.place >= leaders[i - 1].place))).toBe(true);
      }
    }
  });
});
