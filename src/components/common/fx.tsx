import type { ReactNode } from "react";

/** FPL difficulty (1 to 5) as one of the three difficulty classes in globals.css. */
export const fdr = (difficulty: number) => (difficulty <= 2 ? "fdr-2" : difficulty === 3 ? "fdr-3" : "fdr-4");

export interface FxFixture {
  /** The opponent's short name ("CRY"). */
  opponent: string;
  home: boolean;
  difficulty: number;
}

/**
 * One gameweek's fixtures as difficulty cells, the same everywhere on the
 * site: the opponent's code over "home" or "away", so the colour never stands
 * alone. A blank gameweek is a dashed cell, a double gameweek two cells, one
 * above the other. `muted` leaves the colour out (a gameweek outside the run
 * a row is about). Cells are 52 px; a container with `fx-dense` makes them
 * 42 px for a long table, `fx-tight` 40 px for eight across a phone. No hooks,
 * so server and client components can use it.
 */
export function Fx({ week, muted }: Readonly<{ week: readonly FxFixture[]; muted?: boolean }>) {
  if (week.length === 0) {
    return (
      <span className="fx fx-blank">
        <span aria-hidden>—</span>
        <span className="sr-only">no match</span>
      </span>
    );
  }
  const cells = week.map((f, i) => (
    <span key={i} className={`fx ${muted ? "fx-muted" : fdr(f.difficulty)}`} title={`Difficulty ${f.difficulty}`}>
      <b>{f.opponent}</b>
      <small>{f.home ? "home" : "away"}</small>
      <span className="sr-only">, difficulty {f.difficulty}</span>
    </span>
  ));
  return week.length === 1 ? cells[0] : <span className="fx-double">{cells}</span>;
}

/** The key to the three difficulty colours; `children` add to it ("— no match"). */
export function FxKey({ children, className }: Readonly<{ children?: ReactNode; className?: string }>) {
  return (
    <p className={className ? `fx-key ${className}` : "fx-key"}>
      <span>
        <i className="fdr-2" />1 to 2, easy
      </span>
      <span>
        <i className="fdr-3" />
        3, medium
      </span>
      <span>
        <i className="fdr-4" />4 to 5, hard
      </span>
      {children}
    </p>
  );
}
