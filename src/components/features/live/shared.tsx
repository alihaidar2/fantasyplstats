import Link from "next/link";
import { PATHS, playerPath } from "@/lib/site";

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

const signed = (n: number) => (n > 0 ? `+${n}` : String(n));

/** Points with their sign, which carries the meaning; a deduction is also in the danger colour. */
export function Points({ value }: Readonly<{ value: number }>) {
  return <span className={value < 0 ? "text-danger" : value === 0 ? "text-subtle" : undefined}>{signed(value)}</span>;
}
