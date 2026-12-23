"use client";

// The 404 page's content (see src/app/not-found.tsx for why it's a client component).

import Link from "next/link";
import { PATHS } from "@/lib/site";
import { Band } from "@/components/layout/band";

export default function NotFoundContent() {
  return (
    <Band
      title="Page not found"
      crumb="404"
      lead="We couldn't find that page. It may have moved, or the player may no longer be in the game."
      actions={
        <>
          <Link href={PATHS.home} className="btn btn-brand">
            Go home
          </Link>
          <Link href={PATHS.fixtures} className="btn">
            Fixtures
          </Link>
          <Link href={PATHS.players} className="btn">
            Players
          </Link>
        </>
      }
    />
  );
}
