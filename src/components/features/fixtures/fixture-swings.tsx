// The Fixture swings page's panels. Server components with no hooks: they ship
// no client JavaScript.

import Link from "next/link";
import { FixtureCell } from "@/components/features/home/home-dashboard";
import { Section } from "@/components/features/players-hub/hub-ui";
import { MIN_SWING, type ClubRun, type ClubSwing, type FixtureSwings, type GameweekSpan } from "@/lib/stats/fixture-swings";
import { cn } from "@/lib/utils";

const gameweeksOf = ({ from, to }: GameweekSpan) => Array.from({ length: to - from + 1 }, (_, i) => from + i);
const span = ({ from, to }: GameweekSpan) => `GW${from}–${to}`;

function SwingRow({ row, windows }: { row: ClubSwing; windows: NonNullable<FixtureSwings["windows"]> }) {
  const easier = row.direction === "improving";
  return (
    <li className="border-t border-row-line py-3 first:border-t-0 first:pt-0 last:pb-0">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="text-[15px] leading-snug font-semibold">
            <Link href={row.club.path} prefetch={false} className="hover:underline">
              {row.club.name}
            </Link>
          </h3>
          <p className="text-[13px] text-fg2">
            {easier ? "Easier" : "Harder"} from <span className="font-mono font-bold">GW{row.turnsAt}</span>
          </p>
        </div>
        <dl className="flex shrink-0 gap-3 text-right font-mono tabular-nums sm:gap-5">
          {(["now", "later"] as const).map((w) => (
            <div key={w}>
              <dt className="text-[10px] text-subtle">
                {span(windows[w])}
                <span className="sr-only"> average difficulty</span>
              </dt>
              <dd className="text-[15px]">{row[w].toFixed(2)}</dd>
            </div>
          ))}
          <div>
            <dt className="text-[10px] text-subtle">swing</dt>
            <dd className={cn("text-[15px] font-bold", easier ? "text-brand" : "text-danger")}>
              {Math.abs(row.swing).toFixed(2)}
              <span className="sr-only">{easier ? " easier" : " harder"}</span>
            </dd>
          </div>
        </dl>
      </div>
      <ol
        className="mt-2 grid gap-[3px] text-center font-mono md:gap-1"
        style={{ gridTemplateColumns: `repeat(${row.weeks.length}, minmax(0, 1fr))` }}
      >
        {row.weeks.map((week, i) => {
          const gw = windows.now.from + i;
          return (
            <li key={gw}>
              <span className={cn("block pb-0.5 text-[10px]", gw === row.turnsAt ? "font-bold text-fg" : "text-subtle")}>
                <span className="sr-only">Gameweek </span>
                {gw}
              </span>
              <FixtureCell week={week} />
            </li>
          );
        })}
      </ol>
    </li>
  );
}

/** The clubs whose fixtures turn easier, or harder, biggest swing first. */
export function SwingPanel({
  direction,
  swings,
  windows,
}: {
  direction: "improving" | "worsening";
  swings: ClubSwing[];
  windows: NonNullable<FixtureSwings["windows"]>;
}) {
  const word = direction === "improving" ? "easier" : "harder";
  return (
    <Section
      id={`getting-${word}`}
      title={`Getting ${word}`}
      description={`Clubs whose average moves by ${MIN_SWING} or more, biggest swing first, with the gameweek the ${word} fixtures start in bold.`}
    >
      {swings.length ? (
        <ul>
          {swings.map((s) => (
            <SwingRow key={s.club.id} row={s} windows={windows} />
          ))}
        </ul>
      ) : (
        <p className="text-sm text-subtle">No club&apos;s fixtures get clearly {word} in this stretch.</p>
      )}
    </Section>
  );
}

/** Every club's easiest stretch, grouped by the gameweek it starts; only the run's own chips are coloured. */
export function RunsPanel({ runs, horizon, minRun }: { runs: ClubRun[]; horizon: GameweekSpan; minRun: number }) {
  const gameweeks = gameweeksOf(horizon);
  const starts = [...new Set(runs.map((r) => r.from))];
  return (
    <Section
      id="best-runs"
      title="Best runs coming up"
      description={`Each club's easiest stretch of at least ${minRun} gameweeks in ${span(horizon)}, by when it starts. The run is in colour, with its average difficulty at the end.`}
    >
      <table className="w-full table-fixed border-separate border-spacing-[3px] text-center font-mono md:border-spacing-1">
        <caption className="sr-only">Each club&apos;s easiest run of fixtures by average FPL difficulty (lower is easier)</caption>
        <thead className="text-[10px] text-subtle">
          <tr>
            <th scope="col" className="w-[30px] font-normal md:w-32">
              <span className="sr-only">Club</span>
            </th>
            {gameweeks.map((gw) => (
              <th key={gw} scope="col" className="font-normal">
                <span className="sr-only">Gameweek </span>
                <span aria-hidden className="max-md:hidden">
                  GW
                </span>
                {gw}
              </th>
            ))}
            <th scope="col" className="w-8 text-right font-normal md:w-12">
              <abbr title="Average difficulty of the run" className="no-underline">
                avg
              </abbr>
            </th>
          </tr>
        </thead>
        {starts.map((start) => (
          <tbody key={start}>
            <tr>
              <th scope="rowgroup" colSpan={gameweeks.length + 2} className="pt-2 text-left text-xs font-bold">
                From GW{start}
              </th>
            </tr>
            {runs
              .filter((r) => r.from === start)
              .map((r) => (
                <tr key={r.club.id}>
                  <th scope="row" className="truncate text-left text-xs font-bold md:font-sans md:text-[13px] md:font-medium">
                    <Link href={r.club.path} prefetch={false} title={r.club.name} className="hover:underline">
                      <span className="md:hidden">{r.club.shortName}</span>
                      <span className="max-md:hidden">{r.club.name}</span>
                    </Link>
                    <span className="sr-only">, best run {span(r)}</span>
                  </th>
                  {r.weeks.map((week, i) => {
                    const gw = horizon.from + i;
                    return (
                      <td key={gw} className="p-0 align-middle">
                        <FixtureCell week={week} muted={gw < r.from || gw > r.to} />
                      </td>
                    );
                  })}
                  <td className="text-right text-[11px] font-bold text-brand md:text-[13px]">{r.average.toFixed(2)}</td>
                </tr>
              ))}
          </tbody>
        ))}
      </table>
    </Section>
  );
}
