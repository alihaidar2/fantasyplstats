"use client";

import * as React from "react";
import Link from "next/link";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { AvailabilityFlag } from "@/components/common/availability-flag";
import { POS_CLASS } from "@/components/common/pos";
import { matchesPlayerSearch } from "@/lib/fpl/transforms";
import { playerPath } from "@/lib/site";
import {
  filterPlayers,
  formatTenths,
  horizonLabel,
  POSITION_RULES,
  positionRule,
  type PlayerFilter,
  type PlayerSort,
  type ToolPlayer,
  type ToolsData,
} from "@/lib/stats/tools";
import { watchable } from "@/lib/stats/watchlist";
import { cn } from "@/lib/utils";
import { WatchButton } from "@/components/features/watchlist/watch-button";
import { FixtureRun } from "./fixture-run";

const PAGE = 25;

const SORTS: { id: PlayerSort; label: string }[] = [
  { id: "points", label: "Points" },
  { id: "form", label: "Form" },
  { id: "xgi", label: "xGI" },
  { id: "selected", label: "Owned by" },
  { id: "price", label: "Price" },
];

/** Offered only when the data has the site's expected points and the page asks for them. */
const expectedSortsFor = (weeks: number): { id: PlayerSort; label: string }[] => [
  { id: "xp", label: "Expected" },
  // The weighted figure is only a second sort when it covers more than the next gameweek.
  ...(weeks > 1 ? [{ id: "xp3" as const, label: `Next ${weeks}` }] : []),
];

/** The filter selects, as Matchday form fields: 48 px, the field's border and colours in both themes. */
const trigger =
  "h-12! w-full rounded-[14px] border-[1.5px] border-field-line bg-field! px-3.5 text-[15px] font-semibold text-fg shadow-none hover:bg-nav-active! focus-visible:border-fg focus-visible:ring-fg";

/** £4.0m to £15.0m in £0.5m steps, in tenths. */
const PRICE_STEPS = Array.from({ length: 23 }, (_, i) => 40 + i * 5);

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
  expected = false,
  onView,
  canView,
}: Readonly<{
  /** Opens "Your view" of a player, for those `canView` allows (the planner). */
  onView?: (player: ToolPlayer) => void;
  canView?: (player: ToolPlayer) => boolean;
  /** Show each player's expected points and offer them as a sort (when the data has them). The page must link to the Expected points page. */
  expected?: boolean;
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
  const withExpected = expected && !!data.projections;
  const expectedSorts = expectedSortsFor(data.projections?.gameweeks.length ?? 0);
  const sorts = withExpected ? [...SORTS.slice(0, 1), ...expectedSorts, ...SORTS.slice(1)] : SORTS;
  // A sort the data can't serve (expected points in a file without them) falls back to points.
  const sort = sorts.some((s) => s.id === filter.sort) ? filter.sort : "points";
  const three = sort === "xp3";
  const sortedBy =
    sort === "selected"
      ? "most owned"
      : sort === "xp"
        ? `highest expected points in Gameweek ${data.projections?.gameweek}`
        : three
          ? `highest expected points over ${horizonLabel(data.projections?.gameweeks ?? [])}`
          : `highest ${SORTS.find((s) => s.id === sort)?.label.toLowerCase()}`;
  const results = React.useMemo(
    () => filterPlayers(pool ?? data.players, { ...filter, sort }, matchesPlayerSearch),
    [pool, data.players, filter, sort],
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
      <div className="flex flex-col gap-3 px-4 pt-[18px] pb-3 md:px-6 md:pt-[22px]">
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
            // 16 px: iPhones zoom the page in when a field with smaller text is tapped.
            className="field col-span-full text-base focus-visible:ring-fg focus-visible:ring-offset-panel"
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
            <SelectTrigger className={trigger} aria-label="Filter by club">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All clubs</SelectItem>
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
          <Select value={sort} onValueChange={(v) => update({ sort: v as PlayerSort })}>
            <SelectTrigger className={trigger} aria-label="Sort players by">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {sorts.map((s) => (
                <SelectItem key={s.id} value={s.id}>
                  Sort: {s.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <p className="text-sm text-subtle" aria-live="polite" data-focus-fallback>
          {results.length === 0
            ? "No players match these filters."
            : `${results.length} player${results.length === 1 ? "" : "s"}, ${sortedBy} first`}
        </p>
      </div>

      {results.length > 0 && (
        <ul className="divide-y divide-row-line border-t border-row-line">
          {results.slice(0, shown).map((p) => (
            <li key={p.id} className="flex min-h-14 flex-wrap items-center gap-x-3 gap-y-1.5 px-4 py-2.5 md:px-6">
              <div className="flex min-w-0 flex-1 basis-48 flex-col gap-0.5">
                <div className="flex min-w-0 items-center gap-2">
                  <span className={`pos ${POS_CLASS[p.position]}`}>{positionRule(p.position).short}</span>
                  <Link
                    href={playerPath(p)}
                    prefetch={false}
                    className="truncate text-base font-[650] text-fg hover:underline"
                    title={p.fullName}
                  >
                    {p.name}
                  </Link>
                  <span className="shrink-0 text-sm text-subtle">{p.team}</span>
                  <AvailabilityFlag availability={p.availability} />
                </div>
                <div className="flex flex-wrap gap-x-3 text-[13px] text-subtle tabular-nums">
                  <span className="font-semibold text-fg">{formatTenths(p.price)}</span>
                  {withExpected && p.xp !== undefined && (
                    <span className={cn((sort === "xp" || three) && "font-semibold text-fg")}>
                      {three ? `${(p.xp3 ?? 0).toFixed(1)} expected over ${data.projections!.gameweeks.length} gameweeks` : `${p.xp.toFixed(1)} expected pts`}
                      {p.own && ` (yours, site ${(three ? p.own.site.xp3 : p.own.site.xp).toFixed(1)})`}
                    </span>
                  )}
                  <span>{p.points} pts</span>
                  <span>Form {p.form.toFixed(1)}</span>
                  <span>xGI {p.xgi.toFixed(2)}</span>
                  <span>{p.selected.toFixed(1)}% owned</span>
                  {withExpected && onView && canView?.(p) && (
                    <button
                      type="button"
                      className="-my-1 min-h-7 rounded font-[650] text-brand underline-offset-2 hover:underline"
                      aria-haspopup="dialog"
                      aria-label={`Your view of ${p.name}`}
                      onClick={() => onView(p)}
                    >
                      Your view
                    </button>
                  )}
                </div>
              </div>
              {p.code && <WatchButton player={watchable({ ...p, code: p.code })} season={data.season} className="-mr-2" />}
              <FixtureRun gameweeks={data.gameweeks} fixtures={data.teams.get(p.teamId)?.fixtures ?? []} />
              <div className="ml-auto shrink-0">{action(p)}</div>
            </li>
          ))}
        </ul>
      )}
      {results.length > shown && (
        <div className="flex justify-center border-t border-row-line p-4">
          <button type="button" onClick={() => setShown((n) => n + PAGE)} className="btn">
            Show {Math.min(PAGE, results.length - shown)} more
          </button>
        </div>
      )}
    </section>
  );
}
