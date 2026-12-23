import { cn } from "@/lib/utils";

/**
 * A club's shirt in the planner. This is the one place the planner draws a
 * shirt, so swapping the drawing means changing this component only.
 *
 * Until the shared Matchday shirt sprite lands, it is a placeholder: a
 * coloured disc with the club's short name.
 */
export function PlannerShirt({
  teamId,
  team,
  className,
}: Readonly<{ teamId: number; team: string; className?: string }>) {
  return (
    <span
      aria-hidden
      className={cn(
        "inline-grid shrink-0 place-items-center rounded-full text-[10px] leading-none font-bold tracking-tight text-[#fff]",
        className,
      )}
      style={{ backgroundColor: `hsl(${(teamId * 47) % 360} 55% 32%)`, boxShadow: "inset 0 0 0 2px #ffffff59" }}
    >
      {team}
    </span>
  );
}
