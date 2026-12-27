// SYNTHETIC TEST DATA. Situations a season brings that the recorded sample
// (an ordinary gameweek) doesn't have: each scenario is the snapshot from
// test/fixtures/ (fixture-client.ts) with a few fixtures, flags and live
// totals changed. None of it happened. Nothing here writes a file:
// `npm run fetch:fixtures -- --scenario <name>` builds the site from one, and
// no production script imports this module (test/scenarios.test.ts checks).
//
// The season is the sample's six gameweeks: 1 and 2 settled, 3 current, 4
// next, with no result from gameweek 4 on (the plain sample has them, because
// it was recorded in November).

import { readFileSync } from "node:fs";
import path from "node:path";
import { historyEntrySchema, parseSnapshot, trimLive, type Fixture, type HistoryEntry, type Snapshot } from "../src/lib/fpl";
import { buildFixtureSnapshot, loadRecordedGameweek } from "./fixture-client";

// Clubs, by FPL's ids in the sample.
export const CLUB = { ARS: 1, BOU: 3, BRE: 4, CHE: 6, LEE: 13, MCI: 15, MUN: 16, NEW: 17, SUN: 20 } as const;

/** The fixtures the scenarios change, by id. */
export const MATCH = {
  /** Gameweek 3, finished. */
  arsenalChelsea: 29,
  evertonUnited: 30,
  /** Gameweek 4. */
  sunderlandArsenal: 36,
  unitedCity: 39,
  leedsNewcastle: 40,
  /** Gameweek 5. */
  brentfordChelsea: 41,
  /** Gameweek 6, the last two. */
  liverpoolCity: 58,
  coventryNewcastle: 54,
} as const;

type Change = (snapshot: Snapshot) => void;

const fixture = (s: Snapshot, id: number): Fixture => s.fixtures.find((f) => f.id === id)!;
const event = (s: Snapshot, id: number) => s.bootstrap.events.find((e) => e.id === id)!;

/** A match nobody has played yet. */
const unplay = (f: Fixture) =>
  Object.assign(f, { started: false, finished: false, finished_provisional: false, minutes: 0, team_h_score: null, team_a_score: null, stats: [] });

/** Takes back everything the sample knows about the gameweeks after `current`. */
function nothingAfter(s: Snapshot, current: number) {
  for (const f of s.fixtures) if (f.event !== null && f.event > current) unplay(f);
  for (const e of s.bootstrap.events) {
    if (e.id <= current) continue;
    Object.assign(e, {
      finished: false, data_checked: false, average_entry_score: 0, highest_score: null, top_element_info: null,
      most_captained: null, most_vice_captained: null, most_selected: null, most_transferred_in: null,
      transfers_made: 0, ranked_count: 0, chip_plays: [],
    });
  }
}

/** FPL's flags once `current` has started: everything before it is settled. */
function moveTo(s: Snapshot, current: number) {
  for (const e of s.bootstrap.events) {
    Object.assign(e, { is_previous: e.id === current - 1, is_current: e.id === current, is_next: e.id === current + 1 });
    if (e.id < current) {
      Object.assign(e, { finished: true, data_checked: true });
      s.dreamTeams[e.id] ??= loadRecordedGameweek(e.id).dreamTeam;
    }
  }
}

const ukDays = (fixtures: readonly Fixture[]) => [...new Set(fixtures.flatMap((f) => f.kickoff_time?.slice(0, 10) ?? []))].sort();

/** event-status/: a row per match day, with its points not in yet, provisional or confirmed. */
const statusFor = (s: Snapshot, gameweek: number, points: "" | "p" | "r", bonus = false) => ({
  status: ukDays(s.fixtures.filter((f) => f.event === gameweek)).map((date) => ({ event: gameweek, date, points, bonus_added: bonus })),
  leagues: "",
});

let histories: Record<string, unknown[]> | undefined;
/** The players' recorded rows for one gameweek (the sample stops at gameweek 3). */
function recordedRows(gameweek: number): [playerId: string, row: HistoryEntry][] {
  histories ??= JSON.parse(readFileSync(path.join(__dirname, "fixtures", "gameweeks", "element-history.json"), "utf8")) as Record<string, unknown[]>;
  return Object.entries(histories).flatMap(([id, rows]) =>
    rows.map((r) => historyEntrySchema.parse(r)).filter((r) => r.round === gameweek).map((r): [string, HistoryEntry] => [id, r]),
  );
}

/** Adds the recorded rows of the matches in `only` (every match by default) to the histories, under gameweek `as`. */
function addHistory(s: Snapshot, gameweek: number, { as = gameweek, only }: { as?: number; only?: (fixtureId: number) => boolean } = {}) {
  for (const [id, row] of recordedRows(gameweek)) {
    if (!only || only(row.fixture)) s.summaries[id]?.history.push({ ...row, round: as });
  }
}

/** Takes a match's bonus back out of its stats, the live totals and the histories, as before FPL adds it. */
function withoutBonus(s: Snapshot, matchId: number) {
  const bonus = fixture(s, matchId).stats.find((x) => x.identifier === "bonus");
  if (bonus) Object.assign(bonus, { h: [], a: [] });
  for (const p of s.live!.elements) {
    const entry = p.explain.find((x) => x.fixture === matchId);
    const line = entry?.stats.find((x) => x.identifier === "bonus");
    if (!entry || !line) continue;
    entry.stats = entry.stats.filter((x) => x !== line);
    p.stats.bonus -= line.value;
    p.stats.total_points -= line.points;
  }
  for (const { history } of Object.values(s.summaries)) {
    for (const row of history) if (row.fixture === matchId) Object.assign(row, { total_points: row.total_points - row.bonus, bonus: 0 });
  }
}

/** The final whistle has gone; FPL hasn't confirmed the result or added the bonus. */
function fullTime(s: Snapshot, matchId: number) {
  Object.assign(fixture(s, matchId), { finished: false, finished_provisional: true });
  withoutBonus(s, matchId);
}

/** How long the match in progress has been played for. */
export const LIVE_MINUTE = 63;

/** In progress: the recorded score and stats, nobody past the 63rd minute, no bonus yet. */
function inPlay(s: Snapshot, matchId: number) {
  Object.assign(fixture(s, matchId), { finished: false, finished_provisional: false, minutes: LIVE_MINUTE });
  for (const p of s.live!.elements) {
    const line = p.explain.find((x) => x.fixture === matchId)?.stats.find((x) => x.identifier === "minutes");
    if (!line || line.value <= LIVE_MINUTE) continue;
    p.stats.minutes -= line.value - LIVE_MINUTE;
    line.value = LIVE_MINUTE;
  }
  for (const { history } of Object.values(s.summaries)) {
    for (const row of history) if (row.fixture === matchId) row.minutes = Math.min(row.minutes, LIVE_MINUTE);
  }
  withoutBonus(s, matchId);
}

// ─── The changes ────────────────────────────────────────────────────────────

/** Brentford v Chelsea comes forward from gameweek 5: both play twice in 4 and not at all in 5. */
const doubleNext: Change = (s) => void Object.assign(fixture(s, MATCH.brentfordChelsea), { event: 4, kickoff_time: "2026-09-15T18:45:00Z" });

/** Man Utd v Man City goes back from gameweek 4 to 6: neither plays in 4, and both play twice in 6. */
const blankNext: Change = (s) => void Object.assign(fixture(s, MATCH.unitedCity), { event: 6, kickoff_time: "2026-10-14T19:00:00Z" });

/** Leeds v Newcastle is called off with no new date: no gameweek and no kickoff. */
const postponed: Change = (s) => void Object.assign(fixture(s, MATCH.leedsNewcastle), { event: null, kickoff_time: null });

/** Sunday of gameweek 3: Everton v Man Utd has just finished, Arsenal v Chelsea is on. */
const liveSunday: Change = (s) => {
  s.generatedAt = "2026-09-06T16:50:00.000Z";
  fullTime(s, MATCH.evertonUnited);
  inPlay(s, MATCH.arsenalChelsea);
};

/** Takes a match of the sample's current gameweek back to before its kick-off, with what its players got from it. */
function notYet(s: Snapshot, matchId: number) {
  unplay(fixture(s, matchId));
  s.live!.elements = s.live!.elements.filter((e) => !e.explain.some((x) => x.fixture === matchId));
  for (const summary of Object.values(s.summaries)) summary.history = summary.history.filter((h) => h.fixture !== matchId);
}

/** Saturday evening of gameweek 3: eight matches are over and Sunday's two are still to come. */
const betweenDays: Change = (s) => {
  s.generatedAt = "2026-09-05T21:30:00.000Z";
  for (const id of [MATCH.evertonUnited, MATCH.arsenalChelsea]) notYet(s, id);
};

/** Sunday evening of gameweek 3: the last match has just ended, and FPL hasn't added its bonus. */
const bonusToCome: Change = (s) => {
  s.generatedAt = "2026-09-06T17:40:00.000Z";
  fullTime(s, MATCH.arsenalChelsea);
};

/** Monday morning: FPL has confirmed every match of gameweek 3 and not settled the gameweek. */
const allConfirmed: Change = (s) => void (s.live!.status = statusFor(s, 3, "r", true));

/** Monday afternoon: gameweek 3 is settled, and nobody has written its recap. */
const settled: Change = (s) => {
  allConfirmed(s);
  s.generatedAt = "2026-09-07T15:00:00.000Z";
  Object.assign(event(s, 3), { finished: true, data_checked: true });
  s.dreamTeams[3] = loadRecordedGameweek(3).dreamTeam;
};

/** Saturday morning a week later: gameweek 4's deadline is an hour and a half away. */
const beforeDeadline: Change = (s) => {
  settled(s);
  s.generatedAt = "2026-09-12T11:00:00.000Z";
};

/** Tuesday of gameweek 3: Sunderland v Arsenal, brought forward from 4, is on, so both clubs are in their second match. */
const doubleInPlay: Change = (s) => {
  s.generatedAt = "2026-09-08T20:10:00.000Z";
  const id = MATCH.sunderlandArsenal;
  const { fixtures, live } = loadRecordedGameweek(4);
  const played = fixtures.find((f) => f.id === id)!;
  Object.assign(fixture(s, id), { ...structuredClone(played), event: 3, kickoff_time: "2026-09-08T19:00:00Z" });
  const second = trimLive(4, { elements: live.elements.filter((e) => e.explain.some((x) => x.fixture === id)) }, { status: [], leagues: "" });
  for (const p of second.elements) {
    const first = s.live!.elements.find((e) => e.id === p.id);
    if (!first) {
      s.live!.elements.push(p);
      continue;
    }
    first.explain.push(...p.explain);
    for (const key of Object.keys(first.stats) as (keyof typeof first.stats)[]) first.stats[key] += p.stats[key];
  }
  addHistory(s, 4, { as: 3, only: (f) => f === id });
  fullTime(s, MATCH.evertonUnited);
  inPlay(s, id);
  s.live!.status = statusFor(s, 3, "p");
};

/** Saturday lunchtime: gameweek 4's deadline has passed and nobody has kicked off. Every "this gameweek" counter is back to 0. */
const afterDeadline: Change = (s) => {
  s.generatedAt = "2026-09-12T13:00:00.000Z";
  moveTo(s, 4);
  s.previousLive = { ...s.live!, status: { status: [], leagues: "" } };
  s.live = { gameweek: 4, elements: [], status: statusFor(s, 4, "") };
  for (const e of s.bootstrap.elements) Object.assign(e, { transfers_in_event: 0, transfers_out_event: 0, cost_change_event: 0 });
};

/** The same moment a gameweek later: 5's deadline has passed, so the season's last gameweek is the only one ahead. */
const oneLeft: Change = (s) => {
  s.generatedAt = "2026-09-18T18:00:00.000Z";
  moveTo(s, 5);
  addHistory(s, 4);
  s.previousLive = trimLive(4, loadRecordedGameweek(4).live, { status: [], leagues: "" });
  s.live = { gameweek: 5, elements: [], status: statusFor(s, 5, "") };
  for (const e of s.bootstrap.elements) Object.assign(e, { transfers_in_event: 0, transfers_out_event: 0, cost_change_event: 0 });
};

/** The last gameweek's results as recorded, with everything before it settled. */
const lastGameweek: Change = (s) => {
  moveTo(s, 6);
  for (const gw of [4, 5, 6]) addHistory(s, gw);
  s.live = trimLive(6, loadRecordedGameweek(6).live, statusFor(s, 6, "p"));
};

/** Sunday of the last gameweek: its deadline has passed, so no gameweek is next, but one match is on and one is still to come. */
const lastGameweekInPlay: Change = (s) => {
  lastGameweek(s);
  s.generatedAt = "2026-10-11T16:50:00.000Z";
  notYet(s, MATCH.coventryNewcastle);
  inPlay(s, MATCH.liverpoolCity);
};

/** The week after the last match: every gameweek is settled, the last one still current, and none is next. */
const seasonOver: Change = (s) => {
  lastGameweek(s);
  s.generatedAt = "2026-10-15T09:00:00.000Z";
  Object.assign(event(s, 6), { finished: true, data_checked: true });
  s.dreamTeams[6] = loadRecordedGameweek(6).dreamTeam;
  s.live!.status = statusFor(s, 6, "r", true);
};

interface Scenario {
  about: string;
  /** Results after this gameweek are taken out of the sample (default 3, the current one). */
  playedTo?: number;
  changes: Change[];
}

export const SCENARIOS = {
  "double-gameweek": { about: "Brentford and Chelsea play twice in the next gameweek", changes: [doubleNext] },
  "blank-gameweek": { about: "Man Utd and Man City don't play in the next gameweek", changes: [blankNext] },
  "postponed-match": { about: "Leeds v Newcastle has no gameweek and no kickoff", changes: [postponed] },
  "live-match": { about: "one match in progress and one at full time, both without FPL's bonus", changes: [liveSunday] },
  "double-in-play": { about: "Arsenal and Sunderland are playing their second match of the gameweek", changes: [doubleInPlay] },
  "between-days": { about: "eight of the gameweek's matches are over and two are tomorrow", changes: [betweenDays] },
  "bonus-to-come": { about: "the gameweek's last match is over, without FPL's bonus", changes: [bonusToCome] },
  "all-confirmed": { about: "every match is confirmed and the gameweek isn't settled", changes: [allConfirmed] },
  "settled": { about: "the gameweek is settled and has no recap yet", changes: [settled] },
  "before-deadline": { about: "gameweek 3 is settled and gameweek 4's deadline is near", changes: [beforeDeadline] },
  "after-deadline": { about: "gameweek 4's deadline has passed and nobody has kicked off", changes: [afterDeadline] },
  "one-gameweek-left": { about: "gameweek 5's deadline has passed and only the last gameweek is ahead", playedTo: 4, changes: [oneLeft] },
  "last-gameweek": { about: "the last gameweek is being played, so none is next", playedTo: 6, changes: [lastGameweekInPlay] },
  "season-over": { about: "every gameweek is settled and none is next", playedTo: 6, changes: [seasonOver] },
  /** What CI builds the site from: the ones that can be true at once. */
  "busy-week": {
    about: "a double being played, and a double, two blanks and a postponed match ahead",
    changes: [doubleInPlay, doubleNext, blankNext, postponed],
  },
} as const satisfies Record<string, Scenario>;

export type ScenarioName = keyof typeof SCENARIOS;
export const SCENARIO_NAMES = Object.keys(SCENARIOS) as ScenarioName[];

let base: Promise<Snapshot> | undefined;

/** The scenario's snapshot, validated as a fetched one is. A fresh copy each time. */
export async function buildScenario(name: ScenarioName): Promise<Snapshot> {
  base ??= buildFixtureSnapshot(new Date("2026-09-07T09:00:00Z")).then((r) => r.snapshot);
  const snapshot = structuredClone(await base);
  const { playedTo = 3, changes }: Scenario = SCENARIOS[name];
  nothingAfter(snapshot, playedTo);
  for (const change of changes) change(snapshot);
  return parseSnapshot(snapshot, (warning) => {
    throw new Error(`Scenario ${name}: ${warning}`);
  });
}
