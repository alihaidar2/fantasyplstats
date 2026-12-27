"use client";

// The shell of a "Your squad" card: its title, the one link into the planner,
// and the room its figures take. It is in the static HTML, hidden unless a full
// squad is saved in this browser; only then is the rest (and the player data)
// fetched. Kept small: it is on the home page (no `cn`, whose class merging
// alone is 9 KB gzipped).

import * as React from "react";
import { IntentLink } from "@/components/common/intent-link";
import { PATHS } from "@/lib/site";
import styles from "./your-squad.module.css";

export function SquadCard({ id = "your-squad", title, cells, className = "", children }: Readonly<{ /** Its own on a page with two of these. */ id?: string; title: string; cells: 4 | 6; className?: string; children: React.ReactNode }>) {
  return (
    <section aria-labelledby={id} className={`${styles.card} ${cells === 6 ? styles.six : styles.four} ${className}`}>
      <div className="panel min-w-0 px-4 py-[18px] md:px-6 md:py-[22px]">
        <div className="mb-3 flex items-center justify-between gap-3">
          <h2 id={id} className="kicker">
            {title}
          </h2>
          <IntentLink href={PATHS.planner} className="more -my-2.5 flex-none py-2.5">
            Open the planner
          </IntentLink>
        </div>
        {children}
      </div>
    </section>
  );
}

/** Something to say in place of the figures, in the room they would take. */
export function SquadWait({ children, retry }: Readonly<{ children: React.ReactNode; retry?: () => void }>) {
  return (
    <>
      <div className={styles.wait}>
        <p role="status" className="max-w-prose text-[15px] text-fg2">
          {children}
        </p>
        {retry && (
          <button type="button" className="btn" onClick={retry}>
            Try again
          </button>
        )}
      </div>
      <p className={`${styles.note} mt-3`} />
    </>
  );
}

export interface Cell {
  label: string;
  value: React.ReactNode;
  note: React.ReactNode;
  /** Nothing to report: the figure is quiet. */
  none?: boolean;
  /** The figure is a name. */
  word?: boolean;
}

export function SquadCells({ cells, note }: Readonly<{ cells: readonly Cell[]; note: React.ReactNode }>) {
  return (
    <>
      <dl className={styles.cells}>
        {cells.map((c) => (
          <div key={c.label}>
            <dt>{c.label}</dt>
            <dd data-none={c.none || undefined} data-word={c.word || undefined}>
              {c.value}
            </dd>
            <dd>{c.note}</dd>
          </div>
        ))}
      </dl>
      <p className={`${styles.note} mt-3`}>{note}</p>
    </>
  );
}
