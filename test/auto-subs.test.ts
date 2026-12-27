import { describe, expect, it } from "vitest";
import { gameweekFacts, projectTeam, type PlayerState } from "../src/lib/stats/auto-subs";
import type { LiveData } from "../src/lib/stats/live-feed";
import type { RivalPick } from "../src/lib/stats/rivals";
import { POSITION_RULES, VALID_FORMATIONS, type PositionId } from "../src/lib/stats/tools";

// Ids say the position: 100s goalkeepers, 200s defenders, 300s midfielders, 400s forwards.
const position = (id: number) => Math.floor(id / 100) as PositionId;
const SQUAD: Record<PositionId, number[]> = { 1: [101, 102], 2: [201, 202, 203, 204, 205], 3: [301, 302, 303, 304, 305], 4: [401, 402, 403] };

/** A squad in FPL's order for a formation like "4-4-2"; `bench` reorders the three outfield substitutes. */
function squad(formation: string, bench: readonly number[] = [0, 1, 2]): number[] {
  const [d, m, f] = formation.split("-").map(Number);
  const eleven = [SQUAD[1][0], ...SQUAD[2].slice(0, d), ...SQUAD[3].slice(0, m), ...SQUAD[4].slice(0, f)];
  const rest = [...SQUAD[2].slice(d), ...SQUAD[3].slice(m), ...SQUAD[4].slice(f)];
  return [...eleven, SQUAD[1][1], ...bench.map((i) => rest[i])];
}
const picksOf = (ids: readonly number[], captain = ids[1], chip: string | null = null): RivalPick[] =>
  ids.map((id, i) => [id, id === captain && i < 11 ? (chip === "3xc" ? 3 : 2) : i < 11 || chip === "bboost" ? 1 : 0]);
const states = (out: readonly number[], pending: readonly number[] = []) => (id: number): PlayerState => (out.includes(id) ? "out" : pending.includes(id) ? "pending" : "played");
const counted = (picks: readonly RivalPick[]) => picks.filter(([, m]) => m > 0).map(([id]) => id);
const legal = (ids: readonly number[]) => ids.length === 11 && POSITION_RULES.every((r) => { const n = ids.filter((id) => position(id) === r.id).length; return n >= r.minXI && n <= r.maxXI; });

describe("projected automatic substitutions", () => {
  it("leaves a team alone when everyone played, or may still play", () => {
    const ids = squad("4-4-2");
    expect(projectTeam({ picks: picksOf(ids), chip: null, vice: 202 }, states([]), position)).toEqual({ picks: picksOf(ids), subs: [], armband: null, fpl: false });
    const waiting = projectTeam({ picks: picksOf(ids), chip: null, vice: 202 }, states([], [201, 301]), position);
    expect(waiting.subs).toEqual([]);
    expect(waiting.armband).toBeNull();
  });

  it("brings on the first substitute who played, in the bench's order", () => {
    // 4-4-2: bench is 102, then 205, 305, 403.
    const ids = squad("4-4-2");
    const one = projectTeam({ picks: picksOf(ids), chip: null }, states([302]), position);
    expect(one.subs).toEqual([{ out: 302, in: 205, waiting: false }]);
    expect(counted(one.picks)).toEqual([...ids.slice(0, 11).filter((id) => id !== 302), 205]);
    // The first substitute didn't play either: the second comes on.
    expect(projectTeam({ picks: picksOf(ids), chip: null }, states([302, 205]), position).subs).toEqual([{ out: 302, in: 305, waiting: false }]);
    // Nobody on the bench played: the starter stays, scoring nothing.
    const none = projectTeam({ picks: picksOf(ids), chip: null }, states([302, 205, 305, 403]), position);
    expect(none.subs).toEqual([]);
    expect(counted(none.picks)).toEqual(ids.slice(0, 11));
  });

  it("keeps the formation legal: three defenders, two midfielders and a forward at least", () => {
    // 3-5-2 with 204 first on the bench, then 403, 205.
    const ids = squad("3-5-2", [0, 2, 1]);
    expect(ids.slice(11)).toEqual([102, 204, 403, 205]);
    // A defender out of three can only be replaced by a defender.
    expect(projectTeam({ picks: picksOf(ids), chip: null }, states([203, 204]), position).subs).toEqual([{ out: 203, in: 205, waiting: false }]);
    // 5-4-1: the lone forward needs a forward, however far down the bench.
    const lone = squad("5-4-1");
    expect(lone.slice(11)).toEqual([102, 305, 402, 403]);
    expect(projectTeam({ picks: picksOf(lone), chip: null }, states([401]), position).subs).toEqual([{ out: 401, in: 402, waiting: false }]);
    expect(projectTeam({ picks: picksOf(lone), chip: null }, states([401, 402, 403]), position).subs).toEqual([]);
    // 5-2-3: one of two midfielders needs a midfielder.
    const two = squad("5-2-3");
    expect(projectTeam({ picks: picksOf(two), chip: null }, states([301, 303]), position).subs).toEqual([{ out: 301, in: 304, waiting: false }]);
  });

  it("replaces a goalkeeper only with the goalkeeper, and never puts him outfield", () => {
    const ids = squad("4-4-2");
    expect(projectTeam({ picks: picksOf(ids), chip: null }, states([101]), position).subs).toEqual([{ out: 101, in: 102, waiting: false }]);
    expect(projectTeam({ picks: picksOf(ids), chip: null }, states([101, 102]), position).subs).toEqual([]);
    expect(projectTeam({ picks: picksOf(ids), chip: null }, states([201, 205, 305, 403]), position).subs).toEqual([]);
  });

  it("makes several substitutions in the eleven's order", () => {
    const ids = squad("4-4-2");
    const result = projectTeam({ picks: picksOf(ids), chip: null }, states([101, 203, 304, 402]), position);
    expect(result.subs).toEqual([
      { out: 101, in: 102, waiting: false },
      { out: 203, in: 205, waiting: false },
      { out: 304, in: 305, waiting: false },
      { out: 402, in: 403, waiting: false },
    ]);
    expect(legal(counted(result.picks))).toBe(true);
  });

  it("takes a substitute who hasn't played yet to come on if he does, and says so", () => {
    const ids = squad("4-4-2");
    const result = projectTeam({ picks: picksOf(ids), chip: null }, states([302], [205]), position);
    expect(result.subs).toEqual([{ out: 302, in: 205, waiting: true }]);
  });

  it("waits for a starter whose club still has a match: a double, or a match to come", () => {
    const ids = squad("4-4-2");
    expect(projectTeam({ picks: picksOf(ids), chip: null }, states([], [302]), position).subs).toEqual([]);
  });

  it("passes the armband to the vice-captain only when the captain didn't play", () => {
    const ids = squad("4-4-2");
    const team = { picks: picksOf(ids, 401), chip: null, vice: 301 };
    const passed = projectTeam(team, states([401]), position);
    expect(passed.armband).toEqual({ from: 401, to: 301, waiting: false });
    expect(passed.picks.find(([id]) => id === 301)![1]).toBe(2);
    // The captain is substituted as well.
    expect(passed.picks.find(([id]) => id === 401)![1]).toBe(0);
    expect(passed.subs).toEqual([{ out: 401, in: 205, waiting: false }]);
    expect(passed.picks.reduce((n, [, m]) => n + m, 0)).toBe(12);

    // A captain who may still play keeps it; so does one who played, whatever the vice did.
    expect(projectTeam(team, states([], [401]), position).armband).toBeNull();
    expect(projectTeam(team, states([301]), position).armband).toBeNull();
    // The vice hasn't played yet.
    expect(projectTeam(team, states([401], [301]), position).armband).toEqual({ from: 401, to: 301, waiting: true });
    // Neither played: nobody's points are doubled.
    const neither = projectTeam(team, states([401, 301]), position);
    expect(neither.armband).toEqual({ from: 401, to: null, waiting: false });
    expect(neither.picks.every(([, m]) => m <= 1)).toBe(true);
    // An answer from before the API sent the vice: left as it is.
    const unknown = projectTeam({ picks: picksOf(ids, 401), chip: null }, states([401]), position);
    expect(unknown.armband).toBeNull();
    expect(unknown.picks.find(([id]) => id === 205)![1]).toBe(1);
  });

  it("triples the vice-captain's points with a Triple Captain", () => {
    const ids = squad("4-4-2");
    const result = projectTeam({ picks: picksOf(ids, 401, "3xc"), chip: "3xc", vice: 301 }, states([401]), position);
    expect(result.picks.find(([id]) => id === 301)![1]).toBe(3);
  });

  it("makes no substitution with a Bench Boost, but still passes the armband", () => {
    const ids = squad("4-4-2");
    const result = projectTeam({ picks: picksOf(ids, 401, "bboost"), chip: "bboost", vice: 301 }, states([401, 302]), position);
    expect(result.subs).toEqual([]);
    expect(result.fpl).toBe(false);
    expect(counted(result.picks)).toHaveLength(15);
    expect(result.armband).toEqual({ from: 401, to: 301, waiting: false });
  });

  it("never applies FPL's own substitutions twice", () => {
    const ids = squad("4-4-2");
    const out = states([302, 203]);
    const first = projectTeam({ picks: picksOf(ids), chip: null }, out, position);
    expect(first.subs).toHaveLength(2);
    // FPL swaps the two players' places and says what it did.
    const swapped = [...ids];
    for (const sub of first.subs) {
      const [a, b] = [swapped.indexOf(sub.out), swapped.indexOf(sub.in)];
      [swapped[a], swapped[b]] = [swapped[b], swapped[a]];
    }
    const fpl = { picks: picksOf(swapped, ids[1]), chip: null, subs: first.subs.map((s): [number, number] => [s.in, s.out]) };
    const again = projectTeam(fpl, out, position);
    expect(again).toEqual({ picks: fpl.picks, subs: [], armband: null, fpl: true });
    // The same when only the multipliers show it, in the order of the deadline.
    const byMultiplier = projectTeam({ picks: first.picks, chip: null }, out, position);
    expect(byMultiplier).toEqual({ picks: first.picks, subs: [], armband: null, fpl: true });
    // A starter FPL couldn't replace isn't replaced by us either, once FPL has spoken.
    expect(projectTeam({ ...fpl, subs: fpl.subs }, states([302, 203, 401]), position).subs).toEqual([]);
  });

  it("projects nothing for a team it can't check", () => {
    const ids = squad("4-4-2");
    const unknown = (id: number) => (id === 303 ? undefined : position(id));
    expect(projectTeam({ picks: picksOf(ids), chip: null }, states([302]), unknown).subs).toEqual([]);
    expect(projectTeam({ picks: picksOf(ids).slice(0, 14), chip: null }, states([302]), position).subs).toEqual([]);
    // A substitute the page doesn't know is passed over.
    const sub = (id: number) => (id === 205 ? undefined : position(id));
    expect(projectTeam({ picks: picksOf(ids), chip: null }, states([302]), sub).subs).toEqual([{ out: 302, in: 305, waiting: false }]);
  });

  it("holds for every formation, bench order and set of absentees", () => {
    // The other way of reading FPL's rule: each substitute in turn takes the place of the first absent starter he legally can.
    const benchFirst = (ids: readonly number[], out: ReadonlySet<number>) => {
      const eleven = ids.slice(0, 11);
      for (const sub of ids.slice(11)) {
        if (out.has(sub)) continue;
        const at = eleven.findIndex((starter) => out.has(starter) && (position(starter) === 1) === (position(sub) === 1) && legal(eleven.map((id) => (id === starter ? sub : id))));
        if (at >= 0) eleven[at] = sub;
      }
      return eleven;
    };
    const orders = [[0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]];
    let cases = 0;
    let differ = 0;
    for (const formation of VALID_FORMATIONS) {
      for (const order of orders) {
        const ids = squad(formation, order);
        expect(legal(ids.slice(0, 11))).toBe(true);
        for (let mask = 0; mask < 1 << 15; mask++) {
          const out = new Set(ids.filter((_, i) => mask & (1 << i)));
          const { picks, subs } = projectTeam({ picks: picksOf(ids, -1), chip: null }, (id) => (out.has(id) ? "out" : "played"), position);
          const eleven = counted(picks);
          cases++;
          // Always eleven in a legal formation.
          if (!legal(eleven)) throw new Error(`${formation} ${order} ${mask}: illegal eleven`);
          // Only absentees go off, only players who played come on, each once.
          if (subs.some((s) => !out.has(s.out) || out.has(s.in) || ids.indexOf(s.out) > 10 || ids.indexOf(s.in) < 11)) throw new Error(`${formation} ${mask}: wrong players`);
          if (new Set(subs.flatMap((s) => [s.in, s.out])).size !== subs.length * 2) throw new Error(`${formation} ${mask}: a player used twice`);
          // Nothing legal is left undone.
          const bench = ids.slice(11).filter((id) => !eleven.includes(id) && !out.has(id));
          for (const starter of eleven.filter((id) => out.has(id))) {
            for (const sub of bench) {
              if ((position(starter) === 1) === (position(sub) === 1) && legal(eleven.map((id) => (id === starter ? sub : id)))) throw new Error(`${formation} ${order} ${mask}: ${sub} could come on for ${starter}`);
            }
          }
          // Both readings of the rule field the same eleven.
          if ([...benchFirst(ids, out)].sort().join() !== [...eleven].sort().join()) differ++;
        }
      }
    }
    expect(cases).toBe(VALID_FORMATIONS.length * 6 * 32768);
    expect(differ).toBe(0);
  }, 120_000);
});

describe("who has played, from the live feed", () => {
  const fixture = (id: number, home: number, away: number, state: 0 | 1 | 2 | 3, kickoff: string | null = "2026-12-26T15:00:00Z", stats: LiveData["fixtures"][number]["stats"] = []) => ({
    id, event: 18, kickoff_time: kickoff, started: state > 0, finished_provisional: state > 1, finished: state > 2, minutes: state ? 90 : 0,
    team_h: home, team_a: away, team_h_score: state ? 0 : null, team_a_score: state ? 0 : null, stats,
  });
  const element = (id: number, minutes: number) => ({ id, stats: { total_points: minutes ? 2 : 0, minutes, bonus: 0, goals_scored: 0, assists: 0, clean_sheets: 0, bps: 0 }, explain: [] });
  const data = (fixtures: LiveData["fixtures"], elements: LiveData["live"]["elements"]) => ({ fixtures, live: { gameweek: 18, elements, status: { status: [] } } });
  // A player's club is his id's tens.
  const clubOf = (id: number) => (id >= 900 ? undefined : Math.floor(id / 10));

  it("calls a player out only once his club's matches are over", () => {
    const facts = gameweekFacts(data([fixture(1, 1, 2, 2), fixture(2, 3, 4, 1), fixture(3, 5, 6, 0)], [element(11, 90), element(31, 20)]), clubOf);
    expect(facts.state(11)).toBe("played");
    expect(facts.state(12)).toBe("out");
    expect(facts.state(31)).toBe("played");
    expect(facts.state(32)).toBe("pending");
    expect(facts.state(51)).toBe("pending");
    expect([facts.left(12), facts.left(32), facts.left(51)]).toEqual([false, true, true]);
    expect([facts.playing(12), facts.playing(32), facts.playing(51)]).toEqual([false, true, false]);
    expect(facts.inPlay).toBe(true);
    expect(facts.over).toBe(false);
  });

  it("knows whose clean sheet is still on: a match open without a goal against", () => {
    const conceded = { ...fixture(1, 1, 2, 1), team_h_score: 1, team_a_score: 0 };
    const facts = gameweekFacts(data([conceded, fixture(2, 3, 4, 2), fixture(3, 5, 6, 0), fixture(4, 2, 7, 0)], []), clubOf);
    // 1 leads 1-0; 2 has conceded but plays again; 3 is at full time; 5 is still to play.
    expect([11, 21, 31, 51].map(facts.cleanSheet)).toEqual([true, true, false, true]);
    expect([11, 21].map(gameweekFacts(data([conceded], []), clubOf).cleanSheet)).toEqual([true, false]);
  });

  it("knows who can still earn a clean sheet: not one he has, and not with too little of the match left", () => {
    const at = (minute: number) => ({ ...fixture(1, 1, 2, 1), minutes: minute });
    const played = (id: number, minutes: number, cleanSheets = 0, match = 1) => ({
      id,
      stats: { total_points: 2, minutes, bonus: 0, goals_scored: 0, assists: 0, clean_sheets: cleanSheets, bps: 0 },
      explain: [{ fixture: match, stats: [{ identifier: "minutes", value: minutes }] }],
    });
    // Before kick-off everyone can.
    expect([11, 21].map(gameweekFacts(data([fixture(1, 1, 2, 0)], []), clubOf).canKeep)).toEqual([true, true]);
    // The 70th minute, 0-0. 11 has played it all and FPL has given him the clean sheet: nothing more to earn.
    // 12 has played it all and FPL hasn't yet. 13 came on in the 55th: 15 + 20 is short of 60. 14 hasn't come on: 20 is too.
    const late = gameweekFacts(data([at(70)], [played(11, 70, 1), played(12, 70), played(13, 15)]), clubOf);
    expect([11, 12, 13, 14].map(late.canKeep)).toEqual([false, true, false, false]);
    // The 30th minute: a substitute still has the hour.
    expect(gameweekFacts(data([at(30)], [played(11, 30)]), clubOf).canKeep(14)).toBe(true);
    expect(gameweekFacts(data([at(31)], [played(11, 31)]), clubOf).canKeep(14)).toBe(false);
    // Once the club concedes, or the match is at full time, nobody can.
    expect(gameweekFacts(data([{ ...at(30), team_a_score: 1 }], [played(11, 30)]), clubOf).canKeep(11)).toBe(false);
    expect(gameweekFacts(data([{ ...at(30), team_a_score: 1 }], []), clubOf).canKeep(21)).toBe(true);
    expect(gameweekFacts(data([fixture(1, 1, 2, 2)], [played(11, 90)]), clubOf).canKeep(11)).toBe(false);
    // A double: a clean sheet from the first match doesn't stop one in the second, which lists its own.
    const two = (first: number, second: number) => ({
      id: 11,
      stats: { total_points: 8, minutes: 90 + 70, bonus: 0, goals_scored: 0, assists: 0, clean_sheets: first + second, bps: 0 },
      explain: [
        { fixture: 1, stats: [{ identifier: "minutes", value: 90 }, ...(first ? [{ identifier: "clean_sheets", value: 1 }] : [])] },
        { fixture: 2, stats: [{ identifier: "minutes", value: 70 }, ...(second ? [{ identifier: "clean_sheets", value: 1 }] : [])] },
      ],
    });
    const double = (element: ReturnType<typeof two>) => gameweekFacts(data([fixture(1, 1, 2, 3), { ...fixture(2, 1, 3, 1), minutes: 70 }], [element]), clubOf);
    expect(double(two(1, 0)).canKeep(11)).toBe(true);
    expect(double(two(1, 1)).canKeep(11)).toBe(false);
    // A player the page has no club for is never counted.
    expect(late.canKeep(901)).toBe(false);
  });

  it("waits for the second match of a double, and doesn't wait for a blank or a postponed match", () => {
    const facts = gameweekFacts(data([fixture(1, 1, 2, 3), fixture(2, 1, 3, 0), fixture(3, 5, 6, 0, null)], []), clubOf);
    // Club 1 plays twice: its absentee from the first match may play the second.
    expect(facts.state(12)).toBe("pending");
    expect(facts.state(22)).toBe("out");
    // Club 7 has no match, and club 5's has no date.
    expect(facts.state(71)).toBe("out");
    expect(facts.state(51)).toBe("out");
    expect(facts.left(51)).toBe(false);
  });

  it("counts a booking from the bench as playing, as FPL does", () => {
    const cards = [{ identifier: "yellow_cards", h: [{ element: 12, value: 1 }], a: [] }];
    const facts = gameweekFacts(data([fixture(1, 1, 2, 2, undefined, cards)], []), clubOf);
    expect(facts.state(12)).toBe("played");
    expect(facts.state(13)).toBe("out");
  });

  it("never takes off a player whose club it doesn't know", () => {
    const facts = gameweekFacts(data([fixture(1, 1, 2, 3)], []), clubOf);
    expect(facts.state(901)).toBe("pending");
    expect(facts.left(901)).toBe(false);
  });

  it("knows when the gameweek is being played and when it is over", () => {
    expect(gameweekFacts(data([fixture(1, 1, 2, 0)], []), clubOf)).toMatchObject({ inPlay: false, over: false });
    expect(gameweekFacts(data([fixture(1, 1, 2, 2), fixture(2, 3, 4, 2)], []), clubOf)).toMatchObject({ inPlay: true, over: true });
    expect(gameweekFacts(data([fixture(1, 1, 2, 3), fixture(2, 3, 4, 3)], []), clubOf)).toMatchObject({ inPlay: false, over: true });
  });
});
