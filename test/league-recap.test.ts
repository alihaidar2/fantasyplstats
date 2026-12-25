import { describe, expect, it } from "vitest";
import { buildRivalExample, gameweekScores } from "../src/lib/rival-example";
import { parseSnapshot, type ElementSummary } from "../src/lib/fpl";
import { decodeHistories, type WeekTuple } from "../src/lib/stats/league-history";
import { chatName, knowsLeaders, leagueRecap, recapArmbands, recapScope, recapText, wholeLeague, type RecapArmband, type RecapInput, type RecapTeam } from "../src/lib/stats/league-recap";
import type { RivalPick, RivalsAnswer, RivalTeam } from "../src/lib/stats/rivals";
import { loadRecapRaw } from "./recap/helpers";

// Made-up teams only.

type Week = number | null | { points: number; cost?: number; bench?: number };

/** A team's season from Gameweek `from`; a plain number is points with nothing on the bench, null a gameweek with no row. */
function team(entry: number, weeks: Week[], { name = `Team ${entry}`, from = 1, chips = [] as [string, number][] } = {}): RecapTeam {
  let total = 0;
  const rows = weeks.flatMap((w, i): WeekTuple[] => {
    if (w === null) return [];
    const { points, cost = 0, bench = 0 } = typeof w === "number" ? { points: w } : w;
    total += points - cost;
    return [[from + i, points, cost, total, bench, cost / 4, null]];
  });
  return { entry, team: name, history: decodeHistories({ teams: [{ entry, weeks: rows, chips }] }).get(entry)! };
}

const NAMES: Record<number, string> = { 1: "Haaland", 2: "Salah", 3: "Palmer", 4: "Saka", 5: "Isak" };
const recap = (teams: RecapTeam[], gameweek: number, over: Partial<RecapInput> = {}) =>
  Object.fromEntries(
    leagueRecap({ teams, from: 1, gameweek, armbands: null, playerName: (id) => NAMES[id], leaders: true, whole: true, ...over }).map((l) => [l.id, l.text]),
  );
const armband = (id: number | null, points = 0, more: Partial<RecapArmband> = {}): RecapArmband => ({ captain: id === null ? null : { id, points }, counted: points * 2, bench: 0, ...more });
const captains = (...list: RecapArmband[]) => new Map(list.map((a, i) => [i + 1, a]));

describe("the league recap's awards", () => {
  it("names the top and lowest scores, after hits", () => {
    const lines = recap([team(1, [{ points: 70, cost: 4 }]), team(2, [60]), team(3, [40])], 1);
    expect(lines.top).toBe("Team 1, 66 points after a hit of 4");
    expect(lines.low).toBe("Team 3, 40 points");
  });

  it("names up to three level teams, counts more, and drops an award everyone shares", () => {
    const lines = recap([team(1, [70]), team(2, [70]), team(3, [40]), team(4, [40]), team(5, [40]), team(6, [40])], 1);
    expect(lines.top).toBe("Team 1 and Team 2, 70 points each");
    expect(lines.low).toBe("4 teams, 40 points each");
    expect(recap([team(1, [70]), team(2, [70]), team(3, [70]), team(4, [10])], 1).top).toBe("Team 1, Team 2 and Team 3, 70 points each");
    expect(Object.keys(recap([team(1, [50]), team(2, [50]), team(3, [50])], 1))).toEqual(["race"]);
  });

  it("words one point, none and fewer than none", () => {
    expect(recap([team(1, [1]), team(2, [0])], 1)).toMatchObject({ top: "Team 1, 1 point", low: "Team 2, 0 points" });
    expect(recap([team(1, [1]), team(2, [{ points: 2, cost: 8 }])], 1).low).toBe("Team 2, −6 points after a hit of 8");
  });

  it("says who had the best and worst captains, by the player's own points", () => {
    const teams = [team(1, [50]), team(2, [51]), team(3, [52]), team(4, [53])];
    expect(recap(teams, 1, { armbands: captains(armband(1, 13), armband(1, 13), armband(2, 2), armband(3, 5)) })).toMatchObject({
      captain: "Haaland scored 13 (Team 1 and Team 2)",
      "worst-captain": "Salah scored 2 (Team 3)",
    });
    // Level captains who are different players.
    expect(recap(teams, 1, { armbands: captains(armband(1, 13), armband(2, 13), armband(3, -1), armband(3, -1)) })).toMatchObject({
      captain: "Haaland and Salah scored 13 each (Team 1 and Team 2)",
      "worst-captain": "Palmer scored −1 (Team 3 and Team 4)",
    });
    // A captain and vice-captain who both missed out score nothing.
    expect(recap(teams, 1, { armbands: captains(armband(1, 13), armband(1, 13), armband(2, 2), armband(null)) })["worst-captain"]).toBe("neither captain nor vice-captain played (Team 4)");
    expect(recap(teams, 1, { armbands: captains(armband(1, 13), armband(1, 13), armband(2, 0), armband(null)) })["worst-captain"]).toBe(
      "Salah scored 0 (Team 3); neither captain nor vice-captain played (Team 4)",
    );
    const same = recap(teams, 1, { armbands: captains(armband(1, 9), armband(1, 9), armband(1, 9), armband(1, 9)) });
    expect([same.captain, same["worst-captain"]]).toEqual([undefined, undefined]);
    expect(recap(teams, 1).captain).toBeUndefined();
  });

  it("finds the fullest bench, and leaves it out when nobody left anything", () => {
    expect(recap([team(1, [{ points: 50, bench: 21 }]), team(2, [{ points: 40, bench: 21 }]), team(3, [30])], 1).bench).toBe("Team 1 and Team 2, 21 points each");
    expect(recap([team(1, [{ points: 50, bench: 3 }]), team(2, [40])], 1).bench).toBe("Team 1, 3 points");
    expect(recap([team(1, [50]), team(2, [40])], 1).bench).toBeUndefined();
  });

  it("states the biggest hit without judging it, and leaves it out when nobody took one", () => {
    expect(recap([team(1, [{ points: 50, cost: 8 }]), team(2, [{ points: 60, cost: 4 }]), team(3, [30])], 1).hit).toBe("Team 1 paid 8 points and scored 42 after it");
    expect(recap([team(1, [{ points: 50, cost: 4 }]), team(2, [{ points: 60, cost: 4 }]), team(3, [30])], 1).hit).toBe("Team 1 and Team 2, 4 points each");
    expect(recap([team(1, [50]), team(2, [40])], 1).hit).toBeUndefined();
  });

  it("finds the biggest climb and fall among the teams", () => {
    // After Gameweek 1: 1, 2, 3, 4. After Gameweek 2: 4, 1, 2, 3.
    const teams = [team(1, [80, 20]), team(2, [70, 20]), team(3, [60, 20]), team(4, [50, 90])];
    expect(recap(teams, 2)).toMatchObject({ climb: "Team 4, up 3 places to 1st", fall: "Team 1, Team 2 and Team 3, down 1 place each" });
    // Only some of the league, even with its leader: places among these teams aren't places in it.
    const part = recap(teams, 2, { whole: false });
    expect([part.climb, part.fall, part.race]).toEqual([undefined, undefined, "Team 4 leads Team 1 by 40 points"]);
    const first = recap(teams, 1);
    expect([first.climb, first.fall]).toEqual([undefined, undefined]);
    // Nobody moved.
    const still = recap([team(1, [80, 50]), team(2, [70, 40]), team(3, [60, 30])], 2);
    expect([still.climb, still.fall]).toEqual([undefined, undefined]);
  });

  it("says how each chip did", () => {
    const chip = (name: string): { chips: [string, number][] } => ({ chips: [[name, 1]] });
    const teams = [team(1, [70], chip("wildcard")), team(2, [50], chip("freehit")), team(3, [60], chip("3xc")), team(4, [60], chip("bboost"))];
    // The others' averages: 56.7, 63.3, 60 and 60.
    expect(recap(teams, 1)).toMatchObject({
      wildcard: "Team 1 scored 70, 13 above the others' average",
      freehit: "Team 2 scored 50, 13 below the others' average",
      "3xc": "Team 3 scored 60, level with the others' average",
      bboost: "Team 4 scored 60, level with the others' average",
    });
    const armbands = captains(armband(2, 1), armband(2, 1), armband(1, 13, { counted: 39 }), armband(2, 1, { bench: 17 }));
    expect(recap(teams, 1, { armbands })).toMatchObject({ "3xc": "Team 3 scored 60, with 39 from Haaland", bboost: "Team 4 scored 60, with 17 from the bench" });
    // Played another week, or one the site doesn't know.
    expect(recap([team(1, [70, 60], chip("wildcard")), team(2, [50, 50], { chips: [["mystery", 2]] })], 2).wildcard).toBeUndefined();
  });

  it("lists up to three teams on a chip, best first, and counts more", () => {
    const on = (entry: number, points: number) => team(entry, [points], { chips: [["bboost", 1]] });
    expect(recap([on(1, 50), on(2, 70), team(3, [40])], 1).bboost).toBe("Team 2 70, Team 1 50");
    expect(recap([on(1, 50), on(2, 70), on(3, 40), on(4, 30)], 1).bboost).toBe("4 teams, best Team 2 with 70");
    expect(recap([on(1, 50), on(2, 50), on(3, 50), on(4, 50)], 1).bboost).toBe("4 teams, 50 points each");
  });

  it("puts the title race in a line", () => {
    expect(recap([team(1, [80]), team(2, [68]), team(3, [68]), team(4, [10])], 1).race).toBe("Team 1 leads Team 2 and Team 3 by 12 points");
    expect(recap([team(1, [80]), team(2, [80]), team(3, [68])], 1).race).toBe("Team 1 and Team 2 level at the top on 80");
    expect(recap([team(1, [80]), team(2, [68])], 1, { leaders: false }).race).toBeUndefined();
    const last = leagueRecap({ teams: [team(1, [80], { from: 38 }), team(2, [79], { from: 38 })], from: 38, gameweek: 38, armbands: null, playerName: String, leaders: true, whole: true }).at(-1)!;
    expect([last.label, last.text]).toEqual(["Champion", "Team 1, 1 point clear of Team 2"]);
  });
});

describe("the league recap's teams", () => {
  it("leaves a team out of a gameweek it didn't play, but not out of the race", () => {
    const teams = [team(1, [90, null, 10]), team(2, [50, 30, 20]), team(3, [40, 35, 30]), team(4, [99], { from: 3 })];
    const second = recap(teams, 2);
    expect(second).toMatchObject({ top: "Team 3, 35 points", low: "Team 2, 30 points", race: "Team 1 leads Team 2 by 10 points" });
    // The late joiner has no place to have moved from.
    const third = recap(teams, 3);
    expect(third.top).toBe("Team 4, 99 points");
    expect(third.climb).toBe("Team 3, up 2 places to 1st");
  });

  it("counts from the league's first gameweek", () => {
    expect(recap([team(1, [99, 10, 50]), team(2, [10, 20, 30])], 3, { from: 2 }).race).toBe("Team 1 leads Team 2 by 10 points");
  });

  it("works for two teams, where one's fall is the other's climb", () => {
    expect(recap([team(1, [50, 20]), team(2, [40, 60])], 2)).toEqual({
      top: "Team 2, 60 points",
      low: "Team 1, 20 points",
      climb: "Team 2, up 1 place to 1st",
      race: "Team 2 leads Team 1 by 30 points",
    });
  });

  it("works for twenty teams, and says nothing for fewer than two", () => {
    const twenty = Array.from({ length: 20 }, (_, i) => team(i + 1, [100 - i, 40 + i * 3], { chips: i % 2 ? [["freehit", 2]] : [] }));
    const lines = recap(twenty, 2);
    expect(lines).toMatchObject({ top: "Team 20, 97 points", low: "Team 1, 40 points", freehit: "10 teams, best Team 20 with 97", climb: "Team 20, up 19 places to 1st", fall: "Team 1, down 19 places to 20th" });
    expect(recap([team(1, [50])], 1)).toEqual({});
    expect(recap([team(1, [50]), team(2, [50], { from: 2 })], 1)).toEqual({});
    expect(recap([], 1)).toEqual({});
  });
});

describe("what the recap can know", () => {
  const picks = (first: number, { captain = 2, bench = 0 } = {}): RivalPick[] => Array.from({ length: 15 }, (_, i) => [first + i, i === 0 ? captain : i < 11 ? 1 : bench]);
  const rival = (entry: number, over: Partial<RivalTeam> = {}): RivalTeam => ({ entry, team: `Team ${entry}`, rank: entry, total: 0, chip: null, cost: 0, picks: picks(1), ...over });
  const answer = (rivals: RivalTeam[], over: Partial<RivalsAnswer> = {}): RivalsAnswer => ({ gameweek: 1, league: { id: 5, name: "Sample league", size: rivals.length + 1 }, you: rival(1), rivals, missing: 0, ...over });
  // Every player scored 3.
  const scores = new Map(Array.from({ length: 40 }, (_, i) => [i + 1, 3]));

  it("reads armbands and benches from the picks when they add up to each team's score", () => {
    const league = answer([rival(2, { chip: "3xc", picks: picks(10, { captain: 3 }) }), rival(3, { chip: "bboost", cost: 4, picks: picks(20, { bench: 1 }) })]);
    const teams = [team(1, [36]), team(2, [39]), team(3, [{ points: 48, cost: 4 }])];
    expect([...recapArmbands(league, teams, scores)!]).toEqual([
      [1, { captain: { id: 1, points: 3 }, counted: 6, bench: 0 }],
      [2, { captain: { id: 10, points: 3 }, counted: 9, bench: 0 }],
      [3, { captain: { id: 20, points: 3 }, counted: 6, bench: 12 }],
    ]);
    // A Free Hit is scored like any other week.
    expect(recapArmbands({ ...league, rivals: [rival(2, { chip: "freehit" })] }, [team(1, [36]), team(2, [36], { chips: [["freehit", 1]] })], scores)!.size).toBe(2);
  });

  it("gives no captains while FPL's answers disagree", () => {
    expect(recapArmbands(answer([rival(2)]), [team(1, [36]), team(2, [37])], scores)).toBeNull();
    // An answer from before the API sent the hit.
    expect(recapArmbands(answer([rival(2, { cost: undefined })]), [team(1, [36]), team(2, [{ points: 36, cost: 4 }])], scores)).toBeNull();
    expect(recapArmbands(answer([rival(2)]), [team(1, [36]), team(2, [])], scores)!.size).toBe(1);
  });

  it("only says who leads when it can see the top of the league", () => {
    const teams = [team(1, [36]), team(2, [30])];
    expect(knowsLeaders(answer([rival(2)]), teams, 1)).toBe(true);
    expect(recapScope(answer([rival(2)]), teams)).toBeNull();
    // A team FPL didn't answer for could be the leader.
    expect(knowsLeaders(answer([rival(2)]), teams.slice(0, 1), 1)).toBe(false);
    expect(recapScope(answer([rival(2)], { missing: 1, league: { id: 5, name: "L", size: 3 } }), teams)).toBe("Without 1 team FPL didn't answer for");
    // A bigger league, seen from the top and from the middle, now and before.
    const big = { league: { id: 5, name: "L", size: 1450 } };
    expect(knowsLeaders(answer([rival(2)], big), teams, 1)).toBe(true);
    expect(knowsLeaders(answer([rival(2)], { ...big, gameweek: 2 }), teams, 1)).toBe(false);
    expect(knowsLeaders(answer([rival(2)], { ...big, you: rival(1, { rank: 40 }), rivals: [rival(2, { rank: 41 })] }), teams, 1)).toBe(false);
    expect(recapScope(answer([rival(2)], big), teams)).toBe("The 2 teams around Team 1, of 1,450");
    // Places in the league need every team of it.
    expect([wholeLeague(answer([rival(2)]), teams), wholeLeague(answer([rival(2)], big), teams), wholeLeague(answer([rival(2)]), teams.slice(0, 1))]).toEqual([true, false, false]);
  });
});

describe("the copied text", () => {
  it("is plain, short lines that end with the site's address", () => {
    const teams = [
      team(1, [60, { points: 71, bench: 4 }], { name: "Example Rovers", chips: [["bboost", 2]] }),
      team(2, [70, { points: 55, cost: 4, bench: 19 }], { name: "Example Albion" }),
      team(3, [65, 32], { name: "Example City" }),
    ];
    const armbands = captains(armband(1, 13, { bench: 12 }), armband(1, 13), armband(2, 2));
    const lines = leagueRecap({ teams, from: 1, gameweek: 2, armbands, playerName: (id) => NAMES[id], leaders: true, whole: true });
    expect(recapText({ league: "Sample league", gameweek: 2, scope: null, lines, url: "https://fantasyplstats.com/tools/rivals/" })).toBe(
      `Gameweek 2 recap: Sample league

🏆 Top score: Example Rovers, 71 points
🥄 Lowest score: Example City, 32 points
🎯 Best captain: Haaland scored 13 (Example Rovers and Example Albion)
🙈 Worst captain: Salah scored 2 (Example City)
🪑 Left on the bench: Example Albion, 19 points
💸 Biggest hit: Example Albion paid 4 points and scored 51 after it
📈 Biggest climb: Example Rovers, up 2 places to 1st
📉 Biggest fall: Example Albion and Example City, down 1 place each
💪 Bench Boost: Example Rovers scored 71, with 12 from the bench
🥇 Title race: Example Rovers leads Example Albion by 10 points

https://fantasyplstats.com/tools/rivals/`,
    );
    const some = recapText({ league: "A\nB", gameweek: 2, scope: "The 3 teams around Example City, of 40", lines: lines.slice(0, 1), url: "x" });
    expect(some).toBe("Gameweek 2 recap: A B\nThe 3 teams around Example City, of 40\n\n🏆 Top score: Example Rovers, 71 points\n\nx");
  });

  it("keeps names as FPL gives them, on one line and unable to turn the text around them", () => {
    expect(chatName("O'Neill & <b>Sons</b> 👨‍👩‍👧")).toBe("O'Neill & <b>Sons</b> 👨‍👩‍👧");
    expect(chatName("فريق النجوم")).toBe("\u2068فريق النجوم\u2069");
    expect(chatName("evil\u202Etxt\u2067")).toBe("eviltxt");
    expect(chatName(" two\r\n lines\u2028")).toBe("two lines");
    expect(chatName("\u200F ")).toBe("A team with no name");
  });
});

describe("the example's recap", () => {
  const { bootstrap } = parseSnapshot(loadRecapRaw("snapshot.json"));
  // The recording has no players' histories, so everyone's points are made up here.
  const example = buildRivalExample(bootstrap, undefined, new Map(bootstrap.elements.map((e) => [e.id, (e.id * 7) % 13])))!;

  it("adds up a player's points over a double gameweek", () => {
    const match = (round: number, total_points: number) => ({ round, total_points }) as ElementSummary["history"][number];
    expect([...gameweekScores({ 4: { history: [match(1, 9), match(2, 6), match(2, 5)] }, 5: { history: [match(1, 3)] } }, 2)]).toEqual([[4, 11]]);
  });

  it("adds up from the players' points, captains included", () => {
    const { answer, history, points } = example;
    const byEntry = decodeHistories(history);
    const teams = [answer.you, ...answer.rivals].map((t) => ({ entry: t.entry, team: t.team, history: byEntry.get(t.entry)! }));
    const armbands = recapArmbands(answer, teams, new Map(points))!;
    expect(armbands.size).toBe(teams.length);
    const lines = leagueRecap({ teams, from: 1, gameweek: answer.gameweek, armbands, playerName: String, leaders: knowsLeaders(answer, teams, answer.gameweek), whole: wholeLeague(answer, teams) });
    expect(lines.map((l) => l.id)).toEqual(expect.arrayContaining(["top", "low", "captain", "worst-captain", "race"]));
  });
});
