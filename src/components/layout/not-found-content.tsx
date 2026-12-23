"use client";

// The 404 page's content (see src/app/not-found.tsx for why it's a client
// component). Every page's payload refers to it, so it stays small: the band,
// links to the main sections, and a scoreline for a picture.

import Link from "next/link";
import { PATHS } from "@/lib/site";
import { Band } from "@/components/layout/band";

const SECTIONS = [
  [PATHS.fixtures, "Fixtures"],
  [PATHS.players, "Players"],
  [PATHS.gameweeks, "Gameweeks"],
  [PATHS.teams, "Clubs"],
  [PATHS.recaps, "Recaps"],
  [PATHS.tools, "Tools"],
] as const;

export default function NotFoundContent() {
  return (
    <>
      <Band
        title="Page not found"
        crumb="Error 404"
        lead="That one went out of play. The page may have moved, or the player may no longer be in the game."
        actions={
          <>
            <Link href={PATHS.home} className="btn btn-brand">
              Back to the home page
            </Link>
            <Link href={PATHS.live} className="btn">
              Live points
            </Link>
          </>
        }
        aside={
          <p aria-hidden className="text-[72px] leading-none font-[850] tracking-[-0.06em] text-white/25 min-[62.5rem]:text-right min-[62.5rem]:text-[128px]">
            4–0–4
          </p>
        }
      />
      <nav aria-label="Main sections" className="panel p-[18px] md:p-6">
        <h2 className="kicker">Try one of these</h2>
        <ul className="mt-3.5 flex flex-wrap gap-2.5">
          {SECTIONS.map(([href, label]) => (
            <li key={href}>
              <Link href={href} className="btn">
                {label}
              </Link>
            </li>
          ))}
        </ul>
      </nav>
    </>
  );
}
