"use client";

import * as React from "react";
import { formatCountdown } from "@/lib/countdown";
import { cn } from "@/lib/utils";

const MINUTE = 60_000;

function subscribe(onChange: () => void) {
  const timer = window.setInterval(onChange, 15_000);
  return () => window.clearInterval(timer);
}

/** The current minute, so the snapshot stays the same between ticks. */
const currentMinute = () => Math.floor(Date.now() / MINUTE);

/**
 * How long until a deadline ("3 days 6 hours to go"), worked out in the
 * visitor's browser and kept up to date. The build can't know when the page is
 * read, so the static HTML (and hydration) only hold its room, with what was
 * left at `builtAt`, unseen: nothing moves when the real one takes its place.
 * The deadline's date and time are always beside it as text.
 */
export function Countdown({ iso, builtAt, className }: { iso: string; builtAt: string; className?: string }) {
  const minute = React.useSyncExternalStore(subscribe, currentMinute, () => null);
  if (minute === null) return <span className={cn(className, "invisible")}>{formatCountdown(iso, Date.parse(builtAt))}</span>;
  return <span className={className}>{formatCountdown(iso, minute * MINUTE)}</span>;
}
