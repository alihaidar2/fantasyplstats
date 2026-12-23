// The Premier League table. A server component: a plain, scrollable table
// with the position and the club pinned, so it ships no client JavaScript.

import { formatNumber, formatSigned } from "@/components/features/players/player-format";
import { Club, md } from "@/components/features/matches/md";
import { XGC_UNAVAILABLE_LABELS, type TableRow } from "@/lib/stats/teams";
import { FormGuide } from "./team-bits";

// Cell styles live on the table (`table` and `league` in md.module.css) rather
// than on each of the ~300 cells, which keeps the page's HTML and RSC payload small.

function Abbr({ title, children }: Readonly<{ title: string; children: React.ReactNode }>) {
  return <abbr title={title}>{children}</abbr>;
}

function XgcCells({ row }: Readonly<{ row: TableRow }>) {
  if (!row.xgc.available) {
    const why = XGC_UNAVAILABLE_LABELS[row.xgc.reason];
    return (
      <>
        <td className={md.muted0} title={why} aria-label="Not available">
          —
        </td>
        <td className={md.muted0} title={why} aria-label="Not available">
          —
        </td>
      </>
    );
  }
  const diff = Math.round((row.goalsAgainst - row.xgc.value) * 100) / 100;
  return (
    <>
      <td>{formatNumber(row.xgc.value, 1)}</td>
      {/* The sign carries it; the colour only helps (fewer conceded than expected is good). */}
      <td className={diff < 0 ? md.up : diff > 0 ? md.down : undefined}>{formatSigned(diff, 1)}</td>
    </>
  );
}

export default function LeagueTable({ rows }: Readonly<{ rows: readonly TableRow[] }>) {
  return (
    <div className={md.scroll} role="group" tabIndex={0} aria-label="Premier League table">
      <table className={`${md.table} ${md.league}`}>
        <caption className="sr-only">
          Premier League table: position, club, played, won, drawn, lost, goals for and against, goal difference,
          points, form, clean sheets and expected goals conceded
        </caption>
        <thead>
          <tr>
            <th scope="col">
              <Abbr title="Position">Pos</Abbr>
            </th>
            <th scope="col">Club</th>
            <th scope="col">
              <Abbr title="Played">P</Abbr>
            </th>
            <th scope="col">
              <Abbr title="Won">W</Abbr>
            </th>
            <th scope="col">
              <Abbr title="Drawn">D</Abbr>
            </th>
            <th scope="col">
              <Abbr title="Lost">L</Abbr>
            </th>
            <th scope="col">
              <Abbr title="Goals for">GF</Abbr>
            </th>
            <th scope="col">
              <Abbr title="Goals against">GA</Abbr>
            </th>
            <th scope="col">
              <Abbr title="Goal difference">GD</Abbr>
            </th>
            <th scope="col">
              <Abbr title="Points">Pts</Abbr>
            </th>
            <th scope="col">Form</th>
            <th scope="col">
              <Abbr title="Clean sheets">CS</Abbr>
            </th>
            <th scope="col">
              <Abbr title="Expected goals conceded">xGC</Abbr>
            </th>
            <th scope="col">
              <Abbr title="Goals against minus expected goals conceded (negative: conceding fewer than expected)">
                GA−xGC
              </Abbr>
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.club.id}>
              <td>
                {row.shared ? <span title="Level on points, goal difference and goals scored">{row.position}=</span> : row.position}
              </td>
              <th scope="row">
                <Club code={row.club.shortName} name={row.club.name} short={row.club.shortName} href={row.club.path} size={28} />
              </th>
              <td>{row.played}</td>
              <td>{row.won}</td>
              <td>{row.drawn}</td>
              <td>{row.lost}</td>
              <td>{row.goalsFor}</td>
              <td>{row.goalsAgainst}</td>
              <td>{formatSigned(row.goalDifference)}</td>
              <td>{row.points}</td>
              <td>
                <FormGuide form={row.form} />
              </td>
              <td>{row.cleanSheets}</td>
              <XgcCells row={row} />
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
