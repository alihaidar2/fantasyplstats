import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import type { CreatorCall, CreatorCallsFile } from "../../src/lib/creators/calls";
import { MANAGERS } from "../../src/lib/creators/managers";
import type { ManagerGameweek, ManagerTeams } from "../../src/lib/creators/teams";
import { runRecapAgent } from "../../src/lib/recap/agent";
import type { RecapCard } from "../../src/lib/recap/cards";
import { fakeWriterModel } from "../../src/lib/recap/fakes";
import type { PickSources } from "../../src/lib/recap/picks";
import { recapSystemPrompt } from "../../src/lib/recap/prompt";
import { createRecapSession } from "../../src/lib/recap/session";
import { recapToText } from "../../src/lib/recap/text";
import { RECAP_TOOLS, recapToolsFor } from "../../src/lib/recap/tools";
import { describePicks, loadPickSources } from "../../scripts/pick-sources";
import { loadContext } from "./helpers";

// The tracked managers' teams and the creators' calls as recap facts: what
// gets into the context, and what the checker lets a recap say about them.
// The FPL data is the recorded GW4; the teams and calls are made up here.

const base = loadContext(4);
/** Players of the recorded gameweek by their part in the made-up teams. */
const byPoints = [...base.players].sort((a, b) => b.gw.points - a.gw.points || a.id - b.id);
const haaland = base.playerById.get(411)!;
const others = byPoints.filter((p) => p !== haaland && base.names.filter((n) => n.kind === "player" && n.webName === p.name).length === 1);
/** The top scorer: nobody has them. */
const unowned = others[0];
/** Captained by 5, bought by 3. */
const second = others[3];
/** Captained by one: the last manager. */
const lone = others[4];
const filler = others.slice(20, 35).map((p) => p.id);
const sold = others[36];

const squad = (captain: number, extra: number[], final = true): ManagerGameweek => ({
  chip: null, points: 60, totalPoints: 240, overallRank: 1, transfers: 0, transferCost: 0, final,
  picks: [...new Set([captain, ...extra, ...filler])].slice(0, 15).map((element, i) => ({
    element, position: i + 1, multiplier: i === 0 ? 2 : i < 11 ? 1 : 0, captain: i === 0, vice: i === 1,
  })),
});

/** 18 managers: 12 captain Haaland, 5 `second`, 1 `lone`. Three swap `sold` for `second`. */
function teams(edit?: (teams: ManagerTeams) => void): ManagerTeams {
  const file: ManagerTeams = {
    version: 3, season: "2026-27", gameweek: 6, generatedAt: "2026-10-01T00:00:00Z", settled: false,
    managers: MANAGERS.slice(0, 18).map((m, i) => ({
      id: m.id, entryId: m.entryId, season: [], past: [],
      gameweeks: {
        3: squad(haaland.id, i < 3 ? [lone.id, sold.id] : [lone.id, second.id]),
        4: i < 12 ? squad(haaland.id, [lone.id, second.id]) : i < 17 ? squad(second.id, [haaland.id, lone.id]) : squad(lone.id, [haaland.id, second.id]),
        // Later gameweeks are in the file, as in real life: nothing may read them.
        5: squad(unowned.id, []),
        6: squad(unowned.id, [], false),
      },
    })),
  };
  edit?.(file);
  return file;
}
const loneManager = MANAGERS[17].name;

const ref = (p: { id: number; name: string }) => ({ id: p.id, name: p.name });
const call = (creatorId: string, over: Partial<CreatorCall> = {}): CreatorCall => ({
  creatorId, status: "provisional",
  episode: { title: "GW4", url: "https://example.com/e", published: "2026-09-11T08:00:00Z" },
  transfersOut: [], transfersIn: [], captain: ref(haaland), viceCaptain: null, chip: "none", notes: "",
  evidence: [{ at: "01:00", text: "words nobody may quote" }],
  ...over,
});
/** Five creators: four name Haaland captain; three name `second` as a buy, one of them (FPL Focal) for certain. */
function calls(edit?: (file: CreatorCallsFile) => void): CreatorCallsFile {
  const file: CreatorCallsFile = {
    version: 1, season: "2026-27", gameweek: 4, deadline: base.event.deadline!, updatedAt: "2026-09-12T00:00:00Z", model: "m",
    calls: [
      call("fpl-general", { transfersIn: [ref(second)] }),
      call("pras", { transfersIn: [ref(second)] }),
      call("fpl-focal", { status: "final", transfersIn: [ref(second)], transfersOut: [ref(sold)] }),
      call("fpl-raptor"),
      call("lateriser", { status: "final", captain: null }),
    ],
  };
  edit?.(file);
  return file;
}
const both = (): PickSources => ({ managerTeams: teams(), creatorCalls: [calls()] });
const contextWith = (picks: PickSources | null) => loadContext(4, (s) => (s.picks = picks));

describe("picks in the gameweek context", () => {
  it("counts the gameweek's teams and calls", () => {
    const { picks } = contextWith(both());
    expect(picks!.managers).toMatchObject({ of: 18, actions: ["owned", "captained", "bought", "sold"] });
    expect(picks!.managers!.players.get(haaland.id)).toMatchObject({ captained: { count: 12 }, owned: { count: 18 } });
    expect(picks!.managers!.players.get(second.id)).toMatchObject({ captained: { count: 5 }, bought: { count: 3 } });
    expect(picks!.managers!.players.get(sold.id)).toMatchObject({ sold: { count: 3 } });
    expect(picks!.managers!.players.has(unowned.id)).toBe(false);
    expect(picks!.creators).toMatchObject({ of: 5 });
    expect(picks!.creators!.players.get(haaland.id)).toEqual({ captain: { count: 4, names: ["FPL Focal"] } });
    expect(picks!.creators!.players.get(second.id)).toEqual({ buy: { count: 3, names: ["FPL Focal"] } });
  });

  it("uses the teams only when every one of them is final, and only for this season", () => {
    expect(contextWith({ managerTeams: teams((t) => (t.managers[7].gameweeks[4].final = false)) }).picks).toBeNull();
    expect(contextWith({ managerTeams: teams((t) => (t.season = "2025-26")) }).picks).toBeNull();
    expect(contextWith({ managerTeams: teams((t) => t.managers.forEach((m) => delete m.gameweeks[4])) }).picks).toBeNull();
    // A manager with no team that gameweek is not in the total.
    expect(contextWith({ managerTeams: teams((t) => delete t.managers[0].gameweeks[4]) }).picks!.managers!.of).toBe(17);
  });

  it("gives transfers only when they are known for everyone, Free Hits aside", () => {
    const missing = contextWith({ managerTeams: teams((t) => delete t.managers[0].gameweeks[3]) }).picks!.managers!;
    expect(missing.actions).toEqual(["owned", "captained"]);
    const freeHit = contextWith({ managerTeams: teams((t) => (t.managers[0].gameweeks[4].chip = "freehit")) }).picks!.managers!;
    expect(freeHit.players.get(second.id)!.bought!.count).toBe(2);
  });

  it("keeps the captain a manager chose, even when the armband passed to the vice-captain", () => {
    const { picks } = contextWith({
      managerTeams: teams((t) => {
        t.managers[0].gameweeks[4].picks[0].multiplier = 0;
        t.managers[0].gameweeks[4].picks[1].multiplier = 2;
      }),
    });
    expect(picks!.managers!.players.get(haaland.id)!.captained!.count).toBe(12);
  });

  it("uses only calls made for this gameweek, between the two deadlines", () => {
    expect(contextWith({ creatorCalls: [calls((f) => (f.gameweek = 5))] }).picks).toBeNull();
    expect(contextWith({ creatorCalls: [calls((f) => (f.season = "2025-26"))] }).picks).toBeNull();
    const early = calls((f) => (f.calls[0].episode.published = "2026-08-01T00:00:00Z"));
    const late = calls((f) => (f.calls[0].episode.published = "2026-09-13T00:00:00Z"));
    for (const file of [early, late]) expect(contextWith({ creatorCalls: [file] }).picks!.creators!.of).toBe(4);
  });
});

describe("the tools", () => {
  it("are offered only for data that is there", () => {
    const names = (picks: PickSources | null) => recapToolsFor(contextWith(picks)).map((t) => t.name);
    expect(recapToolsFor(contextWith(null))).toBe(RECAP_TOOLS);
    expect(names({ managerTeams: teams() })).toEqual([...RECAP_TOOLS.slice(0, -1).map((t) => t.name), "elite_managers", "submit_recap"]);
    expect(names(both()).slice(-3)).toEqual(["elite_managers", "creator_calls", "submit_recap"]);
  });

  it("return each player's gameweek with the counts, zeros included, and never a creator's words", () => {
    const session = createRecapSession(contextWith(both()));
    const elite = session.call("elite_managers", {}).result as { players: { ref: string; points: number; picks: unknown }[] };
    const row = (id: number) => elite.players.find((p) => p.ref === `p${id}`)!;
    expect(row(haaland.id)).toMatchObject({ points: haaland.gw.points, picks: { group: "tracked managers", of: 18, owned: 18, captained: 12, bought: 0, sold: 0 } });
    expect(row(lone.id).picks).toMatchObject({ captained: 1, captainedBy: [loneManager] });
    expect(row(unowned.id).picks).toEqual({ group: "tracked managers", of: 18, owned: 0, captained: 0, bought: 0, sold: 0 });
    const said = session.call("creator_calls", { players: [byPoints.at(-1)!.ref] });
    expect(JSON.stringify(said.result)).not.toContain("quote");
    expect(JSON.stringify(said.result)).toContain(`"${byPoints.at(-1)!.ref}"`);
  });

  it("change nothing in the prompt, the names or the checks when there is no data", () => {
    const none = contextWith(null);
    expect(none.picks).toBeNull();
    expect(none.names).toEqual(base.names);
    expect(recapSystemPrompt({ maxToolCalls: 15 }, none.picks)).toBe(recapSystemPrompt({ maxToolCalls: 15 }));
    expect(recapSystemPrompt({ maxToolCalls: 15 })).not.toMatch(/tracked managers|elite_managers|creator/);
    const all = recapSystemPrompt({ maxToolCalls: 15 }, contextWith(both()).picks);
    expect(all).toMatch(/elite_managers[\s\S]*creator_calls/);
    expect(recapSystemPrompt({ maxToolCalls: 15 }, contextWith({ managerTeams: teams() }).picks)).not.toMatch(/creator/);
  });
});

/** Checks one line written on a notes card that cites both tools (or only what `evidence` says). Lengths aside: these are about facts. */
function checker(picks: PickSources | null, evidence?: string[]) {
  const session = createRecapSession(contextWith(picks));
  const players = [haaland, second, lone, unowned, sold].map((p) => p.ref);
  session.call("find_players", { limit: 20 });
  for (const p of players) session.call("player_story", { player: p });
  const extra = [session.call("elite_managers", { players }), session.call("creator_calls", { players })].filter((e) => e.ok).map((e) => e.id);
  // Who was most captained, which a captaincy card needs.
  session.call("gameweek_summary", {});
  const run = (card: RecapCard, headline = "The captain was the story of the week") =>
    session.check({ headline, cards: [card] }).issues.filter((i) => i.code !== "length");
  const cite = evidence ?? ["r1", "r2", "r3", "r4", "r5", "r6", ...extra].slice(-6);
  return {
    session,
    run,
    line: (text: string) => run({ type: "notes", items: [{ text }, { text: "It was a week for the captains." }], evidence: cite }),
    cite,
  };
}

describe("the checker on true statements", () => {
  const { line, run, cite } = checker(both());
  const H = haaland.name;
  const S = second.name;
  const pts = (p: typeof haaland) => `${p.gw.points} points`;

  it.each([
    `${H} was captained by 12 of the 18 tracked managers.`,
    `${H} was captained by twelve of the 18 tracked managers.`,
    `12 of the 18 tracked managers captained ${H}.`,
    `All 18 tracked managers owned ${H}.`,
    `${H} (${pts(haaland)}) was captained by 12 of the 18 tracked managers.`,
    `${S} was bought by 3 of the 18 tracked managers and scored ${pts(second)}.`,
    `Only 3 of the 18 tracked managers bought ${S}, and he scored ${pts(second)}.`,
    `${sold.name} was sold by three of the 18 tracked managers.`,
    `${unowned.name} scored ${pts(unowned)} but was owned by none of the 18 tracked managers.`,
    `${lone.name} was captained by only ${loneManager}.`,
    `${loneManager} captained ${lone.name}.`,
    `${H} was named captain by 4 of the 5 creators.`,
    `3 of the 5 creators named ${S} as a buy, and he scored ${pts(second)}.`,
    `Three of five creators called ${S} as a buy and he scored ${pts(second)}.`,
    `FPL Focal named ${S} as a buy.`,
    `${H} was captained by 12 of the 18 tracked managers and named captain by 4 of the 5 creators.`,
  ])("accepts: %s", (text) => {
    expect(line(text)).toEqual([]);
  });

  it("accepts them as a stat line, a captaincy tile and a headline", () => {
    expect(
      run({ type: "players", title: "What the tracked managers did", players: [{ player: S, ref: second.ref, points: second.gw.points, detail: "bought by 3 of the 18 tracked managers" }], evidence: cite }),
    ).toEqual([]);
    const tiles: RecapCard = {
      type: "captaincy", player: H, ref: haaland.ref, points: haaland.gw.points, evidence: cite,
      tiles: [{ value: "12 of 18", label: "tracked managers captained him" }, { value: "4 of 5", label: "creators named him captain" }],
    };
    expect(run(tiles)).toEqual([]);
    expect(run(tiles, `12 of the 18 tracked managers captained ${H}`)).toEqual([]);
    expect(run({ ...tiles, tiles: [{ value: "13 of 18", label: "tracked managers captained him" }] } as RecapCard)).toMatchObject([{ code: "pick-mismatch" }]);
  });
});

describe("the checker on false or unverifiable statements", () => {
  const { line, run, cite } = checker(both());
  const H = haaland.name;
  const S = second.name;

  it.each([
    ["a wrong count", `${H} was captained by 11 of the 18 tracked managers.`, "pick-mismatch"],
    ["a wrong total", `${H} was captained by 12 of the 20 tracked managers.`, "pick-mismatch"],
    ["count and total swapped", `${H} was captained by 18 of the 12 tracked managers.`, "pick-mismatch"],
    ["all of them", `All 18 tracked managers captained ${H}.`, "pick-mismatch"],
    ["another action's count", `${S} was bought by 5 of the 18 tracked managers.`, "pick-mismatch"],
    ["another player's count", `${S} was captained by 12 of the 18 tracked managers.`, "pick-mismatch"],
    ["a captain nobody had", `${unowned.name} was captained by 1 of the 18 tracked managers.`, "pick-mismatch"],
    ["the other group's count", `${H} was named captain by 12 of the 18 creators.`, "pick-mismatch"],
    ["a wrong creators' count", `${S} was named as a buy by 4 of the 5 creators.`, "pick-mismatch"],
    ["a creator who made no such call", `FPL Focal named ${lone.name} captain.`, "pick-mismatch"],
    ["the wrong manager", `${MANAGERS[17].name} captained ${H}.`, "pick-mismatch"],
    ["one name where there were more", `Only FPL Focal named ${S} as a buy.`, "pick-mismatch"],
    ["a creator's plan told as a transfer", `3 of the 5 creators bought ${S}.`, "pick-claim"],
    ["a denial", `${H} was not captained by 12 of the 18 tracked managers.`, "pick-claim"],
    ["a feeling", `${H} was captained by 12 of the 18 tracked managers, who will regret it.`, "pick-claim"],
    ["no figures", `The elite managers all loved ${H}.`, "pick-claim"],
    ["a vague crowd", `Most creators backed ${H}.`, "pick-claim"],
    ["a share", `67% of the tracked managers captained ${H}.`, "pick-claim"],
    ["no player", "12 of the 18 tracked managers got it right.", "pick-claim"],
    ["two players", `12 of the 18 tracked managers captained ${H} and owned ${S}.`, "pick-claim"],
    ["an unclear subject", `12 of the 18 tracked managers captained ${H} and scored ${haaland.gw.points} points.`, "pick-claim"],
    ["an earlier gameweek", `In Gameweek 3, 12 of the 18 tracked managers captained ${H}.`, "pick-claim"],
    ["a second sentence about them", `12 of the 18 tracked managers captained ${H}. They paid for it.`, "pick-claim"],
    ["a name with nothing verifiable", "FPL Focal had a week to remember.", "pick-claim"],
  ])("rejects %s", (_, text, code) => {
    expect(line(text).map((i) => i.code)).toContain(code);
  });

  it("tells the writer what the evidence allows", () => {
    expect(line(`${H} was captained by 11 of the 18 tracked managers.`)[0].message).toContain(`${H} was captained by 12 of the 18 tracked managers`);
  });

  it("rejects a player's wrong points beside a true count", () => {
    expect(line(`${S} was bought by 3 of the 18 tracked managers and scored 99 points.`).map((i) => i.code)).toEqual(["number-not-cited"]);
  });

  it("does not let the groups' counts stand as the player's own figures", () => {
    // 12 captained him: that is no figure of Haaland's.
    const plain = checker(both());
    const only = plain.session.evidence.find((e) => e.tool === "elite_managers")!.id;
    const issues = plain.run({ type: "notes", items: [{ text: `${H} finished on 12.` }, { text: "It was a week for the captains." }], evidence: [only] });
    expect(issues.map((i) => i.code)).toEqual(["number-not-cited"]);
  });

  it("needs the tool result cited on the card", () => {
    const issues = checker(both(), ["r1", "r2"]).line(`${H} was captained by 12 of the 18 tracked managers.`);
    expect(issues.map((i) => i.code)).toContain("pick-not-in-evidence");
  });

  it("rejects untraceable titles, and both groups when there is no data at all", () => {
    const card = (title: string): RecapCard => ({ type: "players", title, players: [{ player: H, ref: haaland.ref, points: haaland.gw.points }], evidence: cite });
    expect(run(card("Creators got it wrong")).map((i) => i.code)).toEqual(["pick-claim"]);
    const none = checker(null);
    expect(none.line(`${H} was captained by 12 of the 18 tracked managers.`).map((i) => i.code)).toContain("pick-not-in-evidence");
    expect(none.line(`FPL creators loved ${H}.`).map((i) => i.code)).toContain("pick-claim");
    expect(none.run({ ...card("What the creators said"), evidence: none.cite } as RecapCard).map((i) => i.code)).toEqual(["pick-claim"]);
  });
});

describe("a whole run", () => {
  it("takes the facts through the agent, the checker and the text", async () => {
    const recap = await runRecapAgent({ context: contextWith(both()), model: fakeWriterModel() });
    expect(recap.run!.outcome).toBe("first-try");
    expect(recapToText(recap)).toContain(`What the tracked managers did: ${haaland.name} scored`);
    expect(recapToText(recap)).toContain("captained by 12 of the 18 tracked managers");
    expect(recapToText(recap)).toContain("named captain by 4 of the 5 creators");
  });

  it("is the same as ever without them", async () => {
    const recap = await runRecapAgent({ context: contextWith(null), model: fakeWriterModel() });
    expect(recap.evidence.map((e) => e.tool)).toEqual(["gameweek_summary", "top_performers", "submit_recap"]);
  });
});

describe("loadPickSources", () => {
  it("treats missing files as no data and reports invalid ones without failing", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "picks-"));
    try {
      const env = { MANAGER_TEAMS_FILE: "managers.json", CREATOR_CALLS_CONTENT_DIR: "calls" };
      const lines: string[] = [];
      const load = () => loadPickSources({ env, cwd: dir, log: (l) => lines.push(l) });
      expect(load()).toEqual({ managerTeams: null, creatorCalls: [] });
      expect(lines).toEqual([]);
      writeFileSync(path.join(dir, "managers.json"), "{");
      writeFileSync(path.join(dir, "calls"), "not a folder");
      expect(load()).toEqual({ managerTeams: null, creatorCalls: [] });
      expect(lines).toHaveLength(2);
    } finally {
      rmSync(dir, { recursive: true });
    }
  });

  it("reads the sample files", () => {
    const sources = loadPickSources({ env: { MANAGER_TEAMS_FILE: "test/fixtures/managers.json", CREATOR_CALLS_CONTENT_DIR: "test/fixtures/creator-calls" } });
    expect(sources.managerTeams!.managers).toHaveLength(3);
    expect(sources.creatorCalls).toHaveLength(3);
    // The sample teams stop at GW3, whose teams aren't final.
    expect(describePicks(contextWith(sources))).toBe("4 creators");
    expect(describePicks(contextWith(null))).toBe("FPL data only");
  });
});

describe("claims about managers that no tool can back", () => {
  const { line, run, cite } = checker(both());
  const H = haaland.name;
  const S = second.name;
  const U = unowned.name;
  const TRUE = `${H} was captained by 12 of the 18 tracked managers`;

  it.each([
    `All of them captained ${U}.`,
    `Everyone captained ${U}.`,
    `Everybody bought ${U}.`,
    `Everyone else captained ${U}.`,
    `Nobody trusted ${H}.`,
    `None of them owned ${H}.`,
    `Both backed ${U}.`,
    `Neither owned ${H}.`,
    `Most captained ${U}.`,
    `Most managers captained ${U}.`,
    `Half of all managers captained ${U}.`,
    `A third of managers captained ${U}.`,
    `Six of them captained ${U}.`,
    `The other six went for ${U}.`,
    `The rest sold ${H}.`,
    `${U} was captained by everyone.`,
    `${H} was avoided by all of them.`,
    `Top managers all captained ${U}.`,
    `Top managers owned ${U}.`,
    `The best FPL managers owned ${U}.`,
    `The big names avoided ${H}.`,
    `The well-known names captained ${U}.`,
    `Good judges captained ${U}.`,
    `YouTubers named ${U} captain.`,
    `The sharpest squads bought ${U}.`,
    `${TRUE}. Everyone else captained ${U}.`,
    `${TRUE}. Most of the others sold ${S}.`,
  ])("refuses: %s", (text) => {
    expect(line(text).map((i) => i.code)).toContain("pick-claim");
    // With no such data at all, too.
    expect(checker(null).line(text).map((i) => i.code)).toContain("pick-claim");
  });

  it.each([
    [`${TRUE} and blanked.`, "9 points and a goal"],
    [`${TRUE} and got an assist.`, "no assist"],
    [`3 of the 18 tracked managers bought ${S}, and he scored a goal.`, "a goalkeeper with no goal"],
    [`3 of the 18 tracked managers bought ${S}, and he blanked.`, "14 points"],
    [`${sold.name} was sold by 3 of the 18 tracked managers and hauled.`, "a small score"],
  ])("refuses a true count with a false ending: %s", (text) => {
    expect(line(text).map((i) => i.code)).toContain("wrong-outcome");
  });

  it.each([
    `${TRUE} and scored a goal.`,
    `${TRUE} and returned.`,
    `${S} was bought by 3 of the 18 tracked managers and hauled.`,
    `${S} was bought by 3 of the 18 tracked managers and got a clean sheet.`,
    `The managers who bought ${S} were rewarded.`,
    `${H} rewarded the managers who captained him.`,
    `Those who sold ${S} watched him haul.`,
    `Many managers owned ${H}.`,
    `Hardly anyone owned ${U}, and he hauled.`,
    `Few owned ${U}, who hauled.`,
    `Everyone who captained ${H} was rewarded.`,
    `Both teams scored as ${H} hit the net.`,
    `The highest manager score came without ${H}.`,
  ])("still accepts: %s", (text) => {
    expect(line(text)).toEqual([]);
  });

  it("holds in a title, a headline and a stat line", () => {
    const card = (over: object): RecapCard => ({ type: "players", title: "The top scorer", players: [{ player: U, ref: unowned.ref, points: unowned.gw.points }], evidence: cite, ...over }) as RecapCard;
    expect(run(card({}))).toEqual([]);
    expect(run(card({ title: "Everyone captained him" })).map((i) => i.code)).toContain("pick-claim");
    expect(run(card({ players: [{ player: U, ref: unowned.ref, points: unowned.gw.points, detail: "captained by most top managers" }] })).map((i) => i.code)).toContain("pick-claim");
    expect(run(card({}), `Top managers all back ${U} for the armband`).map((i) => i.code)).toContain("pick-claim");
  });
});
