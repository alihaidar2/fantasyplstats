"use client";

import Link from "next/link";
import * as React from "react";
import { PATHS } from "@/lib/site";

const HUB_LINKS = [
  { href: PATHS.players, label: "All players" },
  { href: PATHS.leaders, label: "Season leaders" },
  { href: PATHS.watchlist, label: "Watchlist" },
  { href: PATHS.availability, label: "Injuries" },
  { href: PATHS.suspensions, label: "Suspension watch" },
  { href: PATHS.prices, label: "Price changes" },
  { href: PATHS.value, label: "Value" },
  { href: PATHS.setPieces, label: "Set pieces" },
  { href: PATHS.template, label: "Template team" },
  { href: PATHS.differentials, label: "Differentials" },
  { href: PATHS.projections, label: "Expected points" },
  { href: PATHS.opinions, label: "Second opinions" },
] as const;

/**
 * Links between the players pages, the current one raised: the shared `seg`
 * track, on the page rather than in a card, so its track is a shade darker.
 * On a phone the track scrolls sideways inside itself, and from md, where
 * nothing shows that it scrolls, it wraps onto a second line. This is a client
 * component only to bring the current page's link into view on a phone.
 */
export function HubNav({ current, opinions }: Readonly<{ current: string; /** Whether the Second opinions page has anything to show; its link is left out otherwise. */ opinions: boolean }>) {
  const track = React.useRef<HTMLElement>(null);
  React.useEffect(() => {
    const list = track.current;
    const link = list?.querySelector<HTMLElement>("[aria-current]");
    if (list && link) list.scrollLeft = link.offsetLeft - (list.clientWidth - link.offsetWidth) / 2;
  }, []);

  return (
    <nav
      ref={track}
      aria-label="Player tools"
      className="seg seg-page relative mb-4 self-start overflow-x-auto [scrollbar-width:none] md:mb-5 md:flex-wrap xl:[&>a]:px-[13px]"
    >
      {HUB_LINKS.filter((l) => opinions || l.href !== PATHS.opinions).map((l) => (
        <Link key={l.href} href={l.href} prefetch={false} aria-current={l.href === current ? "page" : undefined}>
          {l.label}
        </Link>
      ))}
    </nav>
  );
}
