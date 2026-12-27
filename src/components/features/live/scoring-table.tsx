import { md } from "@/components/features/matches/md";
import { POSITION_IDS } from "@/lib/stats/live-points";
import type { ScoringRow } from "@/lib/stats/scoring-rules";
import { POSITION_LABELS } from "./points-table";

/** FPL's rules: what each action is worth, by position. It fits a 320 px phone without scrolling. */
export function ScoringTable({ rows, season }: Readonly<{ rows: ScoringRow[]; season: string }>) {
  return (
    <table className={`${md.rules} ${md.official}`}>
      <caption className="sr-only">FPL&apos;s points for each action, by position, in {season}</caption>
      <thead>
        <tr>
          <th scope="col">Action</th>
          {POSITION_IDS.map((p) => (
            <th key={p} scope="col">
              <abbr title={POSITION_LABELS[p].long} className={`pos no-underline ${POSITION_LABELS[p].className}`}>
                {POSITION_LABELS[p].short}
              </abbr>
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => (
          <tr key={row.id}>
            <th scope="row">
              {row.label}
              {row.note && <small>{row.note}</small>}
            </th>
            {POSITION_IDS.map((p) => {
              const { text, points, needs } = row.cells[p];
              return (
                <td key={p}>
                  {text === null ? (
                    <>
                      <b aria-hidden className={md.muted0}>
                        –
                      </b>
                      <span className="sr-only">None</span>
                    </>
                  ) : (
                    <b className={points < 0 ? md.down : undefined}>{text}</b>
                  )}
                  {needs && <small>{needs}</small>}
                </td>
              );
            })}
          </tr>
        ))}
      </tbody>
    </table>
  );
}
