import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { MAX_REFUSALS, politeFetch, runTopManagers, type TopManagersRunArgs } from "../scripts/top-managers-run";
import { addedPoints, addedPointsByPlayer, comparePicks, evalWeeks, forecastGain, leastSquares, type EvalWeek } from "../scripts/top-managers-eval";
import { listTopManagers, loadTopManagers } from "../scripts/top-managers-store";
import {
  asPicked,
  averagePoints,
  countGroup,
  effectiveOwnership,
  isProven,
  planTopManagers,
  PROVEN_MIN_FINISHES,
  PROVEN_RANK,
  PROVEN_RULE,
  serializeTopManagers,
  TOP_PLAYER_FIELDS,
  topManagersFileSchema,
  topManagersPath,
  topPlayerRow,
  type TopManagersFile,
  type TopMembers,
} from "../src/lib/creators/top-managers";
import { FplRequestError, type EntryPicks } from "../src/lib/fpl";
import { topManagersMetadata } from "../src/lib/metadata";
import { buildNav, currentHref } from "../src/lib/nav";
import { PATHS } from "../src/lib/site";
import { buildSitemap } from "../src/lib/sitemap";
import { buildTopManagersPage, loadTopManagersFiles, provenOwnership } from "../src/lib/top-managers";
import { MANAGERS } from "../src/lib/creators/managers";
import { buildFixtureSnapshot } from "./fixture-client";
import { loadBootstrap } from "./helpers";

const FIXTURES = path.join(__dirname, "fixtures", "deadline-archive");
const NOW = new Date("2026-09-05T12:00:00Z");

/** Squad `ids` (11 starters then the bench), first one captain. */
function picks(ids: number[], options: { chip?: string | null; points?: number; cost?: number; subs?: [number, number][]; gameweek?: number } = {}): EntryPicks {
  const { chip = null, points = 50, cost = 0, subs = [], gameweek = 1 } = options;
  return {
    active_chip: chip,
    entry_history: { event: gameweek, points, total_points: points, overall_rank: 1, bank: 0, value: 1000, event_transfers: 0, event_transfers_cost: cost },
    picks: ids.map((element, i) => ({ element, position: i + 1, multiplier: i === 0 ? 2 : i < 11 ? 1 : 0, is_captain: i === 0, is_vice_captain: i === 1 })),
    automatic_subs: subs.map(([element_in, element_out]) => ({ element_in, element_out })),
  };
}
const squad = (from = 1) => Array.from({ length: 15 }, (_, i) => from + i);
const row = (group: { players: number[][] }, id: number) => topPlayerRow(group.players.find((r) => r[0] === id)!);

describe("the team as picked", () => {
  it("undoes automatic substitutions, so a late count equals a prompt one", () => {
    const before = picks(squad());
    // FPL swaps the places: 12 came on for 5.
    const after = picks([1, 2, 3, 4, 12, 6, 7, 8, 9, 10, 11, 5, 13, 14, 15], { subs: [[12, 5]] });
    expect([...asPicked(after).started].sort((a, b) => a - b)).toEqual([...asPicked(before).started]);
  });

  it("undoes the armband moving to the vice-captain", () => {
    const team = picks(squad());
    team.picks[0].multiplier = 0;
    team.picks[1].multiplier = 2;
    expect(asPicked(team).captain).toBe(1);
  });

  it("starts all fifteen on a Bench Boost", () => {
    expect(asPicked(picks(squad(), { chip: "bboost" })).started.size).toBe(15);
  });
});

describe("counting a group", () => {
  const team = (options?: Parameters<typeof picks>[1]) => asPicked(picks(squad(), options));

  it("counts owners, starters, captains, benches, transfers and chips, and nothing else", () => {
    const group = countGroup(
      "proven",
      [
        { team: team(), moves: { in: [3], out: [99] } },
        { team: team({ chip: "3xc" }), moves: { in: [], out: [] } },
        { team: team({ chip: "freehit" }), moves: null },
      ],
      { missing: 1, ranked: "past" },
    );
    expect(group).toMatchObject({ teams: 3, missing: 1, movers: 2, points: null, chips: { wildcard: 0, freehit: 1, bboost: 0, "3xc": 1 } });
    expect(row(group, 1)).toEqual({ id: 1, owned: 3, started: 3, captained: 3, tripled: 1, benched: 0, bought: 0, sold: 0 });
    expect(row(group, 12)).toMatchObject({ owned: 3, started: 0, benched: 3 });
    expect(row(group, 3).bought).toBe(1);
    expect(row(group, 99)).toMatchObject({ owned: 0, sold: 1 });
    // Started by all three, captained by all three, tripled by one.
    expect(effectiveOwnership(row(group, 1), 3)).toBeCloseTo(233.33, 1);
    expect(Object.keys(group).sort()).toEqual(["chips", "id", "missing", "movers", "players", "points", "ranked", "teams"]);
  });

  it("says when transfers weren't looked up", () => {
    expect(countGroup("top1000", [{ team: team(), moves: null }], { missing: 0, ranked: "after", withMoves: false }).movers).toBeNull();
  });

  it("averages points before and after transfer costs", () => {
    expect(averagePoints([{ points: 60, transferCost: 4 }, { points: 51, transferCost: 0 }])).toEqual({ teams: 2, gross: 55.5, net: 53.5 });
    expect(averagePoints([])).toBeNull();
  });

  it("calls a manager proven on earlier seasons alone", () => {
    const past = (ranks: (number | null)[]) => ({ past: ranks.map((rank, i) => ({ season_name: `S${i}`, total_points: 2000, rank })) });
    expect(isProven(past(Array(PROVEN_MIN_FINISHES).fill(PROVEN_RANK)))).toBe(true);
    expect(isProven(past([...Array(PROVEN_MIN_FINISHES - 1).fill(1), PROVEN_RANK + 1, null]))).toBe(false);
  });
});

describe("when a run is due", () => {
  const events = (over: Record<number, object> = {}) =>
    loadBootstrap()
      .events.slice(0, 5)
      .map((e) => ({ ...e, finished: e.id < 3, data_checked: e.id < 3, ...over[e.id] }));
  const deadline = Date.parse(events()[2].deadline_time!);
  const after = (minutes: number) => new Date(deadline + minutes * 60_000);
  const members = (over: Partial<TopMembers> = {}): TopMembers => ({ version: 1, season: "2026-27", provenRule: PROVEN_RULE, proven: [1], top: [], attempt: null, ...over });
  const plan = (args: Partial<Parameters<typeof planTopManagers>[0]>) => planTopManagers({ events: events(), now: after(60), captured: (gw) => gw < 3, members: null, ...args });

  it("waits a little after a deadline, then captures once", () => {
    expect(plan({ now: after(10) }).action).toBe("skip");
    expect(plan({})).toMatchObject({ action: "capture", gameweek: 3 });
    expect(plan({ captured: () => true }).action).toBe("skip");
    expect(plan({ captured: () => true, force: true })).toMatchObject({ action: "capture", gameweek: 3 });
  });

  it("doesn't read everything again at once when the last result couldn't be kept", () => {
    const attempt = { gameweek: 3, at: after(60).toISOString() };
    expect(plan({ now: after(120), members: members({ attempt }) }).action).toBe("skip");
    expect(plan({ now: after(60 + 6 * 60), members: members({ attempt }) }).action).toBe("capture");
  });

  it("notes the next gameweek's members once this one has settled", () => {
    const settled = events({ 3: { finished: true, data_checked: true } });
    const args = { events: settled, now: after(4 * 24 * 60), captured: () => true };
    expect(plan(args)).toMatchObject({ action: "prepare", gameweek: 4 });
    const top = [{ gameweek: 4, takenAt: after(0).toISOString(), ids: [1] }];
    expect(plan({ ...args, members: members({ top }) }).action).toBe("skip");
    // A changed rule, or last season's list, is found again.
    expect(plan({ ...args, members: members({ top, provenRule: "old" }) }).action).toBe("prepare");
    expect(plan({ ...args, members: members({ top, season: "2025-26" }) }).action).toBe("prepare");
  });
});

describe("a run", () => {
  /** Three gameweeks played; entry 2 is on a Free Hit in Gameweek 2, entry 7 is in both groups. */
  const setup = (over: Partial<TopManagersRunArgs> = {}, options: { broken?: number[]; closed?: boolean } = {}) => {
    const dir = mkdtempSync(path.join(tmpdir(), "top-managers-"));
    const asked: string[] = [];
    const bootstrap = loadBootstrap();
    const events = bootstrap.events.map((e) => ({ ...e, finished: e.id < 3, data_checked: e.id < 3 }));
    const now = new Date(Date.parse(events[2].deadline_time!) + 50 * 60_000);
    const membersFile = path.join(dir, "members.json");
    const members: TopMembers = {
      version: 1,
      season: "2026-27",
      provenRule: PROVEN_RULE,
      proven: [7, 8],
      top: [
        { gameweek: 2, takenAt: "2026-08-27T00:00:00.000Z", ids: [1, 2] },
        { gameweek: 3, takenAt: "2026-09-03T00:00:00.000Z", ids: [2, 7] },
      ],
      attempt: null,
    };
    writeFileSync(membersFile, JSON.stringify(members));
    const args: TopManagersRunArgs = {
      client: {
        getBootstrap: async () => ({ ...bootstrap, events }),
        getEntryPicks: async (id, gameweek) => {
          asked.push(`${id}/${gameweek}`);
          if (options.closed && gameweek === 3) throw new FplRequestError("404", "", 404);
          if (options.broken?.includes(id)) throw new FplRequestError("500", "", 500);
          // Everyone swaps player 15 for 16 in Gameweek 3.
          if (id === 2 && gameweek === 2) return picks(squad(100), { chip: "freehit", points: 40 });
          return picks(gameweek === 3 ? [...squad().slice(0, 14), 16] : squad(), { gameweek, points: 60 });
        },
        getEntryHistory: async (id) => {
          asked.push(`${id}/history`);
          return { current: [], chips: [], past: id % 2 ? Array(PROVEN_MIN_FINISHES).fill({ season_name: "S", total_points: 1, rank: 1 }) : [] };
        },
        getLeagueStandings: async (_id, page = 1) => {
          asked.push(`standings/${page}`);
          const results = Array.from({ length: 50 }, (_, i) => ({ entry: (page - 1) * 50 + i + 1, entry_name: "secret", rank: i, rank_sort: (page - 1) * 50 + i, total: 1 }));
          return { league: { id: 314, name: "Overall", league_type: "s" }, standings: { has_next: true, page, results } };
        },
      },
      clock: () => now,
      dir,
      membersFile,
      ...over,
    };
    return { args, asked, dir, membersFile, now };
  };

  it("counts both groups, looks past a Free Hit, reads each team once and leaves no ids behind", async () => {
    const { args, asked, dir, membersFile } = setup();
    // Last week's file, waiting for its points.
    const empty = countGroup("proven", [], { missing: 0, ranked: "past" });
    const last: TopManagersFile = { version: 1, season: "2026-27", gameweek: 2, deadline: "2026-08-28T17:30:00Z", capturedAt: "2026-08-28T18:30:00Z", fields: [...TOP_PLAYER_FIELDS], groups: [{ ...empty, id: "top1000", ranked: "before" }, empty] };
    mkdirSync(path.dirname(topManagersPath(dir, "2026-27", 2)), { recursive: true });
    writeFileSync(topManagersPath(dir, "2026-27", 2), serializeTopManagers(last));

    const result = await runTopManagers(args);
    expect(result).toMatchObject({ status: "captured", gameweek: 3, membersChanged: true });
    const file = loadTopManagers(dir, "2026-27", 3)!;
    expect(file.groups.map((g) => [g.id, g.teams, g.movers, g.ranked, g.points])).toEqual([
      ["top1000", 2, 2, "before", null],
      ["proven", 2, 2, "past", null],
    ]);
    // Entry 2's Free Hit squad isn't what it is compared with.
    expect(row(file.groups[0], 16).bought).toBe(2);
    expect(row(file.groups[0], 15)).toMatchObject({ owned: 0, sold: 2 });
    expect(new Set(asked).size).toBe(asked.length);
    // Last week's averages, for the teams in the groups then: 60 and 40.
    expect(loadTopManagers(dir, "2026-27", 2)!.groups.map((g) => g.points)).toEqual([{ teams: 2, gross: 50, net: 50 }, { teams: 2, gross: 60, net: 60 }]);
    expect(listTopManagers(dir, "2026-27")).toEqual([2, 3]);
    expect(readFileSync(topManagersPath(dir, "2026-27", 3), "utf8")).not.toMatch(/entry|name|secret|proven":\[/);
    expect(JSON.parse(readFileSync(membersFile, "utf8")).attempt.gameweek).toBe(3);
  });

  it("writes nothing when too many teams can't be read, or FPL hasn't opened them", async () => {
    const broken = setup({}, { broken: [8] });
    await expect(runTopManagers(broken.args)).rejects.toThrow();
    expect(existsSync(topManagersPath(broken.dir, "2026-27", 3))).toBe(false);
    const closed = setup({}, { closed: true });
    expect((await runTopManagers(closed.args)).status).toBe("skipped");
    expect(closed.asked).toHaveLength(2);
    // It can try again in an hour: nothing was read.
    expect(JSON.parse(readFileSync(closed.membersFile, "utf8")).attempt).toBeNull();
  });

  it("samples a few teams and writes nothing, for a cheap check", async () => {
    const { args, asked, membersFile, dir } = setup({ sample: 3, force: true });
    writeFileSync(membersFile, "not json");
    const result = await runTopManagers(args);
    expect(result.status).toBe("captured");
    expect(result.membersChanged).toBe(false);
    expect(asked.filter((a) => a.endsWith("history"))).toHaveLength(3);
    expect(existsSync(topManagersPath(dir, "2026-27", 3))).toBe(false);
    expect(readFileSync(membersFile, "utf8")).toBe("not json");
  });

  it("says when the top 1,000 were only read after the matches began", async () => {
    const { args, membersFile, now } = setup();
    writeFileSync(membersFile, "{}");
    const result = await runTopManagers({ ...args, sample: 2, clock: () => new Date(now.getTime() + 48 * 3_600_000) });
    expect(result.file?.groups[0].ranked).toBe("after");
  });
});

describe("the polite fetch", () => {
  it("spaces requests out and stops for good once FPL keeps refusing", async () => {
    let clock = 0;
    const starts: number[] = [];
    const fetch = politeFetch(5, {
      now: () => clock,
      sleep: async (ms) => void (clock += ms),
      fetch: async () => {
        starts.push(clock);
        return new Response("", { status: 429 });
      },
    });
    for (let i = 0; i < MAX_REFUSALS; i++) await fetch("https://example.test/");
    expect(starts).toEqual([0, 200, 400]);
    await expect(fetch("https://example.test/")).rejects.toThrow("stopped asking");
    expect(fetch.requests()).toBe(MAX_REFUSALS);
  });
});

describe("the page", () => {
  it("shows the sample counts, the proven group first", async () => {
    const { snapshot } = await buildFixtureSnapshot(NOW);
    const files = loadTopManagersFiles(FIXTURES, "2026-27");
    expect(files.map((f) => f.gameweek)).toEqual([2, 3]);
    const page = buildTopManagersPage(snapshot, files)!;
    expect(page.gameweek).toBe(3);
    expect(page.groups.map((g) => g.id)).toEqual(["proven", "top1000"]);
    for (const group of page.groups) {
      expect(group.captains.length).toBeGreaterThan(0);
      expect(group.captains[0].percent).toBeLessThanOrEqual(100);
      expect(group.backed.every((p) => p.gapSign === 1)).toBe(true);
    }
    const effective = page.table.map((r) => r.groups[0].effective);
    expect(effective).toEqual([...effective].sort((a, b) => b - a));
    expect(page.scores?.gameweek).toBe(2);
    expect(provenOwnership(snapshot, files)!.teams).toBe(page.groups[0].teams);
    // Nothing on the page can point at a manager.
    const text = JSON.stringify(page);
    for (const m of MANAGERS) expect(text).not.toContain(m.name);
  });

  it("has nothing without files, and skips one it can't read", async () => {
    const { snapshot } = await buildFixtureSnapshot(NOW);
    expect(loadTopManagersFiles("/nowhere", "2026-27")).toEqual([]);
    expect(buildTopManagersPage(snapshot, [])).toBeNull();
    expect(provenOwnership(snapshot, [])).toBeNull();
    const dir = mkdtempSync(path.join(tmpdir(), "top-managers-"));
    const bad = topManagersPath(dir, "2026-27", 4);
    mkdirSync(path.dirname(bad), { recursive: true });
    writeFileSync(bad, '{"version":9}');
    const warnings: string[] = [];
    expect(loadTopManagersFiles(dir, "2026-27", { warn: (w) => warnings.push(w) })).toEqual([]);
    expect(warnings).toHaveLength(1);
  });

  it("is in the menu and the sitemap only once there are counts", async () => {
    const { snapshot } = await buildFixtureSnapshot(NOW);
    const base = { season: "2026-27", latest: 3, teamOfTheWeek: 2, recaps: false, creators: false, teams: false };
    expect(JSON.stringify(buildNav(base))).not.toContain(PATHS.topManagers);
    const nav = buildNav({ ...base, teams: true, topManagers: true });
    expect(currentHref(nav, PATHS.topManagers)).toBe(PATHS.topManagers);
    expect(currentHref(nav, PATHS.creatorTeams)).toBe(PATHS.creatorTeams);
    const listed = (at: string | null) => buildSitemap(snapshot, [], [], null, [], NOW, true, at).find((e) => e.url.endsWith(PATHS.topManagers));
    expect(listed(null)).toBeUndefined();
    expect(listed("2026-09-04T18:30:00.000Z")?.lastModified).toBe("2026-09-04T18:30:00.000Z");
    expect(topManagersMetadata(false).robots).toEqual({ index: false });
    expect(MANAGERS.map((m) => m.id)).not.toContain("top-managers");
  });

  it("keeps the sample files in the format the workflow writes", () => {
    for (const gw of [2, 3]) {
      const text = readFileSync(topManagersPath(FIXTURES, "2026-27", gw), "utf8");
      expect(serializeTopManagers(topManagersFileSchema.parse(JSON.parse(text)))).toBe(text);
    }
  });
});

describe("the test of whether it predicts points", () => {
  it("solves least squares", () => {
    const x = [[1, 0], [1, 1], [1, 2], [1, 5]];
    const [a, b] = leastSquares(x, x.map(([, v]) => 3 + 2 * v));
    expect(a).toBeCloseTo(3, 3);
    expect(b).toBeCloseTo(2, 3);
  });

  /** Weeks in which points are worth `effect` per percentage point the group owns. */
  const weeks = (effect: number): EvalWeek[] =>
    Array.from({ length: 10 }, (_, w) => ({
      gameweek: w + 2,
      rows: Array.from({ length: 120 }, (_, i) => {
        const rand = (k: number) => ((i * 7919 + w * 104729 + k * 1299709) % 1009) / 1009;
        const owned = 100 * rand(1);
        const xp = 6 * rand(2);
        const points = xp + effect * owned + 3 * (rand(3) - 0.5);
        return { id: i, position: 1 + (i % 4), price: 4 + 8 * rand(4), overall: 60 * rand(5), crowdNet: rand(6), crowdNetBefore: rand(7), regular: true, xp1: xp, xp3: 3 * xp, owned, net: rand(8), ownedNow: owned, netNow: rand(8), points: { 1: points, 3: points, 5: null } };
      }),
    }));

  it("finds an effect that is there and none that isn't", () => {
    expect(addedPoints(weeks(0.05), "owned", 1).low).toBeGreaterThan(0.2);
    expect(addedPointsByPlayer(weeks(0.05), "owned", 1, 50).low).toBeGreaterThan(0.2);
    expect(forecastGain(weeks(0.05), 5, 1).rmse.high).toBeLessThan(0);
    expect(Math.abs(addedPoints(weeks(0), "owned", 1).value)).toBeLessThan(0.15);
    expect(comparePicks(weeks(0.05), (r) => r.owned, 1).versusSamePrice.low).toBeGreaterThan(0);
  });

  it("never fits a forecast on points that weren't in yet", () => {
    // Horizon 3 from Gameweek 2 to 11: the first with two finished training weeks is Gameweek 6.
    expect(forecastGain(weeks(0), 2, 3).weeks).toBe(6);
  });

  it("uses only what was public before each deadline", async () => {
    const { snapshot } = await buildFixtureSnapshot(NOW);
    const files = loadTopManagersFiles(FIXTURES, "2026-27");
    const [week] = evalWeeks(snapshot, files, "proven", 3, 3);
    const before = new Map(files[0].groups.find((g) => g.id === "proven")!.players.map((r) => [r[0], topPlayerRow(r)]));
    const teams = files[0].groups.find((g) => g.id === "proven")!.teams;
    for (const r of week.rows) expect(r.owned).toBeCloseTo((100 * (before.get(r.id)?.owned ?? 0)) / teams);
  });
});
