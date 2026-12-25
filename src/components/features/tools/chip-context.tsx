// The chip planner's context, drawn at build time with no JavaScript: when the
// tracked managers played each chip and what it brought them, and what each
// chip has usually been worth in recorded teams (CHIP_BENCHMARKS). Sample
// sizes are on every row, because most of them are small.

import Link from "next/link";
import { PROSE_LINK_CLASS } from "@/components/common/styles";
import type { ChipRecord, ChipRecords, Spread } from "@/lib/creators/chip-record";
import { PATHS } from "@/lib/site";
import { CHIP_BENCHMARKS, CHIP_VALUE_TEST, type Measured } from "@/lib/stats/chip-benchmarks";
import { CHIP_LABELS, CHIP_ORDER, type ChipName } from "@/lib/stats/chip-planner";
import styles from "./chip-planner.module.css";

const signed = (n: number) => `${n > 0 ? "+" : n < 0 ? "−" : ""}${Math.abs(n).toFixed(1)}`;
const interval = (m: Measured, sign = false) => `${sign ? signed(m.value) : m.value.toFixed(1)} (${sign ? signed(m.low) : m.low.toFixed(1)} to ${sign ? signed(m.high) : m.high.toFixed(1)})`;

const ADDED: Partial<Record<ChipName, string>> = { bboost: "Bench's points", "3xc": "Tripled player's points" };

function spreadText(s: Spread | null, sign = false): string {
  if (!s) return "—";
  const f = (n: number) => (sign ? signed(n) : String(n));
  return `${sign ? signed(s.mean) : s.mean.toFixed(1)} on average (${f(s.lowest)} to ${f(s.highest)})`;
}

function RecordCard({ record, through }: Readonly<{ record: ChipRecord; through: number }>) {
  const most = Math.max(1, ...record.byGameweek.map(([, n]) => n));
  return (
    <div className={`panel ${styles.card}`}>
      <h3 className="kicker">{CHIP_LABELS[record.chip]}</h3>
      <p className="text-[15px] text-fg2">
        <b className="font-[750] text-fg">
          {record.plays.length} of {record.managers}
        </b>{" "}
        have played it, through Gameweek {through}.
      </p>
      {record.byGameweek.length > 0 && (
        <ul className={styles.when} aria-label={`When they played their ${CHIP_LABELS[record.chip]}`}>
          {record.byGameweek.map(([gameweek, n]) => (
            <li key={gameweek}>
              <span>Gameweek {gameweek}</span>
              <span className="bar h-2">
                <span className="bg-fg2!" style={{ width: `${(n / most) * 100}%` }} />
              </span>
              <span className="text-right font-[750] tabular-nums">{n}</span>
            </li>
          ))}
        </ul>
      )}
      <dl className="stats">
        {ADDED[record.chip] && (
          <div>
            <dt>{ADDED[record.chip]}</dt>
            <dd>
              {spreadText(record.added)}
              {record.added && record.added.n < record.plays.length ? `, ${record.added.n} plays` : ""}
            </dd>
          </div>
        )}
        <div>
          <dt>Gameweek against the group</dt>
          <dd>{spreadText(record.againstGroup, true)}</dd>
        </div>
      </dl>
    </div>
  );
}

const SET_NAMES = ["First", "Second"];

export function ChipContext({ records, managers }: Readonly<{ records: readonly ChipRecords[]; managers: number }>) {
  const test = CHIP_VALUE_TEST;
  return (
    <>
      {records.map((set) => (
        <section key={set.set} aria-labelledby={`chips-elite-${set.set}`} className="flex flex-col gap-4">
          <header className="flex flex-col gap-2">
            <h2 id={`chips-elite-${set.set}`} className="sec-title">
              How {managers} good managers played the {SET_NAMES[set.set]?.toLowerCase() ?? ""} set
            </h2>
            <p className="max-w-prose text-base leading-normal text-fg2">
              The{" "}
              <Link href={PATHS.creatorTeams} className={PROSE_LINK_CLASS}>
                tracked managers
              </Link>
              &apos; own chips for Gameweeks {set.from} to {set.to}, from their real teams. For Bench Boost and Triple Captain the chip&apos;s gain can be added
              up. For Free Hit and Wildcard it can&apos;t, so &quot;against the group&quot; is their gameweek&apos;s points against the tracked managers who
              played no chip that week, less the margin they usually keep over them: a rough guide from {managers} teams, and for a Wildcard, whose squad
              lasts for weeks, hardly one at all. Brackets are the lowest and highest.
            </p>
          </header>
          <div className="grid gap-3 sm:grid-cols-2 md:gap-[18px]">
            {CHIP_ORDER.map((chip) => {
              const record = set.chips.find((c) => c.chip === chip);
              return record ? <RecordCard key={chip} record={record} through={set.through} /> : null;
            })}
          </div>
        </section>
      ))}

      <section aria-labelledby="chips-usual" className="flex flex-col gap-4">
        <header className="flex flex-col gap-2">
          <h2 id="chips-usual" className="sec-title">
            What a chip has usually been worth
          </h2>
          <p className="max-w-prose text-base leading-normal text-fg2">
            A yardstick, not a forecast: what each chip brought when it was played in Gameweeks {CHIP_BENCHMARKS.from} to {CHIP_BENCHMARKS.to} of{" "}
            {CHIP_BENCHMARKS.season}, from FPL&apos;s public histories of the first 2,500 teams registered that season (read on {CHIP_BENCHMARKS.read}).
            People who register in the first minute are keener than most, so this isn&apos;t the average manager. Brackets are 95% intervals from
            resampling gameweeks; they are wide because most plays fell in a few gameweeks.
          </p>
        </header>
        <div className="panel px-4 py-2 md:px-5">
          <div className="scroll-x" role="group" tabIndex={0} aria-label="What each chip has usually been worth">
            <table aria-label="What each chip has usually been worth" className={`tbl ${styles.bench}`}>
              <thead>
                <tr>
                  <th scope="col">Chip</th>
                  <th scope="col">What was measured</th>
                  <th scope="col" className="num">
                    Plays
                  </th>
                  <th scope="col" className="num">
                    Average
                  </th>
                </tr>
              </thead>
              <tbody>
                {CHIP_BENCHMARKS.rows.map((row) => (
                  <tr key={row.chip}>
                    <th scope="row" className="border-t border-row-line py-[10px] pr-4 text-left align-top font-[650] whitespace-nowrap">
                      {CHIP_LABELS[row.chip]}
                    </th>
                    <td>
                      {row.measure}
                      <small className="block text-subtle">
                        {row.group}; {row.mostly}
                        {row.usual ? `. For comparison, ${row.usual.label}: ${row.usual.value.toFixed(1)}` : ""}
                      </small>
                    </td>
                    <td className="num">{row.n.toLocaleString("en-GB")}</td>
                    <td className="num font-[750]">{interval(row.result, row.usual === null)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </section>

      <section aria-labelledby="chips-method" className="flex flex-col gap-3">
        <h2 id="chips-method" className="sec-title">
          How the figures are worked out
        </h2>
        <div className="flex max-w-prose flex-col gap-3 text-base leading-normal text-fg2">
          <p>
            Bench Boost and Triple Captain are sums of the site&apos;s published expected points for your own players, with the line-up that expects
            the most. Each was tested on the tracked managers&apos; real squads before Gameweeks {test.from} to {test.to} of {test.season}, using only
            what was known at each deadline. Triple Captain&apos;s held up on average: best starters expected{" "}
            {test.chips["3xc"].expected.value.toFixed(1)} scored {test.chips["3xc"].happened.value.toFixed(1)}. Bench Boost&apos;s came out too low:
            benches expected {test.chips.bboost.expected.value.toFixed(1)} scored {test.chips.bboost.happened.value.toFixed(1)}, a gap of{" "}
            {signed(test.chips.bboost.difference.low)} to {signed(test.chips.bboost.difference.high)} (95% interval). Each card gives the spread, which is
            wide for any one gameweek.
          </p>
          <p>
            For Free Hit and Wildcard the site can work out a value too: an exact search for the best squad the budget allows, set against your own.
            It was tested the same way and did not hold up. The squads it found were expected to beat these managers&apos; own by{" "}
            {test.chips.freehit.expected.value.toFixed(1)} points (Free Hit) and {test.chips.wildcard.expected.value.toFixed(1)} (Wildcard), and came
            out {signed(test.chips.freehit.happened.value)} ({signed(test.chips.freehit.happened.low)} to {signed(test.chips.freehit.happened.high)}) and{" "}
            {signed(test.chips.wildcard.happened.value)} ({signed(test.chips.wildcard.happened.low)} to {signed(test.chips.wildcard.happened.high)}). A
            figure goes on this site only if it held up on past gameweeks, so those two aren&apos;t shown. Their cards give what is known instead:
            who in your squad has no match or may not play, how the fixtures are rated, and how the chip has done for others.
          </p>
          <p>
            The test has one season, no double or blank gameweeks and {test.managers} squads that are much alike and very good, so it says little
            about the weeks chips are usually saved for.
          </p>
          <p>
            Nothing on this page predicts a double or blank gameweek, and nothing ranks the gameweeks after the third: FPL&apos;s fixture list and its
            difficulty ratings are shown as they are.
          </p>
        </div>
      </section>
    </>
  );
}
