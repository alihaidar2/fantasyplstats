// The deadline calendar (/deadlines.ics): every FPL deadline still to come, as
// a feed people subscribe to once and their calendar app then keeps up to
// date. Pure; relative imports, not `@/`, so the Vitest tests can import it.
//
// How an event keeps its identity and shows it has changed:
// - UID names the season and the gameweek and never changes, so a moved
//   deadline replaces the event people already have. Never change how it is made.
// - LAST-MODIFIED (and DTSTAMP, which means the same without a METHOD) is when
//   the site first saw the deadline's present time: `deadlineSeen` in the
//   snapshot, carried from one fetch to the next.
// - SEQUENCE is that moment in minutes since 1 July of the season, so it only
//   ever goes up, even if the carried times are lost and start again.
//
// Deadlines that have passed are left out: a subscribed calendar drops them,
// so nobody's past weeks fill up with them.

import { formatDeadline } from "./deadline";
import type { FplEvent } from "./fpl";
import { absoluteUrl, DEADLINES_PATH, PATHS, SITE_NAME, SITE_URL } from "./site";

export const CALENDAR_NAME = "FPL deadlines";
/** The name of the downloaded file. */
export const DEADLINES_FILE = "fpl-deadlines.ics";
/** How often an app that listens is asked to look again. The site itself is rebuilt more often than this. */
const REFRESH = "PT6H";
/** Reminders before each deadline: a day (there is still a night of price changes to come) and an hour. */
const ALARMS = [
  { trigger: "-P1D", when: "tomorrow" },
  { trigger: "-PT1H", when: "in an hour" },
] as const;

const encoder = new TextEncoder();
const MAX_OCTETS = 75;

/** Text made safe for a TEXT value (RFC 5545, 3.3.11): other control characters are dropped. */
export const escapeText = (text: string) =>
  text
    .replace(/\r\n?/g, "\n")
    .replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, " ")
    .replace(/[\\;,]/g, "\\$&")
    .replace(/\n/g, "\\n");

/** A content line in pieces of at most 75 octets, never cutting a character in two (RFC 5545, 3.1). */
export function foldLine(line: string): string {
  let folded = "";
  let octets = 0;
  for (const char of line) {
    const size = encoder.encode(char).length;
    if (octets + size > MAX_OCTETS) {
      folded += "\r\n ";
      octets = 1;
    }
    folded += char;
    octets += size;
  }
  return folded;
}

/** "20261226T110000Z": a moment in UTC, so the clock change can't shift it. */
export const icsTime = (iso: string) => `${new Date(iso).toISOString().slice(0, 19).replace(/[-:]/g, "")}Z`;

/** Minutes since 1 July of the season ("2026-27"): only ever goes up within a season. */
const sequence = (season: string, iso: string) =>
  Math.max(0, Math.floor((Date.parse(iso) - Date.UTC(Number(season.slice(0, 4)), 6, 1)) / 60_000));

export interface DeadlineCalendar {
  /** "2026-27" */
  season: string;
  events: readonly Pick<FplEvent, "id" | "deadline_time">[];
  /** When each gameweek's deadline was first seen at its present time, by gameweek. */
  deadlineSeen?: Record<string, string>;
  /** When the data was fetched: decides which deadlines have passed, and stands in for a missing `deadlineSeen`. */
  now: string;
}

const eventLines = ({ season, deadlineSeen, now }: DeadlineCalendar, gameweek: number, deadline: string) => {
  const seen = deadlineSeen?.[gameweek] ?? now;
  const summary = `FPL deadline: Gameweek ${gameweek}`;
  const briefing = absoluteUrl(PATHS.briefing);
  return [
    "BEGIN:VEVENT",
    `UID:fpl-deadline-${season}-gw${gameweek}@${new URL(SITE_URL).hostname}`,
    `DTSTAMP:${icsTime(seen)}`,
    `LAST-MODIFIED:${icsTime(seen)}`,
    `SEQUENCE:${sequence(season, seen)}`,
    // No end: a deadline is a moment, and it shouldn't show anyone as busy.
    `DTSTART:${icsTime(deadline)}`,
    "TRANSP:TRANSPARENT",
    `SUMMARY:${escapeText(summary)}`,
    `DESCRIPTION:${escapeText(`Confirm your team by ${formatDeadline(deadline)}.\nWhat to check first: ${briefing}`)}`,
    `URL:${briefing}`,
    ...ALARMS.flatMap(({ trigger, when }) => [
      "BEGIN:VALARM",
      "ACTION:DISPLAY",
      `TRIGGER:${trigger}`,
      `DESCRIPTION:${escapeText(`${summary} is ${when}`)}`,
      "END:VALARM",
    ]),
    "END:VEVENT",
  ];
};

/** What a calendar with no events holds instead: RFC 5545 asks for at least one component. */
const NO_EVENTS = [
  "BEGIN:VTIMEZONE",
  "TZID:Etc/UTC",
  "BEGIN:STANDARD",
  "DTSTART:19700101T000000",
  "TZOFFSETFROM:+0000",
  "TZOFFSETTO:+0000",
  "TZNAME:UTC",
  "END:STANDARD",
  "END:VTIMEZONE",
];

/** The calendar file. It changes only when a deadline moves or passes, so rebuilding the site leaves it as it was. */
export function buildDeadlineCalendar(calendar: DeadlineCalendar): string {
  const now = Date.parse(calendar.now);
  const events = calendar.events
    .flatMap((e) => (e.deadline_time && Date.parse(e.deadline_time) > now ? [{ gameweek: e.id, deadline: e.deadline_time }] : []))
    .sort((a, b) => a.gameweek - b.gameweek);
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    `PRODID:-//${SITE_NAME}//Deadline calendar//EN`,
    "CALSCALE:GREGORIAN",
    `NAME:${CALENDAR_NAME}`,
    `X-WR-CALNAME:${CALENDAR_NAME}`,
    `REFRESH-INTERVAL;VALUE=DURATION:${REFRESH}`,
    `X-PUBLISHED-TTL:${REFRESH}`,
    `SOURCE;VALUE=URI:${absoluteUrl(DEADLINES_PATH)}`,
    ...(events.length ? events.flatMap((e) => eventLines(calendar, e.gameweek, e.deadline)) : NO_EVENTS),
    "END:VCALENDAR",
  ];
  return lines.map((line) => `${foldLine(line)}\r\n`).join("");
}

const feed = absoluteUrl(DEADLINES_PATH);
const webcal = feed.replace(/^https:/, "webcal:");

/** Where each calendar app takes a subscription. Google's and Outlook's pages ask before adding anything. */
export const SUBSCRIBE_LINKS = {
  feed,
  apple: webcal,
  google: `https://calendar.google.com/calendar/render?cid=${encodeURIComponent(webcal)}`,
  outlook: `https://outlook.live.com/calendar/0/addfromweb?url=${encodeURIComponent(feed)}&name=${encodeURIComponent(CALENDAR_NAME)}`,
} as const;
