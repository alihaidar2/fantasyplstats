import { AVAILABILITY_LABELS, type Availability } from "@/lib/fpl/transforms";

// The one way the site marks a player FPL has news on: the players table, the
// hub pages, club pages, the briefing and the tools. No hooks, so it renders
// in server and client components. Its styles are `.flag` in globals.css.

/** FPL's status, chance and news in one line, for tooltips and screen readers. */
export function availabilityDescription(a: Availability): string {
  const chance = a.chance === null ? "" : ` (${a.chance}% chance of playing next round)`;
  const news = a.news ? `: ${a.news}` : "";
  return `${AVAILABILITY_LABELS[a.status]}${chance}${news}`;
}

/** Whether the player may still play ("?") or is out ("!"). */
export const isDoubt = (a: Availability) => a.status === "doubtful" || (a.chance !== null && a.chance > 0);

/** A round "?" (a doubt) or "!" (out) beside a name, with FPL's status, chance and news as its label. Never colour alone. */
export function AvailabilityFlag({ availability }: Readonly<{ availability: Availability | null | undefined }>) {
  if (!availability) return null;
  const description = availabilityDescription(availability);
  const doubt = isDoubt(availability);
  return (
    <span className={doubt ? "flag" : "flag flag-out"} role="img" aria-label={description} title={description}>
      {doubt ? "?" : "!"}
    </span>
  );
}
