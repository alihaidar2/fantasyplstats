import { describe, expect, it } from "vitest";
import { loadCreatorCalls } from "../src/lib/creator-calls";
import type { CreatorCallsFile } from "../src/lib/creators/calls";
import { loadManagerTeams } from "../src/lib/manager-teams";
import { opinionsMetadata } from "../src/lib/metadata";
import { buildNav, sectionOf } from "../src/lib/nav";
import { buildOpinionsPage } from "../src/lib/opinion-pages";
import { buildSitemap } from "../src/lib/sitemap";
import { PATHS } from "../src/lib/site";
import {
  agreedPlayers,
  allHigh,
  callView,
  disagree,
  movedView,
  oddOnesOut,
  placesInPosition,
  placeView,
  shareView,
  worthDiscussing,
  type OpinionPlayer,
  type View,
} from "../src/lib/stats/opinions";
import { parseDeadlineArchive } from "../src/lib/fpl";
import { buildFixtureSnapshot } from "./fixture-client";
import { sampleRecordText } from "./projection-sample";

const player = (id: number, owned: number, views: View[], strengths: (number | null)[] = views): OpinionPlayer => ({ id, owned, views, strengths });

describe("a source's reading", () => {
  it("ranks within the position, with ties sharing the best place", () => {
    const places = placesInPosition([
      { id: 1, position: 4, value: 6 },
      { id: 2, position: 4, value: 5 },
      { id: 3, position: 4, value: 5 },
      { id: 4, position: 4, value: 1 },
      { id: 5, position: 3, value: 2 },
    ]);
    expect(places.get(1)).toEqual({ place: 1, last: 1, of: 4 });
    expect(places.get(2)).toEqual({ place: 2, last: 3, of: 4 });
    expect(places.get(3)).toEqual({ place: 2, last: 3, of: 4 });
    expect(places.get(4)).toEqual({ place: 4, last: 4, of: 4 });
    expect(places.get(5)).toEqual({ place: 1, last: 1, of: 1 });
  });

  it("is high in the top group, low outside twice it", () => {
    const at = (place: number, last = place) => ({ place, last, of: 80 });
    expect([1, 9, 10, 18, 19].map((p) => placeView(at(p), 4, 3))).toEqual([1, 1, 0, 0, -1]);
    expect(placeView(at(6), 1, 3)).toBe(1);
    expect(placeView(at(7), 1, 3)).toBe(0);
    // Two level in 9th and 10th: the tie doesn't fit in the top 9.
    expect(placeView(at(9, 10), 4, 3)).toBe(0);
    expect(placeView(at(1), 4, 0)).toBe(-1);
  });

  it("goes by share of a group of managers", () => {
    expect([7, 6, 3, 2, 0].map((n) => shareView(n, 28))).toEqual([1, 0, 0, -1, -1]);
    expect(shareView(0, 0)).toBeNull();
  });

  it("moves the crowd one level for a net 1% of managers", () => {
    expect(movedView(-1, 100, 10_000)).toBe(0);
    expect(movedView(0, 100, 10_000)).toBe(1);
    expect(movedView(1, 500, 10_000)).toBe(1);
    expect(movedView(1, -100, 10_000)).toBe(0);
    expect(movedView(-1, -100, 10_000)).toBe(-1);
    expect(movedView(1, -99, 10_000)).toBe(1);
    expect(movedView(1, -100, 0)).toBe(1);
  });

  it("weighs creators for against creators selling, and has none when nobody named him", () => {
    expect(callView(2, 1)).toBe(1);
    expect(callView(1, 1)).toBe(0);
    expect(callView(0, 1)).toBe(-1);
    expect(callView(0, 0)).toBeNull();
  });
});

describe("agreement and disagreement", () => {
  it("needs two readings to agree, and ignores a source that says nothing", () => {
    expect(allHigh([1, 1, null])).toBe(true);
    expect(allHigh([1, null, null])).toBe(false);
    expect(allHigh([1, 1, 0])).toBe(false);
    expect(allHigh([])).toBe(false);
  });

  it("needs opposite sides to disagree", () => {
    expect(disagree([1, 0, -1])).toBe(true);
    expect(disagree([1, 0, null])).toBe(false);
    expect(disagree([-1, -1, 0])).toBe(false);
  });

  it("lists agreed players by how many sources spoke, then ownership, then id", () => {
    const players = [player(4, 60, [1, 1, null]), player(3, 20, [1, 1, 1]), player(2, 60, [1, 1, null]), player(1, 90, [1, 0, 1])];
    expect(agreedPlayers(players).map((p) => p.id)).toEqual([3, 2, 4]);
  });

  it("finds each source's odd one out, once per player", () => {
    const players = [
      player(1, 10, [1, -1, -1], [-1, 0, 10]),
      player(2, 30, [1, -1, 0], [-2, 0, 30]),
      player(3, 40, [-1, 1, 1], [-50, 9, 40]),
      player(4, 50, [0, 0, 1], [-20, 4, 50]),
    ];
    const found = oddOnesOut(players, 3);
    // Source 0 has 1 and 2 high: 1 has two sources against. Source 1 has 3 high against source 0. Then source 1 has 2 low against source 0.
    expect(found.map((f) => [f.player.id, f.source, f.view, f.against])).toEqual([
      [1, 0, 1, [1, 2]],
      [3, 1, 1, [0]],
      [2, 1, -1, [0]],
    ]);
  });

  it("settles a tie in opposition by the source's own order, then ownership", () => {
    const players = [player(1, 90, [1, -1], [-5, 0]), player(2, 5, [1, -1], [-1, 0]), player(3, 50, [1, -1], [-1, 0])];
    expect(oddOnesOut(players, 2)[0].player.id).toBe(3);
  });

  it("keeps players a source has high or 5% own", () => {
    expect(worthDiscussing({ owned: 5, views: [-1, null] })).toBe(true);
    expect(worthDiscussing({ owned: 4.9, views: [0, -1] })).toBe(false);
    expect(worthDiscussing({ owned: 0, views: [1, -1] })).toBe(true);
  });
});

describe("the page", async () => {
  const { snapshot } = await buildFixtureSnapshot();
  const managerTeams = loadManagerTeams("test/fixtures/managers.json");
  const creatorCalls = loadCreatorCalls("test/fixtures/creator-calls");
  const full = buildOpinionsPage(snapshot, { managerTeams, creatorCalls })!;
  const ids = (page: typeof full | null) => page?.sources.map((s) => s.id);
  const row = (page: typeof full, id: number) => page.rows.find((r) => r[0] === id)!;
  const idOf = (name: string) => snapshot.bootstrap.elements.find((e) => e.web_name === name)!.id;

  it("has a column per source it was given, and one cell per column", () => {
    expect(full.gameweek).toBe(4);
    expect(ids(full)).toEqual(["model", "elite", "creators", "crowd"]);
    expect(full.rows.every((r) => r[5].length === 4)).toBe(true);
    expect(full.split).toBe(full.rows.filter((r) => disagree(r[5].map((c) => c[0]))).length);
  });

  it("drops a missing source, and calls for another gameweek", () => {
    expect(ids(buildOpinionsPage(snapshot))).toEqual(["model", "crowd"]);
    expect(ids(buildOpinionsPage(snapshot, { creatorCalls: creatorCalls.filter((f) => f.gameweek !== 4) }))).toEqual(["model", "crowd"]);
    expect(ids(buildOpinionsPage(snapshot, { managerTeams: { ...managerTeams!, season: "2025-26" } }))).toEqual(["model", "crowd"]);
  });

  it("is null with fewer than two sources", () => {
    const bootstrap = snapshot.bootstrap;
    const over = { ...snapshot, bootstrap: { ...bootstrap, events: bootstrap.events.map((e) => ({ ...e, is_next: false })) } };
    expect(buildOpinionsPage(over, { managerTeams, creatorCalls })).toBeNull();
    const unowned = { ...snapshot, bootstrap: { ...bootstrap, elements: bootstrap.elements.map((e) => ({ ...e, selected_by_percent: "0.0" })) } };
    expect(buildOpinionsPage(unowned)).toBeNull();
  });

  it("adds FPL's own figure from the deadline record of the next gameweek", () => {
    const sample = JSON.parse(sampleRecordText(snapshot)) as unknown;
    const base = parseDeadlineArchive(sample);
    const first = base.players[0].id;
    const record = (gameweek: number, figure: (id: number) => number | null) => ({ ...base, gameweek, players: base.players.map((p) => ({ ...p, epNext: figure(p.id) })) });
    const page = buildOpinionsPage(snapshot, { deadlineRecord: record(4, (id) => (id === first ? 9.5 : 1)) })!;
    expect(ids(page)).toEqual(["model", "crowd", "fpl"]);
    expect(row(page, first)[5][2]).toEqual([1, -1, "1st", "9.5 pts"]);
    expect(ids(buildOpinionsPage(snapshot, { deadlineRecord: record(3, () => 2) }))).toEqual(["model", "crowd"]);
    expect(ids(buildOpinionsPage(snapshot, { deadlineRecord: record(4, () => 0) }))).toEqual(["model", "crowd"]);
    expect(ids(buildOpinionsPage(snapshot, { deadlineRecord: record(4, () => null) }))).toEqual(["model", "crowd"]);
  });

  it("counts creators once each, both ways, and says when nobody named a player", () => {
    // Saka: two buy him and both captain him. J.Timber: two sell him.
    expect(row(full, idOf("Saka"))[5][2]).toEqual([1, 2, "+2", "2 buying, 2 captaining"]);
    const file = creatorCalls.find((f) => f.gameweek === 4)!;
    const saka = { id: idOf("Saka"), name: "Saka" };
    const seller = file.calls.findIndex((c) => !c.transfersIn.length && !c.transfersOut.length);
    const both: CreatorCallsFile = { ...file, calls: file.calls.map((c, i) => (i === seller ? { ...c, transfersOut: [saka] } : c)) };
    const page = buildOpinionsPage(snapshot, { creatorCalls: [both] })!;
    expect(row(page, saka.id)[5][1]).toEqual([1, 1, "+2 −1", "2 buying, 2 captaining, 1 selling"]);
    const unnamed = full.rows.find((r) => r[5][2][0] === null)!;
    expect(unnamed[5][2]).toEqual([null, null, "–", ""]);
  });

  it("writes a line for player pages that leaves out what they already show", () => {
    const line = full.lines.get(idOf("Saka"))!;
    expect(line).toMatch(/^\d+(st|nd|rd|th) of \d+ midfielders; creators: 2 buying, 2 captaining$/);
    expect(line).not.toMatch(/elite|%/);
  });

  it("never shows a transcript quote or a verdict", () => {
    const text = JSON.stringify({ ...full, lines: [...full.lines] });
    for (const call of creatorCalls.flatMap((f) => f.calls)) for (const quote of call.evidence) expect(text).not.toContain(quote.text);
    expect(text).not.toMatch(/better pick|should (buy|sell)|must-have|guarantee|\btips?\b/i);
  });

  it("is in the menu, the sitemap and search results only when it has something to show", () => {
    const links = (opinions: boolean) =>
      buildNav({ season: "2026-27", latest: 3, teamOfTheWeek: 2, recaps: false, creators: false, teams: false, opinions }).flatMap((s) => s.links.map((l) => l.href));
    expect(links(true)).toContain(PATHS.opinions);
    expect(links(false)).not.toContain(PATHS.opinions);
    expect(sectionOf(PATHS.opinions)).toBe("players");
    const listed = (has: boolean) => buildSitemap(snapshot, [], [], null, [], new Date(), has).some((e) => e.url.endsWith(PATHS.opinions));
    expect(listed(true)).toBe(true);
    expect(listed(false)).toBe(false);
    expect(opinionsMetadata(17).robots).toBeUndefined();
    expect(opinionsMetadata(null).robots).toEqual({ index: false });
  });
});
