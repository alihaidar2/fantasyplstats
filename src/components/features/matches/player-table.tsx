"use client";

// The match page's player table (BPS, bonus, defensive contributions). A
// client component only to keep the page small: there's a page per match (up
// to 380), and Next.js writes a page's server-rendered content into its
// payload several times over, so the rows come in as compact tuples (about a
// tenth of the size of rendered rows) and are drawn here. The first rows are
// in the HTML; "Show all" draws the rest. Cells take their styles from the
// table (`bps` in md.module.css).

import { useState } from "react";
import { Shirt } from "@/components/common/shirt";
import { playerPath } from "@/lib/site";
import { md } from "./md";

/** [player code, name, 0 home / 1 away, BPS rank, BPS, bonus, defensive contributions] */
export type PlayerTuple = [number, string, 0 | 1, number, number, number, number];

export default function PlayerTable({
  rows,
  clubs,
  visible = 10,
}: Readonly<{ rows: PlayerTuple[]; clubs: [string, string]; visible?: number }>) {
  const [all, setAll] = useState(false);
  const shown = all ? rows : rows.slice(0, visible);
  return (
    <>
      <table className={md.bps} id="player-table">
        <caption className="sr-only">Players by BPS, highest first, with their bonus points and defensive contributions</caption>
        <thead>
          <tr>
            <th scope="col">
              <abbr title="BPS rank">#</abbr>
            </th>
            <th scope="col">Player</th>
            <th scope="col">BPS</th>
            <th scope="col">Bonus</th>
            <th scope="col">
              <abbr title="Defensive contributions">DefCon</abbr>
            </th>
          </tr>
        </thead>
        <tbody>
          {shown.map(([code, name, side, rank, bps, bonus, dc]) => (
            <tr key={`${code} ${name}`}>
              <td>{rank}</td>
              <th scope="row">
                <span>
                  <i className="shirt-tile">
                    <Shirt club={clubs[side]} />
                  </i>
                  <a href={playerPath({ code })}>{name}</a>
                  <small>{clubs[side]}</small>
                </span>
              </th>
              <td>{bps}</td>
              <td>{bonus || ""}</td>
              <td>{dc || ""}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {rows.length > visible && (
        <p className="mt-3 text-center">
          <button type="button" aria-expanded={all} aria-controls="player-table" onClick={() => setAll((v) => !v)} className="btn">
            {all ? "Show fewer" : `Show all ${rows.length} players`}
          </button>
        </p>
      )}
    </>
  );
}
