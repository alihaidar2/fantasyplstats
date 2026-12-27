import { describe, expect, it } from "vitest";
import { averageDifficulty, buildFixtureMatrix, parseSnapshot, type Snapshot } from "../src/lib/fpl";
import {
  buildHomePage,
  buildThisWeek,
  easiestFixtures,
  formatDeadline,
  formatShortDeadline,
  gameweekTitle,
  HOME_LIST_LENGTH,
  HOME_RECAP_LINES,
  HOME_TOP_SCORERS,
  mostTransferredIn,
  nextDeadline,
  playerKits,
  priceMoves,
  recapLine,
  topScorers,
} from "../src/lib/home";
import { playerPath } from "../src/lib/site";
import { formatCountdown } from "../src/lib/countdown";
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

  it("is about the recap's gameweek until the next is settled, with FPL's numbers as KPI tiles and the chips played", () => {
    const snapshot = loadSnapshot();
    const older = [toPublishedRecap({ ...sample(), gameweek: 3 })];
    expect(buildHomePage(snapshot, older)).toMatchObject({ gameweek: { gameweek: 4, title: "Gameweek 4 is settled" }, latest: { recap: { gameweek: 3 } } });
    snapshot.bootstrap.events.find((e) => e.id === 4)!.data_checked = false;
    const home = buildHomePage(snapshot, [toPublishedRecap({ ...sample(), gameweek: 3 })]);
    expect(home.gameweek).toMatchObject({ gameweek: 3, path: "/gameweeks/2026-27/3/" });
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
      path: playerPath(top),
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

describe("the band", () => {
  it("titles the gameweek by its state", () => {
    expect(gameweekTitle(16, "settled")).toBe("Gameweek 16 is settled");
    expect(gameweekTitle(16, "finished")).toBe("Gameweek 16 has finished");
    expect(gameweekTitle(16, "in-progress")).toBe("Gameweek 16 is in progress");
    expect(buildHomePage(loadSnapshot(), []).gameweek?.title).toMatch(/^Gameweek 4 (is|has) /);
  });

  it("says who top scored, what the most-captained player scored and which gameweek is next", () => {
    const snapshot = loadSnapshot();
    const { lead, kpis } = buildHomePage(snapshot, []).gameweek!;
    const top = kpis.find((k) => k.label === "Top scorer")!;
    expect(lead).toContain(`${top.player!.name} top scored with ${top.value}`);
    const captain = kpis.find((k) => k.label === "Captain");
    if (captain && captain.player!.id !== top.player!.id) expect(lead).toContain(`${captain.player!.name}, the most-captained player, scored ${captain.value}`);
    expect(lead.endsWith("Next up, Gameweek 5.")).toBe(true);

    // In a gameweek that isn't over, the scores are "so far".
    const event = snapshot.bootstrap.events.find((e) => e.id === 4)!;
    Object.assign(event, { finished: false, data_checked: false });
    expect(buildHomePage(snapshot, []).gameweek!.lead).toContain("so far");
  });

  it("lists the gameweek's top scorers from FPL's team of the week, with what the points came from", () => {
    const snapshot = loadSnapshot();
    const scorers = topScorers(snapshot, 4);
    expect(scorers).toHaveLength(HOME_TOP_SCORERS);
    const team = [...snapshot.dreamTeams[4].team].sort((a, b) => b.points - a.points);
    expect(scorers.map((s) => s.points)).toEqual(team.slice(0, HOME_TOP_SCORERS).map((p) => p.points));
    expect(scorers[0].id).toBe(snapshot.dreamTeams[4].top_player!.id);
    expect(buildHomePage(snapshot, []).gameweek!.topScorers).toEqual(scorers);

    for (const s of scorers) {
      const element = snapshot.bootstrap.elements.find((e) => e.id === s.id)!;
      const club = snapshot.bootstrap.teams.find((t) => t.id === element.team)!;
      expect(s).toMatchObject({ path: playerPath(snapshot.bootstrap.elements.find((e) => e.id === s.id)!), team: club.short_name, clubName: club.name });
      expect(["GKP", "DEF", "MID", "FWD"][element.element_type - 1]).toBe(s.position);
      const rows = snapshot.summaries[s.id].history.filter((h) => h.round === 4);
      const goals = rows.reduce((n, h) => n + h.goals_scored, 0);
      if (goals > 0) expect(s.detail.startsWith(`${goals} goal${goals === 1 ? "" : "s"}`)).toBe(true);
      expect(s.detail.split(", ").length).toBeLessThanOrEqual(2);
    }
  });

  it("ranks from the players' histories before FPL names its team, and lists nobody without either", () => {
    const snapshot = loadSnapshot();
    const settled = topScorers(snapshot, 4);
    const before = topScorers({ ...snapshot, dreamTeams: {} }, 4);
    expect(before.map((s) => s.points)).toEqual(settled.map((s) => s.points));
    expect(before[0].detail).toBe(settled.find((s) => s.id === before[0].id)?.detail ?? before[0].detail);
    // Histories for only some players can't say who scored most.
    const some = Object.fromEntries(Object.entries(snapshot.summaries).slice(0, 5));
    expect(topScorers({ ...snapshot, dreamTeams: {}, summaries: some }, 4)).toEqual([]);
    expect(topScorers({ ...snapshot, dreamTeams: {}, summaries: undefined }, 4)).toEqual([]);
    // The team of the week alone still gives the scorers, without a detail line.
    expect(topScorers({ ...snapshot, summaries: undefined }, 4).map((s) => [s.points, s.detail])).toEqual(settled.map((s) => [s.points, ""]));
  });

  it("counts a clean sheet for a defender who played an hour and conceded nothing", () => {
    const snapshot = loadSnapshot();
    const fixture = snapshot.fixtures.find((f) => f.event === 4 && f.team_h_score != null)!;
    const defender = snapshot.bootstrap.elements.find((e) => e.element_type === 2 && e.team === fixture.team_h)!;
    Object.assign(fixture, { team_a_score: 0 });
    snapshot.summaries[defender.id] = {
      history: [{ ...snapshot.summaries[defender.id].history[0], fixture: fixture.id, round: 4, was_home: true, minutes: 90, total_points: 30, goals_scored: 0, assists: 1, bonus: 3 }],
    };
    snapshot.dreamTeams[4].team[0] = { ...snapshot.dreamTeams[4].team[0], element: defender.id, points: 30 };
    expect(topScorers(snapshot, 4)[0]).toMatchObject({ id: defender.id, points: 30, position: "DEF", detail: "1 assist, clean sheet" });
  });

  it("gives the managers ranked in the gameweek, the base of each chip's share", () => {
    const snapshot = loadSnapshot();
    const ranked = snapshot.bootstrap.events.find((e) => e.id === 4)!.ranked_count;
    expect(buildHomePage(snapshot, []).gameweek!.managers).toBe(ranked > 0 ? ranked : null);
  });
});

describe("shirts", () => {
  it("looks up a player's club and position by their page", () => {
    const { bootstrap } = loadSnapshot();
    const kits = playerKits(bootstrap);
    const haaland = bootstrap.elements.find((e) => e.id === 411)!;
    const club = bootstrap.teams.find((t) => t.id === haaland.team)!;
    expect(kits("/players/223094/")).toEqual({ club: club.short_name, clubName: club.name, position: "FWD" });
    expect(kits("/players/999999/")).toBeNull();
    expect(kits(null)).toBeNull();
  });

  it("gives price moves and transfer targets what a shirt card needs", () => {
    const { bootstrap } = loadSnapshot();
    const kits = playerKits(bootstrap);
    for (const m of [...priceMoves(bootstrap).risers, ...priceMoves(bootstrap).fallers]) {
      const element = bootstrap.elements.find((e) => e.id === m.id)!;
      expect(m).toMatchObject({ position: kits(m.path)!.position, clubName: kits(m.path)!.clubName, ownership: Number(element.selected_by_percent) });
    }
    for (const p of mostTransferredIn(bootstrap)) {
      const element = bootstrap.elements.find((e) => e.id === p.id)!;
      expect(p).toMatchObject({ position: kits(p.path)!.position, price: element.now_cost / 10 });
    }
  });
});

describe("the story of the week", () => {
  it("leads with the captaincy card and puts the next story cards beside it", () => {
    const home = buildHomePage(loadSnapshot(), [toPublishedRecap(sample())]);
    const cards = sample().cards;
    const captaincy = cards.find((c) => c.type === "captaincy")!;
    if (captaincy.type !== "captaincy") throw new Error("no captaincy card");
    expect(home.latest!.captain).toMatchObject({
      name: captaincy.player,
      path: "/players/223094/",
      kit: { position: "FWD" },
      points: captaincy.points,
      ownership: captaincy.ownership,
      badge: captaincy.badge,
      text: captaincy.text,
    });
    expect(home.latest!.captain!.tiles.map((t) => [t.value, t.label, t.player])).toEqual(
      captaincy.tiles!.map((t) => [t.value, t.label, t.player ?? null]),
    );

    const stories = cards.filter((c) => c.type !== "numbers" && c.type !== "captaincy").slice(0, HOME_RECAP_LINES);
    expect(home.latest!.stories.map((s) => [s.kind, s.title])).toEqual(stories.map((c) => [c.type, cardTitle(c)]));
    const matches = home.latest!.stories.find((s) => s.kind === "matches");
    const card = cards.find((c) => c.type === "matches");
    if (matches?.kind !== "matches" || card?.type !== "matches") throw new Error("no matches card");
    // The score with a real dash, and a shirt for each club the snapshot knows.
    expect(matches.matches[0]).toEqual({
      home: { name: card.matches[0].home, short: expect.stringMatching(/^[A-Z]{3}$/) },
      away: { name: card.matches[0].away, short: expect.stringMatching(/^[A-Z]{3}$/) },
      score: card.matches[0].score.replace("-", "–"),
    });
    const players = home.latest!.stories.find((s) => s.kind === "players");
    if (players?.kind !== "players") throw new Error("no players card");
    expect(players.players[0]).toMatchObject({ name: "João Pedro", path: "/players/475168/", points: 12, detail: "1 goal, 1 assist", kit: { club: "CHE" } });
  });

  it("shows names without links or shirts when the recap is from another season", () => {
    const home = buildHomePage(loadSnapshot(), [toPublishedRecap({ ...sample(), season: "2025-26", gameweek: 38 })]);
    expect(home.latest!.captain).toMatchObject({ name: "Haaland", path: null, kit: null });
    for (const story of home.latest!.stories) {
      if (story.kind === "matches") expect(story.matches.every((m) => m.home.short === null && m.away.short === null)).toBe(true);
      if (story.kind === "players") expect(story.players.every((p) => p.path === null && p.kit === null)).toBe(true);
    }
  });

  it("has no captain or story cards for a recap of paragraphs", () => {
    const home = buildHomePage(loadSnapshot(), [toPublishedRecap(sampleV1())]);
    expect(home.latest).toMatchObject({ captain: null, stories: [] });
  });
});

describe("the countdown", () => {
  const deadline = "2026-12-26T11:00:00Z";
  const before = (ms: number) => formatCountdown(deadline, Date.parse(deadline) - ms);
  const MINUTE = 60_000;
  const HOUR = 60 * MINUTE;

  it("says how long is left in its two biggest units", () => {
    expect(before(3 * 24 * HOUR + 6 * HOUR + 20 * MINUTE)).toBe("3 days 6 hours to go");
    expect(before(24 * HOUR)).toBe("1 day to go");
    expect(before(5 * HOUR + 12 * MINUTE + 30_000)).toBe("5 hours 12 minutes to go");
    expect(before(HOUR)).toBe("1 hour to go");
    expect(before(MINUTE)).toBe("1 minute to go");
    expect(before(20_000)).toBe("Less than a minute to go");
  });

  it("says when the deadline has passed", () => {
    expect(before(0)).toBe("Less than a minute to go");
    expect(before(-1000)).toBe("Deadline passed");
    expect(formatCountdown("not a date", Date.now())).toBe("Deadline passed");
  });
});
