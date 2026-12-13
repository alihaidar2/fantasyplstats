import type { Metadata } from "next";
import Link from "next/link";
import { notFoundMetadata } from "@/lib/metadata";
import { PATHS } from "@/lib/site";

// The root not-found page handles every unmatched URL. In the static export
// Next writes it to out/404.html, which staticwebapp.config.json serves with a
// 404 status. Next sends this component with every route, so it stays a
// Server Component with plain links.
export const metadata: Metadata = notFoundMetadata;

export default function NotFound() {
  return (
    <div className="flex max-w-prose flex-col gap-3">
      <p className="kicker text-brand!">404</p>
      <h1 className="text-[28px] leading-tight font-bold tracking-[-0.02em] md:text-[34px]">Page not found</h1>
      <p className="text-fg2">
        We couldn&apos;t find that page. It may have moved, or the player may no longer be in the game.
      </p>
      <div className="mt-3 grid grid-cols-1 gap-2 sm:flex">
        <Link href={PATHS.home} className="btn btn-brand">
          Go home
        </Link>
        <Link href={PATHS.fixtures} className="btn">
          Fixtures
        </Link>
        <Link href={PATHS.players} className="btn">
          Players
        </Link>
      </div>
    </div>
  );
}
