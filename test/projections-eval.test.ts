import { mkdtempSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { projectionsForArchive } from "../scripts/deadline-archiver";
import {
  ARCHIVE_PLAYER_FIELDS,
  archiveBootstrapSchema,
  buildDeadlineArchive,
  deadlineArchivePath,
  parseDeadlineArchive,
  serializeDeadlineArchive,
  type Snapshot,
} from "../src/lib/fpl";
import { buildNav, sectionOf } from "../src/lib/nav";
import { buildProjectionsPage, gradeRecords, loadDeadlineRecords, projectionRows, testedGameweeks } from "../src/lib/projection-pages";
import { PATHS } from "../src/lib/site";
import {
  asOfInput,
  bestXi,
  bootstrap,
  brier,
  buildProjectionsFile,
  decodeProjectionsFile,
  gradeGameweek,
  hasProjections,
  liveInput,
  project,
  PROJECTION_MODEL,
  projectSnapshot,
  publish,
  ranks,
  scoreGameweek,
  seededRandom,
  spearman,
  summariseGrades,
  topFifteenHits,
  walkForward,
  XI_BUDGET,
  type ScoredPlayer,
  type XiCandidate,
} from "../src/lib/stats/projections";
import { buildFixtureSnapshot } from "./fixture-client";
import { loadFixtures, loadRaw } from "./helpers";
import { buildSampleRecord, SAMPLE_ARCHIVE_DIR, SAMPLE_GAMEWEEK, SAMPLE_SEASON, sampleRecordText } from "./projection-sample";

let snapshot: Snapshot;
beforeAll(async () => {
  snapshot = (await buildFixtureSnapshot(new Date("2026-09-06T12:00:00Z"))).snapshot;
});

describe("the measures", () => {
  it("ranks with ties sharing a place", () => {
    expect(ranks([10, 30, 20, 30])).toEqual([1, 3.5, 2, 3.5]);
  });

  it("computes Spearman's rank correlation", () => {
    expect(spearman([1, 2, 3, 4], [10, 20, 30, 400])).toBeCloseTo(1, 12);
    expect(spearman([1, 2, 3, 4], [4, 3, 2, 1])).toBeCloseTo(-1, 12);
    // Ranks 1,2,3,4,5 against 2,1,4,3,5: 1 - 6*4/(5*24) = 0.8.
    expect(spearman([1, 2, 3, 4, 5], [2, 1, 4, 3, 5])).toBeCloseTo(0.8, 12);
    expect(spearman([1, 1, 1], [1, 2, 3])).toBe(0);
  });

  it("computes the Brier score", () => {
    expect(brier([1, 0, 0.5], [1, 0, 1])).toBeCloseTo(0.25 / 3, 12);
  });

  it("counts how many of a forecast's top 15 were among the real top 30", () => {
    const actual = Array.from({ length: 100 }, (_, i) => 100 - i); // player 0 scored most
    expect(topFifteenHits(actual, actual)).toBe(15);
    expect(topFifteenHits(actual.map((v) => -v), actual)).toBe(0);
    // Its top 15 are players 20 to 34: ten of them are in the real top 30.
    expect(topFifteenHits(actual.map((_, i) => (i >= 20 && i < 35 ? 1 : 0)), actual)).toBe(10);
  });

  it("gives the same interval on every run, containing the estimate", () => {
    const weeks = [3, 5, 4, 8, 6, 2, 7];
    const stat = (sample: readonly number[]) => sample.reduce((a, b) => a + b, 0) / sample.length;
    const first = bootstrap(weeks, stat);
    expect(bootstrap(weeks, stat)).toEqual(first);
    expect(first.value).toBe(5);
    expect(first.low).toBeLessThan(5);
    expect(first.high).toBeGreaterThan(5);
    expect(bootstrap([4], stat)).toEqual({ value: 4, low: 4, high: 4 });
    expect(seededRandom(1)()).toBe(seededRandom(1)());
  });
});

describe("the best XI", () => {
  let id = 0;
  const squad = (position: 1 | 2 | 3 | 4, count: number, price: number, score: number, team?: number): XiCandidate[] =>
    Array.from({ length: count }, () => ({ id: ++id, position, team: team ?? 100 + id, price, score }));

  it("picks the highest scorers in a valid formation", () => {
    const pool = [...squad(1, 2, 45, 3), ...squad(2, 5, 45, 2), ...squad(3, 5, 45, 5), ...squad(4, 3, 45, 4)];
    const xi = bestXi(pool)!;
    expect(xi).toHaveLength(11);
    const count = (position: number) => xi.filter((p) => p.position === position).length;
    // Midfielders and forwards outscore defenders: 3-5-2 is impossible to beat here.
    expect([count(1), count(2), count(3), count(4)]).toEqual([1, 3, 5, 2]);
    expect(xi.reduce((sum, p) => sum + p.score, 0)).toBe(3 + 3 * 2 + 5 * 5 + 2 * 4);
  });

  it("stays within the budget, giving up a dear player when it must", () => {
    const cheap = [...squad(1, 1, 40, 1), ...squad(2, 5, 40, 1), ...squad(3, 5, 40, 1), ...squad(4, 3, 40, 1)];
    const stars = squad(3, 5, 150, 10);
    const xi = bestXi([...cheap, ...stars], 830)!;
    expect(xi.reduce((sum, p) => sum + p.price, 0)).toBeLessThanOrEqual(830);
    // 11 cheap players cost 440; each star adds 110: three fit (770), four don't (880).
    expect(xi.filter((p) => p.score === 10)).toHaveLength(3);
    expect(XI_BUDGET).toBe(830);
  });

  it("takes at most three from one club, exactly", () => {
    const others = [...squad(1, 2, 45, 1), ...squad(2, 5, 45, 1), ...squad(3, 5, 45, 1), ...squad(4, 3, 45, 1)];
    const oneClub = [...squad(3, 3, 45, 9, 7), ...squad(4, 2, 45, 8, 7), ...squad(2, 1, 45, 7, 7)];
    const xi = bestXi([...others, ...oneClub])!;
    const fromClub = xi.filter((p) => p.team === 7);
    expect(fromClub).toHaveLength(3);
    // The three best of the six: 9 + 9 + 9.
    expect(fromClub.reduce((sum, p) => sum + p.score, 0)).toBe(27);
  });

  it("returns null when no valid eleven exists", () => {
    expect(bestXi([...squad(1, 1, 45, 1), ...squad(2, 5, 45, 1)])).toBeNull();
    const pool = [...squad(1, 1, 100, 1), ...squad(2, 5, 100, 1), ...squad(3, 5, 100, 1), ...squad(4, 3, 100, 1)];
    expect(bestXi(pool, 830)).toBeNull();
  });
});

describe("scoring a gameweek", () => {
  const player = (id: number, points: number, good: number, bad: number, over: Partial<ScoredPlayer> = {}): ScoredPlayer => ({
    id,
    position: ((id % 4) + 1) as 1 | 2 | 3 | 4,
    team: id,
    price: 50,
    ownership: 30 - id,
    points,
    relevant: true,
    forecasts: { good, bad },
    ...over,
  });

  it("measures error and ranking over relevant players only", () => {
    const players = [player(1, 10, 9, 1), player(2, 6, 6, 2), player(3, 2, 3, 3), player(4, 0, 0, 8, { relevant: false })];
    const score = scoreGameweek(7, players, ["good", "bad"]);
    expect(score).toMatchObject({ gameweek: 7, players: 4, relevant: 3 });
    expect(score.forecasts.good.absoluteError).toBeCloseTo(1 + 0 + 1, 12);
    expect(score.forecasts.good.squaredError).toBeCloseTo(2, 12);
    expect(score.forecasts.good.spearman).toBeCloseTo(1, 12);
    expect(score.forecasts.bad.spearman).toBeCloseTo(-1, 12);
    // Too few players for an eleven.
    expect(score.forecasts.good.xiPoints).toBeNull();
    expect(score.templateXi).toBeNull();
  });

  it("counts a missing forecast as zero expected", () => {
    const score = scoreGameweek(1, [player(1, 4, 0, 0, { forecasts: { good: null } }), player(2, 1, 1, 0)], ["good"]);
    expect(score.forecasts.good.absoluteError).toBe(4);
  });
});

describe("reading the snapshot", () => {
  it("projects the next gameweek for every player from the snapshot as it stands", () => {
    const input = liveInput(snapshot)!;
    expect(input.gameweek).toBe(4);
    expect(input.players).toHaveLength(snapshot.bootstrap.elements.length);
    expect(input.now).toBe(Date.parse("2026-09-12T12:30:00Z"));
    // Only finished matches of earlier gameweeks: 30 of them.
    expect(input.matches).toHaveLength(30);
    expect(input.fixtures.every((f) => f.gameweek >= 4 && f.gameweek <= 6)).toBe(true);
    const raya = input.players.find((p) => p.id === 1)!;
    expect(raya.rows).toHaveLength(3);
    expect(raya.rows.every((r) => r.minutes === 90 && r.started)).toBe(true);
    expect(raya.crowd.ownership).toBe(Number(snapshot.bootstrap.elements.find((e) => e.id === 1)!.selected_by_percent));
  });

  it("measures net transfers against every manager while a gameweek is being played", () => {
    // Only one club has a row for the last gameweek, and FPL hasn't counted it yet.
    const last = Math.max(...Object.values(snapshot.summaries).flatMap((s) => s.history.map((h) => h.round)));
    const early = structuredClone(snapshot);
    for (const e of early.bootstrap.elements) if (e.team !== 1 && early.summaries[e.id]) early.summaries[e.id].history = early.summaries[e.id].history.filter((h) => h.round !== last);
    const event = (id: number) => early.bootstrap.events.find((e) => e.id === id)!;
    event(last).ranked_count = 0;
    event(last - 1).ranked_count = 10_000_000;
    const moved = early.bootstrap.elements.find((e) => e.team === 1)!;
    moved.transfers_in_event = 500_000;
    moved.transfers_out_event = 100_000;
    expect(liveInput(early)!.players.find((p) => p.id === moved.id)!.crowd.netTransfers).toBeCloseTo(4, 10);
  });

  it("knows the gameweek a banned player is back for", () => {
    const banned = structuredClone(snapshot);
    const player = banned.bootstrap.elements.find((e) => e.element_type === 3)!;
    const next = banned.fixtures.filter((f) => f.event !== null && f.event > 4 && (f.team_h === player.team || f.team_a === player.team) && f.kickoff_time).sort((a, b) => a.event! - b.event!)[0];
    const day = new Date(next.kickoff_time!).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "Europe/London" }).replace("Sept", "Sep");
    Object.assign(player, { status: "s", chance_of_playing_next_round: 0, news: `Suspended until ${day}` });
    expect(liveInput(banned)!.players.find((p) => p.id === player.id)!.backFrom).toBe(next.event! - 4);
  });

  it("reads saves and yellow cards from the fixtures' stat lists, and team expected goals from every player's row", () => {
    const input = liveInput(snapshot)!;
    const saves = snapshot.fixtures.flatMap((f) => f.stats.filter((s) => s.identifier === "saves").flatMap((s) => [...s.h, ...s.a]));
    const keeper = saves.find((s) => s.value > 0)!;
    expect(input.players.find((p) => p.id === keeper.element)!.rows.some((r) => r.saves === keeper.value)).toBe(true);
    const row = input.players.find((p) => p.id === 1)!.rows[0];
    expect(row.teamXg).toBeGreaterThan(0);
  });

  it("has no next gameweek to project once the season is over", () => {
    const over = { ...snapshot, bootstrap: { ...snapshot.bootstrap, events: snapshot.bootstrap.events.map((e) => ({ ...e, is_next: false })) } };
    expect(liveInput(over)).toBeNull();
    expect(projectSnapshot(over)).toBeNull();
    expect(buildProjectionsFile(null, "2027-06-01T00:00:00.000Z")).toMatchObject({ gameweek: null, players: [] });
  });

  it("sees nothing from the gameweek it is projecting, or later, when looking back", () => {
    const asOf = asOfInput(snapshot, 3)!;
    expect(asOf.input.gameweek).toBe(3);
    expect(asOf.input.matches).toHaveLength(20);
    expect(asOf.input.players.every((p) => p.rows.length <= 2)).toBe(true);
    expect(asOf.input.players.every((p) => p.chance === undefined)).toBe(true);

    // Rewrite everything that happened from gameweek 3 on: the projection must not move.
    const tampered: Snapshot = {
      ...snapshot,
      summaries: Object.fromEntries(
        Object.entries(snapshot.summaries).map(([id, summary]) => [
          id,
          { history: summary.history.map((h) => (h.round >= 3 ? { ...h, minutes: 1, total_points: 99, goals_scored: 9, expected_goals: "9.00", bonus: 3 } : h)) },
        ]),
      ),
      fixtures: snapshot.fixtures.map((f) => (f.event !== null && f.event >= 3 ? { ...f, team_h_score: 9, team_a_score: 9 } : f)),
    };
    const points = (s: Snapshot) => project(asOfInput(s, 3)!.input).players.map((p) => [p.id, p.next.points, p.next.startChance]);
    expect(points(tampered)).toEqual(points(snapshot));
    // What happened is reported separately.
    expect(asOfInput(tampered, 3)!.outcomes.every((o) => o.points >= 99)).toBe(true);
  });

  it("takes price, ownership and net transfers as they stood at that deadline", () => {
    const asOf = asOfInput(snapshot, 3)!;
    const row = snapshot.summaries["1"].history.find((h) => h.round === 3)!;
    const raya = asOf.input.players.find((p) => p.id === 1)!;
    expect(raya.price).toBe(row.value);
    const outcome = asOf.outcomes.find((o) => o.id === 1)!;
    expect(outcome).toMatchObject({ points: row.total_points, minutes: row.minutes, fixtures: 1, startedRecently: true });
    expect(raya.crowd.ownership).toBeCloseTo(outcome.ownership, 12);
    expect(outcome.ownership).toBeGreaterThan(5);
    expect(outcome.ownership).toBeLessThan(100);
    expect(asOfInput(snapshot, 30)).toBeNull();
  });

  it("adds the players of clubs with a blank only when asked, with their later matches", () => {
    // Club 1's gameweek 3 match never happened, and its players have no row for it.
    const gone = snapshot.fixtures.find((f) => f.event === 3 && (f.team_h === 1 || f.team_a === 1))!;
    const blank: Snapshot = {
      ...snapshot,
      fixtures: snapshot.fixtures.filter((f) => f !== gone),
      summaries: Object.fromEntries(Object.entries(snapshot.summaries).map(([id, { history }]) => [id, { history: history.filter((h) => h.fixture !== gone.id) }])),
    };
    const without = asOfInput(blank, 3)!;
    const withBlanks = asOfInput(blank, 3, { blanks: true })!;
    const added = withBlanks.input.players.filter((p) => !without.input.players.some((q) => q.id === p.id));
    expect(new Set(added.map((p) => p.team))).toEqual(new Set([gone.team_h, gone.team_a]));
    expect(withBlanks.outcomes).toEqual(without.outcomes);
    const raya = project(withBlanks.input).players.find((p) => p.id === 1)!;
    expect(raya.gameweeks[0]).toMatchObject({ fixtures: 0, points: 0 });
    expect(raya.gameweeks[1].points).toBeGreaterThan(1);
    const last = blank.summaries["1"].history.filter((h) => h.round < 3).at(-1)!;
    expect(added.find((p) => p.id === 1)).toMatchObject({ price: last.value, crowd: { netTransfers: 0, priceChange: 0 } });
    // In a gameweek everyone plays there is nobody to add.
    expect(asOfInput(snapshot, 3, { blanks: true })!.input.players).toEqual(asOfInput(snapshot, 3)!.input.players);
  });

  it("walks forward over past gameweeks and scores the model beside form and the template", () => {
    const result = walkForward(snapshot, [2, 3]);
    expect(result.gameweeks.map((g) => g.gameweek)).toEqual([2, 3]);
    for (const week of result.gameweeks) {
      expect(week.relevant).toBeGreaterThan(100);
      expect(week.forecasts.model.xiPoints).not.toBeNull();
      expect(week.templateXi).not.toBeNull();
    }
    expect(result.model.spearman.value).toBeGreaterThan(0);
    expect(result.model.spearman.low).toBeLessThanOrEqual(result.model.spearman.value);
    expect(result.horizons).toHaveLength(3);
    expect(result.starts.model).toBeLessThan(result.starts.baseRate);
    expect(testedGameweeks(snapshot)).toEqual([]);
  });
});

describe("the projections file", () => {
  it("round-trips every player, rounded as published", () => {
    const projections = projectSnapshot(snapshot)!;
    const file = buildProjectionsFile(projections, snapshot.generatedAt);
    expect(file).toMatchObject({ v: 1, model: PROJECTION_MODEL, gameweek: 4, gameweeks: [4, 5, 6], weights: [1, 0.85, 0.8] });
    const decoded = decodeProjectionsFile(JSON.parse(JSON.stringify(file)))!;
    expect(decoded.players.size).toBe(snapshot.bootstrap.elements.length);
    const first = projections.players[0];
    expect(decoded.players.get(first.id)).toEqual(publish(first));
    expect(String(publish(first).points).split(".")[1]?.length ?? 0).toBeLessThanOrEqual(2);
    // Small enough to ship: a few dozen bytes a player.
    expect(JSON.stringify(file).length / file.players.length).toBeLessThan(40);
  });

  it("is optional: anything else decodes to null", () => {
    for (const bad of [null, undefined, "x", {}, { v: 2, fields: [], players: [] }, { v: 1, fields: ["id"], players: [] }, { v: 1, fields: ["id", "points"], players: [["a", 1]] }]) {
      expect(decodeProjectionsFile(bad)).toBeNull();
    }
  });

  it("finds columns by name, so a reordered or longer file still reads", () => {
    const decoded = decodeProjectionsFile({ v: 1, fields: ["points", "extra", "id"], players: [[4.2, "x", 7]] })!;
    expect(decoded.players.get(7)).toEqual({ id: 7, startChance: null, minutes: 0, points: 4.2, points3: 4.2 });
  });
});

describe("projections in the deadline record", () => {
  const bootstrapRaw = () => archiveBootstrapSchema.parse(loadRaw("bootstrap-static.json"));
  const upcoming = () =>
    loadFixtures().map((f) => (f.event !== null && f.event >= 4 ? { ...f, started: false, finished: false, finished_provisional: false } : f));
  const now = new Date("2026-09-12T12:00:00Z");

  it("adds the four columns at the end of the player table, and nulls them without projections", () => {
    expect(ARCHIVE_PLAYER_FIELDS.slice(-4)).toEqual(["startChance", "xMins", "xPts", "xPts3"]);
    expect(ARCHIVE_PLAYER_FIELDS.indexOf("risks")).toBe(ARCHIVE_PLAYER_FIELDS.length - 5);
    const plain = buildDeadlineArchive({ bootstrap: bootstrapRaw(), fixtures: upcoming(), now, slot: null, previous: null });
    expect(plain.projections).toBeNull();
    expect(hasProjections(plain)).toBe(false);
    expect(plain.players.every((p) => p.startChance === null && p.xMins === null && p.xPts === null && p.xPts3 === null)).toBe(true);
  });

  it("keeps them through the file and back", () => {
    const players = new Map([[1, { startChance: 0.912, xMins: 84.2, xPts: 3.71, xPts3: 9.4 }]]);
    const info = { model: PROJECTION_MODEL, historyAt: "2026-09-12T10:00:00.000Z" };
    const record = buildDeadlineArchive({ bootstrap: bootstrapRaw(), fixtures: upcoming(), now, slot: null, previous: null, projections: { info, players } });
    const back = parseDeadlineArchive(JSON.parse(serializeDeadlineArchive(record)));
    expect(back).toEqual(record);
    expect(back.projections).toEqual(info);
    expect(back.players.find((p) => p.id === 1)).toMatchObject({ startChance: 0.912, xMins: 84.2, xPts: 3.71, xPts3: 9.4 });
    expect(back.players.find((p) => p.id !== 1)).toMatchObject({ startChance: null, xPts: null });
  });

  it("reads a record written before the columns existed", () => {
    const record = buildDeadlineArchive({ bootstrap: bootstrapRaw(), fixtures: upcoming(), now, slot: null, previous: null });
    const stored = JSON.parse(serializeDeadlineArchive(record));
    const cut = stored.playerFields.indexOf("startChance");
    stored.playerFields = stored.playerFields.slice(0, cut);
    stored.players = stored.players.map((row: unknown[]) => row.slice(0, cut));
    delete stored.projections;
    const old = parseDeadlineArchive(stored);
    expect(old.players[0]).toMatchObject({ startChance: null, xMins: null, xPts: null, xPts3: null });
    expect(old.projections).toBeNull();
    expect(gradeGameweek(old, snapshot)).toBeNull();
  });

  it("is made by the archiver from the fresh players and the deploy's last snapshot, with the build's own code", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "projections-archive-"));
    const file = path.join(dir, "snapshot.json");
    writeFileSync(file, JSON.stringify(snapshot));
    const made = projectionsForArchive({ bootstrap: bootstrapRaw(), fixtures: snapshot.fixtures, snapshotFile: file });
    if ("reason" in made) throw new Error(made.reason);
    expect(made.info.model).toBe(PROJECTION_MODEL);
    expect(made.info.historyAt).toBe(snapshot.generatedAt);
    // The fresh bootstrap has 6 players: each gets the figures the build would publish for him from the same inputs.
    expect(made.players.size).toBe(6);
    const expected = projectSnapshot({ bootstrap: bootstrapRaw(), fixtures: snapshot.fixtures, summaries: snapshot.summaries })!;
    const raya = publish(expected.players.find((p) => p.id === 1)!);
    expect(made.players.get(1)).toEqual({ startChance: raya.startChance, xMins: raya.minutes, xPts: raya.points, xPts3: raya.points3 });
  });

  it("says why when it can't make them honestly", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "projections-archive-"));
    const reason = (args: Parameters<typeof projectionsForArchive>[0]) => {
      const made = projectionsForArchive(args);
      return "reason" in made ? made.reason : null;
    };
    expect(reason({ bootstrap: bootstrapRaw(), fixtures: snapshot.fixtures })).toMatch(/no snapshot/);
    writeFileSync(path.join(dir, "bad.json"), "{}");
    expect(reason({ bootstrap: bootstrapRaw(), fixtures: snapshot.fixtures, snapshotFile: path.join(dir, "bad.json") })).toMatch(/valid snapshot/);
    // A snapshot fetched before gameweek 3's stats arrived.
    const stale = { ...snapshot, summaries: Object.fromEntries(Object.entries(snapshot.summaries).map(([id, s]) => [id, { history: s.history.filter((h) => h.round < 3) }])) };
    writeFileSync(path.join(dir, "stale.json"), JSON.stringify(stale));
    const finished = snapshot.fixtures.map((f) => (f.event === 3 ? { ...f, finished: true } : f));
    expect(reason({ bootstrap: bootstrapRaw(), fixtures: finished, snapshotFile: path.join(dir, "stale.json") })).toMatch(/no player rows for fixture \d+ of gameweek 3/);
    const lastSeason = { ...snapshot, bootstrap: { ...snapshot.bootstrap, events: snapshot.bootstrap.events.map((e) => ({ ...e, deadline_time: e.deadline_time?.replace("2026", "2025") ?? null })) } };
    writeFileSync(path.join(dir, "old.json"), JSON.stringify(lastSeason));
    expect(reason({ bootstrap: bootstrapRaw(), fixtures: snapshot.fixtures, snapshotFile: path.join(dir, "old.json") })).toMatch(/another season/);
  });
});

describe("grading the record", () => {
  it("keeps the committed sample record in step with the code that makes it", () => {
    const file = deadlineArchivePath(SAMPLE_ARCHIVE_DIR, SAMPLE_SEASON, SAMPLE_GAMEWEEK);
    const text = sampleRecordText(snapshot);
    if (process.env.UPDATE_FIXTURES) {
      mkdirSync(path.dirname(file), { recursive: true });
      writeFileSync(file, text);
    }
    expect(readFileSync(file, "utf8")).toBe(text);
  });

  it("grades a record made by an earlier model version and says which one made it", () => {
    const record = buildSampleRecord(snapshot);
    const older = { ...record, projections: { ...record.projections!, model: "rules-1" } };
    const grade = gradeGameweek(parseDeadlineArchive(JSON.parse(serializeDeadlineArchive(older))), snapshot)!;
    expect(grade.model).toBe("rules-1");
    expect(grade.maeAll.model).toBe(gradeGameweek(record, snapshot)!.maeAll.model);
  });

  it("grades a settled gameweek against what happened, beside FPL's expected points and form", () => {
    const record = buildSampleRecord(snapshot);
    const grade = gradeGameweek(record, snapshot)!;
    expect(grade).toMatchObject({ season: "2026-27", gameweek: 2, model: PROJECTION_MODEL, capturedAt: record.generatedAt, deadline: record.deadline });
    expect(Object.keys(grade.forecasts)).toEqual(["model", "fpl", "form"]);
    // Scored by hand for the model: every player with a match, error against his points.
    const rows = record.players
      .map((p) => ({ p, history: snapshot.summaries[String(p.id)]?.history.filter((h) => h.round === 2) ?? [] }))
      .filter((r) => r.history.length);
    expect(grade.players).toBe(rows.length);
    const mae = rows.reduce((sum, r) => sum + Math.abs((r.p.xPts ?? 0) - r.history.reduce((s, h) => s + h.total_points, 0)), 0) / rows.length;
    expect(grade.maeAll.model).toBeCloseTo(mae, 10);
    const starters = rows.filter((r) => (r.p.startChance ?? 0) >= 0.5);
    expect(grade.relevant).toBe(starters.length);
    expect(grade.forecasts.model.players).toBe(starters.length);
    expect(grade.forecasts.fpl.absoluteError).toBeCloseTo(
      starters.reduce((sum, r) => sum + Math.abs((r.p.epNext ?? 0) - r.history.reduce((s, h) => s + h.total_points, 0)), 0),
      8,
    );
    expect(grade.forecasts.model.xiPoints).not.toBeNull();
    expect(grade.templateXi).not.toBeNull();
    expect(grade.starts.players).toBe(rows.length);
    expect(grade.starts.model).toBeGreaterThan(0);
    expect(grade.starts.model).toBeLessThan(grade.starts.baseRate);
  });

  it("waits until FPL has settled the gameweek", () => {
    const record = buildSampleRecord(snapshot);
    const unsettled = { ...snapshot, bootstrap: { ...snapshot.bootstrap, events: snapshot.bootstrap.events.map((e) => (e.id === 2 ? { ...e, data_checked: false } : e)) } };
    expect(gradeGameweek(record, unsettled)).toBeNull();
    expect(gradeRecords([record], unsettled)).toEqual({ grades: [], summary: null, waiting: [2] });
  });

  it("pools the graded gameweeks into a record with intervals", () => {
    const grade = gradeGameweek(buildSampleRecord(snapshot), snapshot)!;
    expect(summariseGrades([])).toBeNull();
    const one = summariseGrades([grade])!;
    expect(one.gameweeks).toBe(1);
    expect(one.forecasts.model.spearman).toEqual({ value: grade.forecasts.model.spearman, low: grade.forecasts.model.spearman, high: grade.forecasts.model.spearman });
    expect(one.versus.fpl.spearman.value).toBeCloseTo(grade.forecasts.model.spearman - grade.forecasts.fpl.spearman, 12);
    expect(one.xiVersusTemplate.value).toBe(grade.forecasts.model.xiPoints! - grade.templateXi!);
    const worse = { ...grade, gameweek: 3, forecasts: { ...grade.forecasts, model: { ...grade.forecasts.model, spearman: grade.forecasts.model.spearman - 0.2 } } };
    const two = summariseGrades([grade, worse])!;
    expect(two.forecasts.model.spearman.value).toBeCloseTo(grade.forecasts.model.spearman - 0.1, 12);
    expect(two.forecasts.model.spearman.low).toBeLessThan(two.forecasts.model.spearman.high);
    expect(two.starts.players).toBe(2 * grade.starts.players);
  });
});

describe("the Expected points page", () => {
  it("builds without a data branch: projections, no graded record, no test before gameweek 5", () => {
    const page = buildProjectionsPage(snapshot, path.join(tmpdir(), "no-such-archive"));
    expect(page.season).toBe("2026-27");
    expect(page.projections!.gameweek).toBe(4);
    expect(page.record).toEqual({ grades: [], summary: null, waiting: [] });
    expect(page.test).toBeNull();
    expect(page.rows).toHaveLength(50);
  });

  it("lists the highest expected points first, with each player's fixture", () => {
    const projections = projectSnapshot(snapshot)!;
    const rows = projectionRows(snapshot, projections, 10);
    expect(rows).toHaveLength(10);
    for (let i = 1; i < rows.length; i++) expect(rows[i - 1].points).toBeGreaterThanOrEqual(rows[i].points);
    expect(rows[0].fixtures).toMatch(/^[A-Z]{3} \((H|A)\)/);
    for (const row of rows) {
      expect(row.positionId).toBeGreaterThanOrEqual(1);
      expect(row.positionId).toBeLessThanOrEqual(4);
      expect(row.fixtures).toBe(row.week.map((f) => `${f.opponent} (${f.home ? "H" : "A"})`).join(", "));
      expect(row.week.every((f) => f.difficulty >= 1 && f.difficulty <= 5)).toBe(true);
    }
    expect(rows[0].points).toBe(Math.max(...projections.players.map((p) => publish(p).points)));
    expect(rows.every((r) => r.startChance !== null && r.startChance > 0.5)).toBe(true);
  });

  it("grades the sample record CI's second build reads", () => {
    const records = loadDeadlineRecords(SAMPLE_ARCHIVE_DIR, "2026-27");
    expect(records.map((r) => r.gameweek)).toEqual([2]);
    const record = gradeRecords(records, snapshot);
    expect(record.grades).toHaveLength(1);
    expect(record.summary!.gameweeks).toBe(1);
    expect(record.waiting).toEqual([]);
  });

  it("skips a record it can't read instead of failing the build", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "bad-archive-"));
    mkdirSync(path.join(dir, "deadlines", "2026-27"), { recursive: true });
    writeFileSync(deadlineArchivePath(dir, "2026-27", 5), "{ not json");
    writeFileSync(deadlineArchivePath(dir, "2026-27", 6), sampleRecordText(snapshot));
    const warnings: string[] = [];
    expect(loadDeadlineRecords(dir, "2026-27", (line) => warnings.push(line))).toEqual([]);
    expect(warnings).toHaveLength(2);
    expect(warnings[1]).toMatch(/gw06\.json: it holds 2026-27 gameweek 2/);
    expect(loadDeadlineRecords(dir, "2025-26")).toEqual([]);
  });

  it("is in the menu under Players", () => {
    const nav = buildNav({ season: "2026-27", latest: 3, teamOfTheWeek: 2, recaps: false, creators: false, teams: false });
    expect(nav.find((s) => s.id === "players")!.links.at(-1)).toEqual({ label: "Expected points", href: "/projections/" });
    expect(sectionOf(PATHS.projections)).toBe("players");
  });
});
