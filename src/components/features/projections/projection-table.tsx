"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { useEarlyChoice } from "@/hooks/use-early-choice";
import { Fx } from "@/components/common/fx";
import { POS_CLASS } from "@/components/common/pos";
import { Shirt } from "@/components/common/shirt";
import { formatNumber, formatPrice } from "@/components/features/players/player-format";
import type { ProjectionRow } from "@/lib/projection-pages";
import { playerPath } from "@/lib/site";
import css from "./projection-table.module.css";

type SortKey = "points" | "points3" | "startChance" | "minutes" | "price";

interface Column {
  key: SortKey;
  label: string;
  title: string;
}

/** `weeks`: how many gameweeks the weighted figure covers, three until the season's last two. With one it would only repeat the first column. */
const columnsFor = (weeks: number): readonly Column[] => [
  { key: "points", label: "Exp. points", title: "Expected points in the gameweek" },
  { key: "startChance", label: "Start chance", title: "Chance he starts his club's match in the gameweek, or each of them in a double" },
  ...(weeks > 1
    ? [{ key: "points3" as const, label: `Next ${weeks}`, title: `Expected points over the next ${weeks === 2 ? "two" : "three"} gameweeks, later ones counting less` }]
    : []),
  { key: "minutes", label: "Exp. mins", title: "Expected minutes in the gameweek" },
  { key: "price", label: "Price", title: "Price now" },
];

/** The three figures a phone shows beside the player; the sorted column takes the last place when it isn't one of them. */
const phoneColumns = (columns: readonly Column[], sorted: SortKey): readonly SortKey[] => {
  const usual = columns.slice(0, 3).map((c) => c.key);
  return usual.includes(sorted) ? usual : [...usual.slice(0, 2), sorted];
};

const percent = (share: number | null) => (share === null ? "–" : `${Math.round(share * 100)}%`);

function figure(row: ProjectionRow, key: SortKey) {
  switch (key) {
    case "points":
      return formatNumber(row.points, 1);
    case "points3":
      return formatNumber(row.points3, 1);
    case "minutes":
      return row.minutes;
    case "price":
      return formatPrice(row.price / 10);
    case "startChance":
      // A small neutral bar beside the figure; the figure is the text, so the bar is decoration.
      return (
        <span className="ob">
          {row.startChance !== null && (
            <span className="bar" aria-hidden>
              <span style={{ width: `${Math.round(row.startChance * 100)}%` }} />
            </span>
          )}
          <b>{percent(row.startChance)}</b>
        </span>
      );
  }
}

/** FPL's chance of playing as the site's round flag: "?" for a doubt, "!" for out. */
function ChanceFlag({ chance }: Readonly<{ chance: number }>) {
  const label = `FPL gives him a ${chance}% chance of playing, already counted in these figures`;
  return (
    <span className={chance > 0 ? "flag" : "flag flag-out"} role="img" aria-label={label} title={label}>
      {chance > 0 ? "?" : "!"}
    </span>
  );
}

/** The next gameweek's projections, sortable by any figure. Sorting happens in the browser on the rows it is given. */
export function ProjectionTable({ rows, gameweek, weeks }: Readonly<{ rows: readonly ProjectionRow[]; gameweek: number; weeks: number }>) {
  const columns = columnsFor(weeks);
  const [sort, setSort] = useState<{ key: SortKey; desc: boolean }>({ key: "points", desc: true });
  const sorted = useMemo(() => {
    const value = (row: ProjectionRow) => row[sort.key] ?? -1;
    return [...rows].sort((a, b) => (sort.desc ? value(b) - value(a) : value(a) - value(b)) || b.points - a.points || a.id - b.id);
  }, [rows, sort]);
  const toggle = (key: SortKey) => setSort((s) => (s.key === key ? { key, desc: !s.desc } : { key, desc: true }));
  const choice = `${sort.key}:${sort.desc ? "desc" : "asc"}`;
  const pickSort = (value: string) => {
    const [key, direction] = value.split(":");
    setSort({ key: key as SortKey, desc: direction === "desc" });
  };
  const sortRef = useEarlyChoice<HTMLSelectElement>(choice, pickSort);
  const onPhones = phoneColumns(columns, sort.key);
  const cellClass = (key: SortKey) => [onPhones.includes(key) && "on", key === sort.key && "sorted"].filter(Boolean).join(" ") || undefined;

  return (
    <div className={css.root}>
      {/* Phones show three figures, so the rest are sorted from this menu. */}
      <label className={css.sort}>
        Sort by
        <select
          className="field"
          ref={sortRef}
          value={choice}
          onChange={(event) => pickSort(event.target.value)}
        >
          {columns.flatMap((column) => [
            <option key={`${column.key}:desc`} value={`${column.key}:desc`}>
              {column.label}, highest first
            </option>,
            <option key={`${column.key}:asc`} value={`${column.key}:asc`}>
              {column.label}, lowest first
            </option>,
          ])}
        </select>
      </label>
      <div className={`${css.wrap} fx-dense`}>
        <table>
          <caption className="sr-only">
            Expected points for Gameweek {gameweek}: the {rows.length} highest. Column headers with a button sort the table.
          </caption>
          <thead>
            <tr>
              <th scope="col" className="rk">
                <span className="sr-only">Rank</span>
                <span aria-hidden>#</span>
              </th>
              <th scope="col" className="n1">
                Player
              </th>
              <th scope="col" className="tx">
                Pos
              </th>
              <th scope="col" className="tx">
                Club
              </th>
              {columns.map((column) => {
                const active = sort.key === column.key;
                return (
                  <th
                    key={column.key}
                    scope="col"
                    className={onPhones.includes(column.key) ? "on" : undefined}
                    aria-sort={active ? (sort.desc ? "descending" : "ascending") : undefined}
                  >
                    <button type="button" onClick={() => toggle(column.key)} title={column.title}>
                      {column.label}
                    </button>
                  </th>
                );
              })}
              <th scope="col" className="fxh">
                Gameweek {gameweek}
              </th>
            </tr>
          </thead>
          <tbody>
            {sorted.map((row, index) => (
              <tr key={row.id} className={POS_CLASS[row.positionId]}>
                <td className="rk">{index + 1}</td>
                <th scope="row" className="n1">
                  <span className="pn">
                    <span className="shirt-tile">
                      <Shirt club={row.team} />
                    </span>
                    <Link href={playerPath(row)} prefetch={false}>
                      {row.name}
                    </Link>
                    {/* The phone's second line: the club, the position and the match, which have no column there. */}
                    <span className="s">
                      {row.team} {row.position} · {row.fixtures}
                    </span>
                    {row.flag !== null && <ChanceFlag chance={row.flag} />}
                  </span>
                </th>
                <td className="tx">
                  <span className="pos">{row.position}</span>
                </td>
                <td className="tx">{row.team}</td>
                {columns.map((column) => (
                  <td key={column.key} className={cellClass(column.key)}>
                    {figure(row, column.key)}
                  </td>
                ))}
                <td className="fxc">
                  <Fx week={row.week} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
