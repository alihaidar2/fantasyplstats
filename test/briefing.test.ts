import path from "node:path";
import { describe, expect, it } from "vitest";
import { BRIEFING_LIST, BRIEFING_SHORT_LIST, buildBriefing } from "../src/lib/briefing";
import { loadCreatorCalls } from "../src/lib/creator-calls";
import { buildCreatorsPage } from "../src/lib/creator-pages";
import { parseSnapshot, type Snapshot } from "../src/lib/fpl";
import { formatDeadline, priceMoves } from "../src/lib/home";
import { buildTeamsPage } from "../src/lib/manager-pages";
import { loadManagerTeams } from "../src/lib/manager-teams";
import { briefingMetadata } from "../src/lib/metadata";
import { loadRecaps } from "../src/lib/recaps";
import { buildFixtureSwings } from "../src/lib/stats/fixture-swings";
import { buildFixtureSnapshot } from "./fixture-client";
import { loadRecapRaw } from "./recap/helpers";

const FIXTURES = path.join(__dirname, "fixtures");
const calls = loadCreatorCalls(path.join(FIXTURES, "creator-calls"));
const teams = loadManagerTeams(path.join(FIXTURES, "managers.json"));
const recaps = loadRecaps(path.join(FIXTURES, "recaps"));

/** GW3 current, GW4 next: the sample calls (GW2-4) and teams (GW3) belong to it. */
const small = async (now = "2026-09-05T12:00:00Z") => (await buildFixtureSnapshot(new Date(now))).snapshot;
/** The recorded snapshot with full player data: GW4 current, GW5 next. */
const full = (): Snapshot => parseSnapshot(loadRecapRaw("snapshot.json"));

describe("the Deadline briefing", () => {
  it("puts the next gameweek's deadline, calls, elite moves and fixtures together", async () => {
    const snapshot = await small();
    const briefing = buildBriefing(snapshot, { creatorCalls: calls, managerTeams: teams });

    expect(briefing.deadline).toMatchObject({ gameweek: 4, label: formatDeadline("2026-09-12T12:30:00Z"), passed: false });

    const page = buildCreatorsPage(snapshot, calls).latest!;
    expect(briefing.experts).toMatchObject({ creators: 4, finalCount: 3, provisionalCount: 1 });
    expect(briefing.experts!.bought).toEqual(page.bought.slice(0, BRIEFING_SHORT_LIST));
    expect(briefing.experts!.captains).toEqual(page.captains.slice(0, BRIEFING_SHORT_LIST));
    expect(briefing.experts!.captainCalls).toBe(page.calls.filter((c) => c.captain).length);

    const elite = buildTeamsPage(snapshot, teams)!;
    expect(briefing.elite).toMatchObject({ gameweek: 3, managers: elite.managers, movers: elite.movers });
    expect(briefing.elite!.sold).toEqual(elite.sold.slice(0, BRIEFING_SHORT_LIST));
    expect(briefing.elite!.shifts?.rising).toEqual(elite.shifts?.rising.slice(0, BRIEFING_SHORT_LIST));

    const raw = snapshot.fixtures.filter((f) => f.event === 4);
    expect(briefing.fixtures!.matches.map((m) => m.id).sort()).toEqual(raw.map((f) => f.id).sort());
    const first = briefing.fixtures!.matches[0];
    const source = raw.find((f) => f.id === first.id)!;
    expect(first.home).toMatchObject({ team: { id: source.team_h }, difficulty: source.team_h_difficulty });
    expect(first.away).toMatchObject({ team: { id: source.team_a }, difficulty: source.team_a_difficulty });
  });

  it("never shows another gameweek's or season's calls as this one's", async () => {
    const snapshot = await small();
    const older = buildBriefing(snapshot, { creatorCalls: calls.filter((f) => f.gameweek !== 4) });
    expect(older.experts).toBeNull();
    expect(older.hasCreatorCalls).toBe(true);
    const gw4 = calls.find((f) => f.gameweek === 4)!;
    expect(buildBriefing(snapshot, { creatorCalls: [{ ...gw4, season: "2025-26" }] }).experts).toBeNull();
    expect(buildBriefing(snapshot, { creatorCalls: [{ ...gw4, calls: [] }] }).experts).toBeNull();
    // Newer files don't hide this gameweek's.
    expect(buildBriefing(snapshot, { creatorCalls: [{ ...gw4, gameweek: 5 }, gw4] }).experts?.creators).toBe(4);
  });

  it("is still useful with none of the optional content", async () => {
    const briefing = buildBriefing(await small());
    expect(briefing).toMatchObject({ experts: null, hasCreatorCalls: false, elite: null, recap: null });
    expect(briefing.deadline?.gameweek).toBe(4);
    expect(briefing.fixtures!.matches.length).toBeGreaterThan(0);
  });

  it("lists the clubs that play twice or not at all, and leaves fixtures out when none are scheduled", () => {
    // The recording is from November, so mark GW5 on as not played yet.
    const recorded = full();
    const snapshot = {
      ...recorded,
      bootstrap: {
        ...recorded.bootstrap,
        events: recorded.bootstrap.events.map((e) => (e.id >= 5 ? { ...e, finished: false, data_checked: false } : e)),
      },
      fixtures: recorded.fixtures.map((f) => ((f.event ?? 0) >= 5 ? { ...f, started: false, finished: false, finished_provisional: false } : f)),
    };
    const gw5 = snapshot.fixtures.filter((f) => f.event === 5);
    const [moved] = gw5;
    // One match moves out of GW5 and one of GW6's moves in.
    const extra = snapshot.fixtures.find((f) => f.event === 6 && ![f.team_h, f.team_a].some((t) => [moved.team_h, moved.team_a].includes(t)))!;
    const fixtures = snapshot.fixtures.map((f) => (f === moved ? { ...f, event: null } : f === extra ? { ...f, event: 5 } : f));
    const schedule = buildBriefing({ ...snapshot, fixtures }).fixtures!.schedule!;
    expect(schedule.doubles.map((d) => d.team.id).sort()).toEqual([extra.team_h, extra.team_a].sort());
    expect(schedule.blanks.map((t) => t.id).sort()).toEqual([moved.team_h, moved.team_a].sort());
    expect(buildBriefing(snapshot).fixtures).toMatchObject({ schedule: { doubles: [], blanks: [] } });
    expect(buildBriefing({ ...snapshot, fixtures: snapshot.fixtures.filter((f) => f.event !== 5) }).fixtures).toBeNull();
    // The recording as it is: GW5 has kicked off, so nothing is claimed about it.
    expect(buildBriefing(recorded).fixtures!.schedule).toBeNull();
  });

  it("takes the biggest swings, most-owned absences and price moves from their own pages", () => {
    const snapshot = full();
    const { fixtures, absences, prices } = buildBriefing(snapshot);
    const swings = buildFixtureSwings(snapshot);
    expect(fixtures!.easier).toEqual(swings.improving.slice(0, BRIEFING_SHORT_LIST));
    expect(fixtures!.harder).toEqual(swings.worsening.slice(0, BRIEFING_SHORT_LIST));

    const { flagged } = absences!;
    expect(flagged).toHaveLength(BRIEFING_LIST);
    expect(flagged.every((p) => ["injured", "doubtful", "suspended"].includes(p.status))).toBe(true);
    expect(flagged.map((p) => p.ownership)).toEqual(flagged.map((p) => p.ownership).sort((a, b) => b - a));

    const moves = priceMoves(snapshot.bootstrap);
    expect(moves.risers.length + moves.fallers.length > 0 ? prices : null).toEqual(
      moves.risers.length + moves.fallers.length > 0 ? { sinceGameweek: 4, ...moves } : null,
    );
  });

  it("leaves out absences and prices when there are none", () => {
    const snapshot = full();
    const elements = snapshot.bootstrap.elements.map((e) => ({
      ...e, status: "a", news: "", chance_of_playing_next_round: null, yellow_cards: 0, cost_change_event: 0,
    }));
    const briefing = buildBriefing({ ...snapshot, bootstrap: { ...snapshot.bootstrap, elements } });
    expect(briefing.absences).toBeNull();
    expect(briefing.prices).toBeNull();
  });

  it("calls a recap 'last gameweek' only when it is, and ignores last season's", () => {
    const snapshot = full();
    const [gw4] = recaps;
    expect(buildBriefing(snapshot, { recaps }).recap).toEqual({ recap: gw4, isLastGameweek: true });
    expect(buildBriefing(snapshot, { recaps: [{ ...gw4, gameweek: 3 }] }).recap?.isLastGameweek).toBe(false);
    expect(buildBriefing(snapshot, { recaps: [{ ...gw4, season: "2025-26", gameweek: 38 }] }).recap).toBeNull();
  });

  it("says so when the deadline had passed by the time of the data", async () => {
    expect(buildBriefing(await small("2026-09-12T13:00:00Z")).deadline?.passed).toBe(true);
  });

  it("keeps only the recap after the season's last deadline", () => {
    const snapshot = full();
    const events = snapshot.bootstrap.events.map((e) => ({ ...e, is_next: false }));
    const over = buildBriefing(
      { ...snapshot, bootstrap: { ...snapshot.bootstrap, events } },
      { recaps, creatorCalls: calls, managerTeams: teams },
    );
    expect(over).toMatchObject({ deadline: null, experts: null, elite: null, fixtures: null, absences: null, prices: null });
    expect(over.recap).toMatchObject({ isLastGameweek: true });
  });

  it("names the gameweek in the page title", () => {
    expect(briefingMetadata(17)).toMatchObject({ title: "FPL Gameweek 17 deadline: when it is and what to check", alternates: { canonical: "/briefing/" } });
    expect(briefingMetadata(null).title).toBe("FPL deadline briefing");
  });
});
