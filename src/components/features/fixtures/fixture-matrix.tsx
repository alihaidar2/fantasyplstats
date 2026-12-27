"use client";

import { useMemo, type CSSProperties } from "react";
import Link from "next/link";
import * as Slider from "@radix-ui/react-slider";
import { flexRender, type Header } from "@tanstack/react-table";
import { Shirt } from "@/components/common/shirt";
import { Club, Fx, FxKey, md } from "@/components/features/matches/md";
import { Band } from "@/components/layout/band";
import { useFixtureMatrix, type MatrixFixture } from "@/hooks/use-fixture-matrix";
import { AVERAGE_RULE, rankRuns, type FixtureMatrix as FixtureMatrixData, type MatrixRow, type RankedRun } from "@/lib/fpl/transforms";
import { PATHS } from "@/lib/site";

/** A club's full name and page, by its short name. */
export type MatrixClubs = Record<string, [name: string, path: string]>;

const SORT_LABELS: Record<string, "ascending" | "descending" | undefined> = { asc: "ascending", desc: "descending" };

/** How many clubs each of the band's two lists shows. */
const RUNS = 3;

function SortButton({ header, index }: Readonly<{ header: Header<MatrixRow, unknown>; index: number }>) {
  const sorted = header.column.getIsSorted();
  return (
    <button type="button" onClick={() => header.column.toggleSorting(sorted === "asc")}>
      {index > 1 && <span className="sr-only">Gameweek </span>}
      {flexRender(header.column.columnDef.header, header.getContext())}
      {sorted && <span aria-hidden>{sorted === "asc" ? "▲" : "▼"}</span>}
    </button>
  );
}

/** "1 blank, 1 double": what an average alone doesn't show. */
const oddWeeks = ({ blanks, doubles }: Pick<RankedRun, "blanks" | "doubles">) =>
  [blanks && `${blanks} ${blanks === 1 ? "blank" : "blanks"}`, doubles && `${doubles} ${doubles === 1 ? "double" : "doubles"}`].filter(Boolean).join(", ");

/** A club's code, linked to its page. */
function RunClub({ team, clubs }: Readonly<{ team: string; clubs: MatrixClubs }>) {
  const [name, path] = clubs[team] ?? [];
  return path ? (
    <Link href={path} prefetch={false} title={name} className="hover:underline">
      {team}
    </Link>
  ) : (
    team
  );
}

/** The clubs with the easiest, or the hardest, average in the chosen gameweeks. */
function Runs({ title, runs, clubs }: Readonly<{ title: string; runs: RankedRun[]; clubs: MatrixClubs }>) {
  return (
    <div>
      <h2>{title}</h2>
      <ol className={md.rank}>
        {runs.map((r) => (
          <li key={r.team}>
            <Shirt club={r.team} size={26} />
            {/* On a phone the two lists share the width, so the note goes under the code. */}
            <div className="flex flex-col leading-tight md:flex-row md:items-baseline md:gap-2.5">
              <RunClub team={r.team} clubs={clubs} />
              {(r.blanks > 0 || r.doubles > 0) && <small className="whitespace-nowrap">{oddWeeks(r)}</small>}
            </div>
            <span>{r.average.toFixed(1)}</span>
          </li>
        ))}
      </ol>
    </div>
  );
}

export default function FixtureMatrix({
  matrix,
  clubs,
  answer,
}: Readonly<{
  matrix: FixtureMatrixData;
  clubs: MatrixClubs;
  /** Who has the easiest and the hardest fixtures, in words, for the gameweeks the page opens on. It names them, so it stays true when the range is moved. */
  answer: string | null;
}>) {
  const { range, setRange, table } = useFixtureMatrix(matrix);
  const [from, to] = range;

  const ranked = useMemo(() => rankRuns(matrix.rows, from, to), [matrix.rows, from, to]);

  const handleSlider = (vals: number[]) => {
    const [first, last] = vals.map((v) => Math.round(v)) as [number, number];
    setRange([first, last]);
  };

  return (
    <div className={md.stack}>
      <Band
        title="Fixture difficulty matrix"
        lead={
          <>
            {answer && <>{answer} </>}Below is every club&apos;s list, coloured by FPL&apos;s fixture difficulty rating (FDR). Planning a chip? See
            the <Link href={PATHS.schedule}>double and blank gameweeks</Link>. Sharing a place between two cheap
            players? See the <Link href={PATHS.rotation}>rotation planner</Link>.
          </>
        }
        aside={
          <div className={md.turf}>
            <p className={md.range}>
              <b>{from === to ? `Gameweek ${from}` : `Gameweeks ${from} to ${to}`}</b>
              <span>Drag to change the range</span>
            </p>
            <Slider.Root
              className={`radix-slider ${md.slider}`}
              min={1}
              max={matrix.gameweeks}
              step={1}
              value={range}
              onValueChange={handleSlider}
              aria-label="Gameweek range"
            >
              <Slider.Track className="radix-slider-track">
                <Slider.Range className="radix-slider-range" />
              </Slider.Track>
              <Slider.Thumb className="radix-slider-thumb" aria-label="First gameweek" />
              <Slider.Thumb className="radix-slider-thumb" aria-label="Last gameweek" />
            </Slider.Root>
            {matrix.next === null ? (
              <p>The season&apos;s last deadline has passed, so there are no runs of fixtures left to plan for.</p>
            ) : (
              ranked.length > 0 && (
                <div className={md.runs}>
                  <Runs title="Easiest runs" runs={ranked.slice(0, RUNS)} clubs={clubs} />
                  <Runs title="Hardest runs" runs={ranked.slice(-RUNS).reverse()} clubs={clubs} />
                </div>
              )
            )}
          </div>
        }
      />

      <section aria-labelledby="matrix" className={`panel ${md.card} max-md:px-2.5!`}>
        <header className="max-md:px-2">
          <h2 id="matrix" className="kicker">
            {from === to ? `Gameweek ${from}` : `Gameweeks ${from} to ${to}`}, club by club
          </h2>
          <p>Select a heading to sort by it: the club, its average difficulty or one gameweek. {AVERAGE_RULE}.</p>
        </header>
        <div className="scroll-x" role="region" aria-label="Fixture difficulty by club and gameweek">
          <table
            aria-label="Fixtures by gameweek for every club, with their average difficulty: 1 is easiest, 5 hardest"
            className={`${md.grid} ${md.matrix} fx-dense`}
            style={{ "--weeks": to - from + 1 } as CSSProperties}
          >
            <thead>
              {table.getHeaderGroups().map((hg) => (
                <tr key={hg.id}>
                  {hg.headers.map((h, i) => (
                    <th
                      key={h.id}
                      scope="col"
                      aria-sort={SORT_LABELS[String(h.column.getIsSorted())]}
                      className={i === 1 ? md.avg : undefined}
                    >
                      <SortButton header={h} index={i} />
                    </th>
                  ))}
                </tr>
              ))}
            </thead>
            <tbody>
              {table.getRowModel().rows.map((r) => {
                const [name, path] = clubs[r.original.team] ?? [r.original.team, ""];
                return (
                  <tr key={r.id}>
                    {r.getVisibleCells().map((c, i) =>
                      i === 0 ? (
                        <th key={c.id} scope="row">
                          <Club code={r.original.team} name={name} short={r.original.team} href={path || undefined} size={24} />
                        </th>
                      ) : i === 1 ? (
                        <td key={c.id} className={md.avg}>
                          {flexRender(c.column.columnDef.cell, c.getContext())}
                        </td>
                      ) : (
                        <td key={c.id}>
                          <Fx week={c.getValue<MatrixFixture[]>()} />
                        </td>
                      ),
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <div className="mt-3 max-md:px-2">
          <FxKey>
            <span>— no match</span>
          </FxKey>
        </div>
      </section>
    </div>
  );
}
