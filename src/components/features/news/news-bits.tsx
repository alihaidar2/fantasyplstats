"use client";

import * as React from "react";
import { formatAgo, useMinute } from "@/components/features/live/updated-ago";
import { newsAge, type NewsState } from "@/lib/stats/news-store";

/** "6 minutes ago": how old the news is. */
export function NewsAgo({ state }: Readonly<{ state: NewsState }>) {
  const minute = useMinute();
  if (minute === null) return null;
  const now = Math.max(minute * 60_000, state.receivedAt);
  return formatAgo(new Date(now - newsAge(state, now)).toISOString(), Math.floor(now / 60_000));
}

/**
 * What the page was built with, and what replaces it. The old text keeps its
 * room, unseen and unread, so new text of the same length or shorter moves
 * nothing on the page.
 */
export function InPlace({ built, children }: Readonly<{ built: React.ReactNode; /** Nothing: the built text stays. */ children?: React.ReactNode }>) {
  if (!children) return built;
  return (
    <span className="grid *:[grid-area:1/1]">
      <span aria-hidden className="invisible">
        {built}
      </span>
      <span>{children}</span>
    </span>
  );
}
