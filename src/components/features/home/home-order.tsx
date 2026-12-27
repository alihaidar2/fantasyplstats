"use client";

import * as React from "react";
import { parseSavedPlan, savedPlanText, squadState } from "@/components/features/tools/planner-storage";
import styles from "./home-order.module.css";

const never = () => () => {};

/**
 * The home page from the recap down. A visitor with no squad saved in this
 * browser gets the tools first; one who has a squad (whole, part or last
 * season's) knows them already, and gets the gameweek first.
 *
 * The HTML has one copy, tools first. For a saved squad the stylesheet paints
 * the tools last from the first paint (squadScript has set data-squad), and
 * as soon as the page is running they are moved there in the document, so
 * what a keyboard or a screen reader meets is the order on screen. The two
 * happen in one step, so nothing moves. The order is settled once: a squad
 * saved in another tab doesn't reorder a page being read.
 */
export function HomeOrder({ season, tools, end, children }: Readonly<{ season: string; tools: React.ReactNode; end: React.ReactNode; children: React.ReactNode }>) {
  const saved = React.useSyncExternalStore<boolean | null>(never, () => squadState(parseSavedPlan(savedPlanText()), season) !== null, () => null);
  const first = (
    <div key="tools" className={styles.tools}>
      {tools}
    </div>
  );
  const rest = <div key="rest">{children}</div>;
  return (
    <div className={`${styles.order} ${saved === null ? styles.waiting : ""}`}>
      {saved ? [rest, first] : [first, rest]}
      <div key="end" className={styles.end}>
        {end}
      </div>
    </div>
  );
}
