import { beforeAll, describe, expect, it } from "vitest";
import { matchesPlayerSearch, type Availability, type Snapshot } from "../src/lib/fpl";
import {
  activeStarters,
  addBlockReason,
  addPlayer,
  applyAddLink,
  benchPlayer,
  BUDGET,
  bestIndexes,
  canAddStarter,
  canCompleteFormation,
  canSwap,
  chipFreesTransfers,
  cancelTransfer,
  checkSquad,
  clearReplacement,
  compareRows,
  COMPARE_METRICS,
  decodeCompareIds,
  decodePlannerState,
  decodeToolsData,
  defaultStarters,
  DEFAULT_FILTER,
  EMPTY_STATE,
  encodeAddLink,
  encodeCompareIds,
  encodePlannerState,
  expectedTotal,
  filterPlayers,
  fixtureOutlook,
  formatTenths,
  formationLabel,
  horizonLabel,
  isValidFormation,
  keepBlockReason,
  keepTransfers,
  overLimitNote,
  lastingSquad,
  LOW_START_CHANCE,
  parseMillions,
  parseBank,
  isOtherSeason,
  linkSeason,
  MAX_BANK,
  PLAYER_FIELDS,
  per90,
  pointsPerMillion,
  positionCounts,
  removePlayer,
  resultingSquad,
  setCaptain,
  setVice,
  squadCost,
  startPlayer,
  startSquadMode,
  startTransfers,
  swapPlayers,
  transferHitCost,
  transferOut,
  transferSummary,
  VALID_FORMATIONS,
  type PlannerState,
  type PositionCounts,
  type PositionId,
  type ToolPlayer,
  type ToolsData,
  type ToolTeam,
} from "../src/lib/stats/tools";
import { buildToolsData, fixtureRecord, RECENT_MATCHES, recentMinutes, upcomingGameweeks } from "../src/lib/stats/tools-data";
import { HORIZON_WEIGHTS, LONG_HORIZON_WEIGHTS, PROJECTION_MODEL, projectSnapshot, publish } from "../src/lib/stats/projections";
import { buildFixtureSnapshot } from "./fixture-client";

// ─── A hand-built player pool ───────────────────────────────────────────────
//
// Ids encode the position: 1xx goalkeepers, 2xx defenders, 3xx midfielders,
// 4xx forwards. Teams 1–20 with short names T1..T20.

function player(
  id: number,
  position: PositionId,
  teamId: number,
  price: number,
  extra: Partial<ToolPlayer> = {},
): ToolPlayer {
  return {
    id,
    name: `P${id}`,
    fullName: `Player ${id}`,
    teamId,
    team: `T${teamId}`,
    position,
    price,
    points: 0,
    form: 0,
    selected: 0,
    minutes: 0,
    starts: 0,
    goals: 0,
    assists: 0,
    xg: 0,
    xa: 0,
    xgi: 0,
    bonus: 0,
    defensiveContribution: 0,
    cleanSheets: 0,
    saves: 0,
    availability: null,
    ...extra,
  };
}

const POOL: ToolPlayer[] = [
  ...[1, 2, 3, 4].map((n) => player(100 + n, 1, n, 45)),
  ...[1, 2, 3, 4, 5, 6, 7, 8].map((n) => player(200 + n, 2, n + 4, 50)),
  ...[1, 2, 3, 4, 5, 6, 7, 8].map((n) => player(300 + n, 3, n + 10, 70)),
  ...[1, 2, 3, 4, 5].map((n) => player(400 + n, 4, n + 15, 75)),
];
const BY_ID = new Map(POOL.map((p) => [p.id, p]));

/** A legal 15: 2 GK, 5 DEF, 5 MID, 3 FWD, 15 different clubs, £94.5m. */
const FULL_SQUAD = [101, 102, 201, 202, 203, 204, 205, 301, 302, 303, 304, 305, 401, 402, 403];

function build(ids: readonly number[] = FULL_SQUAD): PlannerState {
  return ids.reduce((s, id) => addPlayer(s, id, BY_ID), { ...EMPTY_STATE });
}

/** A full squad in a 4-4-2 with a captain and vice. */
function ready(): PlannerState {
  const s = build();
  return { ...s, starters: defaultStarters(s.squad, BY_ID), captain: 301, vice: 401 };
}

const counts = (gk: number, def: number, mid: number, fwd: number): PositionCounts => ({
  1: gk,
  2: def,
  3: mid,
  4: fwd,
});
const codes = (s: PlannerState, lookup = BY_ID) => checkSquad(s, lookup).issues.map((i) => i.code);

/** The pool after real-life moves to T3, where nobody of the squad was: this many of its defenders. */
const moved = (n: number) => {
  const lookup = new Map(BY_ID);
  for (const id of [201, 202, 203, 204, 205].slice(0, n)) lookup.set(id, { ...BY_ID.get(id)!, teamId: 3, team: "T3" });
  return lookup;
};

// ─── Formations ─────────────────────────────────────────────────────────────

describe("formations", () => {
  it("lists FPL's eight formations", () => {
    expect([...VALID_FORMATIONS].sort()).toEqual(
      ["3-4-3", "3-5-2", "4-3-3", "4-4-2", "4-5-1", "5-2-3", "5-3-2", "5-4-1"].sort(),
    );
  });

  it("accepts every valid XI and rejects the rest", () => {
    for (let gk = 0; gk <= 2; gk++)
      for (let d = 0; d <= 5; d++)
        for (let m = 0; m <= 5; m++)
          for (let f = 0; f <= 3; f++) {
            const c = counts(gk, d, m, f);
            const expected = gk === 1 && VALID_FORMATIONS.includes(`${d}-${m}-${f}`);
            expect(isValidFormation(c), formationLabel(c)).toBe(expected);
          }
  });

  it("rejects the classic mistakes", () => {
    expect(isValidFormation(counts(1, 2, 5, 3))).toBe(false); // two defenders
    expect(isValidFormation(counts(1, 5, 5, 0))).toBe(false); // no forward
    expect(isValidFormation(counts(2, 4, 3, 2))).toBe(false); // two goalkeepers
    expect(isValidFormation(counts(1, 4, 4, 1))).toBe(false); // ten players
    expect(isValidFormation(counts(1, 4, 4, 3))).toBe(false); // twelve players
  });

  it("knows when a partial XI can still be completed", () => {
    expect(canCompleteFormation(counts(0, 0, 0, 0))).toBe(true);
    expect(canCompleteFormation(counts(1, 5, 4, 0))).toBe(true); // one place left, for a forward
    expect(canCompleteFormation(counts(1, 5, 5, 0))).toBe(false); // full, no forward
    expect(canCompleteFormation(counts(0, 5, 4, 1))).toBe(true); // the goalkeeper's place is left
    expect(canCompleteFormation(counts(0, 5, 5, 1))).toBe(false); // full, no goalkeeper
    expect(canCompleteFormation(counts(0, 5, 5, 0))).toBe(false); // one place, two needs
    expect(canCompleteFormation(counts(2, 0, 0, 0))).toBe(false);
    expect(canCompleteFormation(counts(1, 6, 0, 0))).toBe(false);
  });

  it("only lets a starter in when the XI stays completable", () => {
    expect(canAddStarter(counts(1, 5, 4, 0), 3)).toBe(false); // would leave no place for a forward
    expect(canAddStarter(counts(1, 5, 4, 0), 4)).toBe(true);
    expect(canAddStarter(counts(1, 3, 2, 1), 1)).toBe(false); // second goalkeeper
    expect(canAddStarter(counts(0, 0, 0, 3), 4)).toBe(false); // fourth forward
  });

  it("checks swaps by position", () => {
    const c442 = counts(1, 4, 4, 2);
    expect(canSwap(c442, 3, 4)).toBe(true); // 4-3-3
    expect(canSwap(c442, 4, 3)).toBe(true); // 4-5-1
    expect(canSwap(counts(1, 4, 5, 1), 4, 3)).toBe(false); // would leave no forward
    expect(canSwap(counts(1, 3, 5, 2), 2, 3)).toBe(false); // two defenders
    expect(canSwap(c442, 1, 1)).toBe(true); // goalkeeper for goalkeeper
    expect(canSwap(c442, 1, 2)).toBe(false); // no goalkeeper
  });

  it("picks a 4-4-2 by default for a full squad", () => {
    const xi = defaultStarters(FULL_SQUAD, BY_ID);
    expect(xi).toHaveLength(11);
    expect(formationLabel(positionCounts(xi, BY_ID))).toBe("4-4-2");
    expect(xi).not.toContain(102);
  });

  it("fills a partial XI with whoever fits", () => {
    // No forwards yet: start everyone, keeping a place for one forward.
    const xi = defaultStarters([101, 201, 202, 203, 301, 302, 303, 304, 305], BY_ID);
    expect(positionCounts(xi, BY_ID)).toEqual(counts(1, 3, 5, 0));
    expect(canCompleteFormation(positionCounts(xi, BY_ID))).toBe(true);
  });
});

// ─── Building a squad ───────────────────────────────────────────────────────

describe("building a squad", () => {
  it("adds players and starts them while the XI has room", () => {
    const s = build();
    expect(s.squad).toEqual(FULL_SQUAD);
    expect(s.starters).toHaveLength(11);
    expect(isValidFormation(positionCounts(s.starters, BY_ID))).toBe(true);
    // In pick order: GK, five defenders, four midfielders, then a forward (5-4-1).
    expect(formationLabel(positionCounts(s.starters, BY_ID))).toBe("5-4-1");
  });

  it("blocks a sixth defender, a third goalkeeper and the same player twice", () => {
    const s = build();
    expect(addBlockReason(s, 206, BY_ID)).toBe("You have 5 defenders");
    expect(addBlockReason(s, 103, BY_ID)).toBe("You have 2 goalkeepers");
    expect(addBlockReason(build([201]), 201, BY_ID)).toBe("In your squad");
    expect(addPlayer(s, 206, BY_ID)).toBe(s);
  });

  it("blocks a fourth player from one club", () => {
    const lookup = new Map(BY_ID);
    // Three defenders from team 5, plus one more on offer.
    for (const id of [202, 203, 206]) lookup.set(id, { ...BY_ID.get(id)!, teamId: 5, team: "T5" });
    const s = [201, 202, 203].reduce((st, id) => addPlayer(st, id, lookup), { ...EMPTY_STATE });
    expect(addBlockReason(s, 206, lookup)).toBe("3 T5 players already");
    // A player from another club is fine.
    expect(addBlockReason(s, 204, lookup)).toBeNull();
  });

  it("removes a player with his place in the XI and his armband", () => {
    const s = removePlayer(ready(), 301);
    expect(s.squad).not.toContain(301);
    expect(s.starters).not.toContain(301);
    expect(s.captain).toBeNull();
    expect(s.vice).toBe(401);
  });

  it("costs the squad in tenths, exactly", () => {
    expect(squadCost(FULL_SQUAD, BY_ID)).toBe(2 * 45 + 5 * 50 + 5 * 70 + 3 * 75);
    expect(squadCost([], BY_ID)).toBe(0);
    expect(formatTenths(squadCost(FULL_SQUAD, BY_ID))).toBe("£91.5m");
  });
});

describe("starting XI and armband", () => {
  it("benches and starts players within the rules", () => {
    let s = ready(); // 4-4-2, bench 102, 205, 305, 403
    expect(startPlayer(s, 205, BY_ID)).toBe(s); // XI is full
    s = benchPlayer(s, 402);
    expect(s.starters).toHaveLength(10);
    expect(startPlayer(s, 102, BY_ID)).toBe(s); // a second goalkeeper
    s = startPlayer(s, 305, BY_ID);
    expect(formationLabel(positionCounts(s.starters, BY_ID))).toBe("4-5-1");
  });

  it("swaps a starter for a bench player only when the formation stays valid", () => {
    const s = ready();
    const swapped = swapPlayers(s, 402, 305, BY_ID);
    expect(formationLabel(positionCounts(swapped.starters, BY_ID))).toBe("4-5-1");
    // From 4-5-1, the last forward can't make way for a defender.
    expect(swapPlayers(swapped, 401, 205, BY_ID)).toBe(swapped);
    // Goalkeeper for goalkeeper.
    expect(swapPlayers(s, 101, 102, BY_ID).starters).toContain(102);
    // Not a goalkeeper for an outfield player.
    expect(swapPlayers(s, 101, 205, BY_ID)).toBe(s);
  });

  it("drops the armband of a starter who is benched or swapped out", () => {
    const s = ready();
    expect(benchPlayer(s, 301).captain).toBeNull();
    expect(swapPlayers(s, 401, 403, BY_ID).vice).toBeNull();
  });

  it("only gives the armband to starters and swaps the roles when needed", () => {
    const s = ready();
    expect(setCaptain(s, 102)).toBe(s); // on the bench
    const swapped = setCaptain(s, 401); // the vice becomes captain
    expect([swapped.captain, swapped.vice]).toEqual([401, 301]);
    expect(setCaptain(s, 301).captain).toBeNull(); // toggles off
    const v = setVice(s, 301);
    expect([v.captain, v.vice]).toEqual([401, 301]);
  });
});

// ─── Validation ─────────────────────────────────────────────────────────────

describe("checkSquad", () => {
  it("passes a complete, legal squad", () => {
    const check = checkSquad(ready(), BY_ID);
    expect(check.issues).toEqual([]);
    expect(check.complete).toBe(true);
    expect(check.remaining).toBe(BUDGET - 915);
    expect(check.cost).toBe(915);
  });

  it("starts empty with nothing to do but pick", () => {
    const check = checkSquad(EMPTY_STATE, BY_ID);
    expect(check.issues.map((i) => i.code)).toEqual(["squad-size"]);
    expect(check.issues[0].message).toBe("Pick 15 more players (2 GKP, 5 DEF, 5 MID, 3 FWD).");
    expect(check.remaining).toBe(BUDGET);
    expect(check.complete).toBe(false);
  });

  it("asks for the missing players by position", () => {
    const check = checkSquad(build(FULL_SQUAD.slice(0, 14)), BY_ID);
    expect(check.issues[0].message).toBe("Pick 1 more player (1 FWD).");
  });

  it("flags going over £100.0m by how much", () => {
    const lookup = new Map(BY_ID);
    lookup.set(401, { ...BY_ID.get(401)!, price: 160 });
    lookup.set(402, { ...BY_ID.get(402)!, price: 150 }); // 91.5 + 8.5 + 7.5 = £107.5m
    const check = checkSquad(ready(), lookup);
    expect(check.remaining).toBe(-75);
    expect(check.issues.find((i) => i.code === "budget")?.message).toBe("Over budget by £7.5m.");
    expect(check.complete).toBe(false);
  });

  it("is fine at exactly £100.0m", () => {
    const lookup = new Map(BY_ID);
    lookup.set(401, { ...BY_ID.get(401)!, price: 160 }); // 91.5 + 8.5 = £100.0m
    const check = checkSquad(ready(), lookup);
    expect(check.remaining).toBe(0);
    expect(check.issues).toEqual([]);
  });

  it("doesn't call a squad with four from a club wrong, and says what its next transfer has to do", () => {
    const check = checkSquad(ready(), moved(4));
    const issue = check.issues.find((i) => i.code === "club-limit");
    expect(issue).toMatchObject({ severity: "warning" });
    expect(issue!.message).toBe(
      "You have 4 T3 players. FPL allows that when a player changes clubs, and you can keep them all for now, but your next transfer has to take T3 back to 3: sell one of them, and buy nobody from T3.",
    );
    // It is a squad with nothing left to do.
    expect(check.complete).toBe(true);
    expect(checkSquad({ ...ready(), mode: "transfers" }, moved(4)).complete).toBe(true);
  });

  it("flags too many of a position", () => {
    const s: PlannerState = { ...ready(), squad: [...FULL_SQUAD, 206] };
    expect(codes(s)).toContain("position-count");
  });

  it("flags a short XI, an invalid formation and a missing armband", () => {
    let s = benchPlayer(ready(), 402);
    expect(codes(s)).toEqual(["xi-size"]);
    // 1-5-5-0: full but no forward.
    s = { ...ready(), starters: [101, 201, 202, 203, 204, 205, 301, 302, 303, 304, 305], captain: 301, vice: 302 };
    const check = checkSquad(s, BY_ID);
    expect(check.issues.map((i) => i.code)).toEqual(["formation"]);
    expect(check.issues[0].message).toContain("at least 1 FWD");
    s = { ...ready(), captain: null, vice: null };
    expect(codes(s)).toEqual(["captain", "vice"]);
  });

  it("warns, without blocking, about injured or doubtful starters", () => {
    const injured: Availability = { status: "injured", chance: 0, news: "Hamstring injury" };
    const doubtful: Availability = { status: "doubtful", chance: 75, news: "Knock - 75% chance of playing" };
    const lookup = new Map(BY_ID);
    lookup.set(301, { ...BY_ID.get(301)!, availability: injured });
    lookup.set(302, { ...BY_ID.get(302)!, availability: doubtful });
    lookup.set(102, { ...BY_ID.get(102)!, availability: injured }); // on the bench: no warning
    const check = checkSquad(ready(), lookup);
    expect(check.issues.map((i) => i.message)).toEqual([
      "P301 (T11) is in your XI: injured, 0% chance of playing.",
      "P302 (T12) is in your XI: doubtful, 75% chance of playing.",
    ]);
    expect(check.issues.every((i) => i.severity === "warning")).toBe(true);
    expect(check.complete).toBe(true);
  });
});

// ─── Transfers ──────────────────────────────────────────────────────────────

describe("transfer costs", () => {
  it("charges 4 points for each transfer beyond the free ones", () => {
    expect(transferHitCost(0, 1)).toBe(0);
    expect(transferHitCost(1, 1)).toBe(0);
    expect(transferHitCost(2, 1)).toBe(4);
    expect(transferHitCost(3, 1)).toBe(8);
    expect(transferHitCost(3, 0)).toBe(12);
    expect(transferHitCost(5, 5)).toBe(0);
    expect(transferHitCost(6, 5)).toBe(4);
    expect(transferHitCost(2, -1)).toBe(8);
  });

  it("makes every transfer free on a wildcard or free hit", () => {
    expect(transferHitCost(10, 1, "wildcard")).toBe(0);
    expect(transferHitCost(10, 0, "freehit")).toBe(0);
  });
});

describe("planning transfers", () => {
  const transfersMode = () => startTransfers(ready(), BY_ID);

  it("starts with the money left from £100.0m in the bank", () => {
    const s = transfersMode();
    expect(s.mode).toBe("transfers");
    expect(s.bank).toBe(85);
    expect(transferSummary(s, BY_ID)).toMatchObject({ made: 0, open: 0, hitCost: 0, bankAfter: 85 });
  });

  it("replaces a player out with one of the same position, in his XI place", () => {
    let s = transferOut(transfersMode(), 301); // the captain, a starter
    expect(s.captain).toBeNull();
    expect(resultingSquad(s)).not.toContain(301);
    expect(activeStarters(s)).toHaveLength(10);
    expect(codes(s)).toContain("open-transfer");
    // A defender can't replace a midfielder, and a squad player can't come in.
    expect(addBlockReason(s, 206, BY_ID)).toBe("Transfer a DEF out first");
    expect(addBlockReason(s, 302, BY_ID)).toBe("In your squad");
    expect(addBlockReason(s, 301, BY_ID)).toBe("Transferred out");
    s = addPlayer(s, 306, BY_ID);
    expect(s.transfers).toEqual([{ out: 301, in: 306 }]);
    expect(s.starters).toContain(306);
    expect(activeStarters(s)).toHaveLength(11);
    expect(resultingSquad(s)).toHaveLength(15);
  });

  it("keeps a bench player's replacement on the bench", () => {
    const s = addPlayer(transferOut(transfersMode(), 305), 306, BY_ID);
    expect(s.starters).not.toContain(306);
  });

  it("adds up the budget and the hits", () => {
    const lookup = new Map(BY_ID);
    lookup.set(306, { ...BY_ID.get(306)!, price: 100 }); // £10.0m for a £7.0m player
    let s = startTransfers(ready(), lookup);
    s = addPlayer(transferOut(s, 301), 306, lookup);
    s = addPlayer(transferOut(s, 201), 206, lookup); // £5.0m for £5.0m
    s = transferOut(s, 401); // open
    const summary = transferSummary(s, lookup);
    expect(summary).toEqual({ made: 2, open: 1, extra: 1, hitCost: 4, sold: 120, bought: 150, bankAfter: 55 });
    expect(checkSquad(s, lookup).remaining).toBe(55);

    expect(transferSummary({ ...s, freeTransfers: 2 }, lookup).hitCost).toBe(0);
    expect(transferSummary({ ...s, chip: "wildcard" }, lookup).hitCost).toBe(0);
  });

  it("flags transfers that overspend the bank", () => {
    const lookup = new Map(BY_ID);
    lookup.set(406, player(406, 4, 3, 170)); // £17.0m for a £7.5m forward, £8.5m in the bank
    const s = addPlayer(transferOut(startTransfers(ready(), lookup), 401), 406, lookup);
    expect(transferSummary(s, lookup).bankAfter).toBe(-10);
    expect(checkSquad(s, lookup).issues.find((i) => i.code === "budget")?.message).toBe("Over budget by £1.0m.");
  });

  it("checks the club limit after the players out have left", () => {
    const lookup = new Map(BY_ID);
    // Clubs: 201 and 202 play for team 5, as does the defender on offer.
    for (const id of [202, 206]) lookup.set(id, { ...BY_ID.get(id)!, teamId: 5, team: "T5" });
    lookup.set(207, { ...BY_ID.get(207)!, teamId: 5, team: "T5" });
    let s = startTransfers(ready(), lookup);
    s = addPlayer(transferOut(s, 203), 206, lookup); // a third T5 player: fine
    expect(s.transfers[0].in).toBe(206);
    s = transferOut(s, 204);
    expect(addBlockReason(s, 207, lookup)).toBe("3 T5 players already");
    // Selling one of the three makes room.
    s = transferOut(s, 201);
    expect(addBlockReason(s, 207, lookup)).toBeNull();
  });

  it("cancels a transfer, bringing the player back to his place", () => {
    let s = addPlayer(transferOut(transfersMode(), 301), 306, BY_ID);
    s = setCaptain(s, 306);
    s = cancelTransfer(s, 301);
    expect(s.transfers).toEqual([]);
    expect(s.starters).toContain(301);
    expect(s.starters).not.toContain(306);
    expect(s.captain).toBeNull();
  });

  it("clears a replacement, leaving the transfer open", () => {
    let s = addPlayer(transferOut(transfersMode(), 301), 306, BY_ID);
    s = clearReplacement(s, 301);
    expect(s.transfers).toEqual([{ out: 301, in: null }]);
    expect(activeStarters(s)).not.toContain(301);
    s = addPlayer(s, 307, BY_ID);
    expect(activeStarters(s)).toContain(307);
  });

  it("keeps the transfers like confirming them in FPL", () => {
    let s = addPlayer(transferOut(transfersMode(), 301), 306, BY_ID);
    s = addPlayer(transferOut(s, 302), 307, BY_ID);
    s = transferOut(s, 401); // open: dropped, 401 stays
    s = { ...s, freeTransfers: 1 };
    const kept = keepTransfers(s, BY_ID);
    expect(kept.transfers).toEqual([]);
    expect(kept.squad).toEqual(FULL_SQUAD.map((id) => (id === 301 ? 306 : id === 302 ? 307 : id)));
    expect(kept.starters).toHaveLength(11);
    expect(kept.starters).toContain(401);
    expect(kept.freeTransfers).toBe(0);
    expect(kept.bank).toBe(85);
  });

  it("doesn't keep a Free Hit's squad, or transfers there is no money for", () => {
    const s = { ...addPlayer(transferOut(transfersMode(), 301), 306, BY_ID), freeTransfers: 1 };
    expect(keepBlockReason(s, BY_ID)).toBeNull();
    const freeHit = { ...s, chip: "freehit" as const };
    expect(keepBlockReason(freeHit, BY_ID)).toMatch(/Free Hit/);
    expect(keepTransfers(freeHit, BY_ID)).toBe(freeHit);
    expect(lastingSquad(freeHit)).toEqual(freeHit.squad);
    expect(lastingSquad(s)).toContain(306);
    const broke = { ...s, bank: -500 };
    expect(keepBlockReason(broke, BY_ID)).toMatch(/more than you have/);
    expect(keepTransfers(broke, BY_ID)).toBe(broke);
  });

  it("keeps the bank through building and back, unless the squad changed", () => {
    const s = { ...transfersMode(), bank: 7 };
    const building = startSquadMode(s);
    expect(startTransfers(building, BY_ID).bank).toBe(7);
    expect(startTransfers(building, BY_ID)).not.toHaveProperty("bankFor");
    const changed = { ...building, squad: building.squad.map((id) => (id === 301 ? 306 : id)) };
    expect(startTransfers(changed, BY_ID).bank).not.toBe(7);
  });

  it("only goes back to building once the transfers are kept or reset", () => {
    const s = transferOut(transfersMode(), 301);
    expect(startSquadMode(s)).toBe(s);
    expect(startSquadMode(cancelTransfer(s, 301)).mode).toBe("squad");
  });
});

// ─── URL state ──────────────────────────────────────────────────────────────

describe("more than three from a club after a real-life move", () => {
  const start = (): PlannerState => ({ ...ready(), mode: "transfers", bank: 50, freeTransfers: 2 });
  const swap = (s: PlannerState, out: number, incoming: number, lookup: ReturnType<typeof moved>) => addPlayer(transferOut(s, out), incoming, lookup);

  it("can't keep a transfer that leaves four, and can once one of them goes", () => {
    const lookup = moved(4);
    // 306 for 301: nothing wrong with it but the four defenders of T3.
    const other = swap(start(), 301, 306, lookup);
    expect(resultingSquad(other)).toContain(306);
    expect(checkSquad(other, lookup).issues.find((i) => i.code === "club-limit")).toMatchObject({ severity: "todo", message: expect.stringMatching(/^Sell 1 more from T3: you still have 4/) });
    expect(keepBlockReason(other, lookup)).toMatch(/leave you with 4 T3 players, so FPL wouldn't confirm them/);
    expect(keepTransfers(other, lookup)).toBe(other);
    // With one of the four sold as well, both can be kept, and the squad is like any other.
    const both = swap(other, 201, 206, lookup);
    expect(keepBlockReason(both, lookup)).toBeNull();
    const kept = keepTransfers(both, lookup);
    expect(kept.squad).toEqual(expect.arrayContaining([206, 306]));
    expect(checkSquad(kept, lookup)).toMatchObject({ complete: false, issues: expect.not.arrayContaining([expect.objectContaining({ code: "club-limit" })]) });
    expect(overLimitNote(kept.squad, lookup)).toBeNull();
  });

  it("buys nobody from that club for one of the four, and says how many there are", () => {
    const lookup = moved(4);
    lookup.set(206, { ...BY_ID.get(206)!, teamId: 3, team: "T3" });
    expect(addBlockReason(transferOut(start(), 201), 206, lookup)).toBe("3 T3 players already");
    expect(addBlockReason(transferOut(start(), 205), 206, lookup)).toBe("4 T3 players already");
    // For one of the four, anybody else.
    expect(addBlockReason(transferOut(start(), 201), 207, lookup)).toBeNull();
  });

  it("has to sell two of five together, and one each of two full clubs", () => {
    const five = moved(5);
    expect(overLimitNote(FULL_SQUAD, five)).toMatch(/your next transfers have to take T3 back to 3 all at once: sell 2 from T3 together, because FPL won't confirm fewer\. Any beyond your free transfers cost 4 points each\.$/);
    expect(keepBlockReason(swap(start(), 201, 206, five), five)).toMatch(/4 T3 players/);
    expect(keepBlockReason(swap(swap(start(), 201, 206, five), 202, 207, five), five)).toBeNull();
    const two = moved(4);
    for (const id of [301, 302, 303, 304]) two.set(id, { ...BY_ID.get(id)!, teamId: 4, team: "T4" });
    expect(overLimitNote(FULL_SQUAD, two, true)).toBe("4 T3 and 4 T4 players: your next transfers have to sell 1 from T3 and 1 from T4 together.");
    expect(overLimitNote(FULL_SQUAD, moved(4), true)).toBe("4 T3 players: your next transfer has to sell one of them.");
    expect(overLimitNote(FULL_SQUAD, moved(3))).toBeNull();
  });

  it("still calls transfers wrong that put a fourth in", () => {
    // Only a link can plan this: the planner itself doesn't offer him.
    const lookup = moved(3);
    lookup.set(306, { ...BY_ID.get(306)!, teamId: 3, team: "T3" });
    const linked = { ...start(), transfers: [{ out: 301, in: 306 }] };
    expect(checkSquad(linked, lookup).issues.find((i) => i.code === "club-limit")).toMatchObject({ severity: "error", message: "4 players from T3: the limit is 3 per club." });
    expect(keepBlockReason(linked, lookup)).toMatch(/4 T3 players/);
  });

  it("goes through a share link whole, transfers and all", () => {
    const lookup = moved(5);
    const planned = swap(swap(start(), 201, 206, lookup), 202, 207, lookup);
    const { state, dropped } = decodePlannerState(encodePlannerState(planned, "2026-27"), lookup);
    expect(dropped).toBe(0);
    expect(state.squad).toEqual(planned.squad);
    expect(state.transfers).toEqual(planned.transfers);
  });

  it("follows a player to his new club in a squad saved before he moved", () => {
    // What is saved are ids and nothing about clubs, so the data's club is the only one there is.
    const saved = encodePlannerState({ ...start(), transfers: [] }, "2026-27");
    expect(saved).not.toMatch(/T\d/);
    const before = decodePlannerState(saved, BY_ID).state;
    const after = decodePlannerState(saved, moved(4)).state;
    expect(after).toEqual(before);
    expect(overLimitNote(resultingSquad(before), BY_ID)).toBeNull();
    expect(overLimitNote(resultingSquad(after), moved(4))).toMatch(/4 T3 players/);
    // The other way round: a player who left a club makes room there.
    const left = moved(3);
    left.set(206, { ...BY_ID.get(206)!, teamId: 3, team: "T3" });
    expect(addBlockReason(transferOut(before, 205), 206, left)).toBe("3 T3 players already");
    left.set(201, BY_ID.get(201)!);
    expect(addBlockReason(transferOut(before, 205), 206, left)).toBeNull();
  });
});

describe("planner links", () => {
  it("round-trips a squad with its XI and armband", () => {
    const s = swapPlayers(ready(), 402, 305, BY_ID); // 4-5-1
    const search = encodePlannerState(s);
    expect(search).toBe(
      "squad=101.102.201.202.203.204.205.301.302.303.304.305.401.402.403&bench=102.205.402.403&c=301&vc=401",
    );
    const { state, dropped } = decodePlannerState(search, BY_ID);
    expect(dropped).toBe(0);
    expect(state.squad).toEqual(s.squad);
    expect([...state.starters].sort()).toEqual([...s.starters].sort());
    expect([state.captain, state.vice]).toEqual([301, 401]);
    expect(state.mode).toBe("squad");
  });

  it("round-trips transfers, including an open one", () => {
    let s = startTransfers(ready(), BY_ID);
    s = addPlayer(transferOut(s, 301), 306, BY_ID);
    s = transferOut(s, 305); // a bench player, open
    s = { ...s, freeTransfers: 2, chip: "wildcard" };
    const search = encodePlannerState(s);
    expect(search).toContain("mode=transfers&out=301.305&in=306.0&ft=2&bank=85&chip=wc");
    const { state } = decodePlannerState(search, BY_ID);
    expect(state.transfers).toEqual(s.transfers);
    expect(state.starters.sort()).toEqual([...s.starters].sort());
    // 305 was on the bench, so the XI is still full.
    expect(activeStarters(state)).toHaveLength(11);
    expect(resultingSquad(state)).toHaveLength(14);
    expect([state.bank, state.freeTransfers, state.chip]).toEqual([85, 2, "wildcard"]);
  });

  it("keeps an open starter's XI place for his replacement", () => {
    const s = transferOut(startTransfers(ready(), BY_ID), 302);
    const { state } = decodePlannerState(encodePlannerState(s), BY_ID);
    expect(state.starters).toContain(302);
    expect(activeStarters(state)).toHaveLength(10);
    expect(addPlayer(state, 306, BY_ID).starters).toContain(306);
  });

  it("encodes an empty squad as nothing", () => {
    expect(encodePlannerState(EMPTY_STATE)).toBe("");
    expect(decodePlannerState("", BY_ID).state).toEqual(EMPTY_STATE);
  });

  it("drops what it can't trust", () => {
    const { state, dropped } = decodePlannerState(
      // unknown 999, duplicate 201, third goalkeeper 103, junk "x"
      "squad=101.102.103.201.201.999.x.301&c=999&vc=301",
      BY_ID,
    );
    expect(state.squad).toEqual([101, 102, 201, 301]);
    expect(dropped).toBe(3);
    expect(state.captain).toBeNull();
    expect(state.vice).toBe(301);
  });

  it("picks a default XI without a bench, or when the bench makes an impossible XI", () => {
    const squad = FULL_SQUAD.join(".");
    expect(decodePlannerState(`squad=${squad}`, BY_ID).state.starters).toEqual(defaultStarters(FULL_SQUAD, BY_ID));
    // A bench of the 4 forwards and midfielders would start both goalkeepers.
    const bad = decodePlannerState(`squad=${squad}&bench=401.402.403.305`, BY_ID).state;
    expect(isValidFormation(positionCounts(bad.starters, BY_ID))).toBe(true);
  });

  it("drops transfers that don't fit the squad", () => {
    const squad = FULL_SQUAD.join(".");
    const { state, dropped } = decodePlannerState(
      // 999 isn't in the squad; 206 (DEF) can't replace 301 (MID); 302's replacement is already in the squad.
      `squad=${squad}&mode=transfers&out=999.301.302&in=306.206.303&ft=9&bank=-5`,
      BY_ID,
    );
    expect(state.transfers).toEqual([
      { out: 301, in: null },
      { out: 302, in: null },
    ]);
    expect(dropped).toBe(3);
    expect(state.freeTransfers).toBe(1);
    expect(state.bank).toBe(0);
  });

  it("adds one player to the saved squad from an add link, or says why not", () => {
    expect(encodeAddLink(301, "2026-27")).toBe("add=301&s=2026-27");
    const partial = decodePlannerState("squad=101.201.301", BY_ID).state;
    const added = applyAddLink(encodeAddLink(302), partial, BY_ID)!;
    expect(added).toMatchObject({ id: 302, blocked: null });
    expect(added.state.squad).toEqual([101, 201, 301, 302]);

    const again = applyAddLink("add=301", partial, BY_ID)!;
    expect(again).toMatchObject({ id: 301, blocked: "In your squad" });
    expect(again.state).toBe(partial);

    expect(applyAddLink("add=999", partial, BY_ID)).toMatchObject({ id: 999, blocked: "Unknown player", state: partial });
    expect(applyAddLink("add=x", partial, BY_ID)).toMatchObject({ id: null, blocked: "Unknown player" });
    // A full squad has no room in squad mode.
    expect(applyAddLink("add=306", ready(), BY_ID)?.blocked).toMatch(/^You have 5 /);
    // Not an add link, or a squad link that wins over it.
    expect(applyAddLink("", partial, BY_ID)).toBeNull();
    expect(applyAddLink("squad=101&add=302", partial, BY_ID)).toBeNull();
  });

  it("ignores transfer parameters in squad mode", () => {
    const { state } = decodePlannerState(`squad=101&out=101&in=102&chip=fh&bank=50`, BY_ID);
    expect(state).toMatchObject({ mode: "squad", transfers: [], chip: "none", bank: 0 });
  });
});

// ─── Prices and filters ─────────────────────────────────────────────────────

describe("prices", () => {
  it("formats and parses tenths", () => {
    expect(formatTenths(55)).toBe("£5.5m");
    expect(formatTenths(1000)).toBe("£100.0m");
    expect(formatTenths(-3)).toBe("-£0.3m");
    expect(parseMillions("5.5")).toBe(55);
    expect(parseMillions("£0.3m")).toBe(3);
    expect(parseMillions("12")).toBe(120);
    expect(parseMillions("1.25")).toBeNull();
    expect(parseMillions("-1")).toBeNull();
    expect(parseMillions("")).toBeNull();
    // The bank input stops where a link's `bank` does: £100.0m.
    expect(parseBank("100.0")).toBe(MAX_BANK);
    expect(parseBank("100.1")).toBeNull();
    expect(parseBank("999.9")).toBeNull();
    expect(decodePlannerState(`squad=101&mode=transfers&bank=${MAX_BANK}`, BY_ID).state.bank).toBe(MAX_BANK);
    expect(decodePlannerState(`squad=101&mode=transfers&bank=${MAX_BANK + 1}`, BY_ID).state.bank).toBe(0);
  });
});

describe("filterPlayers", () => {
  const pool = [
    player(1, 3, 1, 100, { name: "Saka", fullName: "Bukayo Saka", points: 50, form: 5 }),
    player(2, 3, 2, 125, { name: "Salah", fullName: "Mohamed Salah", points: 80, form: 8 }),
    player(3, 2, 1, 60, { name: "Gabriel", fullName: "Gabriel dos Santos Magalhães", points: 50, form: 9 }),
    player(4, 4, 3, 80, { name: "Wood", fullName: "Chris Wood", points: 40, form: 3 }),
  ];
  const run = (f: Partial<typeof DEFAULT_FILTER>) =>
    filterPlayers(pool, { ...DEFAULT_FILTER, ...f }, matchesPlayerSearch).map((p) => p.id);

  it("sorts by points by default, then by id", () => {
    expect(run({})).toEqual([2, 1, 3, 4]);
  });

  it("filters by position, team, price and name, accents ignored", () => {
    expect(run({ position: 3 })).toEqual([2, 1]);
    expect(run({ teamId: 1 })).toEqual([1, 3]);
    expect(run({ maxPrice: 100 })).toEqual([1, 3, 4]);
    expect(run({ query: "magalhaes" })).toEqual([3]);
    expect(run({ query: "mohamed" })).toEqual([2]);
    expect(run({ sort: "form" })).toEqual([3, 2, 1, 4]);
    expect(run({ sort: "price" })).toEqual([2, 1, 4, 3]);
  });
});

// ─── Comparison ─────────────────────────────────────────────────────────────

describe("comparison math", () => {
  it("works out per-90 figures, blank under 90 minutes", () => {
    expect(per90(3, 270)).toBe(1);
    expect(per90(1.37, 450)).toBe(0.27);
    expect(per90(5, 89)).toBeNull();
    expect(per90(0, 90)).toBe(0);
  });

  it("works out points per £m", () => {
    expect(pointsPerMillion(50, 100)).toBe(5);
    expect(pointsPerMillion(47, 45)).toBe(10.4);
    expect(pointsPerMillion(10, 0)).toBeNull();
  });

  it("marks the best values, all of them on a tie", () => {
    expect(bestIndexes([1, 3, 2], "higher")).toEqual([1]);
    expect(bestIndexes([1, 3, 2], "lower")).toEqual([0]);
    expect(bestIndexes([3, 3, 2], "higher")).toEqual([0, 1]);
    expect(bestIndexes([2, 2], "higher")).toEqual([]); // all equal
    expect(bestIndexes([null, 2], "higher")).toEqual([]); // only one value
    expect(bestIndexes([null, 2, 1], "lower")).toEqual([2]);
    expect(bestIndexes([5, 1], null)).toEqual([]); // no better direction
  });

  it("sums fixtures and averages difficulty, a double counting twice and a blank as a 5", () => {
    const team: ToolTeam = {
      id: 1,
      short: "ARS",
      name: "Arsenal",
      fixtures: [
        [{ opponent: "CHE", home: true, difficulty: 4 }],
        [],
        [
          { opponent: "BUR", home: false, difficulty: 2 },
          { opponent: "LIV", home: true, difficulty: 5 },
        ],
      ],
    };
    expect(fixtureOutlook(team)).toEqual({ matches: 3, averageDifficulty: 4 });
    expect(fixtureOutlook({ ...team, fixtures: [[], []] })).toEqual({ matches: 0, averageDifficulty: null });
    expect(fixtureOutlook(undefined)).toEqual({ matches: 0, averageDifficulty: null });
  });

  it("builds one row per metric with the leaders marked", () => {
    const a = player(1, 3, 1, 100, { points: 60, minutes: 900, xg: 3, selected: 40 });
    const b = player(2, 3, 2, 80, { points: 40, minutes: 60, xg: 1, selected: 5 });
    const teams = new Map<number, ToolTeam>([
      [1, { id: 1, short: "A", name: "A", fixtures: [[{ opponent: "B", home: true, difficulty: 2 }]] }],
      [2, { id: 2, short: "B", name: "B", fixtures: [[{ opponent: "A", home: false, difficulty: 4 }]] }],
    ]);
    const rows = new Map(compareRows([a, b], teams).map((r) => [r.metric.id, r]));
    expect(rows.size).toBe(COMPARE_METRICS.length);
    expect(rows.get("price")!.best).toEqual([1]); // cheaper
    expect(rows.get("points")!.best).toEqual([0]);
    expect(rows.get("selected")!.best).toEqual([]); // ownership isn't better or worse
    expect(rows.get("ppm")!.values).toEqual([6, 5]);
    expect(rows.get("xg90")!.values).toEqual([0.3, null]); // b has under 90 minutes
    expect(rows.get("xg90")!.best).toEqual([]);
    expect(rows.get("difficulty")!.best).toEqual([0]);
    expect(rows.get("goals")!.best).toEqual([]); // 0 and 0
  });

  it("reads and writes the comparison link", () => {
    const known = new Map([1, 2, 3, 4, 5].map((id) => [id, true]));
    expect(decodeCompareIds("ids=3.1.3.99.2.4.5", known)).toEqual([3, 1, 2, 4]);
    expect(decodeCompareIds("", known)).toEqual([]);
    expect(encodeCompareIds([3, 1])).toBe("ids=3.1");
    expect(encodeCompareIds([])).toBe("");
  });
});

// ─── The data file, from the fixture snapshot ──────────────────────────────

describe("tools data file", () => {
  let snapshot: Snapshot;
  let data: ToolsData;
  let json: string;

  beforeAll(async () => {
    snapshot = (await buildFixtureSnapshot(new Date("2026-11-21T12:00:00Z"))).snapshot;
    json = JSON.stringify(buildToolsData(snapshot));
    data = decodeToolsData(JSON.parse(json));
  });

  it("covers the next six gameweeks from the next deadline", () => {
    const next = snapshot.bootstrap.events.find((e) => e.is_next)!.id;
    const last = Math.max(...snapshot.bootstrap.events.map((e) => e.id));
    expect(data.gameweeks[0]).toBe(next);
    expect(data.gameweeks).toEqual(upcomingGameweeks(snapshot.bootstrap.events));
    expect(data.gameweeks.length).toBe(Math.min(6, last - next + 1));
  });

  it("has nothing upcoming once the last deadline has passed", () => {
    const ended = snapshot.bootstrap.events.map((e) => ({ ...e, is_next: false, is_current: e.id === 38 }));
    expect(upcomingGameweeks(ended)).toEqual([]);
    const preseason = snapshot.bootstrap.events.map((e) => ({ ...e, is_next: e.id === 1, is_current: false }));
    expect(upcomingGameweeks(preseason)[0]).toBe(1);
  });

  it("keeps every player with the right numbers", () => {
    expect(data.players).toHaveLength(snapshot.bootstrap.elements.length);
    for (const e of snapshot.bootstrap.elements) {
      const p = data.byId.get(e.id)!;
      expect(p.teamId).toBe(e.team);
      expect(p.position).toBe(e.element_type);
      expect(p.price).toBe(e.now_cost);
      expect(p.points).toBe(e.total_points);
      expect(p.minutes).toBe(e.minutes);
      expect(p.form).toBe(Number(e.form));
      expect(p.selected).toBe(Number(e.selected_by_percent));
      expect(p.xgi).toBeCloseTo(Number(e.expected_goal_involvements), 2);
      expect(p.defensiveContribution).toBe(e.defensive_contribution);
      expect(p.team).toBe(snapshot.bootstrap.teams.find((t) => t.id === e.team)!.short_name);
      expect(p.availability?.status ?? null, `player ${e.id}`).toBe(
        e.status === "a" && (e.chance_of_playing_next_round ?? 100) === 100 ? null : p.availability!.status,
      );
      if (e.news) expect(p.availability?.news).toBe(e.news);
    }
  });

  it("matches the fixture matrix for every team", () => {
    for (const team of data.teams.values()) {
      expect(team.fixtures).toHaveLength(data.gameweeks.length);
      data.gameweeks.forEach((gw, i) => {
        const expected = snapshot.fixtures
          .filter((f) => f.event === gw && (f.team_h === team.id || f.team_a === team.id))
          .map((f) => (f.team_h === team.id ? f.team_h_difficulty : f.team_a_difficulty))
          .sort();
        expect(team.fixtures[i].map((f) => f.difficulty).sort(), `${team.short} GW${gw}`).toEqual(expected);
      });
    }
  });

  it("carries each player's transfers since the last deadline, in and out", () => {
    for (const e of snapshot.bootstrap.elements) {
      const p = data.byId.get(e.id)!;
      expect(p.transfersIn).toBe(e.transfers_in_event);
      expect(p.transfersOut).toBe(e.transfers_out_event);
    }
    expect(PLAYER_FIELDS.slice(-3)).toEqual(["transfersIn", "transfersOut", "recentMinutes"]);
  });

  it("counts minutes over each club's latest three finished matches, once every club has three", () => {
    expect(RECENT_MATCHES).toBe(3);
    expect(data.recentMatches).toBe(3);
    const minutes = recentMinutes(snapshot)!;
    // The recorded histories stop at Gameweek 3 though later results are in: only matches they hold count.
    const held = new Set(Object.values(snapshot.summaries).flatMap((x) => x.history.map((h) => h.fixture)));
    const over = snapshot.fixtures.filter((f) => (f.finished || f.finished_provisional) && held.has(f.id));
    expect(snapshot.fixtures.some((f) => f.finished && !held.has(f.id))).toBe(true);
    for (const e of snapshot.bootstrap.elements) {
      const latest = over
        .filter((f) => f.team_h === e.team || f.team_a === e.team)
        .sort((a, b) => b.kickoff_time!.localeCompare(a.kickoff_time!))
        .slice(0, 3)
        .map((f) => f.id);
      expect(latest).toHaveLength(3);
      const expected = (snapshot.summaries[String(e.id)]?.history ?? [])
        .filter((h) => latest.includes(h.fixture))
        .reduce((sum, h) => sum + h.minutes, 0);
      expect(minutes.get(e.id) ?? 0, `player ${e.id}`).toBe(expected);
      expect(expected).toBeLessThanOrEqual(270);
      expect(data.byId.get(e.id)!.recentMinutes).toBe(expected);
    }
    expect([...minutes.values()].some((m) => m === 270)).toBe(true);

    // Before every club has finished three, there is no figure for anyone.
    const early = structuredClone(snapshot);
    const club = early.bootstrap.teams[0].id;
    let kept = 0;
    early.fixtures = early.fixtures.map((f) =>
      (f.finished || f.finished_provisional) && held.has(f.id) && (f.team_h === club || f.team_a === club) && ++kept > 2
        ? { ...f, finished: false, finished_provisional: false }
        : f,
    );
    expect(recentMinutes(early)).toBeNull();
    const file = buildToolsData(early);
    expect(file).not.toHaveProperty("recentMatches");
    const decoded = decodeToolsData(JSON.parse(JSON.stringify(file)));
    expect(decoded.recentMatches).toBeNull();
    expect(decoded.players.every((p) => p.recentMinutes === undefined)).toBe(true);
  });

  it("records what each difficulty rating has meant in finished matches", () => {
    const finished = snapshot.fixtures.filter((f) => f.finished);
    const record = fixtureRecord(snapshot.fixtures);
    expect(record.reduce((sum, r) => sum + r[1], 0)).toBe(finished.length * 2);
    expect(record.reduce((sum, r) => sum + r[2], 0)).toBe(
      finished.reduce((sum, f) => sum + f.team_h_score! + f.team_a_score!, 0),
    );
    expect(record.map((r) => r[0])).toEqual([...record.map((r) => r[0])].sort((a, b) => a - b));
    for (const [difficulty, matches, , cleanSheets] of record) {
      const sides = finished.flatMap((f) => [
        [f.team_h_difficulty, f.team_a_score!],
        [f.team_a_difficulty, f.team_h_score!],
      ]);
      const mine = sides.filter(([d]) => d === difficulty);
      expect(matches).toBe(mine.length);
      expect(cleanSheets).toBe(mine.filter(([, conceded]) => conceded === 0).length);
    }
    expect(data.fixtureRecord).toEqual(
      record.map(([difficulty, matches, goalsFor, cleanSheets]) => ({ difficulty, matches, goalsFor, cleanSheets })),
    );
    // Nothing finished, nothing to say; a broken row is dropped when decoding.
    expect(fixtureRecord(snapshot.fixtures.map((f) => ({ ...f, finished: false })))).toEqual([]);
    expect(decodeToolsData({ ...JSON.parse(json), fixtureRecord: [[2, 0, 0, 0], [3, "x", 1, 1], [4, 10, 9, 2]] }).fixtureRecord).toEqual([
      { difficulty: 4, matches: 10, goalsFor: 9, cleanSheets: 2 },
    ]);
  });

  it("stays small: about 115 bytes a player", () => {
    const perPlayer = json.length / data.players.length;
    expect(perPlayer).toBeLessThan(130);
    // A full season has about 850 players: well under 150 KB.
    expect(perPlayer * 850).toBeLessThan(150_000);
  });

  it("names the season, since player ids change between seasons", () => {
    expect(data.season).toMatch(/^\d{4}-\d{2}$/);
  });

  it("leaves out elements that aren't a squad position (managers, type 5), and skips bad rows when decoding", () => {
    const withManager = structuredClone(snapshot);
    withManager.bootstrap.elements.push({ ...withManager.bootstrap.elements[0], id: 99999, element_type: 5 });
    const file = buildToolsData(withManager);
    expect(file.players.map((p) => p[0])).not.toContain(99999);
    expect(file.players).toHaveLength(snapshot.bootstrap.elements.length);

    // A file that does hold one (say, from a newer build) decodes without it.
    const bad = JSON.parse(json);
    bad.players.push([99999, "Boss", "", bad.players[0][3], 5, 50, 0, 0, 0, 0, 0]);
    const decoded = decodeToolsData(bad);
    expect(decoded.byId.has(99999)).toBe(false);
    expect(decoded.players).toHaveLength(data.players.length);
  });

  it("puts the season in share links, and spots a link from another season", () => {
    const s = { ...EMPTY_STATE, squad: [101, 201] };
    const search = encodePlannerState(s, data.season);
    expect(search).toContain(`s=${data.season}`);
    expect(linkSeason(search)).toBe(data.season);
    expect(isOtherSeason(search, data.season)).toBe(false);
    expect(isOtherSeason(search, "2027-28")).toBe(true);
    // Links made before seasons were added are taken as current.
    expect(isOtherSeason("squad=1.2", data.season)).toBe(false);
    expect(encodeCompareIds([1, 2], data.season)).toBe(`ids=1.2&s=${data.season}`);
    expect(isOtherSeason(encodeCompareIds([1, 2], "2025-26"), data.season)).toBe(true);
    // The season doesn't change what a link decodes to.
    expect(decodePlannerState(search, BY_ID).state).toEqual(decodePlannerState(encodePlannerState(s), BY_ID).state);
  });

  it("rejects a file of another version", () => {
    expect(() => decodeToolsData({ ...JSON.parse(json), v: 2 })).toThrow(/version/);
    expect(() => decodeToolsData(null)).toThrow();
  });

  it("carries the model's expected points when given its run, and reads a file without them as before", () => {
    // The recorded season stops three gameweeks on, so the three after those are the same fixtures played again.
    const longer = { ...snapshot, fixtures: [...snapshot.fixtures, ...snapshot.fixtures.filter((f) => (f.event ?? 0) >= data.gameweeks[0]).map((f) => ({ ...f, id: f.id + 1000, event: f.event! + 3 }))] };
    expect(buildToolsData(snapshot, null, projectSnapshot(snapshot)!).projections?.further).toBeUndefined();
    const run = projectSnapshot(longer)!;
    const file = JSON.parse(JSON.stringify(buildToolsData(longer, null, run)));
    expect(file.projections.gameweek).toBe(data.gameweeks[0]);
    expect(file.projections.model).toBe(PROJECTION_MODEL);
    const withFigures = decodeToolsData(file);
    // The fourth to sixth gameweeks ride along for the planner's longer look, in no published figure.
    const further = { gameweeks: run.further, weights: LONG_HORIZON_WEIGHTS.slice(run.gameweeks.length, run.gameweeks.length + run.further.length) };
    expect(run.further.length).toBeGreaterThan(0);
    expect(withFigures.projections).toEqual({ model: PROJECTION_MODEL, gameweek: run.gameweek, gameweeks: run.gameweeks, weights: HORIZON_WEIGHTS.slice(0, run.gameweeks.length), further });
    // The same figures as /projections.json, for every player the tools list.
    for (const p of run.players) {
      const published = publish(p);
      const tool = withFigures.byId.get(p.id);
      if (!tool) continue;
      expect(tool.xp).toBe(published.points);
      expect(tool.xp3).toBe(published.points3);
      // Gameweek by gameweek, unweighted: weighted and added up they are the three-gameweek figure, to the rounding.
      expect(tool.xpWeeks).toHaveLength(run.gameweeks.length);
      expect(tool.xpWeeks![0]).toBe(published.points);
      expect(Math.abs(tool.xpWeeks!.reduce((sum, x, w) => sum + HORIZON_WEIGHTS[w] * x, 0) - published.points3)).toBeLessThan(0.02);
      if (published.points > 0 || published.points3 > 0) expect(tool.startChance).toBe(published.startChance);
      expect(tool.xpFurther).toHaveLength(run.further.length);
      if (tool.xp || tool.xp3 || tool.xpFurther!.some((x) => x > 0)) expect(tool.xpFurther).toEqual(p.further.map((week) => Math.round(week.points * 100) / 100));
    }
    // A file that stops at three gameweeks, as every file did before: nothing else reads differently.
    const three = structuredClone(file);
    delete three.projections.further;
    for (const row of three.projections.players) row.length = 6;
    const short = decodeToolsData(three);
    expect(short.projections).toEqual({ model: PROJECTION_MODEL, gameweek: run.gameweek, gameweeks: run.gameweeks, weights: HORIZON_WEIGHTS.slice(0, run.gameweeks.length) });
    expect(short.players).toEqual(withFigures.players.map((p) => ({ ...p, xpFurther: undefined })));
    // A row short of a further gameweek: the further ones are dropped for everyone, the rest stays.
    const torn = structuredClone(file);
    torn.projections.players[0].length = 7;
    expect(decodeToolsData(torn).projections?.further).toBeUndefined();
    expect(decodeToolsData(torn).players[0].xpWeeks).toBeDefined();
    expect(withFigures.players.some((p) => (p.xp ?? 0) > 3)).toBe(true);

    // A file from before the later gameweeks were added, as the deadline archive has: the rest reads the same.
    const older = structuredClone(file);
    delete older.projections.weights;
    for (const row of older.projections.players) row.length = 4;
    const before = decodeToolsData(older);
    expect(before.projections).toEqual({ model: PROJECTION_MODEL, gameweek: run.gameweek, gameweeks: run.gameweeks });
    expect(before.players).toEqual(withFigures.players.map((p) => ({ ...p, xpWeeks: undefined, xpFurther: undefined })));

    // An older file, or one built when no gameweek was next: no figures, and nothing else changes.
    expect(data.projections).toBeNull();
    expect(data.players.every((p) => p.xp === undefined && p.xp3 === undefined && p.startChance === undefined)).toBe(true);
    expect(buildToolsData(snapshot, null, null)).toEqual(JSON.parse(json));
    // A run for another gameweek than the fixtures start at is left out, and a broken block reads as none.
    expect(buildToolsData(snapshot, null, { ...run, gameweek: run.gameweek + 1 }).projections).toBeUndefined();
    expect(decodeToolsData({ ...file, projections: { gameweek: "x", players: [] } }).projections).toBeNull();
    expect(decodeToolsData({ ...file, projections: { ...file.projections, players: [["a"]] } }).projections).toBeNull();
  });
});

// ─── Expected points ────────────────────────────────────────────────────────

describe("expectedTotal", () => {
  /** Every player expected to score his id's last digit (P301: 1), and to start, unless set otherwise. */
  const lookup = (over: Record<number, { xp?: number; startChance?: number | null }> = {}) =>
    new Map(POOL.map((p) => [p.id, { xp: p.id % 10, startChance: 0.9, ...over[p.id] }]));
  // 4-4-2: 101; 201 to 204; 301 to 304; 401, 402. Bench: 102, 205, 305, 403. Captain 301.
  const xi = 1 + (1 + 2 + 3 + 4) + (1 + 2 + 3 + 4) + (1 + 2);
  const bench = 2 + 5 + 5 + 3;

  it("adds up the XI with the captain counted twice", () => {
    const total = expectedTotal(ready(), lookup())!;
    expect(total.points).toBe(xi + 1);
    expect(total).toMatchObject({ players: 11, captain: 1, captainTimes: 2, bench, doubts: [] });
  });

  it("follows the captain, the bench and a transfer", () => {
    const s = ready();
    expect(expectedTotal(setCaptain(s, 304), lookup())!.points).toBe(xi + 4);
    // 305 (5) starts for 301 (1), who was captain: nobody's points count twice until one is named.
    const swapped = swapPlayers(s, 301, 305, BY_ID);
    expect(swapped.captain).not.toBe(301);
    expect(expectedTotal({ ...swapped, captain: null }, lookup())).toMatchObject({ points: xi - 1 + 5, captain: null, captainTimes: 1 });
    // Selling a starter leaves a gap worth nothing until his replacement comes in.
    const selling = transferOut(startTransfers(s, BY_ID), 304);
    expect(expectedTotal(selling, lookup())).toMatchObject({ points: xi + 1 - 4, players: 10 });
    const bought = addPlayer(selling, 308, BY_ID);
    expect(expectedTotal(bought, lookup())).toMatchObject({ points: xi + 1 - 4 + 8, players: 11 });
  });

  it("counts the captain three times on a Triple Captain and the bench on a Bench Boost", () => {
    const s = startTransfers(ready(), BY_ID);
    expect(expectedTotal({ ...s, chip: "triple" }, lookup())).toMatchObject({ points: xi + 2, captainTimes: 3 });
    expect(expectedTotal({ ...s, chip: "bench" }, lookup())).toMatchObject({ points: xi + 1 + bench, players: 15, captainTimes: 2 });
    expect(expectedTotal({ ...s, chip: "wildcard" }, lookup())!.points).toBe(xi + 1);
  });

  it("lists starters with a low start chance, but not a blank or a bench player", () => {
    const total = expectedTotal(ready(), lookup({ 202: { startChance: 0.59 }, 303: { startChance: 0.6 }, 401: { startChance: null, xp: 0 }, 205: { startChance: 0.1 } }))!;
    expect(total.doubts).toEqual([202]);
    expect(LOW_START_CHANCE).toBe(0.6);
  });

  it("is null without projections, and counts a player the model left out as nothing", () => {
    expect(expectedTotal(ready(), BY_ID)).toBeNull();
    expect(expectedTotal({ ...EMPTY_STATE }, lookup())).toBeNull();
    const partly = new Map<number, { xp?: number }>([[301, { xp: 4 }]]);
    expect(expectedTotal(ready(), partly)!.points).toBe(8);
  });

  it("names what the weighted figure covers", () => {
    expect(horizonLabel([18, 19, 20])).toBe("the next 3 gameweeks");
    expect(horizonLabel([38])).toBe("the next gameweek");
  });
});

describe("the planner's chips", () => {
  it("only a Wildcard and a Free Hit make transfers free", () => {
    expect(transferHitCost(3, 1, "triple")).toBe(8);
    expect(transferHitCost(3, 1, "bench")).toBe(8);
    expect(chipFreesTransfers("freehit")).toBe(true);
    expect(chipFreesTransfers("none")).toBe(false);
  });

  it("keeps a Triple Captain and a Bench Boost in a share link", () => {
    for (const chip of ["triple", "bench", "wildcard", "freehit"] as const) {
      const s = { ...startTransfers(ready(), BY_ID), chip };
      expect(decodePlannerState(encodePlannerState(s), BY_ID).state.chip).toBe(chip);
    }
  });

  it("sorts the player list by expected points, with players that have none last", () => {
    const players = [player(301, 3, 11, 70, { xp: 2.5, xp3: 9 }), player(302, 3, 12, 70, { xp: 6.1, xp3: 8 }), player(303, 3, 13, 70)];
    const order = (sort: "xp" | "xp3") => filterPlayers(players, { ...DEFAULT_FILTER, sort }, () => true).map((p) => p.id);
    expect(order("xp")).toEqual([302, 301, 303]);
    expect(order("xp3")).toEqual([301, 302, 303]);
  });
});
