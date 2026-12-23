import Link from "next/link";
import type { MatrixFixture } from "@/lib/fpl/transforms";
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
    <section aria-labelledby="squad-fixtures-heading" className={cn("panel min-w-0 px-2.5 py-4 sm:px-4 md:py-5", className)}>
      <div className="flex flex-wrap items-end justify-between gap-2 px-1.5 pb-2 sm:px-1">
        <h2 id="squad-fixtures-heading" className="kicker">
          Your squad&apos;s next {weeks === 1 ? "fixture" : (NUMBERS[weeks] ?? weeks)}
        </h2>
        <div aria-hidden className="hidden items-center gap-3 text-sm text-subtle sm:flex">
          <div className="flex gap-[3px]">
            {data.gameweeks.map((gw) => (
              <span key={gw} className={cn(CELL, "text-center")}>
                GW{gw}
              </span>
            ))}
          </div>
          <span className="w-9 text-right">Avg</span>
        </div>
      </div>
      {groups.map((group, g) => (
        <div key={group.name}>
          {g > 0 && <h3 className="rounded-lg bg-sunk px-3 py-1.5 text-sm font-[650] text-fg2">{group.name}</h3>}
          <ul className={cn("divide-y divide-row-line", g === 0 && "border-t border-row-line")}>
            {group.players.map((p) => {
              const team = data.teams.get(p.teamId);
              const average = fixtureOutlook(team).averageDifficulty;
              const figure = (
                <span className="shrink-0 text-right text-[17px] font-extrabold tracking-tight text-fg tabular-nums sm:w-9">
                  <span className="sr-only">Average difficulty </span>
                  <span aria-hidden className="mr-1 text-[13px] font-normal tracking-normal text-subtle sm:hidden">
                    Avg
                  </span>
                  {average === null ? "–" : average.toFixed(1)}
                </span>
              );
              return (
                <li key={p.id} className="flex flex-wrap items-center gap-x-3 gap-y-1.5 px-1.5 py-2 sm:px-1 sm:py-1.5">
                  <div className="flex min-w-0 flex-1 basis-36 items-center gap-2.5">
                    <PlannerShirt team={p.team} position={p.position} tile="md" />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <Link
                          href={playerPath(p.id)}
                          prefetch={false}
                          className="truncate text-[15px] font-[650] text-fg hover:underline"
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
                      <div className="text-[13px] text-subtle tabular-nums">
                        {p.team}, {formatTenths(p.price)}
                      </div>
                    </div>
                    <span className="sm:hidden">{figure}</span>
                  </div>
                  <div className="flex items-center gap-3 max-sm:w-full">
                    <ol aria-label="Next fixtures" className="flex gap-[3px] max-sm:w-full">
                      {data.gameweeks.map((gw, i) => (
                        <Week key={gw} gameweek={gw} week={team?.fixtures[i] ?? []} />
                      ))}
                    </ol>
                    <span className="max-sm:hidden">{figure}</span>
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
      <p className="flex flex-wrap gap-x-4 gap-y-1 px-1.5 pt-3 text-sm text-subtle sm:px-1">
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

/** One gameweek's column: fixed on wide screens, a share of the row on a phone. */
const CELL = "w-[3.25rem] shrink-0 max-sm:w-auto max-sm:min-w-0 max-sm:flex-1";

const difficultyClass = (d: number) => (d <= 2 ? "fdr-2" : d === 3 ? "fdr-3" : "fdr-4");

/** A gameweek's cell in the difficulty colours: opponent over "home" or "away", a dash for a blank, two halves for a double. */
function Week({ gameweek, week }: Readonly<{ gameweek: number; week: readonly MatrixFixture[] }>) {
  const words =
    week.length === 0
      ? `Gameweek ${gameweek}: no fixture`
      : `Gameweek ${gameweek}: ${week.map((f) => `${f.opponent} ${f.home ? "home" : "away"}, difficulty ${f.difficulty}`).join("; ")}`;
  return (
    <li className={cn(CELL, "flex h-[42px] flex-col gap-px overflow-hidden rounded-[11px] text-center")} title={words}>
      <span className="sr-only">{words}</span>
      {week.length === 0 ? (
        <span aria-hidden className="fdr-3 grid flex-1 place-items-center text-sm">
          —
        </span>
      ) : (
        week.map((f, i) => (
          <span
            key={i}
            aria-hidden
            className={cn(
              "flex min-w-0 flex-1 items-center justify-center leading-[1.1] font-[650]",
              week.length > 1 ? "gap-1 text-xs" : "flex-col text-sm",
              difficultyClass(f.difficulty),
            )}
          >
            {f.opponent}
            <small className="text-xs font-normal">{week.length > 1 ? (f.home ? "H" : "A") : f.home ? "home" : "away"}</small>
          </span>
        ))
      )}
    </li>
  );
}
