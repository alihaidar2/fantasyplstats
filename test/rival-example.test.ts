import { describe, expect, it } from "vitest";
import { buildRivalExample, EXAMPLE_RIVALS } from "../src/lib/rival-example";
import { parseSnapshot } from "../src/lib/fpl";
import { decodeHistories, isLeagueHistoryAnswer } from "../src/lib/stats/league-history";
import { compareRivals, isRivalsAnswer } from "../src/lib/stats/rivals";
import { gameweekFacts } from "../src/lib/stats/auto-subs";
import { cheerFor, liveLeague } from "../src/lib/stats/league-live";
import { projectedPoints } from "../src/lib/stats/live";
import { isLiveFeed, unpackLiveFeed } from "../src/lib/stats/live-feed";
import { loadRecapRaw } from "./recap/helpers";

describe("the mini-league hub's example", () => {
  // The recorded snapshot with full player data.
  const { bootstrap, fixtures } = parseSnapshot(loadRecapRaw("snapshot.json"));
  const { answer, history, players, next } = buildRivalExample(bootstrap)!;
  const teams = [answer.you, ...answer.rivals];

  it("has the API's two answers, about the same teams", () => {
    expect(isRivalsAnswer(answer)).toBe(true);
    expect(isLeagueHistoryAnswer(history)).toBe(true);
    expect(answer.rivals).toHaveLength(EXAMPLE_RIVALS);
    expect(history.gameweek).toBe(answer.gameweek);
    const seasons = decodeHistories(history);
    for (const team of teams) {
      expect(seasons.get(team.entry)!.weeks).toHaveLength(answer.gameweek);
      expect(seasons.get(team.entry)!.weeks.at(-1)!.total).toBe(team.total);
      expect(seasons.get(team.entry)!.chips.every((c) => c.gameweek <= answer.gameweek)).toBe(true);
    }
    // In the middle of the table, with teams on both sides.
    expect(answer.you.total).toBeLessThan(Math.max(...answer.rivals.map((r) => r.total)));
    expect(answer.you.total).toBeGreaterThan(Math.min(...answer.rivals.map((r) => r.total)));
  });

  it("gives every team a legal squad of real players", () => {
    const byId = new Map(bootstrap.elements.map((e) => [e.id, e]));
    const listed = new Map(players.map((p) => [p.id, p]));
    for (const { picks } of teams) {
      const squad = picks.map(([id]) => byId.get(id)!);
      expect(new Set(squad).size).toBe(15);
      expect([1, 2, 3, 4].map((type) => squad.filter((e) => e.element_type === type).length)).toEqual([2, 5, 5, 3]);
      expect(Math.max(...squad.map((e) => squad.filter((o) => o.team === e.team).length))).toBeLessThanOrEqual(3);
      expect(picks.filter(([, m]) => m >= 2)).toHaveLength(1);
      for (const e of squad) expect(listed.get(e.id)?.name).toBe(e.web_name);
    }
  });

  it("has something to show in every list, and is the same every time", () => {
    const comparison = compareRivals(answer);
    expect(comparison.theyHave.length).toBeGreaterThan(2);
    expect(comparison.youHave.length).toBeGreaterThan(0);
    expect(comparison.captains.length).toBeGreaterThan(1);
    expect(buildRivalExample(bootstrap)).toEqual({ answer, history, players, next, live: null });
  });

  it("has a gameweek in play for the live table, with a substitution and an armband to project", () => {
    const example = buildRivalExample(bootstrap, undefined, undefined, fixtures)!;
    expect(example.answer).toEqual(answer);
    expect(isLiveFeed(example.live)).toBe(true);
    const data = unpackLiveFeed(example.live!);
    expect(data.live.gameweek).toBe(answer.gameweek);
    const byId = new Map(example.players.map((p) => [p.id, p]));
    const facts = gameweekFacts(data, (id) => byId.get(id)?.teamId);
    expect(facts.inPlay).toBe(true);
    expect(facts.over).toBe(false);
    const position = (id: number) => byId.get(id)?.position;
    const seasons = { teams: [...decodeHistories(history).values()].map((h) => ({ history: h })), from: history.from };
    const { rows, totals } = liveLeague(answer, projectedPoints(data), facts, position, seasons);
    expect(totals).toBe(true);
    expect(rows).toHaveLength(EXAMPLE_RIVALS + 1);
    expect(rows.some((r) => r.subs.length > 0 && !r.subs[0].waiting)).toBe(true);
    expect(rows.some((r) => r.armband !== null)).toBe(true);
    expect(rows.some((r) => r.left > 0)).toBe(true);
    expect(rows.every((r) => r.points > 0)).toBe(true);
    const cheer = cheerFor(answer, facts, position, (id) => byId.get(id)?.teamId);
    expect(cheer.cheer.length).toBeGreaterThan(0);
    expect(cheer.fear.length).toBeGreaterThan(0);
    expect(buildRivalExample(bootstrap, undefined, undefined, fixtures)).toEqual(example);
  });

  it("carries expected points only when there are some", () => {
    expect(next).toBeNull();
    expect(players.every((p) => p.xp === undefined)).toBe(true);
    const some = buildRivalExample(bootstrap, new Map([[players[0].id, [11, 4.5] as const]]))!;
    expect(some.next).toBe(11);
    expect(some.players[0].xp).toBe(4.5);
  });

  it("is left out before a gameweek is final, and before anyone owns anyone", () => {
    const elements = bootstrap.elements.map((e) => ({ ...e, selected_by_percent: "0.0" }));
    expect(buildRivalExample({ ...bootstrap, elements })).toBeNull();
    expect(buildRivalExample({ ...bootstrap, events: bootstrap.events.map((e) => ({ ...e, finished: false })) })).toBeNull();
  });
});
