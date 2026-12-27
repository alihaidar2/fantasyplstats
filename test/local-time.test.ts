import { describe, expect, it } from "vitest";
import { localClock, usesTwelveHours, zoneScript } from "../src/lib/local-time";

const GW18 = "2026-12-29T18:00:00Z";
const twelve = (zone: string, iso: string) => localClock(zone, true).format(iso);
const twentyFour = (zone: string, iso: string) => localClock(zone, false).format(iso);

describe("a deadline in the visitor's own time", () => {
  it("is in the site's words, on a 12 or 24-hour clock", () => {
    expect(twelve("America/Toronto", GW18)).toBe("Tue 29 Dec, 1:00 pm");
    expect(twentyFour("America/Toronto", GW18)).toBe("Tue 29 Dec, 13:00");
    expect(twentyFour("Asia/Beirut", GW18)).toBe("Tue 29 Dec, 20:00");
  });

  it("has the day it is there, across midnight, a month and a year", () => {
    expect(twelve("Asia/Singapore", GW18)).toBe("Wed 30 Dec, 2:00 am");
    expect(twelve("Pacific/Kiritimati", GW18)).toBe("Wed 30 Dec, 8:00 am");
    expect(twelve("Asia/Tokyo", "2026-12-31T17:30:00Z")).toBe("Fri 1 Jan, 2:30 am");
    expect(twelve("Pacific/Honolulu", "2027-01-01T05:00:00Z")).toBe("Thu 31 Dec, 7:00 pm");
  });

  it("writes midnight and midday plainly", () => {
    expect(twelve("Asia/Dubai", "2026-12-29T20:00:00Z")).toBe("Wed 30 Dec, 12:00 am");
    expect(twentyFour("Asia/Dubai", "2026-12-29T20:00:00Z")).toBe("Wed 30 Dec, 00:00");
    expect(twelve("America/Chicago", GW18)).toBe("Tue 29 Dec, 12:00 pm");
    expect(twentyFour("America/Los_Angeles", "2026-12-29T17:30:00Z")).toBe("Tue 29 Dec, 09:30");
  });

  it("counts half and quarter hours", () => {
    expect(twelve("Asia/Kolkata", GW18)).toBe("Tue 29 Dec, 11:30 pm");
    expect(twentyFour("Asia/Kathmandu", GW18)).toBe("Tue 29 Dec, 23:45");
    expect(twelve("Australia/Adelaide", GW18)).toBe("Wed 30 Dec, 4:30 am");
  });

  it("follows each side's own clock changes", () => {
    // Usually 5 hours apart; 4 between the American change (14 March 2027) and the British one (28 March).
    expect(twelve("America/Toronto", "2027-03-13T11:00:00Z")).toBe("Sat 13 Mar, 6:00 am");
    expect(twelve("America/Toronto", "2027-03-20T11:00:00Z")).toBe("Sat 20 Mar, 7:00 am");
    expect(twelve("America/Toronto", "2027-04-03T10:00:00Z")).toBe("Sat 3 Apr, 6:00 am");
    // And in autumn: Britain on 25 October 2026, America on 1 November.
    expect(twelve("America/Toronto", "2026-10-31T11:00:00Z")).toBe("Sat 31 Oct, 7:00 am");
    // The other hemisphere's go the other way.
    expect(twelve("Australia/Sydney", "2027-04-03T10:00:00Z")).toBe("Sat 3 Apr, 9:00 pm");
    expect(twelve("Australia/Sydney", "2027-04-10T10:00:00Z")).toBe("Sat 10 Apr, 8:00 pm");
  });

  it("is wanted only where a UK clock shows something else at that moment", () => {
    const differs = (zone: string, iso: string) => localClock(zone, true).differs(iso);
    const summer = "2026-09-18T17:30:00Z";
    for (const zone of ["Europe/London", "Europe/Lisbon", "Europe/Dublin", "Atlantic/Canary"]) {
      expect(differs(zone, GW18), zone).toBe(false);
      expect(differs(zone, summer), zone).toBe(false);
    }
    // On UK time in winter alone.
    for (const zone of ["Atlantic/Reykjavik", "Africa/Accra", "UTC"]) {
      expect(differs(zone, GW18), zone).toBe(false);
      expect(differs(zone, summer), zone).toBe(true);
    }
    for (const zone of ["Europe/Paris", "America/Toronto", "Asia/Kolkata"]) expect(differs(zone, GW18), zone).toBe(true);
  });

  it("takes the clock from the browser's language", () => {
    expect(["en-US", "en-CA", "en-AU", "hi-IN", "ar-LB"].map(usesTwelveHours)).toEqual([true, true, true, true, true]);
    expect(["en-GB", "fr-CA", "de-DE", "ja-JP", "pt-BR"].map(usesTwelveHours)).toEqual([false, false, false, false, false]);
    expect(usesTwelveHours("en-US-u-hc-h23")).toBe(false);
  });
});

describe("the script that holds its room", () => {
  /** What the script leaves on <html> in a time zone. */
  const zoneOf = (zone: string, deadlines: string[]) => {
    const dataset: { zone?: string } = {};
    class ZonedDate extends Date {
      toLocaleString(locale?: Intl.LocalesArgument, options?: Intl.DateTimeFormatOptions) {
        return super.toLocaleString(locale, { timeZone: zone, ...options });
      }
    }
    new Function("Date", "document", zoneScript(deadlines))(ZonedDate, { documentElement: { dataset } });
    return dataset.zone;
  };

  it("agrees with the page, whatever the time zone and the time of year", () => {
    const deadlines = [GW18, "2026-09-18T17:30:00Z", "2027-03-20T11:00:00Z", "2026-10-31T11:00:00Z"];
    for (const zone of ["Europe/London", "Europe/Lisbon", "Atlantic/Reykjavik", "Africa/Casablanca", "Asia/Kolkata", "America/Toronto", "Asia/Singapore"]) {
      const clock = localClock(zone, true);
      for (const iso of deadlines) expect(zoneOf(zone, [iso]), `${zone} ${iso}`).toBe(clock.differs(iso) ? "away" : undefined);
      expect(zoneOf(zone, deadlines), zone).toBe(deadlines.some((iso) => clock.differs(iso)) ? "away" : undefined);
    }
  });

  it("does nothing with no deadlines, or a date it can't read", () => {
    expect(zoneOf("Asia/Tokyo", [])).toBeUndefined();
    expect(zoneOf("Asia/Tokyo", ["soon"])).toBeUndefined();
  });
});
