"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { formatNumber, formatPrice } from "@/components/features/players/player-format";
import type { ProjectionRow } from "@/lib/projection-pages";
import { playerPath } from "@/lib/site";

type SortKey = "points" | "points3" | "startChance" | "minutes" | "price";

const COLUMNS: readonly { key: SortKey; label: string; title: string }[] = [
  { key: "points", label: "Exp. points", title: "Expected points in the gameweek" },
  { key: "startChance", label: "Start chance", title: "Chance he starts his club's next match" },
  { key: "points3", label: "Next 3", title: "Expected points over the next three gameweeks, later ones counting less" },
  { key: "minutes", label: "Exp. mins", title: "Expected minutes in the gameweek" },
  { key: "price", label: "Price", title: "Price now" },
];

const percent = (share: number | null) => (share === null ? "–" : `${Math.round(share * 100)}%`);

/** The next gameweek's projections, sortable by any figure. Sorting happens in the browser on the rows it is given. */
export function ProjectionTable({ rows, gameweek }: Readonly<{ rows: readonly ProjectionRow[]; gameweek: number }>) {
  const [sort, setSort] = useState<{ key: SortKey; desc: boolean }>({ key: "points", desc: true });
  const sorted = useMemo(() => {
    const value = (row: ProjectionRow) => row[sort.key] ?? -1;
    return [...rows].sort((a, b) => (sort.desc ? value(b) - value(a) : value(a) - value(b)) || b.points - a.points || a.id - b.id);
  }, [rows, sort]);
  const toggle = (key: SortKey) => setSort((s) => (s.key === key ? { key, desc: !s.desc } : { key, desc: true }));

  return (
    <div className="overflow-x-auto">
      <table className="tbl">
        <caption className="sr-only">
          Expected points for Gameweek {gameweek}: the {rows.length} highest. Column headers with a button sort the table.
        </caption>
        <thead>
          <tr>
            <th scope="col" className="num">
              #
            </th>
            <th scope="col">Player</th>
            {COLUMNS.map((column) => {
              const active = sort.key === column.key;
              return (
                <th key={column.key} scope="col" className="num" aria-sort={active ? (sort.desc ? "descending" : "ascending") : undefined}>
                  <button
                    type="button"
                    onClick={() => toggle(column.key)}
                    title={column.title}
                    className="-my-1.5 inline-flex min-h-9 items-center gap-1 uppercase hover:text-fg aria-pressed:text-fg"
                    aria-pressed={active}
                  >
                    {column.label}
                    <span aria-hidden className="w-2 text-brand">
                      {active ? (sort.desc ? "↓" : "↑") : ""}
                    </span>
                  </button>
                </th>
              );
            })}
            <th scope="col">Club</th>
            <th scope="col">Pos</th>
            <th scope="col">Gameweek {gameweek}</th>
          </tr>
        </thead>
        <tbody>
          {sorted.map((row, index) => (
            <tr key={row.id}>
              <td className="num text-subtle">{index + 1}</td>
              <td>
                <Link href={playerPath(row.id)} prefetch={false} className="font-medium text-fg hover:underline">
                  {row.name}
                </Link>
                {row.flag !== null && (
                  <span className="chip chip-plain ml-1.5" title="FPL's chance of playing, already counted in these figures">
                    {row.flag}%<span className="sr-only"> chance of playing, says FPL</span>
                  </span>
                )}
              </td>
              <td className="num font-bold text-fg">{formatNumber(row.points, 1)}</td>
              <td className="num">{percent(row.startChance)}</td>
              <td className="num">{formatNumber(row.points3, 1)}</td>
              <td className="num">{row.minutes}</td>
              <td className="num">{formatPrice(row.price / 10)}</td>
              <td className="text-fg2">{row.team}</td>
              <td className="text-fg2">{row.position}</td>
              <td className="text-fg2">{row.fixtures}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
