// A UK deadline in the visitor's own time, in the site's words. Its own module
// with no imports, like countdown.ts: it runs in the browser, and importing it
// must not pull the FPL schemas into the page's JavaScript. The time zone is
// only read, never kept or sent.

const UK = "Europe/London";

/** The visitor's clock. Tests name a zone and an hour cycle; the browser's own are used otherwise. */
export interface LocalClock {
  /** Whether a UK clock shows another day or time at that moment. Asked per moment: clocks change on different days in different places. */
  differs(iso: string): boolean;
  /** "Wed 30 Dec, 4:00 am", or "Wed 30 Dec, 04:00" where the browser's language uses the 24-hour clock. */
  format(iso: string): string;
}

/** Whether a language (the browser's, unless named) writes times on the 12-hour clock. */
export function usesTwelveHours(locale?: string): boolean {
  const { hourCycle } = new Intl.DateTimeFormat(locale, { hour: "numeric" }).resolvedOptions();
  return hourCycle === "h12" || hourCycle === "h11";
}

export function localClock(timeZone?: string, twelveHours: boolean = usesTwelveHours()): LocalClock {
  const wall = (zone?: string) => new Intl.DateTimeFormat("en-GB", { timeZone: zone, dateStyle: "short", timeStyle: "short" });
  const here = wall(timeZone);
  const uk = wall(UK);
  const words = new Intl.DateTimeFormat("en-GB", {
    timeZone,
    weekday: "short",
    day: "numeric",
    month: "short",
    hour: twelveHours ? "numeric" : "2-digit",
    minute: "2-digit",
    hourCycle: twelveHours ? "h12" : "h23",
  });
  return {
    differs: (iso) => here.format(new Date(iso)) !== uk.format(new Date(iso)),
    // From its parts: browsers differ in the commas, the spaces and "PM" for the same language.
    format: (iso) => {
      const part: Partial<Record<Intl.DateTimeFormatPartTypes, string>> = {};
      for (const { type, value } of words.formatToParts(new Date(iso))) part[type] = value;
      const half = part.dayPeriod ? ` ${part.dayPeriod.toLowerCase().replace(/[^a-z]/g, "")}` : "";
      return `${part.weekday} ${part.day} ${part.month}, ${part.hour}:${part.minute}${half}`;
    },
  };
}

/**
 * Sets data-zone="away" on <html> before the first paint when any of the
 * deadlines falls at another time on the visitor's clock, so the page holds
 * the room for it (local-time.module.css) for those visitors only. It says
 * what `differs` says; a test keeps the two together.
 */
export const zoneScript = (deadlines: readonly string[]): string =>
  `try{${JSON.stringify(deadlines)}.some(function(d){d=new Date(d);return d.toLocaleString("en-GB")!==d.toLocaleString("en-GB",{timeZone:"${UK}"})})&&(document.documentElement.dataset.zone="away")}catch(e){}`;
