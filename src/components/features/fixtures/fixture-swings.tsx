// The Fixture swings page's panels. Server components with no hooks: they ship
// no client JavaScript.

import type { CSSProperties } from "react";
import { Card, Club, Fx, md } from "@/components/features/matches/md";
import { MIN_SWING, type ClubRun, type ClubSwing, type FixtureSwings, type GameweekSpan } from "@/lib/stats/fixture-swings";

const gameweeksOf = ({ from, to }: GameweekSpan) => Array.from({ length: to - from + 1 }, (_, i) => from + i);
const span = ({ from, to }: GameweekSpan) => `GW${from}–${to}`;

type Windows = NonNullable<FixtureSwings["windows"]>;

/** The band's "one main thing": the club whose fixtures ease the most, and the one whose fixtures stiffen the most. */
export function BiggestSwings({ swings, windows }: Readonly<{ swings: FixtureSwings; windows: Windows }>) {
  const picks = [swings.improving[0], swings.worsening[0]].filter(Boolean);
  if (picks.length === 0) return null;
  return (
    <div className="grid gap-2.5">
      {picks.map((row) => {
        const easier = row.direction === "improving";
        return (
          <div key={row.club.id} className={md.turf}>
            <h2>{easier ? "Biggest swing to easier" : "Biggest swing to harder"}</h2>
            <p className="mt-2 flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
              <span className="text-[19px]">
                <Club code={row.club.shortName} name={row.club.name} href={row.club.path} size={30} />
              </span>
              <span>
                <b className="text-[19px] font-extrabold">
                  {row.now.toFixed(2)} → {row.later.toFixed(2)}
                </b>
                {row.turnsAt !== null && <> from GW{row.turnsAt}</>}
              </span>
            </p>
            <p className="mt-1 opacity-85">
              Average difficulty in {span(windows.now)}, then in {span(windows.later)}
            </p>
          </div>
        );
      })}
    </div>
  );
}

function SwingRow({ row, windows }: Readonly<{ row: ClubSwing; windows: Windows }>) {
  const easier = row.direction === "improving";
  return (
    <li className="border-t border-row-line py-4 first:border-t-0 first:pt-0 last:pb-0">
      <div className="flex items-start justify-between gap-x-3 gap-y-2 max-sm:flex-col">
        <div className="flex min-w-0 flex-wrap items-center gap-x-3 sm:block">
          <h3 className="text-base">
            <Club code={row.club.shortName} name={row.club.name} href={row.club.path} size={26} />
          </h3>
          <p className={md.note}>
            {easier ? "Easier" : "Harder"} from <b className="text-fg">GW{row.turnsAt}</b>
          </p>
        </div>
        <dl className="flex shrink-0 gap-6 sm:text-right">
          {(["now", "later"] as const).map((w) => (
            <div key={w}>
              <dt className="text-[13px] text-subtle">
                {span(windows[w])}
                <span className="sr-only"> average difficulty</span>
              </dt>
              <dd className="text-[17px] font-[650]">{row[w].toFixed(2)}</dd>
            </div>
          ))}
          <div>
            <dt className="text-[13px] text-subtle">Swing</dt>
            <dd className="text-[17px] font-extrabold">
              <span aria-hidden>{easier ? "▼ " : "▲ "}</span>
              {Math.abs(row.swing).toFixed(2)}
              <span className="sr-only">{easier ? " easier" : " harder"}</span>
            </dd>
          </div>
        </dl>
      </div>
      <ol className={`mt-2.5 grid gap-[3px] md:gap-1.5 ${md.fxs} ${md.dense} ${md.tight}`} style={{ gridTemplateColumns: `repeat(${row.weeks.length}, minmax(0, 1fr))` }}>
        {row.weeks.map((week, i) => {
          const gw = windows.now.from + i;
          return (
            <li key={gw}>
              <span className={`block pb-1 text-center text-[13px] ${gw === row.turnsAt ? "font-extrabold text-fg" : "text-subtle"}`}>
                <span className="sr-only">Gameweek </span>
                {gw}
              </span>
              <Fx week={week} />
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
}: Readonly<{
  direction: "improving" | "worsening";
  swings: ClubSwing[];
  windows: Windows;
}>) {
  const word = direction === "improving" ? "easier" : "harder";
  return (
    <Card
      id={`getting-${word}`}
      title={`Getting ${word}`}
      note={`Clubs whose average moves by ${MIN_SWING} or more, biggest swing first, with the gameweek the ${word} fixtures start in bold.`}
    >
      {swings.length ? (
        <ul>
          {swings.map((s) => (
            <SwingRow key={s.club.id} row={s} windows={windows} />
          ))}
        </ul>
      ) : (
        <p className={md.note}>No club&apos;s fixtures get clearly {word} in this stretch.</p>
      )}
    </Card>
  );
}

/** Every club's easiest stretch, grouped by the gameweek it starts; only the run's own cells are coloured. */
export function RunsPanel({ runs, horizon, minRun }: Readonly<{ runs: ClubRun[]; horizon: GameweekSpan; minRun: number }>) {
  const gameweeks = gameweeksOf(horizon);
  const starts = [...new Set(runs.map((r) => r.from))];
  return (
    <Card
      id="best-runs"
      title="Best runs coming up"
      note={`Each club's easiest stretch of at least ${minRun} gameweeks in ${span(horizon)}, by when it starts. The run is in colour, with its average difficulty at the end.`}
      className="max-md:px-2.5!"
    >
      <div className={md.scroll} role="group" tabIndex={0} aria-label="Best runs by club and gameweek">
        <table className={`${md.grid} ${md.matrix} ${md.fxs} ${md.dense} ${md.tight}`} style={{ "--weeks": gameweeks.length } as CSSProperties}>
          <caption className="sr-only">Each club&apos;s easiest run of fixtures by average FPL difficulty (lower is easier)</caption>
          <thead>
            <tr>
              <th scope="col">Club</th>
              {gameweeks.map((gw) => (
                <th key={gw} scope="col">
                  <span className="sr-only">Gameweek </span>
                  <span aria-hidden className="max-md:hidden">
                    GW
                  </span>
                  {gw}
                </th>
              ))}
              <th scope="col" className={md.avg}>
                <abbr title="Average difficulty of the run" className="no-underline">
                  Avg
                </abbr>
              </th>
            </tr>
          </thead>
          {starts.map((start) => (
            <tbody key={start}>
              <tr>
                <th scope="rowgroup" colSpan={gameweeks.length + 2} className={md.rowgroup}>
                  From GW{start}
                </th>
              </tr>
              {runs
                .filter((r) => r.from === start)
                .map((r) => (
                  <tr key={r.club.id}>
                    <th scope="row">
                      <Club code={r.club.shortName} name={r.club.name} short={r.club.shortName} href={r.club.path} size={24} />
                      <span className="sr-only">, best run {span(r)}</span>
                    </th>
                    {r.weeks.map((week, i) => {
                      const gw = horizon.from + i;
                      return (
                        <td key={gw}>
                          <Fx week={week} muted={gw < r.from || gw > r.to} />
                        </td>
                      );
                    })}
                    <td className={md.avg}>{r.average.toFixed(2)}</td>
                  </tr>
                ))}
            </tbody>
          ))}
        </table>
      </div>
    </Card>
  );
}
