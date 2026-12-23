import { availabilityDescription } from "@/components/features/players/availability-badge";
import type { Availability } from "@/lib/fpl/transforms";
import "./availability-flag.css";

// Shared by the players table and the players hub pages. No hooks, so it
// renders in server and client components.

/** A round "?" (a doubt) or "!" (out) beside a name, with FPL's status, chance and news as its label. */
export function AvailabilityFlag({ availability }: Readonly<{ availability: Availability | null }>) {
  if (!availability) return null;
  const description = availabilityDescription(availability);
  const doubt = availability.status === "doubtful" || (availability.chance !== null && availability.chance > 0);
  return (
    <span className={doubt ? "flag-dot" : "flag-dot out"} role="img" aria-label={description} title={description}>
      {doubt ? "?" : "!"}
    </span>
  );
}
