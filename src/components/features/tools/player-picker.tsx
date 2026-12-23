"use client";

import * as React from "react";
import Link from "next/link";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { AvailabilityBadge } from "@/components/features/players/availability-badge";
import { getPositionColor } from "@/hooks/use-player-utils";
import { matchesPlayerSearch } from "@/lib/fpl/transforms";
import { playerPath } from "@/lib/site";
import {
  filterPlayers,
  formatTenths,
  POSITION_RULES,
  positionRule,
  type PlayerFilter,
  type PlayerSort,
  type ToolPlayer,
  type ToolsData,
} from "@/lib/stats/tools";
import { cn } from "@/lib/utils";
import { FixtureRun } from "./fixture-run";
import { PlannerShirt } from "./planner-shirt";

const PAGE = 25;

const SORTS: { id: PlayerSort; label: string }[] = [
  { id: "points", label: "Total points" },
  { id: "form", label: "Form" },
  { id: "xgi", label: "xGI" },
  { id: "selected", label: "Ownership" },
  { id: "price", label: "Price" },
];

/** The filter selects: on the panel's colours in both themes, with a brand focus ring. */
const trigger =
  "w-full border-line bg-panel! text-fg shadow-none hover:bg-nav-active! focus-visible:border-brand focus-visible:ring-brand";

/** £4.0m to £15.0m in £0.5m steps, in tenths. */
const PRICE_STEPS = Array.from({ length: 23 }, (_, i) => 40 + i * 5);

/** Position badge in the players table's colours. */
export function PositionBadge({
  position,
  className,
}: Readonly<{ position: ToolPlayer["position"]; className?: string }>) {
  return (
    <span
      className={cn(
        "inline-flex h-5 w-9 shrink-0 items-center justify-center rounded font-mono text-[10px] font-semibold",
        getPositionColor(position),
        className,
      )}
    >
      {positionRule(position).short}
    </span>
  );
}

/**
 * Search, filter and sort every player, with an action per row (add to the
 * squad, add to the comparison). The filter is controlled so the planner can
 * point it at a position.
 */
export function PlayerPicker({
  data,
  filter,
  onFilterChange,
  action,
  heading,
  headingId,
  note,
  searchRef,
  pool,
  headless = false,
}: Readonly<{
  data: ToolsData;
  filter: PlayerFilter;
  onFilterChange: (filter: PlayerFilter) => void;
  action: (player: ToolPlayer) => React.ReactNode;
  heading: string;
  headingId: string;
  note?: React.ReactNode;
  searchRef?: React.Ref<HTMLInputElement>;
  /** The players to choose from, when not all of them (the planner's "ones I can buy"). */
  pool?: readonly ToolPlayer[];
  /** Leave the heading out: whatever holds the list (a sheet) shows it. The list is still named by it. */
  headless?: boolean;
}>) {
  const [shown, setShown] = React.useState(PAGE);
  const results = React.useMemo(
    () => filterPlayers(pool ?? data.players, filter, matchesPlayerSearch),
    [pool, data.players, filter],
  );
  const teams = React.useMemo(
    () => [...data.teams.values()].sort((a, b) => a.name.localeCompare(b.name)),
    [data.teams],
  );

  const update = (patch: Partial<PlayerFilter>) => {
    setShown(PAGE);
    onFilterChange({ ...filter, ...patch });
  };

  return (
    <section
      aria-labelledby={headless ? undefined : headingId}
      aria-label={headless ? heading : undefined}
      className={cn("@container flex min-w-0 flex-col", !headless && "panel")}
    >
      <div className="flex flex-col gap-3 px-3.5 pt-3.5 pb-3 md:px-4 md:pt-4">
        {!headless && (
          <h2 id={headingId} tabIndex={-1} className="kicker">
            {heading}
          </h2>
        )}
        {note}
        <div className="grid grid-cols-2 gap-2 @3xl:grid-cols-4">
          <Input
            ref={searchRef}
            type="search"
            placeholder="Search by name…"
            aria-label="Search players by name"
            value={filter.query}
            onChange={(e: React.ChangeEvent<HTMLInputElement>) => update({ query: e.target.value })}
            className="col-span-full border-line bg-panel text-fg placeholder:text-subtle focus-visible:ring-brand focus-visible:ring-offset-panel"
          />
          <Select
            value={filter.position === null ? "all" : String(filter.position)}
            onValueChange={(v) => update({ position: v === "all" ? null : (Number(v) as ToolPlayer["position"]) })}
          >
            <SelectTrigger className={trigger} aria-label="Filter by position">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All positions</SelectItem>
              {POSITION_RULES.map((r) => (
                <SelectItem key={r.id} value={String(r.id)}>
                  {r.plural}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select
            value={filter.teamId === null ? "all" : String(filter.teamId)}
            onValueChange={(v) => update({ teamId: v === "all" ? null : Number(v) })}
          >
            <SelectTrigger className={trigger} aria-label="Filter by team">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All teams</SelectItem>
              {teams.map((t) => (
                <SelectItem key={t.id} value={String(t.id)}>
                  {t.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select
            value={filter.maxPrice === null ? "any" : String(filter.maxPrice)}
            onValueChange={(v) => update({ maxPrice: v === "any" ? null : Number(v) })}
          >
            <SelectTrigger className={trigger} aria-label="Maximum price">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="any">Any price</SelectItem>
              {PRICE_STEPS.map((p) => (
                <SelectItem key={p} value={String(p)}>
                  Up to {formatTenths(p)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select value={filter.sort} onValueChange={(v) => update({ sort: v as PlayerSort })}>
            <SelectTrigger className={trigger} aria-label="Sort players by">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {SORTS.map((s) => (
                <SelectItem key={s.id} value={s.id}>
                  Sort: {s.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <p className="font-mono text-[11px] text-subtle" aria-live="polite" data-focus-fallback>
          {results.length === 0
            ? "No players match these filters."
            : `${results.length} player${results.length === 1 ? "" : "s"}, highest ${SORTS.find((s) => s.id === filter.sort)?.label.toLowerCase()} first`}
        </p>
      </div>

      {results.length > 0 && (
        <ul className="divide-y divide-row-line border-t border-row-line">
          {results.slice(0, shown).map((p) => (
            <li key={p.id} className="flex flex-wrap items-center gap-x-3 gap-y-1.5 px-3.5 py-2.5 md:px-4">
              <div className="flex min-w-0 flex-1 basis-48 flex-col gap-0.5">
                <div className="flex min-w-0 items-center gap-1.5">
                  <PlannerShirt teamId={p.teamId} team={p.team} className="size-7 text-[8px]" />
                  <PositionBadge position={p.position} />
                  <Link
                    href={playerPath(p.id)}
                    prefetch={false}
                    className="truncate text-sm font-medium text-fg hover:underline"
                    title={p.fullName}
                  >
                    {p.name}
                  </Link>
                  <span className="shrink-0 font-mono text-[11px] text-subtle">{p.team}</span>
                  <AvailabilityBadge availability={p.availability} className="shrink-0" />
                </div>
                <div className="flex flex-wrap gap-x-3 font-mono text-[11px] text-subtle tabular-nums">
                  <span className="font-semibold text-fg">{formatTenths(p.price)}</span>
                  <span>{p.points} pts</span>
                  <span>Form {p.form.toFixed(1)}</span>
                  <span>xGI {p.xgi.toFixed(2)}</span>
                  <span>{p.selected.toFixed(1)}% owned</span>
                </div>
              </div>
              <FixtureRun gameweeks={data.gameweeks} fixtures={data.teams.get(p.teamId)?.fixtures ?? []} />
              <div className="ml-auto shrink-0">{action(p)}</div>
            </li>
          ))}
        </ul>
      )}
      {results.length > shown && (
        <div className="flex justify-center border-t border-row-line p-3">
          <button type="button" onClick={() => setShown((n) => n + PAGE)} className="btn">
            Show {Math.min(PAGE, results.length - shown)} more
          </button>
        </div>
      )}
    </section>
  );
}
