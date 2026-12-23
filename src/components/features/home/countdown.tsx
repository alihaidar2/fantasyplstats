"use client";

import * as React from "react";
import { formatCountdown } from "@/lib/countdown";

const MINUTE = 60_000;

function subscribe(onChange: () => void) {
  const timer = window.setInterval(onChange, 15_000);
  return () => window.clearInterval(timer);
}

/** The current minute, so the snapshot stays the same between ticks. */
const currentMinute = () => Math.floor(Date.now() / MINUTE);

/**
 * How long until a deadline ("3 days 6 hours to go"), worked out in the
 * visitor's browser and kept up to date. The static HTML (and hydration)
 * render nothing, since the build can't know when the page is read: the
 * deadline's date and time are always beside it as text.
 */
export function Countdown({ iso, className }: { iso: string; className?: string }) {
  const minute = React.useSyncExternalStore(subscribe, currentMinute, () => null);
  if (minute === null) return null;
  return <span className={className}>{formatCountdown(iso, minute * MINUTE)}</span>;
}
