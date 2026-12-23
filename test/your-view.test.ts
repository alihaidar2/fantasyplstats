import { afterEach, describe, expect, it, vi } from "vitest";
import { readViews, saveViews, VIEWS_STORAGE_KEY } from "../src/components/features/tools/view-storage";
import { planInput } from "../src/lib/stats/best-plan";
import { liveInput, project, type ProjectionInput } from "../src/lib/stats/projections";
import { decodeToolsData, EMPTY_STATE, encodePlannerState, expectedTotal, type PlannerState, type ToolsData } from "../src/lib/stats/tools";
import { planIdeas } from "../src/lib/stats/transfer-ideas";
import { solvePlans } from "../src/lib/stats/transfer-solver";
import {
  applyViews,
  canHaveView,
  decodeViews,
  encodeViews,
  NO_VIEWS,
  rescalePoints,
  TYPICAL_STARTER,
  viewWeeks,
  withView,
  type PlayerView,
} from "../src/lib/stats/your-view";
import { buildFixtureSnapshot } from "./fixture-client";

// ─── A small world: a squad of 15 (ids position × 100 + n) and two more ─────

/** FPL's code for a player: never his id, so a test that mixes them up fails. */
const code = (id: number) => id + 90_000;
const WEIGHTS = [1, 0.85, 0.8];
type Row = { start?: number | null; points?: number[]; status?: string; chance?: number | null };
const SQUAD = [101, 102, 201, 202, 203, 204, 205, 301, 302, 303, 304, 305, 401, 402, 403];
const STARTERS = SQUAD.filter((id) => ![102, 205, 305, 403].includes(id));

/** Everyone expects 4 a gameweek and starts at 80%, unless `rows` says otherwise. Clubs 17 has a double in the second gameweek, 18 a blank in the first. */
function world(rows: Record<number, Row> = {}): ToolsData {
  const ids = [...SQUAD, 211, 311];
  const team = (id: number) => (id === 211 ? 17 : id === 311 ? 18 : (SQUAD.indexOf(id) % 8) + 1);
  const row = (id: number) => ({ start: 0.8, points: [4, 4, 4], status: "a", chance: null, ...rows[id] });
  return decodeToolsData({
    v: 1,
    generatedAt: "2026-12-23T00:00:00Z",
    season: "2026-27",
    gameweeks: [18, 19, 20, 21],
    teams: Array.from({ length: 20 }, (_, i) => [i + 1, `T${i + 1}`, `Team ${i + 1}`]),
    fixtures: Object.fromEntries(
      Array.from({ length: 20 }, (_, i) => [
        String(i + 1),
        [1, 1, 1, 1].map((_, w) => Array.from({ length: i + 1 === 17 && w === 1 ? 2 : i + 1 === 18 && w === 0 ? 0 : 1 }, () => [20, 1, 3])),
      ]),
    ),
    fields: [],
    codes: ids.map(code),
    players: ids.map((id) => [id, `P${id}`, "", team(id), Math.floor(id / 100), 50, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, row(id).status, row(id).chance]),
    projections: {
      model: "test",
      gameweek: 18,
      gameweeks: [18, 19, 20],
      weights: WEIGHTS,
      players: ids.map((id) => {
        const [a, b, c] = row(id).points;
        return [id, row(id).start, a, Math.round((a + 0.85 * b + 0.8 * c) * 100) / 100, b, c];
      }),
    },
  });
}
const plan: PlannerState = { ...EMPTY_STATE, mode: "transfers", squad: SQUAD, starters: STARTERS, captain: 301, freeTransfers: 1 };
const view = (over: Partial<PlayerView>): PlayerView => ({ all: false, ...over });
const weeksOf = (data: ToolsData, id: number, v: PlayerView) => viewWeeks(data.byId.get(id)!, data, v).map((w) => w.yours);

describe("rescalePoints", () => {
  const typical = 3.7;

  it("is exactly what the model does with a doubt when the chance goes down, or back up to full fitness", async () => {
    const input = liveInput((await buildFixtureSnapshot(new Date("2026-11-21T12:00:00Z"))).snapshot)!;
    const flagged = (chance: number | null): ProjectionInput => ({ ...input, players: input.players.map((p) => ({ ...p, chance, status: chance === null ? "a" : "d" })) });
    const fit = project(flagged(null)).players;
    const doubt = project(flagged(40)).players;
    let checked = 0;
    fit.forEach((p, i) => {
      const [from, to] = [p.next.startChance, doubt[i].next.startChance];
      if (from === null || to === null || from < 0.01) return;
      checked++;
      expect(rescalePoints(p.next.points, from, to, { typical })).toBeCloseTo(doubt[i].next.points, 8);
      expect(rescalePoints(doubt[i].next.points, to, from, { availability: 0.4, typical })).toBeCloseTo(p.next.points, 8);
    });
    expect(checked).toBeGreaterThan(300);
  });

  it("gives nothing at 0% and the site's figure at the site's chance", () => {
    expect(rescalePoints(5, 0.9, 0, { typical })).toBe(0);
    expect(rescalePoints(5, 0, 0, { typical })).toBe(0);
    expect(rescalePoints(5, 0.9, 0.9, { typical })).toBeCloseTo(5, 10);
    expect(rescalePoints(2, 0.3, 0.3, { typical })).toBeCloseTo(2, 10);
  });

  it("never falls as the chance rises, and stays near what a starter gets", () => {
    for (const [points, from, availability] of [[5, 0.9, 1], [0.1, 0.02, 1], [1, 0.2, 1], [2, 0.45, 0.5], [0.3, 0.05, 0.25], [6, 1, 1]]) {
      let last = 0;
      for (let to = 0; to <= 100; to++) {
        const now = rescalePoints(points, from, to / 100, { availability, typical });
        expect(now).toBeGreaterThanOrEqual(last - 1e-9);
        last = now;
      }
      expect(last).toBeLessThan(8);
    }
    // A substitute isn't his substitute's points times fifty.
    expect(rescalePoints(0.1, 0.02, 1, { typical })).toBeGreaterThan(3);
    expect(rescalePoints(0.1, 0.02, 1, { typical })).toBeLessThan(typical + 0.1);
    // A regular's own figure decides, not the typical one.
    expect(rescalePoints(5, 0.9, 1, { typical: 0 })).toBeCloseTo(5 / 0.915, 6);
  });

  it("starts from a typical starter when the site gives no chance at all", () => {
    expect(rescalePoints(0, 0, 0.5, { availability: 0, typical })).toBeCloseTo(typical / 2, 10);
  });
});

describe("viewWeeks", () => {
  it("changes the next gameweek only unless told otherwise", () => {
    const data = world();
    expect(weeksOf(data, 201, view({ start: 0.4 }))).toEqual([2, 4, 4]);
    expect(weeksOf(data, 201, view({ start: 0.4, all: true }))).toEqual([2, 2, 2]);
    expect(weeksOf(data, 201, view({ points: 7 }))).toEqual([7, 4, 4]);
    expect(weeksOf(data, 201, view({ points: 7, start: 0.1 }))).toEqual([7, 4, 4]);
  });

  it("moves the later gameweeks in proportion to the points given, without FPL's flag", () => {
    expect(weeksOf(world({ 201: { points: [4, 2, 6] } }), 201, view({ points: 6, all: true }))).toEqual([6, 3, 9]);
    // Half fit now, three quarters and seven eighths later: full fitness is 4 a gameweek throughout.
    const doubt = world({ 201: { start: 0.4, points: [2, 3, 3.5], status: "d", chance: 50 } });
    expect(weeksOf(doubt, 201, view({ points: 4, all: true }))).toEqual([4, 4, 4]);
    expect(weeksOf(doubt, 201, view({ start: 0.8, all: true }))).toEqual([4, 4, 4]);
    // Nothing to read a proportion from: the same for each match.
    expect(weeksOf(world({ 211: { points: [0, 0, 0] } }), 211, view({ points: 5, all: true }))).toEqual([5, 10, 5]);
  });

  it("gives a regular who is ruled out his own level back, and anyone else a typical starter's", () => {
    const out = (points: number[]) => world({ 401: { start: 0, points, status: "i", chance: 0 } });
    expect(weeksOf(out([0, 3.5, 5.25]), 401, view({ start: 1 }))[0]).toBe(7);
    expect(weeksOf(out([0, 0.1, 0.1]), 401, view({ start: 1 }))[0]).toBe(TYPICAL_STARTER[4]);
  });

  it("leaves blanks alone, and offers no view of a player with no match next", () => {
    const data = world({ 311: { start: null, points: [0, 4, 4] } });
    expect(canHaveView(data.byId.get(311)!, data)).toBe(false);
    expect(canHaveView(data.byId.get(201)!, data)).toBe(true);
    expect(weeksOf(data, 311, view({ start: 1, points: 9, all: true }))[0]).toBe(0);
    expect(applyViews(data, new Map([[code(311), view({ points: 9 })]]))).toBe(data);
    expect(canHaveView(data.byId.get(201)!, { ...data, projections: null })).toBe(false);
    // An older file has no codes to keep a view under.
    expect(canHaveView({ ...data.byId.get(201)!, code: undefined }, data)).toBe(false);
  });
});

describe("the planner with a visitor's views", () => {
  it("puts them in the squad's total and the ideas, says whose they are, and leaves the site's data alone", () => {
    const site = world();
    const before = JSON.stringify([...site.byId]);
    const data = applyViews(site, new Map([[code(301), view({ start: 0.4 })], [code(201), view({ points: 6, all: true })]]));
    expect(JSON.stringify([...site.byId])).toBe(before);
    expect(data.byId.get(301)).toMatchObject({ xp: 2, startChance: 0.4, own: { site: { xp: 4, startChance: 0.8 }, start: true, points: false, all: false } });
    expect(data.byId.get(201)).toMatchObject({ xp: 6, startChance: 0.8, own: { start: false, points: true, all: true } });
    expect(data.byId.get(201)!.xp3).toBeCloseTo(6 * 2.65, 6);
    expect(data.players.find((p) => p.id === 201)).toBe(data.byId.get(201));
    expect(data.byId.get(202)!.own).toBeUndefined();
    // 301 is captain: 2 fewer, twice; 201 is 2 more.
    expect(expectedTotal(plan, data.byId)!.points).toBeCloseTo(expectedTotal(plan, site.byId)!.points - 4 + 2, 6);
    // The link holds the squad and nothing of theirs.
    expect(encodePlannerState(plan, data.season)).toBe(encodePlannerState(plan, site.season));
    expect(planIdeas(plan, data).ideas.map((i) => [i.out.id, i.in.id])).toEqual(planIdeas(plan, site).ideas.map((i) => [i.out.id, i.in.id]));
  });

  it("goes back to the site's figures on reset, for one player or all", () => {
    const site = world();
    const two = new Map([[code(301), view({ start: 0.4 })], [code(201), view({ points: 6 })]]);
    const one = applyViews(site, withView(two, code(301), null));
    expect(one.byId.get(301)).toEqual(site.byId.get(301));
    expect(one.byId.get(201)!.xp).toBe(6);
    expect(applyViews(site, NO_VIEWS)).toBe(site);
    expect(two.size).toBe(2);
  });

  it("changes the best plan in both directions", () => {
    const first = (data: ToolsData) => solvePlans(planInput(plan, data)!).best.weeks[0];
    const site = world({ 211: { points: [4, 4, 4] } });
    expect(first(site).in).toEqual([]);
    // Up: a player the site is lukewarm on is bought.
    expect(first(applyViews(site, new Map([[code(211), view({ points: 9, all: true })]]))).in).toEqual([211]);
    // Down: one the site likes isn't any more, and one in the squad is sold.
    const liked = world({ 211: { points: [9, 9, 9] } });
    expect(first(liked).in).toEqual([211]);
    expect(first(applyViews(liked, new Map([[code(211), view({ start: 0.05, all: true })]]))).in).toEqual([]);
    expect(first(applyViews(site, new Map([[code(203), view({ start: 0, all: true })]])))).toMatchObject({ out: [203], in: [211] });
  });

  it("buys a flagged player only when the visitor has raised his figures", () => {
    const site = world({ 211: { start: 0.4, points: [9, 9, 9], status: "d", chance: 50 } });
    const buyable = (data: ToolsData) => planInput(plan, data)!.players.find((p) => p.id === 211)!.buyable;
    expect(buyable(site)).toBe(false);
    expect(buyable(applyViews(site, new Map([[code(211), view({ start: 0.2 })]])))).toBe(false);
    expect(buyable(applyViews(site, new Map([[code(211), view({ start: 0.8 })]])))).toBe(true);
  });
});

describe("saving views", () => {
  const views = new Map([[code(301), view({ start: 0.4 })], [code(201), view({ points: 6, all: true })]]);
  afterEach(() => vi.unstubAllGlobals());

  it("reads back what it saved, and nothing from another gameweek or season", () => {
    const text = encodeViews(views, "2026-27", 18);
    expect(decodeViews(text, "2026-27", 18)).toEqual(views);
    expect(decodeViews(text, "2026-27", 19).size).toBe(0);
    expect(decodeViews(text, "2027-28", 18).size).toBe(0);
    expect(decodeViews(text.replace('"v":1', '"v":2'), "2026-27", 18).size).toBe(0);
  });

  it("survives anything corrupt, keeping only what makes sense", () => {
    for (const text of [null, "", "{", "null", "3", "[]", '{"v":1}', '{"v":1,"season":"2026-27","gameweek":18,"players":{}}']) {
      expect(decodeViews(text, "2026-27", 18).size).toBe(0);
    }
    const players = [null, 7, [1], ["2", { start: 1 }], [3, null], [4, { start: 1.5 }], [5, { points: -1 }], [6, { points: "9" }], [7, {}], [8, { start: 0.5, points: 99, all: "yes" }]];
    const text = JSON.stringify({ v: 1, season: "2026-27", gameweek: 18, players });
    expect([...decodeViews(text, "2026-27", 18)]).toEqual([[8, { start: 0.5, points: undefined, all: false }]]);
  });

  it("works with storage, clears it on reset, and does without it", () => {
    const store = new Map<string, string>();
    vi.stubGlobal("window", {
      localStorage: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v), removeItem: (k: string) => store.delete(k) },
    });
    expect(saveViews(views, "2026-27", 18)).toBe(true);
    expect(readViews("2026-27", 18)).toEqual(views);
    expect(readViews("2026-27", undefined).size).toBe(0);
    expect(saveViews(NO_VIEWS, "2026-27", 18)).toBe(true);
    expect(store.has(VIEWS_STORAGE_KEY)).toBe(false);
    vi.stubGlobal("window", {
      get localStorage(): Storage {
        throw new Error("blocked");
      },
    });
    expect(saveViews(views, "2026-27", 18)).toBe(false);
    expect(readViews("2026-27", 18).size).toBe(0);
  });
});
