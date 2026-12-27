import { describe, expect, it } from "vitest";
import { doublesAnswer, fixturesAnswer, injuriesAnswer, listWords, pricesAnswer, suspendedAnswer } from "../src/lib/answers";
import type { FixtureMatrix } from "../src/lib/fpl/transforms";
import type { SchedulePlanner } from "../src/lib/stats/matches";
import type { AvailabilityGroup, HubPlayer, PriceRow } from "../src/lib/stats/players-hub";

const player = (name: string, ownership = 1) => ({ name, team: "ARS", ownership }) as HubPlayer;
const row = (name: string, ownership: number) => player(name, ownership) as PriceRow;

describe("lists in words", () => {
  it("joins names the way people write them", () => {
    expect([[], ["A"], ["A", "B"], ["A", "B", "C"]].map(listWords)).toEqual(["", "A", "A and B", "A, B and C"]);
  });
});

describe("the fixtures answer", () => {
  const rows = [1, 2, 3, 4, 5, 6, 7].map((n) => ({ team: `T${n}`, weeks: [[], [{ opponent: "X", home: true, difficulty: n }]] }));
  const matrix = { gameweeks: 2, defaultRange: [2, 2], next: 2, rows } as unknown as FixtureMatrix;
  it("names the easiest three and the hardest three, hardest first", () => {
    expect(fixturesAnswer(matrix, (c) => `Club ${c}`)).toBe(
      "In Gameweek 2, Club T1, Club T2 and Club T3 have the easiest fixtures on average, and Club T7, Club T6 and Club T5 the hardest.",
    );
  });
  it("says nothing once the last deadline has passed", () => {
    expect(fixturesAnswer({ ...matrix, next: null }, String)).toBeNull();
  });
});

describe("the injuries and suspensions answers", () => {
  const group = (status: string, names: string[]) => ({ status, label: status, players: names.map((n) => player(n)) }) as unknown as AvailabilityGroup;
  it("names three of each status, and leaves out a status with nobody", () => {
    expect(injuriesAnswer([group("injured", ["A", "B", "C", "D"]), group("suspended", ["E"]), group("unavailable", ["F"])])).toBe(
      "The most-owned injured players are A, B and C. The only suspended player is E.",
    );
    expect(injuriesAnswer([group("unavailable", ["F"])])).toBeNull();
  });
  it("names up to twelve suspended players and counts the rest", () => {
    expect(suspendedAnswer([])).toBe("FPL lists nobody as suspended.");
    expect(suspendedAnswer([player("A")])).toBe("Suspended now: A (ARS).");
    expect(suspendedAnswer([..."ABCDEFGHIJKLMN"].map((n) => player(n)))).toBe(
      `Suspended now: ${[..."ABCDEFGHIJKL"].map((n) => `${n} (ARS)`).join(", ")} and 2 more.`,
    );
  });
});

describe("the prices answer", () => {
  it("goes by ownership, not by the size of the change", () => {
    const risers = [row("Big rise", 1), row("Popular", 50), row("Known", 20), row("Fourth", 0.5)];
    expect(pricesAnswer({ risers, fallers: [row("Faller", 3)] }, "since Gameweek 1")).toBe(
      "Among the most-owned players, the price has gone up for Popular, Known and Big rise and down for Faller since Gameweek 1.",
    );
    expect(pricesAnswer({ risers: [], fallers: [] }, "since Gameweek 1")).toBeNull();
  });
});

describe("the doubles answer", () => {
  const week = (gameweek: number, doubles: string[] = [], blanks: string[] = []) => ({
    gameweek,
    doubles: doubles.map((name) => ({ team: { name } })),
    blanks: blanks.map((name) => ({ name })),
  });
  const answer = (...weeks: ReturnType<typeof week>[]) => doublesAnswer({ weeks } as unknown as SchedulePlanner);
  it("says there are none, and for which gameweeks", () => {
    expect(answer(week(17), week(18))).toBe(
      "FPL has no double or blank gameweek in its fixture list at the moment: every club plays exactly once in each of Gameweeks 17 to 18.",
    );
    expect(answer(week(38))).toContain("in Gameweek 38, the only one left");
    expect(answer()).toBeNull();
  });
  it("names the next of each and its clubs", () => {
    expect(answer(week(25), week(26, ["Arsenal", "Wolves"]), week(28, ["Leeds"], ["Arsenal"]))).toBe(
      "The next double gameweek is Gameweek 26, when Arsenal and Wolves play twice. The next blank is Gameweek 28, when Arsenal doesn't play.",
    );
    expect(answer(week(26, ["Leeds"]))).toBe("The next double gameweek is Gameweek 26, when Leeds plays twice. No club has a blank.");
  });
});
