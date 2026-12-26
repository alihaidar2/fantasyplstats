"use client";

// The captains-by-gameweek grid on the Elite teams page: a cell per manager per
// gameweek (over 600 by May). It is a client component so that its rows reach
// the page as short strings instead of an element per cell (which is several
// times bigger in the page's data), and so that on a phone, where each row is
// the manager's name over their gameweeks as chips, a row can open from its
// newest three to all. Styles are on the table (.cr-grid in creators.css): a
// plain cell carries no class.

import * as React from "react";
import Link from "next/link";

/**
 * One row: its heading, the manager's page (null for the two summary rows) and
 * a cell per gameweek, newest first. A cell is the captain's code and points
 * ("HAA 13"), "" for no team, with a mark in front when they went against the
 * group ("+" gained, "-" cost, "=" level or no result yet) and "*" at the end
 * for a Triple Captain.
 */
export type GridRow = readonly [name: string, path: string | null, cells: readonly string[]];

const DIFFERED: Record<string, string> = { "+": "1", "-": "-1", "=": "0" };

function Cell({ cell }: { cell: string }) {
  if (cell === "") return <td>—</td>;
  const differed = DIFFERED[cell[0]];
  const triple = cell.endsWith("*");
  const text = cell.slice(differed ? 1 : 0, triple ? -1 : undefined);
  return (
    <td data-d={differed}>
      {text}
      {triple && <sup>TC</sup>}
    </td>
  );
}

const noop = () => () => {};

export function CaptaincyGridTable({
  gameweeks,
  rows,
  summary,
  collapsible,
}: Readonly<{ gameweeks: readonly number[]; rows: readonly GridRow[]; summary: readonly GridRow[]; collapsible: boolean }>) {
  // False while the server renders and until the browser takes over: until then every gameweek shows.
  const hydrated = React.useSyncExternalStore(
    noop,
    () => true,
    () => false,
  );
  const [open, setOpen] = React.useState<ReadonlySet<string>>(new Set());
  const toggle = (name: string) =>
    setOpen((was) => {
      const next = new Set(was);
      if (!next.delete(name)) next.add(name);
      return next;
    });

  const row = ([name, path, cells]: GridRow) => (
    <tr key={name}>
      <th scope="row">
        {path ? (
          <Link href={path} prefetch={false}>
            {name}
          </Link>
        ) : (
          name
        )}
        {collapsible && (
          <button type="button" aria-expanded={!hydrated || open.has(name)} aria-label={`All ${gameweeks.length} gameweeks: ${name}`} onClick={() => toggle(name)}>
            All {gameweeks.length}
          </button>
        )}
      </th>
      {cells.map((cell, i) => (
        <Cell key={i} cell={cell} />
      ))}
    </tr>
  );

  return (
    <div className="scroll-x cr-gridwrap" tabIndex={0} role="group" aria-label="Captains by gameweek" data-ready={hydrated && collapsible ? "" : undefined}>
      <table className="cr-grid" data-counted={collapsible ? "" : undefined} style={{ "--gw": (gameweeks[0] ?? 0) + 1 } as React.CSSProperties}>
        <caption className="sr-only">Each manager&apos;s captain and his points by gameweek, newest first</caption>
        <thead>
          <tr>
            <th scope="col">Manager</th>
            {gameweeks.map((gw) => (
              <th key={gw} scope="col">{`GW${gw}`}</th>
            ))}
          </tr>
        </thead>
        <tbody>{rows.map(row)}</tbody>
        <tfoot>{summary.map(row)}</tfoot>
      </table>
    </div>
  );
}
