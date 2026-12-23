"use client";

import { useState } from "react";
import Link from "next/link";

/**
 * A <Link> that fetches its page ahead of a click only once it's pointed at or
 * touched. A plain <Link> prefetches as soon as it's visible: with the
 * sidebar's 23 or so links on every page, each first visit downloaded most of
 * the site's main pages (about 250 KB gzipped, plus their JavaScript). Use it
 * for links that are on many pages, or that lead to a big one. This is the
 * hover-triggered pattern from Next.js's prefetching guide.
 */
export function IntentLink(props: Omit<React.ComponentProps<typeof Link>, "prefetch" | "onMouseEnter" | "onTouchStart">) {
  const [intent, setIntent] = useState(false);
  const onIntent = () => setIntent(true);
  return <Link {...props} prefetch={intent ? null : false} onMouseEnter={onIntent} onTouchStart={onIntent} />;
}
