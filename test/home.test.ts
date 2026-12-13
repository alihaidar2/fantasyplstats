import { describe, expect, it } from "vitest";
import { averageDifficulty, buildFixtureMatrix, parseSnapshot, type Snapshot } from "../src/lib/fpl";
import {
  buildHomePage,
  buildThisWeek,
  easiestFixtures,
  formatDeadline,
  formatShortDeadline,
  HOME_LIST_LENGTH,
  HOME_RECAP_LINES,
  mostTransferredIn,
  nextDeadline,
  priceMoves,
  recapLine,
} from "../src/lib/home";
import { cardTitle, formatNumbersInText } from "../src/lib/recap/cards";
import { cardToText } from "../src/lib/recap/text";
import type { CardRecap, ParagraphRecap } from "../src/lib/recap/recap";
import { compareNewestFirst, toPublishedRecap } from "../src/lib/recaps";
import { buildFixtureSnapshot } from "./fixture-client";
import { loadRecapRaw } from "./recap/helpers";

/** The recorded 2026/27 snapshot: GW4 current, GW5 next, 355 players. */
const loadSnapshot = (): Snapshot => parseSnapshot(loadRecapRaw("snapshot.json"));
const sample = () => loadRecapRaw("sample-recap.json") as CardRecap;
const sampleV1 = () => loadRecapRaw("sample-recap-v1.json") as ParagraphRecap;

describe("buildHomePage", () => {
  it("leads with the newest recap: headline, its figures and a line per story card", () => {
    const snapshot = loadSnapshot();
    const recaps = [
      toPublishedRecap({ ...sample(), gameweek: 3, headline: "Older" }),
      toPublishedRecap(sample()),
      toPublishedRecap({ ...sample(), season: "2025-26", gameweek: 38, headline: "Last season" }),
    ].sort(compareNewestFirst);

    const home = buildHomePage(snapshot, recaps);
    expect(home.latest?.recap.path).toBe("/recap/2026-27/gw4/");
    expect(home.latest?.recap.headline).toBe(sample().headline);
    expect(home.latest?.seasonLabel).toBe("2026/27");

    const cards = sample().cards;
    const numbers = cards.find((c) => c.type === "numbers")!;
    expect(home.latest?.figures).toHaveLength(numbers.type === "numbers" ? numbers.items.length : 0);
    const stories = cards.filter((c) => c.type !== "numbers").slice(0, HOME_RECAP_LINES);
    expect(home.latest?.lines.map((l) => l.label)).toEqual(stories.map((c) => cardTitle(c).charAt(0).toLowerCase() + cardTitle(c).slice(1)));
    // The first story is the captaincy: its line is the card's own text, or the card as text without its title.
    const captaincy = stories[0];
    expect(captaincy.type).toBe("captaincy");
    const line = home.latest!.lines[0].text;
    if ("text" in captaincy && captaincy.text) expect(line).toBe(formatNumbersInText(captaincy.text.trim()));
    else expect(cardToText(captaincy)).toBe(`${cardTitle(captaincy)}: ${line}`);
  });

  it("turns a story card without its own text into its text form, title dropped", () => {
    const card = { ...sample().cards.find((c) => c.type === "players")!, text: undefined };
    expect(recapLine(card)).toEqual({ label: expect.any(String), text: cardToText(card).slice(cardTitle(card).length + 2) });
    expect(recapLine(card).text).toMatch(/scored/);
  });

  it("shows the first paragraph of a version 1 recap, with no figures", () => {
    const home = buildHomePage(loadSnapshot(), [toPublishedRecap(sampleV1())]);
    expect(home.latest?.figures).toEqual([]);
    expect(home.latest?.lines).toEqual([{ label: "", text: formatNumbersInText(sampleV1().paragraphs[0]) }]);
  });

  it("is about the recap's gameweek, with FPL's numbers as KPI tiles and the chips played", () => {
    const snapshot = loadSnapshot();
    const home = buildHomePage(snapshot, [toPublishedRecap({ ...sample(), gameweek: 3 })]);
    expect(home.gameweek).toMatchObject({ gameweek: 3, path: "/gameweeks/3/" });
    const event = snapshot.bootstrap.events.find((e) => e.id === 3)!;
    const kpis = Object.fromEntries(home.gameweek!.kpis.map((k) => [k.label, k]));
    expect(kpis.Average.value).toBe(String(event.average_entry_score));
    expect(kpis.Highest.value).toBe(String(event.highest_score));
    expect(kpis["Top scorer"]).toMatchObject({ value: String(event.top_element_info!.points), player: { id: event.top_element_info!.id } });
    const goals = snapshot.fixtures
      .filter((f) => f.event === 3 && f.team_h_score != null)
      .reduce((n, f) => n + f.team_h_score! + f.team_a_score!, 0);
    expect(kpis.Goals.value).toBe(String(goals));
    expect(home.gameweek!.chips.map((c) => c.played)).toEqual([...home.gameweek!.chips.map((c) => c.played)].sort((a, b) => b - a));
  });

  it("gives the captain's points from the history, or just the name without it", () => {
    const snapshot = loadSnapshot();
    const recap = [toPublishedRecap(sample())];
    const captain = buildHomePage(snapshot, recap).gameweek!.kpis.find((k) => k.player?.id === 411 && k.label !== "Top scorer");
    const points = snapshot.summaries[411]?.history.filter((h) => h.round === 4).reduce((n, h) => n + h.total_points, 0);
    if (points === undefined) expect(captain).toMatchObject({ label: "Most captained", value: "Haaland" });
    else expect(captain).toMatchObject({ label: "Captain", value: String(points), note: "Haaland" });

    const withoutHistory = { ...snapshot, summaries: undefined };
    expect(buildHomePage(withoutHistory, recap).gameweek!.kpis.find((k) => k.player?.id === 411 && k.label !== "Top scorer")).toMatchObject({
      label: "Most captained",
      value: "Haaland",
    });
  });

  it("without a recap, is about the latest gameweek that has started", () => {
    const snapshot = loadSnapshot();
    const without = buildHomePage(snapshot, []);
    expect(without.latest).toBeNull();
    expect(without.gameweek?.gameweek).toBe(4);
    expect(without.thisWeek).toEqual(buildHomePage(snapshot, [toPublishedRecap(sample())]).thisWeek);
    expect(without.thisWeek.deadline?.gameweek).toBe(5);
    expect(without.thisWeek.easiestFixtures.length).toBeGreaterThan(0);
  });

  it("has no gameweek before the season starts", () => {
    const snapshot = loadSnapshot();
    for (const e of snapshot.bootstrap.events) Object.assign(e, { finished: false, data_checked: false, is_current: false, is_previous: false });
    for (const f of snapshot.fixtures) f.started = false;
    expect(buildHomePage(snapshot, []).gameweek).toBeNull();
  });

  it("uses the latest gameweek when the recap is from another season", () => {
    const home = buildHomePage(loadSnapshot(), [toPublishedRecap({ ...sample(), season: "2025-26", gameweek: 38 })]);
    expect(home.gameweek?.gameweek).toBe(4);
  });

  it("builds from the small CI snapshot too, with or without a recap", async () => {
    const { snapshot } = await buildFixtureSnapshot(new Date("2026-11-21T12:00:00Z"));
    const without = buildHomePage(snapshot, []);
    expect(without.latest).toBeNull();
    expect(without.thisWeek.deadline?.gameweek).toBe(4);

    // The CI snapshot includes every player the recorded match stats name, so
    // GW4's top scorer and most-captained player are in it.
    const withRecap = buildHomePage(snapshot, [toPublishedRecap(sample())]);
    expect(withRecap.gameweek?.gameweek).toBe(4);
    const kpis = withRecap.gameweek!.kpis;
    expect(kpis.find((k) => k.label === "Top scorer")).toMatchObject({ value: "17", player: { id: 124 } });
    expect(kpis.find((k) => k.player?.id === 411 && k.label !== "Top scorer")?.player?.name).toBe("Haaland");
  });
});

describe("this week", () => {
  it("shows the next deadline in UK time", () => {
    const deadline = nextDeadline(loadSnapshot().bootstrap.events);
    expect(deadline).toEqual({
      gameweek: 5,
      time: "2026-09-18T17:30:00Z",
      label: formatDeadline("2026-09-18T17:30:00Z"),
      short: "Fri 18:30",
    });
    expect(formatShortDeadline("2026-12-05T11:00:00Z")).toBe("Sat 11:00");
    expect(formatDeadline("2026-09-18T17:30:00Z")).toMatch(/^Fri 18 Sept?, 18:30 UK time$/);
    expect(formatDeadline("2026-12-05T11:00:00Z")).toMatch(/^Sat 5 Dec, 11:00 UK time$/);
  });

  it("has no deadline once the season is over", () => {
    const snapshot = loadSnapshot();
    for (const e of snapshot.bootstrap.events) e.is_next = false;
    expect(buildThisWeek(snapshot).deadline).toBeNull();
  });

  it("ranks the easiest runs by the Fixtures page's average over its default range", () => {
    const snapshot = loadSnapshot();
    const { range, teams } = easiestFixtures(snapshot);
    const matrix = buildFixtureMatrix(snapshot.bootstrap, snapshot.fixtures);
    expect(range).toEqual(matrix.defaultRange);
    expect(teams).toHaveLength(HOME_LIST_LENGTH);

    const [from, to] = matrix.defaultRange;
    const all = matrix.rows.map((r) => averageDifficulty(r, from, to)!).sort((a, b) => a - b);
    expect(teams.map((t) => t.average)).toEqual(all.slice(0, HOME_LIST_LENGTH));
    for (const t of teams) {
      const row = matrix.rows.find((r) => r.team === t.team)!;
      expect(t.average).toBe(averageDifficulty(row, from, to));
      expect(t.weeks).toEqual(row.weeks.slice(from - 1, to));
      expect(t.name).not.toBe(t.team);
    }
  });

  it("puts a double gameweek ahead on a tie and leaves out teams with no fixtures", () => {
    const snapshot = loadSnapshot();
    const [from] = buildFixtureMatrix(snapshot.bootstrap, snapshot.fixtures).defaultRange;
    // Every fixture difficulty 3, then give one team an extra game in the first gameweek.
    for (const f of snapshot.fixtures) Object.assign(f, { team_h_difficulty: 3, team_a_difficulty: 3 });
    const first = snapshot.fixtures.find((f) => f.event === from)!;
    snapshot.fixtures.push({ ...first, id: 99999, team_h: first.team_a, team_a: first.team_h });
    const { teams } = easiestFixtures(snapshot, 20);
    const shortName = (id: number) => snapshot.bootstrap.teams.find((t) => t.id === id)!.short_name;
    expect(teams.slice(0, 2).map((t) => t.team).sort()).toEqual([shortName(first.team_h), shortName(first.team_a)].sort());

    snapshot.fixtures = snapshot.fixtures.filter((f) => f.event === null || f.event < from);
    expect(easiestFixtures(snapshot)).toEqual({ range: null, teams: [] });
  });

  it("lists the biggest price risers and fallers since the deadline", () => {
    const { bootstrap } = loadSnapshot();
    const { risers, fallers } = priceMoves(bootstrap);
    expect(risers.length).toBeGreaterThan(0);
    expect(fallers.length).toBeGreaterThan(0);
    expect(risers.length).toBeLessThanOrEqual(HOME_LIST_LENGTH);
    expect(risers.every((m) => m.change > 0)).toBe(true);
    expect(fallers.every((m) => m.change < 0)).toBe(true);
    expect(risers.map((m) => m.change)).toEqual([...risers.map((m) => m.change)].sort((a, b) => b - a));
    expect(fallers.map((m) => m.change)).toEqual([...fallers.map((m) => m.change)].sort((a, b) => a - b));

    const top = bootstrap.elements.find((e) => e.id === risers[0].id)!;
    expect(risers[0]).toMatchObject({
      price: top.now_cost / 10,
      change: top.cost_change_event / 10,
      path: `/players/${top.id}/`,
    });
  });

  it("breaks price ties by ownership", () => {
    const { bootstrap } = loadSnapshot();
    const [a, b] = bootstrap.elements;
    for (const e of bootstrap.elements) e.cost_change_event = 0;
    Object.assign(a, { cost_change_event: 1, selected_by_percent: "1.0" });
    Object.assign(b, { cost_change_event: 1, selected_by_percent: "20.0" });
    expect(priceMoves(bootstrap).risers.map((m) => m.id)).toEqual([b.id, a.id]);
    expect(priceMoves(bootstrap).fallers).toEqual([]);
  });

  it("lists the most transferred-in players", () => {
    const { bootstrap } = loadSnapshot();
    const players = mostTransferredIn(bootstrap);
    expect(players).toHaveLength(HOME_LIST_LENGTH);
    const expected = [...bootstrap.elements]
      .sort((a, b) => b.transfers_in_event - a.transfers_in_event)
      .slice(0, HOME_LIST_LENGTH)
      .map((e) => e.transfers_in_event);
    expect(players.map((p) => p.transfersIn)).toEqual(expected);
  });

  it("says which deadline the counters run from", () => {
    expect(buildThisWeek(loadSnapshot()).sinceGameweek).toBe(4);
  });
});
