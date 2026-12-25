"use client";

import { useMemo, useState } from "react";
import { useEarlyChoice } from "@/hooks/use-early-choice";
import { POS_CLASS } from "@/components/common/pos";
import type { OpinionRow } from "@/lib/opinion-pages";
import { disagree } from "@/lib/stats/opinions";
import { OpinionPlayerName, ViewChip } from "./opinion-ui";
import css from "./opinions.module.css";

const POSITIONS = ["", "GKP", "DEF", "MID", "FWD"] as const;
const FILTERS = [
  { id: 1, label: "Goalkeepers" },
  { id: 2, label: "Defenders" },
  { id: 3, label: "Midfielders" },
  { id: 4, label: "Forwards" },
] as const;

export interface OpinionColumn {
  id: string;
  heading: string;
  title: string;
}

const views = (row: OpinionRow) => row[5].map(([view]) => view);

/**
 * Every source's reading of the players worth discussing. Sorting and the
 * filters run in the browser on the rows it is given, which arrive most owned
 * first. A column sorts by that source alone: there is no combined figure.
 */
export function OpinionsTable({ rows, columns, gameweek }: Readonly<{ rows: readonly OpinionRow[]; columns: readonly OpinionColumn[]; gameweek: number }>) {
  // Null: the order they came in.
  const [sort, setSort] = useState<{ index: number; desc: boolean } | null>(null);
  const [position, setPosition] = useState<number | null>(null);
  const [split, setSplit] = useState(false);

  const shown = useMemo(() => {
    const kept = rows.filter((row) => (position === null || row[3] === position) && (!split || disagree(views(row))));
    if (!sort) return kept;
    const strength = (row: OpinionRow) => row[5][sort.index][1];
    // A player the source says nothing about goes last either way; the sort is stable, so ties stay most owned first.
    return kept.sort((a, b) => {
      const [x, y] = [strength(a), strength(b)];
      if (x === null || y === null) return Number(x === null) - Number(y === null);
      return sort.desc ? y - x : x - y;
    });
  }, [rows, position, split, sort]);

  const toggle = (index: number) => setSort((s) => (s?.index === index ? { index, desc: !s.desc } : { index, desc: true }));
  const choice = sort ? `${sort.index}:${sort.desc ? "desc" : "asc"}` : "";
  const pickSort = (value: string) => {
    const [index, direction] = value.split(":");
    setSort(direction ? { index: Number(index), desc: direction === "desc" } : null);
  };
  const sortRef = useEarlyChoice<HTMLSelectElement>(choice, pickSort);

  return (
    <>
      <div role="group" aria-label="Filter the players" className={css.filters}>
        <button type="button" className="fchip" aria-pressed={split} onClick={() => setSplit((on) => !on)}>
          Sources disagree
        </button>
        {FILTERS.map((f) => (
          <button key={f.id} type="button" className="fchip" aria-pressed={position === f.id} onClick={() => setPosition((p) => (p === f.id ? null : f.id))}>
            {f.label}
          </button>
        ))}
      </div>
      <label className={css.sort}>
        Sort by
        <select
          className="field"
          ref={sortRef}
          value={choice}
          onChange={(event) => pickSort(event.target.value)}
        >
          <option value="">Most owned</option>
          {columns.flatMap((c, i) => [
            <option key={`${c.id}:desc`} value={`${i}:desc`}>
              {c.heading}, highest first
            </option>,
            <option key={`${c.id}:asc`} value={`${i}:asc`}>
              {c.heading}, lowest first
            </option>,
          ])}
        </select>
      </label>
      <p role="status" className="mb-1 text-sm text-subtle">
        {shown.length === rows.length ? `${rows.length} players` : `${shown.length} of ${rows.length} players`}
        {split && ": high with one source and low with another"}
      </p>
      {shown.length === 0 ? (
        <p className="py-4 text-[15px] text-fg2">No player here has sources on opposite sides.</p>
      ) : (
        <div className={css.wrap} tabIndex={0} role="group" aria-label="Readings by source" style={{ "--n": columns.length } as React.CSSProperties}>
          <table>
            <caption className="sr-only">
              How each source reads players for Gameweek {gameweek}: high, middle or low. Column headers with a button sort the table by that source.
            </caption>
            <thead>
              <tr>
                <th scope="col" className="n1">
                  Player
                </th>
                <th scope="col" className="tx">
                  Pos
                </th>
                <th scope="col" className="tx">
                  Club
                </th>
                {columns.map((c, i) => (
                  <th key={c.id} scope="col" aria-sort={sort?.index === i ? (sort.desc ? "descending" : "ascending") : undefined}>
                    <button type="button" title={c.title} onClick={() => toggle(i)}>
                      {c.heading}
                    </button>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {shown.map(([id, name, club, positionId, availability, readings, code]) => (
                <tr key={id} className={POS_CLASS[positionId]}>
                  <th scope="row" className="n1">
                    <OpinionPlayerName code={code} name={name} club={club} availability={availability} note={`${club} ${POSITIONS[positionId]}`} />
                  </th>
                  <td className="tx">
                    <span className="pos">{POSITIONS[positionId]}</span>
                  </td>
                  <td className="tx">{club}</td>
                  {readings.map(([view, , figure, detail], i) => (
                    <td key={i} className={sort?.index === i ? "sorted" : undefined}>
                      <ViewChip view={view}>{figure}</ViewChip>
                      {detail && <small>{detail}</small>}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
