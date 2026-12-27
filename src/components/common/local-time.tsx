"use client";

// A deadline in the visitor's own time, on its own line under the UK time.
// The site is static, so only the browser knows the visitor's time zone: the
// HTML has UK time alone, and this line comes when the page is running, into
// room held before the first paint (zoneScript). Nothing is shown when the
// visitor's clock agrees with the UK's. No `cn`: this is on the home page.

import * as React from "react";
import { localClock, zoneScript, type LocalClock } from "@/lib/local-time";
import styles from "./local-time.module.css";

const never = () => () => {};
let clock: LocalClock | undefined;
const readClock = () => (clock ??= localClock());

/** The visitor's clock, or null in the static HTML and while hydrating. */
const useLocalClock = (): LocalClock | null => React.useSyncExternalStore<LocalClock | null>(never, readClock, () => null);

/** Holds the room for the local times of these deadlines. Render it before them. */
export function ZoneScript({ deadlines }: Readonly<{ deadlines: readonly string[] }>) {
  return <script dangerouslySetInnerHTML={{ __html: zoneScript(deadlines) }} />;
}

function Line({ iso, clock, className = "", words = " your time" }: Readonly<{ iso: string; clock: LocalClock | null; className?: string; words?: React.ReactNode }>) {
  if (!clock) return <span aria-hidden className={`${styles.line} ${styles.waiting} ${className}`} />;
  return (
    <span className={`${styles.line} ${className}`}>
      <span>
        <time dateTime={iso}>{clock.format(iso)}</time>
        {words}
      </span>
    </span>
  );
}

/** "Wed 30 Dec, 4:00 am your time", or nothing when that is the UK time. */
export function LocalDeadline({ iso, className }: Readonly<{ iso: string; className?: string }>) {
  const clock = useLocalClock();
  if (clock && !clock.differs(iso)) return null;
  return <Line iso={iso} clock={clock} className={className} />;
}

/** A gameweek of the deadlines list: its number, the deadline in UK time and as an ISO time (null when not set), and its matches. */
export type DeadlineRow = readonly [gameweek: number, label: string | null, iso: string | null, matches: number];

/**
 * The rows of the list of deadlines. One component rather than a line per
 * row: when the visitor's clock differs from the UK's at any of them (some
 * countries change their clocks on other days, or not at all), every row
 * says its local time, so the list reads evenly and no row changes height.
 */
export function DeadlineRows({ rows }: Readonly<{ rows: readonly DeadlineRow[] }>) {
  const clock = useLocalClock();
  const away = !clock || rows.some(([, , iso]) => iso !== null && clock.differs(iso));
  return rows.map(([gameweek, label, iso, matches]) => (
    <tr key={gameweek}>
      <th scope="row" className="border-t border-row-line text-fg">
        {gameweek}
      </th>
      <td>
        {label && iso ? <time dateTime={iso}>{label}</time> : "Not set"}
        {iso && away && <Line iso={iso} clock={clock} className={`${styles.row} text-sm text-subtle`} words={<span className="max-sm:sr-only"> your time</span>} />}
      </td>
      <td className="num">{matches}</td>
    </tr>
  ));
}
