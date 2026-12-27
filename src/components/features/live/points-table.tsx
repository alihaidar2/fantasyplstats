import { md } from "@/components/features/matches/md";
import { POSITION_IDS, type PositionId, type RuleCell, type RuleRow } from "@/lib/stats/live-points";

export const POSITION_LABELS: Record<PositionId, { short: string; long: string; className: string }> = {
  1: { short: "GKP", long: "Goalkeeper", className: "pos-gk" },
  2: { short: "DEF", long: "Defender", className: "pos-def" },
  3: { short: "MID", long: "Midfielder", className: "pos-mid" },
  4: { short: "FWD", long: "Forward", className: "pos-fwd" },
};

/** A deduction is in the danger colour (its minus sign carries it); what the data doesn't show yet is muted. */
function cellClass(cell: RuleCell): string | undefined {
  switch (cell.rule.kind) {
    case "unseen":
    case "conflict":
    case "every-ambiguous":
    case "none-yet":
      return md.muted0;
    case "per":
    case "every":
      return cell.rule.points < 0 ? md.down : cell.rule.points === 0 ? md.muted0 : undefined;
    case "step":
      return undefined;
  }
}

/** Rules whose short text needs the longer explanation read out too. */
const EXPLAINED = new Set<RuleCell["rule"]["kind"]>(["every", "every-ambiguous", "none-yet", "step", "conflict"]);

function seenText(cell: RuleCell): string | null {
  if (cell.seen === 0) return null;
  const inferred = cell.sources.length === 1 && cell.sources[0] === "season";
  return `${cell.seen.toLocaleString("en-GB")}×${inferred ? ", inferred" : ""}`;
}

/** The evidence: the rules worked out from the points awarded, one row per action, one column per position. */
export function PointsTable({ rows }: Readonly<{ rows: RuleRow[] }>) {
  return (
    <div className="scroll-x" tabIndex={0} role="group" aria-label="Points seen per action and position">
      <table className={md.rules}>
        <caption className="sr-only">
          Points per action and position, worked out from the points FPL awarded. Each cell also says how many times
          the action was seen.
        </caption>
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
            <tr key={row.action}>
              <th scope="row">{row.label}</th>
              {POSITION_IDS.map((p) => {
                const cell = row.cells[p];
                const seen = seenText(cell);
                return (
                  <td key={p} title={cell.detail}>
                    <b className={cellClass(cell)}>{cell.text}</b>
                    {seen && <small>{seen}</small>}
                    {EXPLAINED.has(cell.rule.kind) && <span className="sr-only">{cell.detail}</span>}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
