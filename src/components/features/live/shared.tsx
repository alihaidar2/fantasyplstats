import Link from "next/link";
import { formatUpdatedAt } from "@/lib/fpl";
import { PATHS, playerPath } from "@/lib/site";
import { refreshCadence } from "@/lib/stats/live";
import { UpdatedAgo } from "./updated-ago";

/** The live area's routes. */
export const LIVE_PATHS = {
  live: PATHS.live,
  points: PATHS.points,
} as const;

export function PlayerLink({ code, name, className }: Readonly<{ code: number; name: string; className?: string }>) {
  return (
    <Link href={playerPath({ code })} prefetch={false} className={className}>
      {name}
    </Link>
  );
}

/**
 * When the data was fetched, and how often the site refreshes, for the band.
 * The page is static, so this is what "live" means here.
 */
export function Freshness({ generatedAt }: Readonly<{ generatedAt: string }>) {
  const { matchDayMinutes, otherDayHours } = refreshCadence();
  return (
    <>
      <h2>Data as of</h2>
      <p className="mt-1">
        <time dateTime={generatedAt} className="text-[22px] font-extrabold tracking-[-0.03em]">
          {formatUpdatedAt(generatedAt)}
        </time>{" "}
        <UpdatedAgo iso={generatedAt} />
      </p>
      <p className="mt-2 opacity-85">
        This page is rebuilt from FPL&apos;s data about every {matchDayMinutes} minutes on match days and every{" "}
        {otherDayHours} hours otherwise, so live scores can be up to {matchDayMinutes} minutes behind.
      </p>
    </>
  );
}

const signed = (n: number) => (n > 0 ? `+${n}` : String(n));

/** Points with their sign, which carries the meaning; a deduction is also in the danger colour. */
export function Points({ value }: Readonly<{ value: number }>) {
  return <span className={value < 0 ? "text-danger" : value === 0 ? "text-subtle" : undefined}>{signed(value)}</span>;
}
