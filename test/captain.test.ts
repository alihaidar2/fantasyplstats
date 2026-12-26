import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { armbandPoints, attackerArmband, compare, crowdArmband, drawSquad, expectedArmband, ownedArmband, seededRandom, wore, type Choice, type Result } from "../scripts/captain-eval";
import { buildCaptainFile, creatorCaptains } from "../src/lib/captain-pages";
import { exampleSquad } from "../src/lib/chip-pages";
import { loadCreatorCalls } from "../src/lib/creator-calls";
import type { Snapshot } from "../src/lib/fpl";
import { loadManagerTeams } from "../src/lib/manager-teams";
import { nextProjections } from "../src/lib/projection-pages";
import { captainCandidates, firstCompared, isCaptainFile, matchTotals, type CaptainFile } from "../src/lib/stats/captain";
import { CAPTAIN_TEST } from "../src/lib/stats/captain-test";
import { decodeToolsData } from "../src/lib/stats/tools";
import { buildToolsData } from "../src/lib/stats/tools-data";
import { buildFixtureSnapshot } from "./fixture-client";

const FIXTURES = path.join(__dirname, "fixtures");
const teams = loadManagerTeams(path.join(FIXTURES, "managers.json"));
const calls = loadCreatorCalls(path.join(FIXTURES, "creator-calls"));
const { snapshot } = await buildFixtureSnapshot(new Date("2026-09-05T12:00:00Z"));
const file = buildCaptainFile(snapshot, teams, calls);
const toolsOf = (s: Snapshot) => decodeToolsData(JSON.parse(JSON.stringify(buildToolsData(s, null, nextProjections(s)))));
const data = toolsOf(snapshot);
const squad = exampleSquad(snapshot)!.flatMap((id) => data.byId.get(id) ?? []);

describe("the captain page's data file", () => {
  it("adds up what each club has conceded, by venue, from the results", () => {
    expect(isCaptainFile(JSON.parse(JSON.stringify(file)))).toBe(true);
    // The sample names a most-captained player for later gameweeks too: only one already played counts.
    expect(file.crowd!.gameweek).toBe(3);
    expect(Object.keys(file.clubs)).toHaveLength(20);
    for (const team of snapshot.bootstrap.teams) {
      const over = snapshot.fixtures.filter((f) => f.finished || f.finished_provisional);
      const home = over.filter((f) => f.team_h === team.id).map((f) => f.team_a_score!);
      const away = over.filter((f) => f.team_a === team.id).map((f) => f.team_h_score!);
      const tuple = (goals: number[]) => [goals.length, goals.reduce((a, b) => a + b, 0), goals.filter((g) => g === 0).length];
      expect(file.clubs[team.short_name].home).toEqual(tuple(home));
      expect(file.clubs[team.short_name].away).toEqual(tuple(away));
    }
  });

  it("has each player's latest finished matches, newest first, and his place in the penalty order", () => {
    for (const [id, penalties, covered, ...played] of file.players) {
      const element = snapshot.bootstrap.elements.find((e) => e.id === id)!;
      expect(penalties).toBe(element.penalties_order ?? 0);
      expect(played.length).toBeLessThanOrEqual(covered);
      expect(covered).toBeLessThanOrEqual(5);
      expect(played.map((m) => m[0])).toEqual(played.map((m) => m[0]).sort((a, b) => b - a));
      const history = snapshot.summaries[id].history;
      for (const [gameweek, minutes, points] of played) expect(history.some((h) => h.round === gameweek && h.minutes === minutes && h.total_points === points)).toBe(true);
    }
  });

  it("has the creators' captains for the next gameweek only, final first, and never their words", () => {
    expect(file.gameweek).toBe(4);
    const own = calls.find((f) => f.gameweek === 4)!;
    expect(file.creators).toHaveLength(own.calls.length);
    expect(file.creators!.filter((c) => c.captain !== null)).toHaveLength(own.calls.filter((c) => c.captain).length);
    const finals = file.creators!.map((c) => c.final);
    expect(finals).toEqual([...finals].sort((a, b) => Number(b) - Number(a)));
    const text = JSON.stringify(file);
    for (const call of own.calls) for (const quote of call.evidence) expect(text).not.toContain(quote.text);
    expect(creatorCaptains(calls, "2026-27", 5)).toBeNull();
    expect(creatorCaptains(calls, "2025-26", 4)).toBeNull();
  });

  it("goes without the managers and the calls when the build has none", () => {
    expect(buildCaptainFile(snapshot, null, [])).toMatchObject({ elite: null, creators: null });
  });
});

describe("a squad's captain options", () => {
  const candidates = captainCandidates(squad, data, file);

  it("lists the likely starters first, each part by the site's own expected points", () => {
    expect(candidates).toHaveLength(15);
    expect(candidates.map((c) => c.starter)).toEqual([...Array(11).fill(true), ...Array(4).fill(false)]);
    const figures = candidates.slice(0, 11).map((c) => data.byId.get(c.player.id)!.xp!);
    expect(figures).toEqual([...figures].sort((a, b) => b - a));
  });

  it("compares a squad with four from one club, each with his new club's match", () => {
    const club = squad[0].teamId;
    const moved = squad.map((p, i) => (i < 6 ? { ...p, teamId: club, team: squad[0].team } : p));
    const found = captainCandidates(moved, data, file);
    expect(found).toHaveLength(15);
    expect(found.filter((c) => c.starter)).toHaveLength(11);
    const [match] = data.teams.get(club)!.fixtures[0];
    for (const p of moved.slice(0, 6)) expect(found.find((c) => c.player.id === p.id)!.matches[0]?.opponent).toBe(match?.opponent);
  });

  it("reads the opponent's record at the venue the match is played", () => {
    const { player, matches } = candidates[0];
    const [fixture] = data.teams.get(player.teamId)!.fixtures[0];
    const club = file.clubs[fixture.opponent];
    expect(matches[0].there).toEqual(fixture.home ? club.away : club.home);
    expect(matches[0].all![0]).toBe(club.home[0] + club.away[0]);
  });

  it("orders by ownership when the site has no expected points", () => {
    const without = { ...data, projections: null };
    const owned = captainCandidates(squad, without, file).filter((c) => c.starter).map((c) => c.player.selected);
    expect(owned).toEqual([...owned].sort((a, b) => b - a));
  });

  it("doesn't credit a creator's call to another gameweek", () => {
    const named: CaptainFile = { ...file, creators: [{ name: "A", path: "/", episode: "E", url: "https://example.com", final: true, captain: squad[0].id }] };
    const creators = (f: CaptainFile) => captainCandidates(squad, data, f).flatMap((c) => c.creators);
    expect(creators(named)).toHaveLength(1);
    expect(creators({ ...named, gameweek: 5 })).toHaveLength(0);
  });

  it("starts with the first two side by side, and the captain already in the plan", () => {
    const ids = candidates.map((c) => c.player.id);
    expect(firstCompared(candidates, null)).toEqual(ids.slice(0, 2));
    expect(firstCompared(candidates, ids[1])).toEqual(ids.slice(0, 2));
    expect(firstCompared(candidates, ids[6])).toEqual([ids[0], ids[1], ids[6]]);
    expect(firstCompared(candidates, 999_999)).toEqual(ids.slice(0, 2));
  });

  it("tells a player with no minutes from one it knows nothing about", () => {
    const id = squad[0].id;
    const others = file.players.filter((p) => p[0] !== id);
    const of = (players: CaptainFile["players"]) => captainCandidates(squad, data, { ...file, players }).find((c) => c.player.id === id)!;
    expect(of([...others, [id, 1, 3]])).toMatchObject({ covered: 3, played: [], penalties: 1 });
    expect(of(others)).toMatchObject({ covered: null, played: [], penalties: null });
    expect(matchTotals([[2, 90, 8, 0.5], [1, 60, 2, 0.25]])).toEqual({ minutes: 150, points: 10, xg: 0.75 });
  });
});

describe("the captaincy test", () => {
  const player = (id: number, over: Partial<Choice> = {}): Choice => ({ id, position: 3, team: id, price: 50, ownership: 10, expected: 3, points: 2, minutes: 90, ...over });
  const four = [player(1, { position: 2, ownership: 60 }), player(2, { ownership: 50, points: 9 }), player(3, { expected: 7, minutes: 0, points: 0 }), player(4, { expected: 5, ownership: 20, points: 6 })];

  it("names each policy's captain and vice", () => {
    expect(expectedArmband(four)).toEqual([3, 4]);
    expect(ownedArmband(four)).toEqual([1, 2]);
    expect(attackerArmband(four)).toEqual([2, 4]);
    expect(crowdArmband(four, 4)).toEqual([4, 2]);
    expect(crowdArmband(four, 99)).toEqual([2, 4]);
  });

  it("hands the armband to the vice only when the captain didn't play", () => {
    expect(wore([3, 4], four)?.id).toBe(4);
    expect(armbandPoints([3, 4], four)).toBe(6);
    expect(armbandPoints([2, 4], four)).toBe(9);
    expect(armbandPoints([3, null], four)).toBe(0);
  });

  it("compares squad by squad and counts how the changes turned out", () => {
    const row = (a: number, b: number, same = false): Result => ({ expected: { captain: 1, points: a }, owned: { captain: same ? 1 : 2, points: b } });
    const result = compare([[row(5, 5, true), row(8, 2)], [row(1, 3), row(4, 4)]], "owned");
    expect(result).toMatchObject({ squads: 4, gameweeks: 2, differ: 0.75 });
    expect(result.difference.value).toBe(1);
    expect(result.better).toBeCloseTo(1 / 3);
    expect(result.worse).toBeCloseTo(1 / 3);
  });

  it("draws legal squads", () => {
    const pool = Array.from({ length: 200 }, (_, i) => player(i + 1, { position: (i % 4) + 1, team: (i % 20) + 1, price: 45 + (i % 9) * 5, ownership: (i % 30) + 0.5 }));
    const random = seededRandom(3);
    for (let n = 0; n < 20; n++) {
      const drawn = drawSquad(pool, random);
      expect([1, 2, 3, 4].map((p) => drawn.filter((x) => x.position === p).length)).toEqual([2, 5, 5, 3]);
      expect(new Set(drawn).size).toBe(15);
      expect(drawn.reduce((s, p) => s + p.price, 0)).toBeLessThanOrEqual(1000);
      for (const p of drawn) expect(drawn.filter((o) => o.team === p.team).length).toBeLessThanOrEqual(3);
    }
  });

  it("is quoted on the page as it came out, and its rule decides whether a pick may be named", () => {
    type Run = { squads: number; gameweeks: number; comparisons: Record<string, { difference: { value: number; low: number; high: number }; differ: number }> };
    const run = (name: string) => JSON.parse(readFileSync(path.join(__dirname, "..", "evals", "captain", `${name}.json`), "utf8")) as Run;
    const [real, trees, linear] = [run("this-season"), run("past-trees"), run("past-linear")];
    const { real: shown, drawn } = CAPTAIN_TEST;
    expect([shown.squads, shown.gameweeks, drawn.squads, drawn.gameweeks]).toEqual([real.squads, real.gameweeks, trees.squads, trees.gameweeks]);
    const matches = (a: { value: number; low: number; high: number }, b: { value: number; low: number; high: number }) => {
      for (const key of ["value", "low", "high"] as const) expect(a[key]).toBeCloseTo(b[key], 2);
    };
    for (const key of ["owned", "attacker", "crowd", "manager"] as const) matches(shown[key], real.comparisons[key].difference);
    for (const key of ["owned", "attacker"] as const) matches(drawn[key], trees.comparisons[key].difference);
    expect(shown.differ).toBeCloseTo(real.comparisons.owned.differ, 2);
    const clear = (r: Run, keys: string[]) => keys.every((k) => r.comparisons[k].difference.low > 0);
    expect(CAPTAIN_TEST.mayRecommend).toBe(clear(real, ["owned", "attacker", "crowd"]) && clear(trees, ["owned", "attacker"]) && clear(linear, ["owned", "attacker"]));
  });
});
