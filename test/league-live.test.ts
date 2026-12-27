import { describe, expect, it } from "vitest";
import type { GameweekFacts, PlayerState } from "../src/lib/stats/auto-subs";
import { decodeHistories, type TeamHistoryFile, type WeekTuple } from "../src/lib/stats/league-history";
import { cheerFor, cheerLines, cheerSubject, EVENT_POINTS, liveLeague, placeWords, swingBrief, swingWords, type LeagueSeasons } from "../src/lib/stats/league-live";
import { ASSIST_POINTS, CLEAN_SHEET_POINTS, GOAL_POINTS } from "../src/lib/stats/projections/constants";
import { liveTeams, type RivalPick, type RivalTeam } from "../src/lib/stats/rivals";
import type { PositionId } from "../src/lib/stats/tools";

// Ids say the position: 100s goalkeepers, 200s defenders, 300s midfielders, 400s forwards.
const position = (id: number) => Math.floor(id / 100) as PositionId;
const GW = 5;

const factsOf = (out: readonly number[] = [], left: readonly number[] = [], playing: readonly number[] = []): GameweekFacts => ({
  state: (id): PlayerState => (out.includes(id) ? "out" : left.includes(id) ? "pending" : "played"),
  left: (id) => left.includes(id) || playing.includes(id),
  playing: (id) => playing.includes(id),
  cleanSheet: (id) => left.includes(id) || playing.includes(id),
  canKeep: (id) => left.includes(id) || playing.includes(id),
  inPlay: true,
  over: left.length === 0 && playing.length === 0,
});

const team = (entry: number, name: string, eleven: number[], bench: number[], captain: number, extra: Partial<RivalTeam> = {}): RivalTeam => {
  const chip = extra.chip ?? null;
  return {
    entry,
    team: name,
    rank: entry,
    total: 9999, // FPL's own total: never used for the live table.
    chip,
    picks: [...eleven.map((id): RivalPick => [id, id === captain ? (chip === "3xc" ? 3 : 2) : 1]), ...bench.map((id): RivalPick => [id, chip === "bboost" ? 1 : 0])],
    ...extra,
  };
};
/** Season totals by gameweek, as FPL's history gives them. */
const history = (entry: number, totals: Record<number, number>): TeamHistoryFile => ({
  entry,
  weeks: Object.entries(totals).map(([gw, total]): WeekTuple => [Number(gw), 0, 0, total, 0, 0, null]),
  chips: [],
});
const seasonsOf = (files: TeamHistoryFile[], from: number): LeagueSeasons => ({ teams: [...decodeHistories({ teams: files }).values()].map((h) => ({ history: h })), from });

describe("the live table", () => {
  // A made-up Gameweek 5 that is over, in a league that began in Gameweek 3.
  const points = new Map([[101, 3], [102, 2], [201, 6], [202, 2], [203, 1], [204, 2], [205, 1], [301, 10], [303, 5], [304, 2], [305, 7], [402, 8], [403, 9]]);
  // 302 and 401 never left the bench of their clubs.
  const facts = factsOf([302, 401]);
  // Captain 401 didn't play: the armband goes to 301, and 205 and 305 come on. A 4-point hit.
  const you = team(1, "You", [101, 201, 202, 203, 204, 301, 302, 303, 304, 401, 402], [102, 205, 305, 403], 401, { vice: 301, cost: 4 });
  // A Bench Boost: all fifteen count and nobody comes on.
  const boost = team(2, "Boost", [101, 201, 202, 203, 301, 302, 303, 304, 305, 401, 402], [102, 204, 205, 403], 402, { vice: 301, chip: "bboost" });
  // A Triple Captain who played, and a team that joined in Gameweek 4.
  const triple = team(3, "Triple", [101, 201, 202, 203, 204, 301, 302, 303, 304, 401, 402], [102, 205, 305, 403], 301, { vice: 402, chip: "3xc" });
  const answer = { gameweek: GW, you, rivals: [boost, triple] };
  const seasons = seasonsOf(
    [
      // Gameweek 5's own row is there already, half counted by FPL: it must not be used.
      history(1, { 1: 50, 2: 110, 3: 170, 4: 230, 5: 250 }),
      history(2, { 1: 60, 2: 100, 3: 180, 4: 250, 5: 251 }),
      history(3, { 4: 55, 5: 60 }),
    ],
    3,
  );

  it("adds the gameweek to each team's league total before it, ending on FPL's own totals", () => {
    const { rows, totals, unread } = liveLeague(answer, points, facts, position, seasons);
    expect(totals).toBe(true);
    expect(unread).toBe(0);
    // What FPL's table would show once the gameweek is settled, worked out by hand:
    // You: 49 from the nine who played (301 doubled) + 1 + 7 from the bench - 4 = 53, on 230 - 110.
    // Boost: 66 from all fifteen (402 doubled), on 250 - 100.
    // Triple: 67 (301 tripled, 205 and 305 on), on 55.
    expect(rows.map((r) => [r.team, r.points, r.before, r.total, r.place, r.was, r.moved])).toEqual([
      ["Boost", 66, 150, 216, 1, 1, 0],
      ["You", 53, 120, 173, 2, 2, 0],
      ["Triple", 67, 55, 122, 3, 3, 0],
    ]);
  });

  it("shows what was projected, the captain and the chip", () => {
    const { rows } = liveLeague(answer, points, facts, position, seasons);
    const mine = rows.find((r) => r.yours)!;
    expect(mine.subs).toEqual([{ out: 302, in: 205, waiting: false }, { out: 401, in: 305, waiting: false }]);
    expect(mine.armband).toEqual({ from: 401, to: 301, waiting: false });
    expect(mine.captain).toEqual({ id: 301, points: 10, times: 2, vice: true });
    expect(mine.cost).toBe(4);
    const [first, , last] = rows;
    expect(first).toMatchObject({ chip: "bboost", subs: [], armband: null, captain: { id: 402, points: 8, times: 2, vice: false } });
    expect(last).toMatchObject({ chip: "3xc", captain: { id: 301, points: 10, times: 3 } });
    expect(rows.every((r) => r.left === 0 && r.playing === 0)).toBe(true);
  });

  it("counts FPL's own substitutions once", () => {
    // The same team after FPL has made them: the players have swapped places and the armband has moved.
    const made = team(1, "You", [101, 201, 202, 203, 204, 301, 205, 303, 304, 305, 402], [102, 302, 401, 403], 301, { vice: 301, cost: 4, subs: [[205, 302], [305, 401]] });
    const { rows } = liveLeague({ ...answer, you: made }, points, facts, position, seasons);
    expect(rows.find((r) => r.yours)).toMatchObject({ points: 53, total: 173, subs: [], armband: null, fpl: true });
  });

  it("says the vice-captain has the armband once FPL has passed it, too", () => {
    const passed = { ...answer.you, vice: 302, picks: answer.you.picks.map(([id, m]): RivalPick => [id, id === 302 ? 2 : Math.min(m, 1)]) };
    const { rows } = liveLeague({ ...answer, you: passed }, points, factsOf(), position, seasons);
    expect(rows.find((r) => r.yours)).toMatchObject({ armband: null, captain: { id: 302, vice: true } });
  });

  it("is liveTeams' own sum when there is nothing to project", () => {
    const nobodyOut = factsOf();
    const { rows } = liveLeague(answer, points, nobodyOut, position, seasons);
    for (const row of liveTeams(answer, points)) expect(rows.find((r) => r.entry === row.entry)!.points).toBe(row.points);
  });

  it("re-ranks as points come in, and says how far each team has moved", () => {
    // Mid-gameweek: Triple's captain has 30 and the others' players haven't started.
    const early = new Map([[301, 40]]);
    const waiting = factsOf([], [101, 201, 202, 203, 204, 303, 304, 402, 205, 305, 403, 102, 302, 401]);
    const level = seasonsOf([history(1, { 4: 100 }), history(2, { 4: 110 }), history(3, { 4: 60 })], 1);
    const { rows } = liveLeague(answer, early, waiting, position, level);
    // You 100 + 40 - 4 = 136, Boost 110 + 40 = 150, Triple 60 + 120 = 180.
    expect(rows.map((r) => [r.team, r.total, r.place, r.was, r.moved])).toEqual([
      ["Triple", 180, 1, 3, 2],
      ["Boost", 150, 2, 1, -1],
      ["You", 136, 3, 2, -1],
    ]);
    expect(rows.map((r) => r.left)).toEqual([10, 14, 10]);
    expect(rows.every((r) => r.subs.length === 0)).toBe(true);
  });

  it("gives level teams the same place, the visitor first", () => {
    const flat = seasonsOf([history(1, { 4: 104 }), history(2, { 4: 100 }), history(3, { 4: 100 })], 1);
    const none = new Map<number, number>();
    const { rows } = liveLeague(answer, none, factsOf(), position, flat);
    // The 4-point hit brings the visitor level with the other two.
    expect(rows.map((r) => [r.team, r.total, r.place, r.was, r.moved])).toEqual([
      ["You", 100, 1, 1, 0],
      ["Boost", 100, 1, 2, 1],
      ["Triple", 100, 1, 2, 1],
    ]);
  });

  it("starts a league's first gameweek, and a team's, from nothing", () => {
    const first = seasonsOf([history(1, { 1: 50, 4: 230, 5: 240 }), history(2, { 5: 3 }), history(3, { 4: 500, 5: 520 })], GW);
    const { rows } = liveLeague(answer, points, facts, position, first);
    expect(rows.map((r) => r.before)).toEqual([0, 0, 0]);
    expect(rows.map((r) => r.team)).toEqual(["Triple", "Boost", "You"]);
  });

  it("lists a team whose season couldn't be read last, without a total", () => {
    const partial = seasonsOf([history(1, { 4: 100 }), history(3, { 4: 60 })], 1);
    const { rows, totals, unread } = liveLeague(answer, points, facts, position, partial);
    expect(totals).toBe(true);
    expect(unread).toBe(1);
    expect(rows.map((r) => [r.team, r.total, r.place, r.moved])).toEqual([
      ["You", 153, 1, 0],
      ["Triple", 127, 2, 0],
      ["Boost", null, null, null],
    ]);
    expect(rows[2].points).toBe(66);
  });

  it("orders by the gameweek's points when no season was read", () => {
    for (const none of [null, seasonsOf([], 1)]) {
      const { rows, totals, unread } = liveLeague(answer, points, facts, position, none);
      expect(totals).toBe(false);
      expect(unread).toBe(3);
      expect(rows.map((r) => [r.team, r.points, r.total, r.place, r.was])).toEqual([
        ["Triple", 67, null, 1, null],
        ["Boost", 66, null, 2, null],
        ["You", 53, null, 3, null],
      ]);
    }
  });

  it("holds for a league of twenty", () => {
    const pool = [101, 102, ...[1, 2, 3, 4, 5, 6, 7].map((n) => 200 + n), ...[1, 2, 3, 4, 5, 6, 7].map((n) => 300 + n), ...[1, 2, 3, 4, 5].map((n) => 400 + n)];
    const scores = new Map(pool.map((id, i) => [id, (i * 7) % 13]));
    const out = [203, 305, 402];
    const teams = Array.from({ length: 20 }, (_, i) => {
      const pick = (from: number, n: number) => Array.from({ length: n }, (_, k) => from + 1 + ((i + k) % (from === 400 ? 5 : 7)));
      const [d, m, f] = [pick(200, 5), pick(300, 5), pick(400, 3)];
      const eleven = [101, ...d.slice(0, 4), ...m.slice(0, 4), ...f.slice(0, 2)];
      return team(i + 1, `Team ${i + 1}`, eleven, [102, d[4], m[4], f[2]], eleven[1 + (i % 10)], { vice: eleven[1 + ((i + 1) % 10)], cost: i % 5 === 0 ? 4 : 0 });
    });
    const files = teams.filter((t) => t.entry % 4 !== 0).map((t) => history(t.entry, { 4: 1000 - t.entry * 3 }));
    const { rows, unread } = liveLeague({ gameweek: GW, you: teams[7], rivals: teams.filter((_, i) => i !== 7) }, scores, factsOf(out), position, seasonsOf(files, 1));
    expect(rows).toHaveLength(20);
    expect(unread).toBe(5);
    expect(rows.filter((r) => r.yours).map((r) => r.entry)).toEqual([8]);
    const ranked = rows.filter((r) => r.total !== null);
    expect(rows.slice(15).every((r) => r.total === null && r.place === null)).toBe(true);
    for (const [i, row] of ranked.entries()) {
      expect(row.total).toBe(row.before! + row.points);
      expect(row.place).toBe(1 + ranked.filter((o) => o.total! > row.total!).length);
      expect(row.moved).toBe(row.was! - row.place!);
      if (i > 0) expect(ranked[i - 1].total!).toBeGreaterThanOrEqual(row.total!);
      // Eleven players count, whoever came on, and nobody absent is the captain.
      expect(row.captain === null || !out.includes(row.captain.id)).toBe(true);
    }
  });
});

describe("who to cheer for", () => {
  const eleven = [101, 201, 202, 203, 204, 301, 302, 303, 304, 401, 402];
  const bench = [102, 205, 305, 403];
  // A player's club is his id's last digit: 101, 201 and 301 play for club 1.
  const club = (id: number) => id % 100;
  // You have 403 up front where the others have 401; Dave captains 301, you and Sam captain 402.
  const you = team(1, "You", [...eleven.slice(0, 9), 403, 402], [102, 205, 305, 401], 402);
  const dave = team(2, "Dave", eleven, bench, 301);
  const sam = team(3, "Sam", [...eleven.slice(0, 9), 403, 402], [102, 205, 305, 401], 402);
  const answer = { you, rivals: [dave, sam] };
  const goal = (name: string) => cheerSubject("goal", name);

  it("takes the points per event from the site's scoring rules", () => {
    expect(EVENT_POINTS.goal).toBe(GOAL_POINTS);
    expect(EVENT_POINTS.cleanSheet).toBe(CLEAN_SHEET_POINTS);
    expect(Object.values(EVENT_POINTS.assist)).toEqual([ASSIST_POINTS, ASSIST_POINTS, ASSIST_POINTS, ASSIST_POINTS]);
  });

  it("ranks the goals still possible by what they do to the gaps, each way", () => {
    const everyone = [...eleven, ...bench];
    const { cheer, fear, left, against } = cheerFor(answer, factsOf([], everyone, [402]), position, club);
    expect(left).toBe(12);
    expect(against).toBeNull();
    // 402: you twice, Dave once: a goal is 4 on Dave. 403: you once, Dave not at all: 4 on Dave too. 402 is playing, so first.
    expect(cheer.map((l) => [l.key, l.total, l.playing, l.yours, l.role])).toEqual([
      ["goal-402", 4, true, 2, "captain"],
      ["goal-403", 4, false, 1, "yours"],
    ]);
    expect(cheer[1].swings).toEqual([
      { entry: 2, team: "Dave", points: 4 },
      { entry: 3, team: "Sam", points: 0 },
    ]);
    // 301 is Dave's captain: a goal costs 5. 401 is Dave's alone: 4.
    // His armband also doubles 301's point for club 1's clean sheet: 1 against you.
    expect(fear.map((l) => [l.key, l.total, l.role])).toEqual([
      ["goal-301", -5, "yours"],
      ["goal-401", -4, "none"],
      ["sheet-1", -1, "none"],
    ]);
    expect(swingWords(goal("Haaland"), cheer[1].swings)).toBe("A Haaland goal gains you 4 on Dave and costs you nothing against Sam.");
    expect(swingWords(goal("Salah"), fear[0].swings)).toBe("A Salah goal costs you 5 against Dave and gains you nothing on Sam.");
    // No table was given, so nothing is said about places.
    expect(cheer[0].place).toBeNull();
  });

  it("leaves out players whose matches are over, and uses the teams as projected", () => {
    // 402 has played. 302 didn't, so each team's first substitute comes on if he plays: 205 for all three.
    const { cheer, fear, left } = cheerFor(answer, factsOf([302], [403, 401, 205], []), position, club);
    expect(cheer.map((l) => l.key)).toEqual(["goal-403"]);
    expect(fear.map((l) => l.key)).toEqual(["goal-401"]);
    // 205 counts for everyone alike, so he is left to play and moves nothing.
    expect(left).toBe(3);
  });

  it("says who has the visitor's armband, and how", () => {
    const everyone = [...eleven, ...bench];
    const role = (mine: RivalTeam, facts: GameweekFacts, id: number) => cheerLines({ you: mine, rivals: [dave] }, facts, position, club).lines.find((l) => l.key === `goal-${id}`)!;
    expect(role(team(1, "You", eleven, bench, 402, { chip: "3xc" }), factsOf([], everyone), 402)).toMatchObject({ role: "triple", yours: 3 });
    // The captain never played: the vice-captain has the armband, and a Triple Captain's goes with it.
    const passed = factsOf([402], everyone.filter((id) => id !== 402));
    expect(role(team(1, "You", eleven, bench, 402, { vice: 303 }), passed, 303)).toMatchObject({ role: "vice", yours: 2 });
    expect(role(team(1, "You", eleven, bench, 402, { vice: 303, chip: "3xc" }), passed, 303)).toMatchObject({ role: "triple", yours: 3 });
    // While the captain may still play, the vice-captain counts once.
    expect(role(team(1, "You", eleven, bench, 402, { vice: 303 }), factsOf([], everyone), 303)).toMatchObject({ role: "yours", yours: 1 });
    // On the bench he counts for nothing, and with a Bench Boost once.
    const benched: [number[], number[]] = [eleven.map((id) => (id === 304 ? 305 : id)), [102, 205, 304, 403]];
    expect(role(team(1, "You", ...benched, 402), factsOf([], everyone), 304)).toMatchObject({ role: "none", yours: 0 });
    expect(role(team(1, "You", ...benched, 402, { chip: "bboost" }), factsOf([], everyone), 304)).toMatchObject({ role: "yours", yours: 1 });
  });

  describe("a clean sheet", () => {
    // Club 1 has a goalkeeper (101), a defender (201) and a midfielder (301). You captain the defender;
    // Dave has the goalkeeper and the midfielder, and Sam all three.
    const mine = team(1, "You", [102, 201, 202, 203, 204, 302, 303, 304, 305, 401, 402], [103, 205, 306, 403], 201);
    const his = team(2, "Dave", [101, 202, 203, 204, 205, 301, 303, 304, 305, 401, 402], [103, 206, 306, 403], 402);
    const hers = team(3, "Sam", [101, 201, 202, 203, 204, 301, 303, 304, 305, 401, 402], [103, 205, 306, 403], 402);
    const league = { you: mine, rivals: [his, hers] };
    const sheet = (facts: GameweekFacts) => cheerLines(league, facts, position, club).lines.find((l) => l.key === "sheet-1");

    it("is one line for the whole club: everyone's goalkeeper, defenders and midfielders together", () => {
      const line = sheet(factsOf([], [101, 201, 301]))!;
      // You: the captained defender, 2 x 4 = 8. Dave: 4 + 1 = 5. Sam: 4 + 4 + 1 = 9.
      expect(line).toMatchObject({ kind: "cleanSheet", players: [201, 101, 301], club: 1, yours: 1, total: 2 });
      expect(line.swings.map((s) => s.points)).toEqual([3, -1]);
      expect(swingWords(cheerSubject("cleanSheet", "ARS"), line.swings)).toBe("A clean sheet for ARS gains you 3 on Dave and costs you 1 against Sam.");
    });

    it("never lists a defender and his goalkeeper as two lines that disagree", () => {
      const { lines } = cheerLines(league, factsOf([], [101, 201, 301]), position, club);
      expect(lines.filter((l) => l.kind === "cleanSheet" && l.club === 1)).toHaveLength(1);
      // The midfielder's goal is its own line; a defender's or goalkeeper's goal is not listed.
      expect(lines.filter((l) => l.kind === "goal").map((l) => l.key)).toEqual(["goal-301"]);
    });

    it("counts only the players who can still earn it, and goes once none can", () => {
      // The goalkeeper already has his clean sheet's points (or can no longer play 60 minutes): only the other two are counted.
      const facts = (keep: number[]): GameweekFacts => ({ ...factsOf([], [], [101, 201, 301]), canKeep: (id) => keep.includes(id) });
      expect(sheet(facts([201, 301]))).toMatchObject({ players: [201, 301], total: 10 });
      expect(sheet(facts([201, 301]))!.swings.map((s) => s.points)).toEqual([7, 3]);
      expect(sheet(facts([]))).toBeUndefined();
    });

    it("leaves forwards out, and a player whose club isn't known", () => {
      const line = cheerLines(league, factsOf([], [101, 201, 301, 401]), position, (id) => (id === 101 ? undefined : club(id))).lines.find((l) => l.key === "sheet-1")!;
      expect(line.players).toEqual([201, 301]);
    });
  });

  describe("against one rival", () => {
    const everyone = [...eleven, ...bench];
    const facts = factsOf([], everyone, [402]);

    it("ranks by the gap to them alone", () => {
      const { cheer, fear, against } = cheerFor(answer, facts, position, club, { against: 3 });
      // You and Sam have the same team: nothing moves that gap.
      expect(against).toEqual({ entry: 3, team: "Sam" });
      expect([cheer, fear]).toEqual([[], []]);
      const dave = cheerFor(answer, facts, position, club, { against: 2 });
      expect(dave.cheer.map((l) => [l.key, l.total])).toEqual([["goal-402", 4], ["goal-403", 4]]);
      expect(dave.cheer[0].swings).toEqual([{ entry: 2, team: "Dave", points: 4 }]);
      expect(swingWords(goal("Haaland"), dave.cheer[0].swings)).toBe("A Haaland goal gains you 4 on Dave.");
    });

    it("means the whole league for anyone who isn't in it", () => {
      expect(cheerFor(answer, facts, position, club, { against: 99 })).toEqual(cheerFor(answer, facts, position, club));
    });
  });

  describe("the visitor's place", () => {
    const everyone = [...eleven, ...bench];
    const facts = factsOf([], everyone);
    const none = new Map<number, number>();
    const table = (totals: Record<number, number>, entries = [1, 2, 3]) =>
      liveLeague({ ...answer, gameweek: GW }, none, facts, position, seasonsOf(entries.map((entry) => history(entry, { 4: totals[entry] })), 1));
    const line = (league: ReturnType<typeof table>, key: string) => cheerLines(answer, facts, position, club, league).lines.find((l) => l.key === key)!;

    it("is the live table's now, and with the event on top", () => {
      // Dave leads you by 3. A 403 goal is 4 on him: you go top. Sam is level with you and has 403 too.
      const league = table({ 1: 100, 2: 103, 3: 100 });
      expect(line(league, "goal-403").place).toEqual({ from: 2, to: 1 });
      expect(placeWords(line(league, "goal-403").place)).toBe("That would take you from 2nd to 1st.");
      // His captain's goal is 5 against you: you stay 2nd, level with Sam, who loses the same.
      expect(line(league, "goal-301").place).toEqual({ from: 2, to: 2 });
      expect(placeWords(line(league, "goal-301").place)).toBe("");
    });

    it("drops when a rival goes past, and a level rival shares the place", () => {
      const league = table({ 1: 100, 2: 96, 3: 90 });
      // Dave's 401 scores: 4 against you, and he is level, so you still share 1st.
      expect(line(league, "goal-401").place).toEqual({ from: 1, to: 1 });
      // His captain scores: 5, and he is ahead.
      expect(line(league, "goal-301").place).toEqual({ from: 1, to: 2 });
      expect(placeWords(line(league, "goal-301").place)).toBe("That would drop you from 1st to 2nd.");
    });

    it("says nothing without the visitor's total, and leaves out rivals without one", () => {
      expect(line(table({ 2: 103, 3: 100 }, [2, 3]), "goal-403").place).toBeNull();
      expect(cheerLines(answer, facts, position, club, liveLeague({ ...answer, gameweek: GW }, none, facts, position, null)).lines[0].place).toBeNull();
      // Dave's season couldn't be read: he has no place, so passing him moves nothing.
      expect(line(table({ 1: 100, 3: 100 }, [1, 3]), "goal-403").place).toEqual({ from: 1, to: 1 });
    });

    it("is the same whichever rival is looked at", () => {
      const league = table({ 1: 100, 2: 103, 3: 100 });
      expect(cheerFor(answer, facts, position, club, { against: 2, league }).cheer.find((l) => l.key === "goal-403")!.place).toEqual({ from: 2, to: 1 });
    });
  });

  it("counts rivals in a big league, and names one or two", () => {
    const swing = (entry: number, points: number) => ({ entry, team: `Team ${entry}`, points });
    expect(swingWords(goal("Saka"), [swing(1, 10), swing(2, 5), swing(3, 5), swing(4, 5), swing(5, 0), swing(6, 0), swing(7, 0), swing(8, -5)])).toBe(
      "A Saka goal gains you 10 on Team 1 and 5 on 3 rivals, costs you 5 against Team 8 and changes nothing against the other 3.",
    );
    expect(swingWords(goal("Saka"), [swing(1, 3), swing(2, 3), swing(3, 3), swing(4, -3), swing(5, -3), swing(6, -3)])).toBe("A Saka goal gains you 3 on 3 rivals and costs you 3 against 3 more.");
    expect(swingWords(goal("Saka"), [swing(1, 0)])).toBe("A Saka goal changes nothing for you.");
    expect(swingWords(goal("Ødegaard"), [swing(1, 0)])).toBe("An Ødegaard goal changes nothing for you.");
  });

  it("gives a range when one event moves rivals by more than two different amounts, as a club's clean sheet can", () => {
    const swing = (entry: number, points: number) => ({ entry, team: `Team ${entry}`, points });
    const sheet = cheerSubject("cleanSheet", "ARS");
    expect(swingWords(sheet, [swing(1, -16), swing(2, -9), swing(3, -9), swing(4, -2), swing(5, 0)])).toBe(
      "A clean sheet for ARS costs you from 2 to 16 against 4 rivals, most against Team 1; gains you nothing on Team 5.",
    );
    expect(swingWords(sheet, [swing(1, 8), swing(2, 8), swing(3, 8), swing(4, 5), swing(5, 4), swing(6, -1), swing(7, -1), swing(8, -1)])).toBe(
      "A clean sheet for ARS gains you from 4 to 8 on 5 rivals and costs you 1 against 3 more.",
    );
    expect(swingBrief([swing(1, 8), swing(2, 5), swing(3, 4), swing(4, -1)])).toBe("+4 to +8 on 3 rivals, −1 on 1 rival");
    expect(swingBrief([swing(1, -8), swing(2, -5), swing(3, -4), swing(4, -4)])).toBe("−4 to −8 on 4 rivals");
  });

  it("has a short form for the picture, which names rivals only when it can name them all", () => {
    const swing = (entry: number, points: number) => ({ entry, team: `Team ${entry}`, points });
    expect(swingBrief([swing(1, 4), swing(2, -5), swing(3, 0)])).toBe("+4 on Team 1, −5 on Team 2");
    expect(swingBrief([swing(1, 4), swing(2, 4)])).toBe("+4 on Team 1 and Team 2");
    expect(swingBrief([swing(1, 4), swing(2, 4), swing(3, -5)])).toBe("+4 on 2 rivals, −5 on 1 rival");
    expect(swingBrief([swing(1, 4), swing(2, -5)], false)).toBe("+4 on 1 rival, −5 on 1 rival");
    expect(swingBrief([swing(1, 0)])).toBe("no change");
  });

  it("is ready before the first kick-off, from the picks alone", () => {
    const everyone = [...eleven, ...bench];
    const before: GameweekFacts = { ...factsOf([], everyone), inPlay: false, over: false };
    expect(cheerFor(answer, before, position, club).cheer.map((l) => l.key)).toEqual(["goal-402", "goal-403"]);
  });
});
