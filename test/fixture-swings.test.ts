import { describe, expect, it } from "vitest";
import type { Fixture, MatrixFixture } from "../src/lib/fpl";
import { bestRun, buildFixtureSwings, stretchDifficulty } from "../src/lib/stats/fixture-swings";
import { loadBootstrap, loadFixtures } from "./helpers";

const bootstrap = loadBootstrap();
const template = loadFixtures()[0];
const GAMEWEEKS = 38;
const [A, B, C, D] = bootstrap.teams;

/** The recorded season's events, with `next` as the next deadline (none once the season is over). */
const events = (next: number | null) =>
  Array.from({ length: GAMEWEEKS }, (_, i) => ({
    ...bootstrap.events[0],
    id: i + 1,
    is_next: i + 1 === next,
    is_current: i + 1 === (next ?? GAMEWEEKS + 1) - 1,
  }));

/**
 * A season where the clubs in `plans` have the difficulties listed, one entry
 * per gameweek from `next`: a number, a list for a double, or [] for a blank.
 * Their opponents (the last club) and every other club get what is left.
 */
function season(next: number | null, plans: [team: { id: number }, weeks: (number | number[])[]][]) {
  const opponent = bootstrap.teams.at(-1)!;
  let id = 1;
  const fixtures: Fixture[] = plans.flatMap(([team, weeks]) =>
    weeks.flatMap((week, i) =>
      [week].flat().map((difficulty) => ({
        ...template,
        id: id++,
        event: (next ?? 1) + i,
        kickoff_time: "2027-01-01T15:00:00Z",
        team_h: team.id,
        team_a: opponent.id,
        team_h_difficulty: difficulty,
        team_a_difficulty: 3,
      })),
    ),
  );
  return buildFixtureSwings({ bootstrap: { ...bootstrap, events: events(next) }, fixtures });
}

const all = (s: ReturnType<typeof season>) => [...s.improving, ...s.worsening, ...s.steady];
const of = (s: ReturnType<typeof season>, team: { id: number }) => all(s).find((r) => r.club.id === team.id)!;
const week = (...difficulties: number[]): MatrixFixture[] =>
  difficulties.map((difficulty) => ({ opponent: "XXX", home: true, difficulty }));

describe("fixture swings", () => {
  it("finds an improving, a worsening and a steady club", () => {
    const s = season(17, [
      [A, [4, 4, 4, 3, 2, 2, 2, 3]],
      [B, [2, 2, 2, 2, 4, 4, 5, 4]],
      [C, [3, 3, 3, 2, 3, 3, 2, 2]],
    ]);
    expect(s.horizon).toEqual({ from: 17, to: 24 });
    expect(s.windows).toEqual({ now: { from: 17, to: 20 }, later: { from: 21, to: 24 } });
    expect(of(s, A)).toMatchObject({ now: 3.75, later: 2.25, swing: 1.5, direction: "improving" });
    expect(of(s, B)).toMatchObject({ now: 2, later: 4.25, swing: -2.25, direction: "worsening", turnsAt: 21 });
    expect(of(s, C)).toMatchObject({ now: 2.75, later: 2.5, swing: 0.25, direction: "steady", turnsAt: null });
    expect(s.improving[0].club.id).toBe(A.id);
    expect(s.worsening[0].club.id).toBe(B.id);
  });

  it("lists a swing of exactly 0.5", () => {
    expect(of(season(1, [[A, [3, 3, 3, 3, 3, 3, 2, 2]]]), A).direction).toBe("improving");
    expect(of(season(1, [[A, [2, 2, 3, 3, 3, 3, 3, 3]]]), A).direction).toBe("worsening");
  });

  it("dates the turn where the fixtures change, not always at the window boundary", () => {
    const s = season(17, [
      [A, [4, 4, 2, 2, 2, 2, 2, 2]],
      [B, [2, 2, 2, 2, 2, 5, 5, 5]],
    ]);
    expect(of(s, A).turnsAt).toBe(19);
    expect(of(s, B).turnsAt).toBe(22);
  });

  it("counts both matches of a double", () => {
    const s = season(17, [[A, [4, 4, 4, 4, [2, 5], 2, 2, 2]]]);
    // (2 + 5 + 2 + 2 + 2) / 5, not four gameweek averages.
    expect(of(s, A)).toMatchObject({ later: 2.6, swing: 1.4 });
    expect(of(s, A).weeks[4]).toHaveLength(2);
  });

  it("counts a blank as the hardest rating, so it never makes a window look easy", () => {
    const s = season(17, [
      [A, [3, 3, 3, 3, 2, 2, [], 2]],
      [B, [3, 3, 3, 3, 3, [], 3, 3]],
    ]);
    // Without the blank the later window would average 2, a swing of 1.
    expect(of(s, A)).toMatchObject({ later: 2.75, swing: 0.25, direction: "steady" });
    expect(of(s, B)).toMatchObject({ later: 3.5, direction: "worsening" });
  });

  it("orders equal swings by the later window, then matches, then name", () => {
    const s = season(17, [
      [D, [3, 3, 3, 3, 2, 2, 2, 2]],
      [C, [3, 3, 3, 3, 2, 2, 2, 2]],
      [B, [3, 3, 3, 3, 2, 2, 2, [2, 2]]],
      [A, [4, 4, 4, 4, 3, 3, 3, 3]],
    ]);
    const names = [C.name, D.name].sort((a, b) => a.localeCompare(b, "en-GB"));
    const ours = new Set([A, B, C, D].map((t) => t.id));
    expect(s.improving.filter((r) => ours.has(r.club.id)).map((r) => r.club.name)).toEqual([B.name, ...names, A.name]);
  });

  it("shares out the gameweeks left when there are fewer than two full windows", () => {
    const s = season(32, [[A, [4, 4, 4, 2, 2, 2, 2]]]);
    expect(s.windows).toEqual({ now: { from: 32, to: 34 }, later: { from: 35, to: 38 } });
    expect(of(s, A)).toMatchObject({ now: 4, later: 2, turnsAt: 35 });
    expect(of(s, A).weeks).toHaveLength(7);
    expect(season(35, []).windows).toEqual({ now: { from: 35, to: 36 }, later: { from: 37, to: 38 } });
  });

  it("has no swings with under four gameweeks left, no runs with under three, and nothing after the last deadline", () => {
    const three = season(36, [[A, [2, 2, 2]]]);
    expect(three.windows).toBeNull();
    expect(all(three)).toEqual([]);
    expect(three.runs).toHaveLength(bootstrap.teams.length);

    const one = season(38, [[A, [2]]]);
    expect(one).toMatchObject({ horizon: { from: 38, to: 38 }, windows: null, runs: [] });
    expect(season(null, [])).toEqual({ horizon: null, windows: null, improving: [], worsening: [], steady: [], runs: [] });
  });

  it("puts every club in exactly one list and gives each a best run, ordered by when it starts", () => {
    const s = season(17, bootstrap.teams.slice(0, 10).map((t, i) => [t, [3, i % 5 || 5, 2, 4, 3, 2, (i % 3) + 2, 3]]));
    expect(all(s).map((r) => r.club.id).sort((a, b) => a - b)).toEqual(bootstrap.teams.map((t) => t.id).sort((a, b) => a - b));
    expect(s.runs).toHaveLength(bootstrap.teams.length);
    expect(s.runs.map((r) => r.from)).toEqual(s.runs.map((r) => r.from).sort((a, b) => a - b));
  });

  it("shows the recorded season's last three gameweeks as runs only", () => {
    const s = buildFixtureSwings({ bootstrap, fixtures: loadFixtures() });
    expect(s.horizon).toEqual({ from: 4, to: 6 });
    expect(s.windows).toBeNull();
    expect(s.runs).toHaveLength(20);
    expect(s.runs.every((r) => r.from === 4 && r.to === 6)).toBe(true);
  });
});

describe("best run", () => {
  it("is the lowest average over at least three gameweeks", () => {
    expect(bestRun([4, 2, 2, 2, 4, 3, 1, 4].map((d) => week(d)))).toEqual({ start: 1, length: 3, average: 2 });
    // Two very easy matches alone are not a run.
    expect(bestRun([1, 1, 5, 2, 2, 2].map((d) => week(d)))).toEqual({ start: 3, length: 3, average: 2 });
  });

  it("prefers the longer run, then the earlier one, on equal averages", () => {
    expect(bestRun([2, 2, 2, 4, 2, 2, 2, 2].map((d) => week(d)))).toEqual({ start: 4, length: 4, average: 2 });
    expect(bestRun([2, 2, 2, 4, 4, 2, 2, 2].map((d) => week(d)))).toMatchObject({ start: 0, length: 3 });
  });

  it("prefers a run with a double on equal averages, and avoids a blank", () => {
    expect(bestRun([week(2), week(2), week(2), week(5), week(2), week(2, 2), week(2)])).toMatchObject({ start: 4 });
    expect(bestRun([week(2), week(), week(2), week(3), week(3)])).toMatchObject({ start: 2, length: 3 });
    expect(stretchDifficulty([week(2), week(), week(2)])).toBe(3);
  });

  it("is null with fewer than three gameweeks", () => {
    expect(bestRun([week(2), week(2)])).toBeNull();
  });
});
