import { Fx } from "@/components/common/fx";
import type { MatrixFixture } from "@/lib/fpl/transforms";
import { cn } from "@/lib/utils";

/**
 * A club's next fixtures as one row of the site's difficulty cells (the
 * shared `Fx`, at its tightest size): a dashed cell for a blank gameweek, two
 * cells for a double. Each gameweek's number is read out before its cell.
 */
export function FixtureRun({
  gameweeks,
  fixtures,
  className,
}: Readonly<{ gameweeks: readonly number[]; fixtures: readonly MatrixFixture[][]; className?: string }>) {
  if (gameweeks.length === 0) return null;
  return (
    <ol className={cn("fx-tight flex items-center gap-[3px]", className)} aria-label="Next fixtures">
      {gameweeks.map((gw, i) => (
        <li key={gw} className="w-11 shrink-0">
          <span className="sr-only">Gameweek {gw}: </span>
          <Fx week={fixtures[i] ?? []} />
        </li>
      ))}
    </ol>
  );
}
