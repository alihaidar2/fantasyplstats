import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  PriceRecordError,
  buildPriceDay,
  createFplClient,
  dayBefore,
  isFullerDay,
  parsePriceMonth,
  priceBootstrapSchema,
  priceDayAt,
  priceReadBlocked,
  serializePriceMonth,
  withPriceDay,
  type PriceBootstrap,
  type PriceDay,
} from "../src/lib/fpl";
import { recordPrices } from "../scripts/price-recorder";
import { lastPriceDay, loadPriceDays, loadPriceMonth } from "../scripts/price-record-store";
import { loadRecentPriceDays } from "../src/lib/price-record-pages";
import { buildPriceLog } from "../src/lib/stats/players-hub";
import { loadRaw } from "./helpers";

// The recorded bootstrap: 6 players, gameweek 4 next, deadline 2026-09-12T12:30Z.
const bootstrap = (change?: (b: PriceBootstrap) => void): PriceBootstrap => {
  const b = priceBootstrapSchema.parse(loadRaw("bootstrap-static.json"));
  change?.(b);
  return b;
};
const at = (iso: string) => new Date(iso);
const FIRST = at("2026-09-08T04:10:00Z");
const FIXTURE_DIR = path.join(__dirname, "fixtures", "deadline-archive");

describe("which day a read belongs to", () => {
  it("is the UK day, from 03:00 UK", () => {
    expect(priceDayAt(at("2026-12-24T02:59:00Z"))).toBeNull();
    expect(priceDayAt(at("2026-12-24T03:00:00Z"))).toBe("2026-12-24");
    expect(priceDayAt(at("2026-12-24T23:59:00Z"))).toBe("2026-12-24");
    expect(priceDayAt(at("2026-12-25T00:10:00Z"))).toBeNull();
    // Summer time: 03:00 UK is 02:00 UTC, and the UK day ends at 23:00 UTC.
    expect(priceDayAt(at("2026-09-08T01:59:00Z"))).toBeNull();
    expect(priceDayAt(at("2026-09-08T02:00:00Z"))).toBe("2026-09-08");
    expect(priceDayAt(at("2026-09-08T23:30:00Z"))).toBeNull();
  });

  it("has one 03:00 on the weekends the clocks change", () => {
    // Back on 25 October 2026: 01:30 UK comes at 00:30 and again at 01:30 UTC. Both are before the first read.
    for (const t of ["00:30", "01:30", "02:59"]) expect(priceDayAt(at(`2026-10-25T${t}:00Z`))).toBeNull();
    expect(priceDayAt(at("2026-10-25T03:00:00Z"))).toBe("2026-10-25");
    // Forward on 28 March 2027: 01:00 UTC is 02:00 UK, so 01:30 UK never comes and 03:00 is 02:00 UTC.
    for (const t of ["00:59", "01:00", "01:59"]) expect(priceDayAt(at(`2027-03-28T${t}:00Z`))).toBeNull();
    expect(priceDayAt(at("2027-03-28T02:00:00Z"))).toBe("2027-03-28");
    expect(dayBefore("2027-03-29")).toBe("2027-03-28");
    expect(dayBefore("2026-12-31", -1)).toBe("2027-01-01");
  });

  it("is reached every day by the workflow's own times, summer and winter", () => {
    const workflow = readFileSync(path.join(__dirname, "..", ".github/workflows/price-record.yml"), "utf8");
    const [, minute, hours] = /cron: "(\d+) ([\d,]+) \* \* \*"/.exec(workflow)!;
    const times = hours.split(",").map((h) => `${h.padStart(2, "0")}:${minute.padStart(2, "0")}`);
    for (const date of ["2026-09-08", "2026-10-24", "2026-10-25", "2026-10-26", "2026-12-24", "2027-03-27", "2027-03-28", "2027-03-29"]) {
      const days = times.map((t) => priceDayAt(at(`${date}T${t}:00Z`)));
      expect(days.filter((d) => d === date).length).toBeGreaterThanOrEqual(8);
      expect(days.every((d) => d === null || d === date)).toBe(true);
    }
  });
});

describe("when a read is refused", () => {
  const events = () => bootstrap().events;
  it("records in season only, and not in a deadline's last ten minutes", () => {
    expect(priceReadBlocked(events(), at("2026-09-08T04:00:00Z"))).toBeNull();
    expect(priceReadBlocked(events(), at("2026-09-12T12:19:00Z"))).toBeNull();
    expect(priceReadBlocked(events(), at("2026-09-12T12:21:00Z"))).toMatch(/9 minutes away/);
    expect(priceReadBlocked(events(), at("2026-09-12T12:31:00Z"))).toBeNull();
    expect(priceReadBlocked(events(), at("2026-07-20T04:00:00Z"))).toMatch(/hasn't started/);
    expect(priceReadBlocked(events().map((e) => ({ ...e, finished: true, is_next: false })), at("2027-06-01T04:00:00Z"))).toMatch(/season is over/);
  });
});

describe("a day", () => {
  it("keeps every player's price and what FPL shows about the next change", () => {
    const day = buildPriceDay(bootstrap((b) => (b.elements[0].price_change_calibrating = true)), FIRST, null);
    expect(day).toMatchObject({ date: "2026-09-08", gameweek: 4, since: null, changes: [] });
    expect(day.players).toHaveLength(6);
    const raw = bootstrap().elements[0];
    expect(day.players.find((p) => p.id === raw.id)).toEqual({
      id: raw.id,
      price: raw.now_cost,
      owned: Number(raw.selected_by_percent),
      transfersIn: raw.transfers_in_event,
      transfersOut: raw.transfers_out_event,
      percent: Number(raw.price_change_percent),
      hourlyRate: raw.price_change_hourly_rate,
      projections: raw.price_change_projections!.map((p) => [Number(p.projected_percent), p.likelihood]),
    });
    expect(day.calibrating).toEqual([raw.id]);
  });

  it("lists changes since the last day kept, and says which day that was", () => {
    const first = buildPriceDay(bootstrap(), FIRST, null);
    const moved = bootstrap((b) => {
      b.elements[0].now_cost += 1;
      b.elements[1].now_cost -= 1;
    });
    const [up, down] = moved.elements;
    const next = buildPriceDay(moved, at("2026-09-10T18:00:00Z"), first);
    expect(next.since).toBe("2026-09-08");
    expect(next.changes).toHaveLength(2);
    expect(next.changes).toContainEqual({ id: up.id, code: up.code ?? null, from: up.now_cost - 1, to: up.now_cost });
    expect(next.changes).toContainEqual({ id: down.id, code: down.code ?? null, from: down.now_cost + 1, to: down.now_cost });
  });

  it("doesn't call a new player a change, and refuses a partial answer", () => {
    const first = buildPriceDay(bootstrap((b) => b.elements.pop()), FIRST, null);
    expect(buildPriceDay(bootstrap(), at("2026-09-09T04:00:00Z"), first).changes).toEqual([]);
    const full = buildPriceDay(bootstrap(), FIRST, null);
    expect(() => buildPriceDay(bootstrap((b) => b.elements.splice(0, 3)), at("2026-09-09T04:00:00Z"), full)).toThrow(/partial/);
    expect(() => buildPriceDay(bootstrap(), at("2026-09-08T01:00:00Z"), null)).toThrow(/before 03:00/);
  });

  it("is still built when FPL drops or changes its undocumented fields", () => {
    const raw = loadRaw("bootstrap-static.json") as { elements: Record<string, unknown>[] };
    for (const e of raw.elements) {
      delete e.price_change_percent;
      delete e.price_change_projections;
      e.price_change_calibrating = "maybe";
    }
    const day = buildPriceDay(priceBootstrapSchema.parse(raw), FIRST, null);
    expect(day.players.every((p) => p.percent === null && p.projections === null)).toBe(true);
    expect(day.calibrating).toEqual([]);
  });
});

describe("the month's file", () => {
  const month = () => withPriceDay(null, buildPriceDay(bootstrap(), FIRST, null), "2026-27", bootstrap())!;

  it("round-trips, and reads a file with other columns", () => {
    const text = serializePriceMonth(month());
    expect(parsePriceMonth(JSON.parse(text))).toEqual(month());
    const file = JSON.parse(text);
    const owned = file.playerFields.indexOf("percent");
    file.playerFields[owned] = "somethingNew";
    expect(parsePriceMonth(file).days[0].players[0].percent).toBeNull();
  });

  it("rejects what isn't a record", () => {
    const file = JSON.parse(serializePriceMonth(month()));
    expect(() => parsePriceMonth({ ...file, version: 2 })).toThrow(PriceRecordError);
    expect(() => parsePriceMonth({ ...file, month: "2026-10" })).toThrow(/filed under/);
    expect(() => parsePriceMonth({ ...file, days: [file.days[0], file.days[0]] })).toThrow(PriceRecordError);
    expect(() => parsePriceMonth({ ...file, days: [{ ...file.days[0], players: [[1, 2]] }] })).toThrow(PriceRecordError);
  });

  it("leaves every earlier line as it was when a day is added", () => {
    const one = month();
    const two = withPriceDay(one, buildPriceDay(bootstrap(), at("2026-09-09T04:00:00Z"), one.days[0]), "2026-27", bootstrap())!;
    const before = serializePriceMonth(one).split("\n");
    const after = new Set(serializePriceMonth(two).split("\n").map((l) => l.replace(/,$/, "")));
    expect(before.filter((l) => !after.has(l.replace(/,$/, "")))).toEqual([]);
  });

  it("only replaces a day with a fuller one", () => {
    const kept = month();
    const again = buildPriceDay(bootstrap(), at("2026-09-08T20:00:00Z"), null);
    expect(withPriceDay(kept, again, "2026-27", bootstrap())).toBeNull();
    const poorer: PriceDay = { ...again, players: again.players.map((p) => ({ ...p, percent: null })) };
    expect(withPriceDay(kept, poorer, "2026-27", bootstrap())).toBeNull();
    expect(isFullerDay(again, poorer)).toBe(true);
    const poor = { ...kept, days: [poorer] };
    expect(withPriceDay(poor, again, "2026-27", bootstrap())!.days).toEqual([again]);
    // More players but less about them isn't fuller.
    expect(isFullerDay({ ...poorer, players: [...poorer.players, { ...poorer.players[0], id: 999 }] }, again)).toBe(false);
  });
});

describe("a run", () => {
  const setup = () => {
    const root = mkdtempSync(path.join(tmpdir(), "price-run-"));
    const env = { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null", GIT_AUTHOR_NAME: "T", GIT_AUTHOR_EMAIL: "t@example.com", GIT_COMMITTER_NAME: "T", GIT_COMMITTER_EMAIL: "t@example.com" };
    Object.assign(process.env, env);
    const git = (cwd: string, ...args: string[]) => execFileSync("git", ["-C", cwd, ...args], { encoding: "utf8", env, stdio: ["ignore", "pipe", "pipe"] }).trim();
    const origin = path.join(root, "origin.git");
    git(root, "init", "-q", "--bare", "-b", "master", origin);
    const repo = path.join(root, "repo");
    git(root, "clone", "-q", origin, repo);
    writeFileSync(path.join(repo, "code.txt"), "x");
    git(repo, "add", "-A");
    git(repo, "commit", "-q", "-m", "code");
    git(repo, "push", "-q", "origin", "HEAD:master");
    const dir = path.join(root, "data");
    let calls = 0;
    const run = (iso: string, extra: { force?: boolean; dryRun?: boolean; change?: (b: PriceBootstrap) => void } = {}) =>
      recordPrices({
        client: { getPriceBootstrap: async () => (calls++, bootstrap(extra.change)) },
        clock: () => at(iso),
        branch: { repo, dir, sleep: async () => {} },
        force: extra.force,
        dryRun: extra.dryRun,
      });
    return { run, dir, origin, git, calls: () => calls };
  };

  it("records once a day, with one request, and carries on across months and missed days", async () => {
    const { run, dir, origin, git, calls } = setup();
    expect((await run("2026-09-08T01:30:00Z")).reason).toMatch(/before 03:00/);
    expect(calls()).toBe(0);
    expect((await run("2026-09-08T04:00:00Z", { dryRun: true })).status).toBe("recorded");
    expect(() => git(origin, "rev-parse", "data")).toThrow();
    expect((await run("2026-09-08T04:00:00Z")).status).toBe("recorded");
    expect(calls()).toBe(2);
    expect(await run("2026-09-08T09:00:00Z")).toMatchObject({ status: "skipped", reason: "2026-09-08's prices are already recorded." });
    expect(calls()).toBe(2);
    expect((await run("2026-09-08T10:00:00Z", { force: true })).status).toBe("skipped");
    expect((await run("2026-10-02T10:00:00Z", { change: (b) => (b.elements[0].now_cost += 2) })).status).toBe("recorded");
    expect(loadPriceDays("2026-27", dir).map((d) => [d.date, d.since, d.changes.length])).toEqual([
      ["2026-09-08", null, 0],
      ["2026-10-02", "2026-09-08", 1],
    ]);
    expect(lastPriceDay("2026-27", "2026-10-02", dir)?.date).toBe("2026-09-08");
    expect(git(origin, "log", "--format=%s", "data").split("\n")).toEqual(["Prices 2026-10-02: 1 change since 2026-09-08", "Prices 2026-09-08: first record"]);
  });

  it("asks FPL once however often the push is refused", async () => {
    const { run, origin, git, calls } = setup();
    await run("2026-09-08T04:00:00Z");
    writeFileSync(path.join(origin, "hooks", "pre-receive"), `#!/bin/sh\nf="${origin}/tries"; echo x >> "$f"; [ "$(wc -l < "$f")" -ge 3 ]\n`, { mode: 0o755 });
    expect((await run("2026-09-09T04:00:00Z")).status).toBe("recorded");
    expect(calls()).toBe(2);
    expect(git(origin, "log", "--format=%s", "data").split("\n")).toHaveLength(2);
  });
});

it("reads FPL's bootstrap with the price fields through the client", async () => {
  const urls: string[] = [];
  const client = createFplClient({ fetch: (async (url: string) => (urls.push(url), Response.json(loadRaw("bootstrap-static.json")))) as unknown as typeof fetch });
  const read = await client.getPriceBootstrap();
  expect(urls).toHaveLength(1);
  expect(read.elements[0]).toHaveProperty("price_change_calibrating", false);
});

describe("the prices page's nights", () => {
  const days = () => loadRecentPriceDays(FIXTURE_DIR, "2026-27");
  const players = () => {
    const b = bootstrap();
    return { ...b, elements: [411, 379, 115, 4].map((id, i) => ({ ...b.elements[0], id, selected_by_percent: String(50 - i) })) };
  };

  it("lists the week's nights newest first, rises before falls", () => {
    const log = buildPriceLog(days(), players());
    expect(log.map((n) => [n.firstDate, n.date])).toEqual([
      ["2026-09-10", "2026-09-11"],
      ["2026-09-09", "2026-09-09"],
      ["2026-09-08", "2026-09-08"],
      ["2026-09-07", "2026-09-07"],
      ["2026-09-06", "2026-09-06"],
    ]);
    expect(log[4].rows.map((r) => [r.id, r.change])).toEqual([[411, 0.1], [379, -0.1]]);
    expect(log[2].rows).toEqual([]);
    expect(buildPriceLog(days(), players(), 3).map((n) => n.date)).toEqual(["2026-09-11", "2026-09-09"]);
  });

  it("is empty with no record, or only the season's first", () => {
    expect(loadRecentPriceDays(path.join(FIXTURE_DIR, "nope"), "2026-27")).toEqual([]);
    expect(loadRecentPriceDays(FIXTURE_DIR, null)).toEqual([]);
    expect(buildPriceLog([], players())).toEqual([]);
    expect(buildPriceLog(days().slice(0, 1), players())).toEqual([]);
  });

  it("skips a file it can't read, with a warning", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "price-pages-"));
    mkdirSync(path.join(dir, "prices/2026-27"), { recursive: true });
    writeFileSync(path.join(dir, "prices/2026-27/2026-09.json"), "{}");
    const lines: string[] = [];
    expect(loadRecentPriceDays(dir, "2026-27", (l) => lines.push(l))).toEqual([]);
    expect(lines).toHaveLength(1);
    expect(() => loadPriceMonth("2026-27", "2026-09", dir)).toThrow(PriceRecordError);
  });
});
