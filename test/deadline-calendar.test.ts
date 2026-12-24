import { describe, expect, it } from "vitest";
import { buildDeadlineCalendar, escapeText, foldLine, icsTime, SUBSCRIBE_LINKS } from "../src/lib/deadline-calendar";
import { deadlinesSeen, type Bootstrap } from "../src/lib/fpl";

const NOW = "2027-03-13T00:00:00.000Z";
const SEEN = "2026-08-01T00:00:00.000Z";
// Real deadlines from 2026/27: the UK clocks go forward between them, on 28 March.
const event = (id: number, deadline_time: string | null) => ({ id, deadline_time });
const events = [event(28, "2027-03-03T18:30:00Z"), event(29, "2027-03-13T13:30:00Z"), event(30, "2027-03-20T13:30:00Z"), event(31, "2027-04-10T12:30:00Z")];
const seen = { 29: SEEN, 30: SEEN, 31: SEEN };
const build = (over: Partial<Parameters<typeof buildDeadlineCalendar>[0]> = {}) =>
  buildDeadlineCalendar({ season: "2026-27", events, deadlineSeen: seen, now: NOW, ...over });

/** Each event's properties (its own, not its alarms'), unfolded. */
const parse = (ics: string) =>
  ics
    .replace(/\r\n /g, "")
    .split("BEGIN:VEVENT\r\n")
    .slice(1)
    .map((block) => Object.fromEntries(block.split("BEGIN:VALARM")[0].trim().split("\r\n").map((l) => [l.slice(0, l.indexOf(":")), l.slice(l.indexOf(":") + 1)])));
const octets = (text: string) => new TextEncoder().encode(text).length;

describe("escapeText", () => {
  it("escapes backslashes, semicolons, commas and line breaks, and nothing else", () => {
    expect(escapeText("a\\b; c, d\r\ne\nf: \"g\"")).toBe('a\\\\b\\; c\\, d\\ne\\nf: "g"');
  });
  it("leaves no other control character in", () => {
    expect(escapeText("a\u0000b\u0007c\td")).toBe("a b c d");
  });
});

describe("foldLine", () => {
  it("leaves a line of 75 octets alone and folds one of 76", () => {
    expect(foldLine("x".repeat(75))).toBe("x".repeat(75));
    expect(foldLine("x".repeat(76))).toBe(`${"x".repeat(75)}\r\n x`);
  });
  it("counts octets, not characters, and never cuts a character in two", () => {
    const text = `SUMMARY:${"é🔥Ødegaard ".repeat(30)}`;
    const folded = foldLine(text);
    for (const line of folded.split("\r\n")) {
      expect(octets(line)).toBeLessThanOrEqual(75);
      expect(line).not.toMatch(/\p{Surrogate}/u);
    }
    expect(folded.replace(/\r\n /g, "")).toBe(text);
  });
});

describe("the deadline calendar", () => {
  it("lists the deadlines still to come, in UTC on both sides of the clock change", () => {
    const list = parse(build());
    expect(list.map((e) => [e.SUMMARY, e.DTSTART])).toEqual([
      ["FPL deadline: Gameweek 29", "20270313T133000Z"],
      ["FPL deadline: Gameweek 30", "20270320T133000Z"],
      ["FPL deadline: Gameweek 31", "20270410T123000Z"],
    ]);
    // 13:30 on the clock both times, though UTC differs by an hour.
    expect(list[1].DESCRIPTION).toContain("Sat 20 Mar\\, 13:30 UK time");
    expect(list[2].DESCRIPTION).toContain("Sat 10 Apr\\, 13:30 UK time");
  });

  it("drops a deadline the moment it has passed, and one FPL hasn't set", () => {
    expect(parse(build({ now: "2027-03-13T13:30:00Z" })).map((e) => e.SUMMARY)).toEqual(["FPL deadline: Gameweek 30", "FPL deadline: Gameweek 31"]);
    expect(parse(build({ events: [event(30, null)] }))).toEqual([]);
  });

  it("names the season in each UID, so next season's Gameweek 1 is a new event", () => {
    const uids = parse(build()).map((e) => e.UID);
    expect(uids[0]).toBe("fpl-deadline-2026-27-gw29@fantasyplstats.com");
    expect(new Set(uids).size).toBe(uids.length);
    expect(parse(build({ season: "2027-28" }))[0].UID).toBe("fpl-deadline-2027-28-gw29@fantasyplstats.com");
  });

  it("uses CRLF throughout and lines of at most 75 octets", () => {
    const ics = build();
    expect(ics.replace(/\r\n/g, "")).not.toMatch(/[\r\n]/);
    expect(ics.endsWith("END:VCALENDAR\r\n")).toBe(true);
    for (const line of ics.split("\r\n")) expect(octets(line)).toBeLessThanOrEqual(75);
  });

  it("reminds a day and an hour before", () => {
    expect(build().match(/TRIGGER:.*/g)?.slice(0, 2)).toEqual(["TRIGGER:-P1D", "TRIGGER:-PT1H"]);
  });

  it("is the same file on every build until something changes", () => {
    expect(build({ now: "2027-03-13T06:00:00Z" })).toBe(build());
  });

  it("is still a calendar, with one component and no events, once the season's deadlines have passed", () => {
    const ics = build({ now: "2027-06-15T00:00:00Z" });
    expect(ics).not.toContain("VEVENT");
    expect(ics).toMatch(/^BEGIN:VCALENDAR\r\nVERSION:2\.0\r\nPRODID:[\s\S]*BEGIN:VTIMEZONE[\s\S]*END:VCALENDAR\r\n$/);
  });

  it("writes times in UTC to the second", () => {
    expect(icsTime("2027-03-13T13:30:00+01:00")).toBe("20270313T123000Z");
  });
});

describe("a deadline that moves", () => {
  const full = (list: typeof events) => list as unknown as Bootstrap["events"];
  const snapshot = (list: typeof events, deadlineSeen?: Record<string, string>) => ({ bootstrap: { events: full(list) } as Bootstrap, deadlineSeen });
  const moved = events.map((e) => (e.id === 30 ? event(30, "2027-03-19T18:30:00Z") : e));

  it("keeps its UID, with a new time, a higher SEQUENCE and a later LAST-MODIFIED; the others stay as they were", () => {
    const deadlineSeen = deadlinesSeen(full(moved), snapshot(events, seen), new Date("2027-03-13T00:00:00Z"));
    const before = parse(build());
    const after = parse(build({ events: moved, deadlineSeen }));
    expect(after[1]).toMatchObject({ UID: before[1].UID, DTSTART: "20270319T183000Z", "LAST-MODIFIED": "20270313T000000Z", DTSTAMP: "20270313T000000Z" });
    expect(Number(after[1].SEQUENCE)).toBeGreaterThan(Number(before[1].SEQUENCE));
    expect([after[0], after[2]]).toEqual([before[0], before[2]]);
  });

  it("goes up again when it moves back", () => {
    const first = deadlinesSeen(full(moved), snapshot(events, seen), new Date("2027-03-13T00:00:00Z"));
    const second = deadlinesSeen(full(events), snapshot(moved, first), new Date("2027-03-14T00:00:00Z"));
    const sequence = (list: typeof events, deadlineSeen: Record<string, string>) => Number(parse(build({ events: list, deadlineSeen }))[1].SEQUENCE);
    expect(sequence(events, second)).toBeGreaterThan(sequence(moved, first));
  });

  it("never goes down when the carried times are lost: every deadline counts as seen now", () => {
    const now = new Date("2027-03-13T00:00:00Z");
    const all = { 28: NOW, 29: NOW, 30: NOW, 31: NOW };
    expect(deadlinesSeen(full(events), null, now)).toEqual(all);
    expect(deadlinesSeen(full(events), snapshot(events), now)).toEqual(all); // a snapshot from before they were kept
    expect(deadlinesSeen(full([event(1, null)]), null, now)).toEqual({});
  });
});

describe("the links to subscribe", () => {
  it("point each app at the one address", () => {
    expect(SUBSCRIBE_LINKS.apple).toBe("webcal://fantasyplstats.com/deadlines.ics");
    expect(new URL(SUBSCRIBE_LINKS.google).searchParams.get("cid")).toBe("webcal://fantasyplstats.com/deadlines.ics");
    expect(new URL(SUBSCRIBE_LINKS.outlook).searchParams.get("url")).toBe("https://fantasyplstats.com/deadlines.ics");
  });
});
