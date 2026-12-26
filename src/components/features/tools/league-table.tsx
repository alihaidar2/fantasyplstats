"use client";

// The hub's League part: the table, each team opening on where its squad
// differs from the visitor's. The gameweek's points are league-live.tsx.

import * as React from "react";
import type { RivalComparison, RivalsAnswer } from "@/lib/stats/rivals";
import { CHIP_LABELS, gapWords, nameOf, number, Section, Squad, type LeagueData } from "./league-ui";
import styles from "./rivals.module.css";

export function LeagueTable({
  comparison,
  answer,
  data,
  selected,
  onCompare,
}: Readonly<{ comparison: RivalComparison; answer: RivalsAnswer; data: LeagueData; selected: number | null; onCompare: (entry: number) => void }>) {
  const { you } = answer;
  // The table's own order, with the visitor's row in its place.
  const above = comparison.lines.filter((l) => l.rank < you.rank).length;
  const yours = (
    <li key={you.entry} className="flex min-h-[60px] items-center gap-3 rounded-2xl bg-nav-active px-2.5 py-2 text-[15px]">
      <span className="w-8 flex-none text-fg2">{number(you.rank)}</span>
      <span className="min-w-0 flex-1 truncate font-[750]">
        {you.team} <span className="chip chip-plain ml-1 bg-panel">You</span>
      </span>
      <span className="flex-none font-[750]">{number(you.total)} pts</span>
    </li>
  );
  const rows = comparison.lines.map((line) => (
    <li key={line.entry} className={`relative ${styles.team}`}>
      <details className="group">
        <summary className={`flex min-h-[60px] cursor-pointer items-center gap-3 rounded-2xl py-2 pr-[112px] pl-2.5 text-[15px] ${styles.summary}`}>
          <span className="w-8 flex-none text-subtle">{number(line.rank)}</span>
          <span className="min-w-0 flex-1">
            <span className="block truncate font-[650]">{line.team}</span>
            <span className="block text-sm text-subtle">
              {gapWords(line.gap)},{" "}
              <span className="whitespace-nowrap">
                {line.theirs.length} different
                <span aria-hidden className="ml-1.5 inline-block transition-transform group-open:rotate-90">
                  ›
                </span>
              </span>
            </span>
          </span>
        </summary>
        <dl className="stats pr-2.5 pb-3 pl-2.5 sm:pl-[54px]">
          <div>
            <dt className="flex-none">Captain</dt>
            <dd>{line.captain === null ? "None played" : nameOf(data, line.captain)}</dd>
          </div>
          {line.chip && (
            <div>
              <dt className="flex-none">Chip</dt>
              <dd>{CHIP_LABELS[line.chip] ?? line.chip}</dd>
            </div>
          )}
          <div>
            <dt className="flex-none">They have</dt>
            <dd>
              <Squad ids={line.theirs} data={data} empty="Nobody you don't" className="justify-end" />
            </dd>
          </div>
          <div>
            <dt className="flex-none">You have</dt>
            <dd>
              <Squad ids={line.yours} data={data} empty="Nobody they don't" className="justify-end" />
            </dd>
          </div>
        </dl>
      </details>
      {/* Beside the summary, not in it: a button inside one is announced as part of it. */}
      <button
        type="button"
        onClick={() => onCompare(line.entry)}
        className={`btn absolute top-2 right-0 px-3.5 text-sm ${line.entry === selected ? "ring-2 ring-brand" : ""}`}
        aria-label={`Compare with ${line.team}`}
      >
        Compare
      </button>
    </li>
  ));
  return (
    <Section
      id="league-table"
      title="The table"
      note="The gap to you by FPL's own totals, which leave out bonus until FPL adds it, and how many of their 15 players you don't own. Open a team to see who, or compare it with yours in full."
    >
      <ol className="flex flex-col gap-1">
        {rows.slice(0, above)}
        {yours}
        {rows.slice(above)}
      </ol>
    </Section>
  );
}
