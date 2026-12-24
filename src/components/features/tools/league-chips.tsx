// The hub's Chips part: what each team has played, when, and what it has left.

import { CHIP_NAMES, CHIP_SETS, openSet, type ChipState } from "@/lib/creators/chips";
import { teamChips } from "@/lib/stats/league-history";
import type { SeasonTeam } from "./league-season";
import { CHIP_LABELS, Section, STACK } from "./league-ui";
import styles from "./rivals.module.css";

const CODES: Record<string, string> = { wildcard: "WC", freehit: "FH", bboost: "BB", "3xc": "TC" };
const HALVES = ["First set", "Second set"];

function Cell({ chip, settled }: Readonly<{ chip: ChipState; settled: number }>) {
  if (chip.state === "played")
    return (
      <>
        <span className="font-[650]">GW{chip.gameweek}</span>
        {chip.gameweek <= settled && <small>{chip.points} pts</small>}
      </>
    );
  return chip.state === "left" ? <span className="pill px-2 py-0.5 text-[13px]">Left</span> : <small>Not used</small>;
}

function ChipTable({ teams, gameweek, settled, season, index }: Readonly<{ teams: readonly SeasonTeam[]; gameweek: number; settled: number; season: string; index: number }>) {
  const rows = teams.map((t) => ({ ...t, chips: teamChips(t.history, gameweek, season, index)! }));
  const open = gameweek < CHIP_SETS[index].to;
  return (
    <>
      <ul className="mb-4 grid grid-cols-2 gap-2.5 lg:grid-cols-4">
        {CHIP_NAMES.map((name, i) => {
          const played = rows.filter((r) => r.chips[i].state === "played").length;
          return (
            <li key={name} className="well min-w-0 px-4 py-3">
              <span className="block text-sm text-subtle">{CHIP_LABELS[name]}</span>
              <span className="block text-[17px] font-[750]">{open ? `${rows.length - played} of ${rows.length} left` : `${played} of ${rows.length} played`}</span>
            </li>
          );
        })}
      </ul>
      <table aria-label={`${HALVES[index]} of chips by team`} className={`tbl ${styles.teams}`}>
        <thead>
          <tr>
            <th scope="col">Team</th>
            {CHIP_NAMES.map((name) => (
              <th key={name} scope="col" className="num">
                <span className="max-md:hidden">{CHIP_LABELS[name]}</span>
                <abbr title={CHIP_LABELS[name]} className="no-underline md:hidden">
                  {CODES[name]}
                </abbr>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((t) => (
            <tr key={t.entry} className={t.yours ? "bg-nav-active" : undefined}>
              <th scope="row" className="border-t border-row-line pl-2! text-left font-[650] text-fg!">
                {t.yours ? "You" : t.team}
              </th>
              {t.chips.map((chip, i) => (
                <td key={CHIP_NAMES[i]} className="num last:pr-2!">
                  <Cell chip={chip} settled={settled} />
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}

export function LeagueChips({ teams, gameweek, settled, season }: Readonly<{ teams: readonly SeasonTeam[]; gameweek: number; settled: number; season: string }>) {
  const current = openSet(gameweek);
  const set = CHIP_SETS[current];
  const props = { teams, gameweek, settled, season };
  return (
    <div className={STACK}>
      <Section
        id="chip-tracker"
        title={`${HALVES[current]} of chips, GW${set.from} to GW${set.to}`}
        note={`${
          current === 0
            ? `One of each, to play by the Gameweek ${set.to} deadline. Unused ones are lost, and everyone gets a new set for Gameweeks ${CHIP_SETS[1].from} to ${CHIP_SETS[1].to}.`
            : `One of each, to play by the Gameweek ${set.to} deadline.`
        } Points are the team's whole gameweek after hits, not what the chip added. A chip chosen for the next gameweek stays hidden until its deadline.`}
      >
        <ChipTable {...props} index={current} />
      </Section>
      {current > 0 && (
        <details className="panel p-[18px] md:p-6">
          <summary className="cursor-pointer text-[17px] font-[750]">
            {HALVES[0]}, GW{CHIP_SETS[0].from} to GW{CHIP_SETS[0].to}
          </summary>
          <div className="mt-4">
            <ChipTable {...props} index={0} />
          </div>
        </details>
      )}
    </div>
  );
}
