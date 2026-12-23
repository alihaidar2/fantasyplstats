"use client";

// The match page's stats table (assists, saves, cards, bonus ...). Like the
// player table, a client component only to keep the page small: the players
// come in as short tuples and their links are drawn here.

import { Shirt } from "@/components/common/shirt";
import { playerPath } from "@/lib/site";
import { md } from "./md";

/** [player code, name, count when it's more than one] */
export type StatPlayer = [code: number, name: string, count?: number];
/** [label, the home side's players, the away side's] */
export type StatRow = [label: string, home: StatPlayer[], away: StatPlayer[]];

/** "Saka, Havertz (2)": a count only when it's more than one. */
function Players({ players, empty = "—" }: Readonly<{ players: StatPlayer[]; empty?: string }>) {
  if (players.length === 0) return <span className="none">{empty}</span>;
  return (
    <ul>
      {players.map(([code, name, count]) => (
        <li key={`${code} ${name}`}>
          <a href={playerPath({ code })}>{name}</a>
          {count && ` (${count})`}
        </li>
      ))}
    </ul>
  );
}

export default function MatchStatsTable({
  rows,
  clubs,
  bonusRow,
  bonusSource,
}: Readonly<{ rows: StatRow[]; clubs: [string, string]; bonusRow: number; bonusSource: string }>) {
  return (
    <table className={md.sides}>
      <caption className="sr-only">Players with each stat, by side. A number in brackets is a count above one.</caption>
      <colgroup>
        <col />
        <col className="w-[7.5rem] sm:w-40" />
        <col />
      </colgroup>
      <thead>
        <tr>
          <th scope="col">
            <span>
              {clubs[0]}
              <Shirt club={clubs[0]} size={26} />
            </span>
          </th>
          <th scope="col">
            <span className="sr-only">Stat</span>
          </th>
          <th scope="col">
            <span>
              <Shirt club={clubs[1]} size={26} />
              {clubs[1]}
            </span>
          </th>
        </tr>
      </thead>
      <tbody>
        {rows.map(([label, home, away], i) => (
          <tr key={label}>
            <td>
              <Players players={home} />
            </td>
            <th scope="row">
              {label}
              {i === bonusRow && bonusSource === "provisional" && <small>provisional</small>}
            </th>
            <td>
              <Players players={away} empty={i === bonusRow && bonusSource === "none" ? "Not added yet" : "—"} />
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
