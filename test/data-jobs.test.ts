import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  DATA_JOB_TITLES,
  alertSpecFor,
  checkCreatorCalls,
  checkDeadlineArchive,
  checkPriceRecord,
  checkRecap,
  nextDue,
  type JobCheck,
  type KeptRecord,
} from "../scripts/data-jobs";
import { decideAlert } from "../scripts/freshness-alert";

// A simulated clock over the real dates of Gameweeks 16 to 19 of 2026/27.
const DEADLINES: Record<number, string> = {
  1: "2026-08-21T17:30:00Z",
  16: "2026-12-19T11:00:00Z",
  17: "2026-12-26T11:00:00Z",
  18: "2026-12-29T18:00:00Z",
  19: "2027-01-01T18:30:00Z",
  20: "2027-01-16T11:00:00Z",
};
const HOUR = 3_600_000;
/** `hours` before (or, negative, after) a gameweek's deadline. */
const before = (gameweek: number, hours: number) => new Date(Date.parse(DEADLINES[gameweek]) - hours * HOUR);
/** FPL's gameweeks as they stand at `now`. */
const eventsAt = (now: Date, settledTo = 0) => {
  const list = Object.entries(DEADLINES).map(([id, deadline_time]) => ({ id: Number(id), deadline_time }));
  const next = list.find((e) => Date.parse(e.deadline_time) > now.getTime())?.id;
  return list.map((e) => ({ ...e, is_next: e.id === next, is_current: false, finished: e.id <= settledTo, data_checked: e.id <= settledTo }));
};
const record = (generatedAt: Date, over: Partial<KeptRecord> = {}): KeptRecord => ({
  record: { generatedAt: generatedAt.toISOString(), projections: { model: "1", historyAt: generatedAt.toISOString() } },
  tools: true,
  ...over,
});
const none: KeptRecord = { record: null, tools: false };
const archive = (now: Date, kept: Record<number, KeptRecord>, running = false) =>
  checkDeadlineArchive({ events: eventsAt(now), now, kept: (gw) => kept[gw] ?? none, running });

describe("the deadline archive", () => {
  it("doesn't ask for gameweeks from before it existed", () => {
    expect(archive(before(17, 90), {})).toMatchObject({ ok: true });
  });

  it("is on time while the captures come", () => {
    const first = { 17: record(before(17, 71)) };
    for (const h of [70, 40, 25, 19]) expect(archive(before(17, h), first).ok).toBe(true);
    expect(archive(before(17, 10), { 17: record(before(17, 23)) }).ok).toBe(true);
    expect(archive(before(17, 2), { 17: record(before(17, 2.3)) }, true).ok).toBe(true);
    expect(archive(before(17, 0.08), { 17: record(before(17, 0.08)) }).ok).toBe(true);
    expect(archive(before(17, -1), { 17: record(before(17, 0.07)) })).toMatchObject({ ok: true, message: expect.stringContaining("complete") });
  });

  it("says which workflow to run while there is time", () => {
    expect(archive(before(17, 47), {})).toMatchObject({ ok: false, reason: "capture overdue" });
    const late = archive(before(17, 17), { 17: record(before(17, 71)) });
    expect(late).toMatchObject({ ok: false, reason: "capture overdue" });
    expect(late.advice).toContain("Actions → Deadline archive → Run workflow, from master");
    expect(archive(before(17, 17), { 17: record(before(17, 71)) }, true).ok).toBe(true);
    const final = archive(before(17, 3), { 17: record(before(17, 6)) });
    expect(final).toMatchObject({ ok: false, reason: "final stretch not running" });
    expect(final.advice).toContain("Deadline archive");
    expect(archive(before(17, 3), { 17: record(before(17, 6)) }, true).ok).toBe(true);
  });

  it("asks for a capture again when the record is incomplete and the deadline is ahead", () => {
    const check = archive(before(17, 12), { 17: record(before(17, 23), { record: { generatedAt: before(17, 23).toISOString(), projections: null } }) });
    expect(check).toMatchObject({ ok: false, reason: "record incomplete, deadline ahead" });
    expect(check.message).toContain("the site's projections");
    expect(check.advice).toContain("force");
  });

  it("reports a missed, late, incomplete or unreadable record after the deadline", () => {
    const now = before(17, -1);
    expect(archive(now, {})).toMatchObject({ ok: false, reason: "deadline missed", final: true });
    expect(archive(now, { 17: record(before(17, 2)) })).toMatchObject({ ok: false, reason: "last capture too early", final: true });
    expect(archive(now, { 17: record(before(17, 1.4)) }).ok).toBe(true);
    expect(archive(now, { 17: record(before(17, 0.07), { tools: false }) })).toMatchObject({ ok: false, reason: "record incomplete" });
    expect(archive(now, { 17: { record: null, unreadable: "not JSON", tools: true } })).toMatchObject({ ok: false, reason: "record unreadable" });
  });

  it("lets a missed deadline go when the gameweek has passed", () => {
    // Three days to the next deadline: at least 48 hours of it.
    expect(archive(before(17, -47), {}).ok).toBe(false);
    expect(archive(before(17, -49), { 18: record(before(18, 32)) })).toMatchObject({ ok: true, lapsed: true });
    // Two weeks to the next one: until its first capture is due.
    expect(archive(before(20, 80), {}).reason).toBe("deadline missed");
    expect(archive(before(20, 71), {})).toMatchObject({ ok: true, lapsed: true });
  });

  it("is quiet in the off-season and for a season with no dates", () => {
    const now = new Date("2027-06-20T12:00:00Z");
    expect(archive(now, {})).toMatchObject({ ok: true });
    expect(checkDeadlineArchive({ events: [], now, kept: () => none, running: false }).ok).toBe(true);
  });
});

describe("the price record", () => {
  const check = (iso: string, lastDay: string | null, workflowCreatedAt: string | null = "2026-12-01T00:00:00Z") =>
    checkPriceRecord({ events: eventsAt(new Date(iso)), now: new Date(iso), lastDay, workflowCreatedAt });

  it("is due by 15:00 UK, whatever the clocks do", () => {
    expect(check("2026-12-24T14:59:00Z", "2026-12-23").ok).toBe(true);
    expect(check("2026-12-24T15:00:00Z", "2026-12-23")).toMatchObject({ ok: false, reason: "prices missing" });
    expect(check("2026-12-24T15:00:00Z", "2026-12-24").ok).toBe(true);
    // The day before and the day of each clock change: 15:00 UK is 14:00 UTC in summer.
    const old = null;
    expect(check("2026-10-24T14:00:00Z", "2026-10-23", old).ok).toBe(false);
    expect(check("2026-10-25T14:00:00Z", "2026-10-24", old).ok).toBe(true);
    expect(check("2026-10-25T15:00:00Z", "2026-10-24", old).ok).toBe(false);
    expect(checkPriceRecord({ events: eventsAt(before(20, 1)), now: new Date("2027-03-28T14:00:00Z"), lastDay: "2027-03-27", workflowCreatedAt: old }).ok).toBe(false);
  });

  it("stays open past midnight until something is recorded", () => {
    expect(check("2026-12-25T01:00:00Z", "2026-12-23").ok).toBe(false);
    expect(check("2026-12-25T05:00:00Z", "2026-12-25").ok).toBe(true);
  });

  it("leaves a new workflow and the off-season alone", () => {
    expect(check("2026-12-24T18:00:00Z", null, "2026-12-24T01:00:00Z").ok).toBe(true);
    expect(check("2026-12-26T18:00:00Z", null, "2026-12-24T01:00:00Z").ok).toBe(false);
    const over = new Date("2027-06-20T12:00:00Z");
    expect(checkPriceRecord({ events: eventsAt(over, 38), now: over, lastDay: "2027-05-30", workflowCreatedAt: null })).toMatchObject({ ok: true, lapsed: true });
    expect(check("2026-08-01T12:00:00Z", null).ok).toBe(true);
    expect(check("2026-08-15T18:00:00Z", null).ok).toBe(true);
  });
});

describe("creator calls", () => {
  const check = (now: Date, published: number[] = [], openPulls: string[] = []) =>
    checkCreatorCalls({ events: eventsAt(now), now, published: (gw) => published.includes(gw), openPulls });

  it("must be captured or proposed a day before the deadline", () => {
    expect(check(before(18, 30)).ok).toBe(true);
    expect(check(before(18, 23))).toMatchObject({ ok: false, reason: "no creator calls" });
    expect(check(before(18, 23), [18]).ok).toBe(true);
    expect(check(before(18, 23), [], ["Creator calls: Gameweek 18"]).ok).toBe(true);
    // Another gameweek's doesn't count, nor a pull request about the workflow.
    expect(check(before(18, 23), [17], ["Creator calls: Gameweek 17", "Creator calls: speaker labels"]).ok).toBe(false);
    // The deadline has gone: the next gameweek's aren't due.
    expect(check(before(18, -1))).toMatchObject({ ok: true, lapsed: true });
    expect(check(new Date("2027-06-20T12:00:00Z")).ok).toBe(true);
  });
});

describe("recaps", () => {
  const kickoff = new Date("2026-12-27T19:00:00Z");
  const check = (now: Date, settledTo: number, published: number[] = [], openPulls: string[] = []) =>
    checkRecap({ events: eventsAt(now, settledTo), now, published: (gw) => published.includes(gw), openPulls, lastKickoff: async () => kickoff });
  const after = (hours: number) => new Date(kickoff.getTime() + hours * HOUR);

  it("must be proposed two days after a settled gameweek's last kickoff", async () => {
    expect((await check(after(47), 17)).ok).toBe(true);
    expect(await check(after(49), 17)).toMatchObject({ ok: false, reason: "no recap" });
    expect((await check(after(49), 17, [17])).ok).toBe(true);
    expect((await check(after(49), 17, [], ["Recap: Gameweek 17"])).ok).toBe(true);
    // Not settled yet: the workflow has nothing to write.
    expect((await check(after(49), 16, [16])).ok).toBe(true);
    expect((await check(after(1), 0)).ok).toBe(true);
  });

  it("stops asking two weeks after the season", async () => {
    expect((await check(after(24 * 10), 38)).ok).toBe(false);
    expect((await check(after(24 * 15), 38)).ok).toBe(true);
  });
});

describe("the issues", () => {
  const decide = (check: JobCheck, open: { number: number; body: string; createdAt: string } | null, now: Date) =>
    decideAlert({ ok: check.ok, message: check.message, ...(check.lapsed ? { offSeason: true } : {}) }, open, "https://run", now, alertSpecFor("archive", check));

  it("opens one, edits it quietly, comments when the problem changes, and closes it", () => {
    const early = { 17: record(before(17, 71)) };
    const opened = decide(archive(before(17, 17), early), null, before(17, 17));
    expect(opened).toMatchObject({ kind: "open", title: DATA_JOB_TITLES.archive });
    const issue = { number: 7, body: (opened as { body: string }).body, createdAt: "" };

    const same = decide(archive(before(17, 12), early), issue, before(17, 12));
    expect(same.kind).toBe("update");
    expect(same).not.toHaveProperty("comment");
    // Nothing runs in the last hours: a new problem, so a comment.
    const worse = decide(archive(before(17, 3), early), issue, before(17, 3));
    expect(worse).toMatchObject({ kind: "update", comment: expect.stringContaining("The reason changed") });
    // Put right.
    expect(decide(archive(before(17, 12), { 17: record(before(17, 12.1)) }), issue, before(17, 12))).toMatchObject({ kind: "close", body: expect.stringContaining("Recovered") });
  });

  it("never reminds about what can't be put right, and closes it as past, not recovered", () => {
    const opened = decide(archive(before(17, -1), {}), null, before(17, -1)) as { body: string };
    const issue = { number: 7, body: opened.body, createdAt: "" };
    expect(decide(archive(before(17, -40), { 18: record(before(18, 60)) }), issue, before(17, -40))).not.toHaveProperty("comment");
    const closed = decide(archive(before(17, -49), { 18: record(before(18, 32)) }), issue, before(17, -49));
    expect(closed).toMatchObject({ kind: "close", body: expect.stringMatching(/^Closing/) });
  });

  it("reminds once a day about what can", () => {
    const missing = (now: Date) => checkPriceRecord({ events: eventsAt(now), now, lastDay: "2026-12-22", workflowCreatedAt: null });
    const start = new Date("2026-12-24T15:00:00Z");
    const later = new Date("2026-12-25T15:30:00Z");
    const spec = (now: Date) => alertSpecFor("prices", missing(now));
    const opened = decideAlert(missing(start), null, "u", start, spec(start)) as { body: string };
    expect(decideAlert(missing(later), { number: 1, body: opened.body, createdAt: "" }, "u", later, spec(later))).toHaveProperty("comment", expect.stringContaining("Still failing"));
  });

  it("have a title each", () => {
    expect(new Set(Object.values(DATA_JOB_TITLES)).size).toBe(5);
  });
});

it("says what is due next", () => {
  const now = before(17, 50);
  expect(nextDue(eventsAt(now, 16), now, "2026-12-24")).toEqual({
    archive: "the 24-hour mark, 25 Dec, 11:00 UTC (GW17)",
    prices: "after 03:00 UK on 2026-12-25",
    creators: "now, until 26 Dec, 11:00 UTC (GW17)",
    recap: "when gameweek 17 is settled",
  });
});

describe("the workflows", () => {
  const dir = path.join(__dirname, "..", ".github", "workflows");
  const read = (name: string) => readFileSync(path.join(dir, name), "utf8");

  it("are kept enabled by both keep-alive jobs", () => {
    for (const file of ["azure-static-web-apps-green-plant-0bd68360f.yml", "freshness.yml"]) {
      const list = /for workflow in (.+); do/.exec(read(file))![1].split(" ");
      expect(list).toEqual(expect.arrayContaining(["deadline-archive.yml", "price-record.yml", "data-jobs.yml"]));
      for (const workflow of list) expect(existsSync(path.join(dir, workflow))).toBe(true);
    }
  });

  it("are watched by their real names", () => {
    const watched = /workflows:\n([\s\S]*?)\n {4}types/.exec(read("data-jobs.yml"))![1].split("\n").map((l) => l.replace(/^\s*- /, ""));
    const names = ["deadline-archive.yml", "price-record.yml", "creator-calls.yml", "recap.yml", "freshness.yml", "top-managers.yml", "clock.yml", "azure-static-web-apps-green-plant-0bd68360f.yml"].map((f) => /^name: (.+)$/m.exec(read(f))![1]);
    expect(watched.sort()).toEqual(names.sort());
  });
});
