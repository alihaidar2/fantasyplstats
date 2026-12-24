"use client";

// "Your squad against these managers" on the Elite teams page and the Top
// managers page. Nothing loads until the visitor asks: then the comparison
// (squad-comparison.tsx) and the planner's player data are fetched, and their
// saved squad is compared in the browser. FPL is never called from here.

import * as React from "react";
import { useChunk } from "@/components/features/squad/use-saved-plan";
import type { GameweekDeadline } from "@/lib/stats/saved-squad";
import type { EliteOwnership } from "@/lib/stats/squad-vs-elite";
import "./creators.css";

/** The managers a squad is compared with. */
export interface ComparisonGroup {
  id: string;
  /** The tab's name, when there is more than one group. */
  name: string;
  /** Whose teams, for the middle of a sentence: "these teams". */
  whose: string;
  ownership: EliteOwnership;
}

export interface SquadVsEliteProps {
  season: string;
  version: string;
  deadlines: GameweekDeadline[];
  title: string;
  groups: ComparisonGroup[];
}

const loadComparison = () => import("./squad-comparison");

export default function SquadVsElite({ title, ...props }: Readonly<SquadVsEliteProps>) {
  const [open, setOpen] = React.useState(false);
  const { chunk, failed, retry } = useChunk(loadComparison, open);
  const Comparison = chunk?.SquadComparison;
  return (
    <section aria-labelledby="your-squad" className="cr-sec">
      <header>
        <h2 id="your-squad" className="sec-title">
          {title}
        </h2>
      </header>
      <div className="panel cr-card">
        {!open ? (
          <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-4">
            <p className="max-w-prose text-base text-fg2">
              See who they own that you don&apos;t, and where you&apos;ve gone your own way. Use the squad saved in your
              squad planner, or load yours by its FPL team id.
            </p>
            <button type="button" onClick={() => setOpen(true)} className="btn btn-brand max-md:w-full">
              Compare my squad
            </button>
          </div>
        ) : Comparison ? (
          <Comparison {...props} />
        ) : failed ? (
          <div role="alert" className="text-base text-fg2">
            <p>The comparison couldn&apos;t be loaded. Check your connection and try again.</p>
            <button type="button" onClick={retry} className="btn mt-2">
              Try again
            </button>
          </div>
        ) : (
          <p role="status" className="cr-note">
            Loading the comparison…
          </p>
        )}
      </div>
    </section>
  );
}
