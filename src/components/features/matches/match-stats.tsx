"use client";

// The match page's stats table (assists, saves, cards, bonus ...). Like the
// player table, a client component only to keep the page small: the players
// come in as short tuples and their links are drawn here.

import { INNER_LINKS_CLASS } from "@/components/common/styles";
import { playerPath } from "@/lib/site";

/** [player id, name, count when it's more than one] */
export type StatPlayer = [id: number, name: string, count?: number];
/** [label, the home side's players, the away side's] */
export type StatRow = [label: string, home: StatPlayer[], away: StatPlayer[]];

/** "Saka, Havertz (2)": a count only when it's more than one. */
function Players({ players, empty = "—" }: Readonly<{ players: StatPlayer[]; empty?: string }>) {
  if (players.length === 0) return <span className="text-subtle">{empty}</span>;
  return (
    <ul>
      {players.map(([id, name, count]) => (
        <li key={id}>
          <a href={playerPath(id)}>{name}</a>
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
    <table
      className={`w-full table-fixed text-sm text-gray-900 dark:text-white [&_td]:py-2 [&_td]:align-top [&_li>a]:inline-block [&_li>a]:py-0.5 [&_td:first-child]:pr-2 [&_td:first-child]:text-right [&_td:last-child]:pl-2 ${INNER_LINKS_CLASS}`}
    >
      <caption className="sr-only">Players with each stat, by side. A number in brackets is a count above one.</caption>
      <colgroup>
        <col />
        <col className="w-28 sm:w-40" />
        <col />
      </colgroup>
      <thead>
        <tr className="border-b border-gray-200 dark:border-gray-700">
          <th scope="col" className="py-2 pr-2 text-right">
            {clubs[0]}
          </th>
          <th scope="col">
            <span className="sr-only">Stat</span>
          </th>
          <th scope="col" className="py-2 pl-2 text-left">
            {clubs[1]}
          </th>
        </tr>
      </thead>
      <tbody className="divide-y divide-gray-100 dark:divide-gray-700 [&_th]:px-1 [&_th]:py-2 [&_th]:text-center [&_th]:text-xs [&_th]:font-semibold [&_th]:text-gray-500 dark:[&_th]:text-gray-400">
        {rows.map(([label, home, away], i) => (
          <tr key={label}>
            <td>
              <Players players={home} />
            </td>
            <th scope="row">
              {label}
              {i === bonusRow && bonusSource === "provisional" && (
                <span className="block font-normal text-amber-700 dark:text-amber-300">provisional</span>
              )}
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
