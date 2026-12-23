import Link from "next/link";
import { playerPath } from "@/lib/site";
import {
  fixtureOutlook,
  formatTenths,
  type PitchLayout,
  type PitchSlot,
  type PlannerState,
  type ToolsData,
} from "@/lib/stats/tools";
import { cn } from "@/lib/utils";
import { FixtureRun, FixtureRunHeader } from "./fixture-run";
import { PlannerShirt } from "./planner-shirt";

const NUMBERS = ["no", "one", "two", "three", "four", "five", "six", "seven", "eight"];

/**
 * Every squad player's fixtures over the gameweeks ahead, in the pitch's
 * order, with the run's average difficulty: where to look for a better run.
 */
export function SquadFixtures({
  layout,
  plan,
  data,
  className,
}: Readonly<{ layout: PitchLayout; plan: PlannerState; data: ToolsData; className?: string }>) {
  const players = (slots: readonly PitchSlot[]) =>
    slots.flatMap((slot) => {
      const player = slot.kind === "player" ? data.byId.get(slot.id) : undefined;
      return player ? [player] : [];
    });
  const groups = [
    { name: "Starting XI", players: players(layout.lines.flat()) },
    { name: "Bench", players: players(layout.bench) },
  ].filter((g) => g.players.length > 0);
  const weeks = data.gameweeks.length;
  if (groups.length === 0 || weeks === 0) return null;

  return (
    <section aria-labelledby="squad-fixtures-heading" className={cn("panel min-w-0", className)}>
      <div className="flex flex-wrap items-end justify-between gap-2 px-3.5 pt-3.5 pb-3 md:px-4 md:pt-4">
        <h2 id="squad-fixtures-heading" className="text-base font-bold text-fg">
          Your squad&apos;s next {weeks === 1 ? "fixture" : (NUMBERS[weeks] ?? weeks)}
        </h2>
        <div aria-hidden className="hidden items-center gap-3 sm:flex">
          <FixtureRunHeader gameweeks={data.gameweeks} />
          <span className="w-9 text-right font-mono text-[10px] text-subtle">AVG</span>
        </div>
      </div>
      {groups.map((group) => (
        <div key={group.name}>
          <h3 className="border-t border-row-line bg-nav-active px-3.5 py-1.5 text-[13px] font-semibold text-fg2 md:px-4">
            {group.name}
          </h3>
          <ul className="divide-y divide-row-line">
            {group.players.map((p) => {
              const team = data.teams.get(p.teamId);
              const fixtures = team?.fixtures ?? [];
              const average = fixtureOutlook(team).averageDifficulty;
              return (
                <li key={p.id} className="flex flex-wrap items-center gap-x-3 gap-y-1.5 px-3.5 py-2 md:px-4">
                  <div className="flex min-w-0 flex-1 basis-40 items-center gap-2.5">
                    <PlannerShirt teamId={p.teamId} team={p.team} className="size-9" />
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <Link
                          href={playerPath(p.id)}
                          prefetch={false}
                          className="truncate text-[15px] font-semibold text-fg hover:underline"
                          title={p.fullName}
                        >
                          {p.name}
                        </Link>
                        {plan.captain === p.id && (
                          <span
                            role="img"
                            aria-label="Captain"
                            className="grid size-[18px] shrink-0 place-items-center rounded-full bg-fg text-xs font-extrabold text-panel"
                          >
                            C
                          </span>
                        )}
                        {plan.vice === p.id && (
                          <span
                            role="img"
                            aria-label="Vice-captain"
                            className="grid size-[18px] shrink-0 place-items-center rounded-full border-[1.5px] border-fg text-xs font-extrabold text-fg"
                          >
                            V
                          </span>
                        )}
                      </div>
                      <div className="text-[13px] text-subtle">
                        {p.team}, {formatTenths(p.price)}
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-3 max-sm:w-full max-sm:justify-between">
                    <FixtureRun gameweeks={data.gameweeks} fixtures={fixtures} />
                    <span className="shrink-0 text-right text-[15px] font-bold tabular-nums text-fg sm:w-9">
                      <span className="sr-only">Average difficulty </span>
                      <span aria-hidden className="mr-1 text-xs font-normal text-subtle sm:hidden">
                        Avg
                      </span>
                      {average === null ? "–" : average.toFixed(1)}
                    </span>
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
      <p className="flex flex-wrap gap-x-4 gap-y-1 border-t border-row-line px-3.5 py-2.5 text-[13px] text-subtle md:px-4">
        <span className="inline-flex items-center gap-1.5">
          <span aria-hidden className="fdr-2 size-3.5 rounded" /> 1 to 2, easy
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span aria-hidden className="fdr-3 size-3.5 rounded" /> 3, medium
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span aria-hidden className="fdr-4 size-3.5 rounded" /> 4 to 5, hard
        </span>
      </p>
    </section>
  );
}
