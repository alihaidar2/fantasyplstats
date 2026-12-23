"use client";

import * as React from "react";
import Link from "next/link";
import { AvailabilityBadge } from "@/components/features/players/availability-badge";
import { getPositionColor } from "@/hooks/use-player-utils";
import { playerPath } from "@/lib/site";
import {
  compareRows,
  decodeCompareIds,
  DEFAULT_FILTER,
  encodeCompareIds,
  isOtherSeason,
  formatTenths,
  MAX_COMPARE,
  MIN_COMPARE,
  MIN_MINUTES_PER_90,
  positionRule,
  type CompareRow,
  type MetricFormat,
  type PlayerFilter,
  type ToolPlayer,
  type ToolsData,
} from "@/lib/stats/tools";
import { cn } from "@/lib/utils";
import { FixtureRun } from "./fixture-run";
import { keepFocus } from "./keep-focus";
import { PlayerPicker } from "./player-picker";
import { ToolsDataStatus, useToolsData } from "./use-tools-data";

// The stat column stays put while the players scroll sideways on a phone.
const STAT = "sticky left-0 z-10 bg-panel py-2 pr-2 pl-4 text-left md:pl-5";
const CELL = "px-3 py-2 last:pr-4 md:last:pr-5";

function format(value: number | null, kind: MetricFormat): string {
  if (value === null) return "—";
  switch (kind) {
    case "price":
      return formatTenths(value);
    case "int":
      return String(value);
    case "dec1":
      return value.toFixed(1);
    case "dec2":
      return value.toFixed(2);
    case "pct":
      return `${value.toFixed(1)}%`;
  }
}

export default function PlayerCompare({ version }: Readonly<{ version: string }>) {
  const state = useToolsData(version);
  if (state.status !== "ready") return <ToolsDataStatus state={state} />;
  return <Compare data={state.data} />;
}

function Compare({ data }: Readonly<{ data: ToolsData }>) {
  // Mounted only in the browser once the data has loaded, so the URL can be read here.
  const [otherSeason] = React.useState(() => isOtherSeason(window.location.search, data.season));
  // A link from another season names other players' ids, so it isn't loaded.
  const [ids, setIds] = React.useState(() => (otherSeason ? [] : decodeCompareIds(window.location.search, data.byId)));
  const [filter, setFilter] = React.useState<PlayerFilter>(DEFAULT_FILTER);
  const searchRef = React.useRef<HTMLInputElement>(null);

  React.useEffect(() => {
    const search = encodeCompareIds(ids, data.season);
    const { pathname, hash } = window.location;
    window.history.replaceState(window.history.state, "", `${pathname}${search ? `?${search}` : ""}${hash}`);
  }, [ids, data.season]);

  const players = React.useMemo(
    () =>
      ids.flatMap((id) => {
        const p = data.byId.get(id);
        return p ? [p] : [];
      }),
    [ids, data.byId],
  );
  const rows = React.useMemo(() => compareRows(players, data.teams), [players, data.teams]);
  const groups = rows.reduce<Map<string, CompareRow[]>>((map, row) => {
    map.set(row.metric.group, [...(map.get(row.metric.group) ?? []), row]);
    return map;
  }, new Map());

  const add = (p: ToolPlayer) =>
    setIds((current) => (current.length < MAX_COMPARE && !current.includes(p.id) ? [...current, p.id] : current));
  const remove = (id: number) => setIds((current) => current.filter((x) => x !== id));

  return (
    <div className="flex flex-col gap-3 md:gap-4" onClick={keepFocus}>
      {otherSeason && (
        <p role="status" className="panel border-gold p-3 text-sm text-fg2">
          That link is from another season, so its players aren&apos;t loaded: player ids change every season.
        </p>
      )}
      <section aria-labelledby="comparison-heading" className="panel min-w-0">
        <div className="flex min-h-12 flex-wrap items-center justify-between gap-2 px-4 py-2 md:px-5">
          <h2 id="comparison-heading" className="kicker">
            Comparison
          </h2>
          {players.length > 0 && (
            <button type="button" onClick={() => setIds([])} className="btn min-h-8 px-2.5 text-[13px] md:min-h-8">
              Clear all
            </button>
          )}
        </div>

        {players.length < MIN_COMPARE ? (
          <div className="mx-4 mb-4 rounded-lg border border-dashed border-line p-6 text-center text-sm text-subtle md:mx-5 md:mb-5">
            <p className="font-medium text-fg">
              {players.length === 0
                ? "Pick players to compare."
                : `${players[0].name} is picked: add at least one more.`}
            </p>
            <p className="mt-1">
              Choose {MIN_COMPARE} to {MAX_COMPARE} players from the list below. The link updates as you go, so you can
              share the comparison.
            </p>
            {players.length === 1 && (
              <button type="button" onClick={() => remove(players[0].id)} className="btn mt-3">
                Remove {players[0].name}
              </button>
            )}
          </div>
        ) : (
          <div className="relative overflow-x-auto border-t border-line">
            <table className="w-full border-collapse text-[13px]">
              <caption className="sr-only">
                Season stats for {players.map((p) => p.name).join(", ")}. The best value in each row is highlighted.
              </caption>
              <thead>
                <tr>
                  <th
                    scope="col"
                    className={cn(STAT, "w-[7.5rem] min-w-[7.5rem] align-bottom font-mono text-[11px] font-normal text-subtle uppercase sm:w-48")}
                  >
                    Stat
                  </th>
                  {players.map((p) => (
                    <th key={p.id} scope="col" className={cn(CELL, "min-w-[7rem] py-3 text-left align-top font-normal")}>
                      <div className="flex items-start justify-between gap-1">
                        <div className="flex min-w-0 flex-col items-start gap-1">
                          <Link
                            href={playerPath(p.id)}
                            prefetch={false}
                            className="max-w-full truncate text-sm font-semibold text-fg hover:underline"
                            title={p.fullName}
                          >
                            {p.name}
                          </Link>
                          <span className="flex items-center gap-1.5 font-mono text-[11px] text-subtle">
                            <span className={cn("chip py-px text-[10px] md:text-[11px]", getPositionColor(p.position))}>
                              {positionRule(p.position).short}
                            </span>
                            {p.team}
                          </span>
                          <AvailabilityBadge availability={p.availability} />
                        </div>
                        <button
                          type="button"
                          onClick={() => remove(p.id)}
                          aria-label={`Remove ${p.name} from the comparison`}
                          className="-mt-1 -mr-1.5 inline-flex size-7 shrink-0 items-center justify-center rounded-md text-subtle hover:bg-nav-active hover:text-fg"
                        >
                          ✕
                        </button>
                      </div>
                    </th>
                  ))}
                </tr>
              </thead>
              {[...groups.entries()].map(([group, groupRows]) => (
                <tbody key={group} className="border-t border-line">
                  <tr>
                    <th scope="colgroup" colSpan={players.length + 1} className="p-0 text-left font-normal">
                      <span className="kicker sticky left-0 inline-block px-4 pt-3.5 pb-1.5 text-brand! md:px-5">{group}</span>
                    </th>
                  </tr>
                  {group === "Fixtures" && (
                    <tr>
                      <th scope="row" className={cn(STAT, "align-top font-normal text-nav-fg")}>
                        {data.gameweeks.length > 0 ? `Next ${data.gameweeks.length} gameweeks` : "Upcoming"}
                      </th>
                      {players.map((p) => (
                        <td key={p.id} className={cn(CELL, "pb-4 align-top")}>
                          {data.gameweeks.length === 0 ? (
                            <span className="text-xs text-subtle">No more fixtures this season</span>
                          ) : (
                            <FixtureRun
                              vertical
                              gameweeks={data.gameweeks}
                              fixtures={data.teams.get(p.teamId)?.fixtures ?? []}
                            />
                          )}
                        </td>
                      ))}
                    </tr>
                  )}
                  {groupRows.map(({ metric, values, best }) => (
                    <tr key={metric.id} className="border-t border-row-line">
                      <th scope="row" className={cn(STAT, "font-normal text-nav-fg")}>
                        {metric.label}
                        {metric.hint && (
                          <span className="mt-0.5 block text-[11px] leading-tight text-subtle">{metric.hint}</span>
                        )}
                      </th>
                      {values.map((v, i) => {
                        const isBest = best.includes(i);
                        return (
                          <td
                            key={players[i].id}
                            className={cn(CELL, "font-mono tabular-nums", isBest && "bg-badge-bg font-bold text-brand")}
                          >
                            {format(v, metric.format)}
                            {isBest && <span className="sr-only"> (best)</span>}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              ))}
            </table>
          </div>
        )}
        {players.length >= MIN_COMPARE && (
          <p className="max-w-prose border-t border-line px-4 py-3 text-xs leading-normal text-subtle md:px-5">
            Highlighted: the best value in each row (lowest for price and fixture difficulty; ownership isn&apos;t
            better or worse). Season totals; per-90 figures need at least {MIN_MINUTES_PER_90} minutes. Compare players
            in the same position for the fairest read
            {new Set(players.map((p) => p.position)).size > 1 &&
              `: these are ${[...new Set(players.map((p) => positionRule(p.position).plural.toLowerCase()))].join(" and ")}`}
            .
          </p>
        )}
      </section>

      <PlayerPicker
        data={data}
        filter={filter}
        onFilterChange={setFilter}
        heading="Add a player"
        headingId="compare-picker-heading"
        searchRef={searchRef}
        note={
          <p className="text-xs text-subtle" aria-live="polite">
            {players.length >= MAX_COMPARE
              ? `You're comparing ${MAX_COMPARE} players, the most at once: remove one to add another.`
              : `${players.length} of ${MAX_COMPARE} picked.`}
          </p>
        }
        action={(p) =>
          ids.includes(p.id) ? (
            <span className="font-mono text-[11px] text-subtle">Added</span>
          ) : (
            <button
              type="button"
              disabled={ids.length >= MAX_COMPARE}
              onClick={() => add(p)}
              aria-label={`Compare ${p.name}`}
              className="btn btn-brand min-h-8 px-2.5 text-xs disabled:cursor-not-allowed disabled:opacity-40 md:min-h-8 md:text-xs"
            >
              Compare
            </button>
          )
        }
      />
    </div>
  );
}
