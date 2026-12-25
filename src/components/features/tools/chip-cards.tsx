"use client";

// The pieces the chip planner's cards are made of (chip-planner.tsx, and the
// searched cards in chip-search-cards.tsx): a card, a gameweek's tile, a
// player's row and the line that says how a figure did when tested.

import * as React from "react";
import { POS_CLASS } from "@/components/common/pos";
import { Shirt } from "@/components/common/shirt";
import { CAPTAIN_RESULTS, CHIP_VALUE_TEST, type ValueTest } from "@/lib/stats/chip-benchmarks";
import { CHIP_LABELS, chipOpen, chipStatus, type ChipName, type ChipsPlayed } from "@/lib/stats/chip-planner";
import type { ToolPlayer, ToolsData } from "@/lib/stats/tools";
import styles from "./chip-planner.module.css";

export const signed = (n: number) => `${n > 0 ? "+" : n < 0 ? "−" : ""}${Math.abs(n).toFixed(1)}`;
export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
export const list = (names: readonly string[]) =>
  names.length <= 1 ? (names[0] ?? "") : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;

// ─── Small pieces ───────────────────────────────────────────────────────────

export function PlayerRow({ player, figure, note }: Readonly<{ player: ToolPlayer | undefined; figure?: React.ReactNode; note?: React.ReactNode }>) {
  if (!player) return null;
  return (
    <li className={`${POS_CLASS[player.position]} ${styles.player}`}>
      <span className="shirt-tile shirt-tile-sm">
        <Shirt club={player.team} />
      </span>
      <span className="min-w-0 truncate">
        <span className="font-[650]">{player.name}</span> <small className="text-subtle">{player.team}</small>
        {note && <small className="block truncate text-subtle">{note}</small>}
      </span>
      {figure !== undefined && <span className="text-right font-[750] tabular-nums">{figure}</span>}
    </li>
  );
}

/** One gameweek's figure in a chip's card. */
export function Tile({
  gameweek,
  label,
  value,
  note,
  state,
}: Readonly<{ gameweek?: number; label?: string; value?: string; note?: React.ReactNode; state?: "played" | "waiting" | "none" }>) {
  return (
    <li className={styles.tile} data-state={state}>
      <span className="text-sm font-[650] text-subtle">
        {label ?? (
          <abbr title={`Gameweek ${gameweek}`} className="no-underline">
            GW{gameweek}
          </abbr>
        )}
      </span>
      <span className={styles.figure}>{value ?? (state === "played" ? "Played" : "—")}</span>
      {note && <span className="text-sm leading-snug text-fg2">{note}</span>}
    </li>
  );
}

export function TestLine({ test, unit, captain }: Readonly<{ test: ValueTest; unit: string; captain?: boolean }>) {
  if (test.n === 0) return null;
  const { from, to, season, managers } = CHIP_VALUE_TEST;
  const searched = test.belowZero !== null;
  const notShown = test.happened.low <= 0;
  return (
    <p className={searched ? styles.tested : undefined}>
      <b className="font-[650] text-fg">How it has done.</b> Tested on the real squads of {managers} good managers before {test.gameweeks} deadlines (Gameweeks{" "}
      {from} to {to}, {season}; {test.n} squad-weeks): {unit} averaged {signed(test.expected.value)}, and what happened averaged{" "}
      {signed(test.happened.value)} ({signed(test.happened.low)} to {signed(test.happened.high)}).{" "}
      {!searched && (test.difference.low > 0 || test.difference.high < 0) && (
        <>
          The gap between the two is {signed(test.difference.low)} to {signed(test.difference.high)} (95% interval), so in this test the figure was too{" "}
          {test.difference.low > 0 ? "low" : "high"}.{" "}
        </>
      )}
      {searched && (
        <>
          {notShown ? "So the gain it promised didn't show up: the range includes nothing at all. " : ""}
          The squad the search found scored less than the one it was set against {Math.round(test.belowZero! * 100)}% of the time. These managers are
          among the best in the game, and their own squads are hard to beat; a squad further from theirs hasn&apos;t been tested.{" "}
        </>
      )}
      {captain ? (
        <>
          Nearly every squad had the same best starter, so that is {CAPTAIN_RESULTS.gameweeks} results, not {test.n}: he scored from{" "}
          {CAPTAIN_RESULTS.lowest} to {CAPTAIN_RESULTS.highest}.
        </>
      ) : (
        <>
          One gameweek is far less sure than the average: half of the results were within {test.typicalMiss.toFixed(1)} points of the figure, and eight in
          ten between {signed(test.low)} and {signed(test.high)} of it.
        </>
      )}
    </p>
  );
}

// ─── The four chips ─────────────────────────────────────────────────────────

export interface CardProps {
  data: ToolsData;
  gameweeks: readonly number[];
  played: ChipsPlayed;
  known: boolean;
}

export function ChipCard({
  chip,
  what,
  children,
  detail,
  notes,
  status,
}: Readonly<{ chip: ChipName; what: string; children: React.ReactNode; detail?: React.ReactNode; notes: React.ReactNode; status: string | null }>) {
  const id = React.useId();
  return (
    <section aria-labelledby={id} className={`panel ${styles.card}`}>
      <header className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <h3 id={id} className="kicker">
          {CHIP_LABELS[chip]}
        </h3>
        {status && <span className="pill">{status}</span>}
      </header>
      <p className="text-[15px] leading-normal text-fg2">{what}</p>
      {children}
      {detail}
      <div className={styles.notes}>{notes}</div>
    </section>
  );
}

/** "Left · play by GW19" for a chip of the set in use, null when the rules aren't this season's. */
export function statusOf(chip: ChipName, gameweeks: readonly number[], played: ChipsPlayed, known: boolean): string | null {
  if (!known || gameweeks.length === 0) return null;
  const status = chipStatus(gameweeks[0], played).find((s) => s.chip === chip);
  if (!status) return null;
  return status.played ? "Played" : `Left · last chance Gameweek ${status.lastGameweek}`;
}

export const tileState = (chip: ChipName, gameweek: number, played: ChipsPlayed, known: boolean) => (known && !chipOpen(chip, gameweek, played) ? ("played" as const) : undefined);
