import { cn } from "@/lib/utils";
import { AVAILABILITY_LABELS, type Availability } from "@/lib/fpl/transforms";

// Shared by the players table (every view) and the player page header. Plain
// component with no hooks, so it renders in server and client components.

/**
 * The amber tint while there's still a chance of playing, the hard red when FPL
 * rules the player out: the tokens the availability flag uses. The text says
 * which, so it is never colour alone.
 */
function tone({ status, chance }: Availability): string {
  return status === "doubtful" || (chance !== null && chance > 0) ? "bg-gk-tint text-fg" : "fdr-4";
}

/** "75%" for a doubtful player, otherwise the status ("Injured"). */
export function availabilityText(a: Availability): string {
  if (a.status === "doubtful" && a.chance !== null) return `${a.chance}%`;
  return AVAILABILITY_LABELS[a.status];
}

/** Full description for tooltips and screen readers. */
export function availabilityDescription(a: Availability): string {
  const chance = a.chance === null ? "" : ` (${a.chance}% chance of playing next round)`;
  const news = a.news ? `: ${a.news}` : "";
  return `${AVAILABILITY_LABELS[a.status]}${chance}${news}`;
}

export function AvailabilityBadge({
  availability,
  className,
}: Readonly<{ availability: Availability | null; className?: string }>) {
  if (!availability) return null;
  const description = availabilityDescription(availability);
  return (
    <span className={cn("chip whitespace-nowrap", tone(availability), className)} title={description} role="img" aria-label={description}>
      {availabilityText(availability)}
    </span>
  );
}
