"use client";

import { POS_CLASS } from "@/components/common/pos";
import "./player-compare.css";
import * as React from "react";
import Link from "next/link";
import { Shirt } from "@/components/common/shirt";
import { Fx } from "@/components/common/fx";
import { AvailabilityFlag } from "@/components/common/availability-flag";
import { Band } from "@/components/layout/band";
import { PATHS, playerPath } from "@/lib/site";
import { expectedRows } from "@/lib/stats/compare-expected";
import {
  compareRows,
  decodeCompareIds,
  DEFAULT_FILTER,
  encodeCompareIds,
  isOtherSeason,
  formatTenths,
  horizonLabel,
  MAX_COMPARE,
  MIN_COMPARE,
  MIN_MINUTES_PER_90,
  positionRule,
  TOOLS_PATHS,
  type CompareRow,
  type MetricFormat,
  type PlayerFilter,
  type ToolPlayer,
  type ToolsData,
} from "@/lib/stats/tools";
import { keepFocus } from "./keep-focus";
import { PlayerPicker } from "./player-picker";
import { ToolsDataStatus, useToolsData } from "./use-tools-data";

/** The pos-* class (globals.css) by position: it tints the tile behind a shirt. */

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

/** The band every state of the page starts with; `aside` is the players picked. */
function CompareBand({ aside }: Readonly<{ aside?: React.ReactNode }>) {
  return (
    <Band
      title="Compare players"
      lead={
        <>
          Put two to four players side by side, with the better number in each row marked. The page link keeps your
          selection, so you can share it. Ready to choose? <Link href={TOOLS_PATHS.planner}>Plan your squad</Link>.
        </>
      }
      aside={aside}
    />
  );
}

export default function PlayerCompare({ version }: Readonly<{ version: string }>) {
  const state = useToolsData(version);
  if (state.status !== "ready") {
    return (
      <div className="cmp">
        <CompareBand />
        <ToolsDataStatus state={state} />
      </div>
    );
  }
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
  const expected = React.useMemo(() => expectedRows(players, data.projections), [players, data.projections]);
  const groups = rows.reduce<Map<string, CompareRow[]>>((map, row) => {
    map.set(row.metric.group, [...(map.get(row.metric.group) ?? []), row]);
    return map;
  }, new Map());

  const add = (p: ToolPlayer) =>
    setIds((current) => (current.length < MAX_COMPARE && !current.includes(p.id) ? [...current, p.id] : current));
  const remove = (id: number) => setIds((current) => current.filter((x) => x !== id));
  const positions = [...new Set(players.map((p) => positionRule(p.position).plural.toLowerCase()))];

  return (
    <div className="cmp" onClick={keepFocus}>
      <CompareBand
        aside={
          <ol aria-label="Players picked" className="picks">
            {players.map((p) => (
              <li key={p.id} className={POS_CLASS[p.position]}>
                <span className="tile">
                  <span className="pos">{positionRule(p.position).short}</span>
                  <Shirt club={p.team} />
                </span>
                <Link href={playerPath(p)} prefetch={false} title={p.fullName}>
                  {p.name}
                </Link>
                <span>
                  {p.team}, {formatTenths(p.price)}
                </span>
                <button type="button" onClick={() => remove(p.id)} aria-label={`Remove ${p.name} from the comparison`}>
                  ✕
                </button>
              </li>
            ))}
            {Array.from({ length: MAX_COMPARE - players.length }, (_, i) => (
              <li key={`empty-${i}`} className="empty" aria-hidden={i > 0 || undefined}>
                {i === 0 ? (
                  <button type="button" onClick={() => searchRef.current?.focus()}>
                    <b aria-hidden>+</b>
                    Add a player
                  </button>
                ) : null}
              </li>
            ))}
          </ol>
        }
      />
      {otherSeason && (
        <p role="status" className="panel note">
          That link is from another season, so its players aren&apos;t loaded: player ids change every season.
        </p>
      )}
      <section aria-labelledby="comparison-heading" className="panel">
        <div className="head">
          <h2 id="comparison-heading" className="kicker">
            Comparison
          </h2>
          {players.length > 0 && (
            <button type="button" onClick={() => setIds([])} className="btn">
              Clear all
            </button>
          )}
        </div>

        {players.length < MIN_COMPARE ? (
          <div className="well start">
            <p>
              {players.length === 0
                ? "Pick players to compare."
                : `${players[0].name} is picked: add at least one more.`}
            </p>
            <p>
              Choose {MIN_COMPARE} to {MAX_COMPARE} players from the list below. The link updates as you go, so you can
              share the comparison.
            </p>
            {players.length === 1 && (
              <button type="button" onClick={() => remove(players[0].id)} className="btn">
                Remove {players[0].name}
              </button>
            )}
          </div>
        ) : (
          // On a phone the rows become stacked blocks (player-compare.css), so every part states its role.
          <table role="table" style={{ "--n": players.length } as React.CSSProperties}>
            <caption className="sr-only">
              Season stats for {players.map((p) => p.name).join(", ")}. The best value in each row is marked.
            </caption>
            <thead role="rowgroup">
              <tr role="row">
                <th role="columnheader" scope="col">
                  Stat
                </th>
                {players.map((p) => (
                  <th key={p.id} role="columnheader" scope="col" className={POS_CLASS[p.position]}>
                    <span className="shirt-tile">
                      <Shirt club={p.team} />
                    </span>
                    <Link href={playerPath(p)} prefetch={false} title={p.fullName}>
                      {p.name}
                    </Link>
                    <small>
                      {positionRule(p.position).short}, {p.team}
                    </small>
                    <AvailabilityFlag availability={p.availability} />
                  </th>
                ))}
              </tr>
            </thead>
            {[...groups.entries()].map(([group, groupRows]) => (
              <React.Fragment key={group}>
              <tbody role="rowgroup">
                <tr role="row" className="group">
                  <th role="columnheader" scope="colgroup" colSpan={players.length + 1}>
                    {group === "Fixtures" && data.gameweeks.length > 0
                      ? `Fixtures, ${horizonLabel(data.gameweeks).replace("the ", "")}`
                      : group}
                  </th>
                </tr>
                {group === "Fixtures" && data.gameweeks.length === 0 && (
                  <tr role="row">
                    <th role="rowheader" scope="row">
                      Upcoming
                    </th>
                    {players.map((p) => (
                      <td key={p.id} role="cell">
                        None left to plan for
                      </td>
                    ))}
                  </tr>
                )}
                {group === "Fixtures" &&
                  data.gameweeks.map((gameweek, i) => (
                    <tr key={gameweek} role="row" className="fixtures">
                      <th role="rowheader" scope="row">
                        Gameweek {gameweek}
                      </th>
                      {players.map((p) => (
                        <td key={p.id} role="cell">
                          <Fx week={data.teams.get(p.teamId)?.fixtures[i] ?? []} />
                        </td>
                      ))}
                    </tr>
                  ))}
                {groupRows.map(({ metric, values, best }) => (
                  <tr key={metric.id} role="row">
                    <th role="rowheader" scope="row">
                      {metric.label}
                      {metric.hint && <small>{metric.hint}</small>}
                    </th>
                    {values.map((v, i) => {
                      const isBest = best.includes(i);
                      return (
                        <td key={players[i].id} role="cell" className={isBest ? "best" : undefined}>
                          <span>{format(v, metric.format)}</span>
                          {isBest && <span className="sr-only"> (best)</span>}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
              {/* The site's estimates for the gameweeks ahead, after what the season says so far. */}
              {group === "Overview" && expected.length > 0 && (
                <tbody role="rowgroup">
                  <tr role="row" className="group">
                    <th role="columnheader" scope="colgroup" colSpan={players.length + 1}>
                      Expected
                    </th>
                  </tr>
                  {expected.map((row) => (
                    <tr key={row.id} role="row">
                      <th role="rowheader" scope="row">
                        {row.label}
                        <small>{row.hint}</small>
                      </th>
                      {row.text.map((text, i) => (
                        <td key={players[i].id} role="cell" className={row.best.includes(i) ? "best" : undefined}>
                          <span>{text}</span>
                          {row.best.includes(i) && <span className="sr-only"> (best)</span>}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              )}
              </React.Fragment>
            ))}
          </table>
        )}
        {players.length >= MIN_COMPARE && (
          <p className="foot">
            Marked: the best value in each row (lowest for price and fixture difficulty; ownership isn&apos;t better or
            worse). Season totals; per-90 figures need at least {MIN_MINUTES_PER_90} minutes. Compare players in the
            same position for the fairest read
            {positions.length > 1 && `: these are ${positions.join(" and ")}`}.
            {expected.length > 0 && (
              <>
                {" "}
                Expected points and start chances are this site&apos;s estimates:{" "}
                <Link href={PATHS.projections} prefetch={false}>
                  how these are made and how they have done
                </Link>
                .
              </>
            )}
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
          <p className="text-sm text-subtle" aria-live="polite">
            {players.length >= MAX_COMPARE
              ? `You're comparing ${MAX_COMPARE} players, the most at once: remove one to add another.`
              : `${players.length} of ${MAX_COMPARE} picked.`}
          </p>
        }
        action={(p) =>
          ids.includes(p.id) ? (
            <span className="pill">Added</span>
          ) : (
            <button
              type="button"
              disabled={ids.length >= MAX_COMPARE}
              onClick={() => add(p)}
              aria-label={`Compare ${p.name}`}
              className="btn disabled:cursor-not-allowed disabled:opacity-40"
            >
              Compare
            </button>
          )
        }
      />
    </div>
  );
}
