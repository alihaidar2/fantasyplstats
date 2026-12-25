// The Mini-league hub's shared pieces: a player in a row, a card with a title
// and a note, and what every part of the hub is given.

import * as React from "react";
import Link from "next/link";
import { playerPath } from "@/lib/site";
import type { ToolPlayer, ToolsData } from "@/lib/stats/tools";
import { PlannerShirt, POSITION_CLASS } from "./planner-shirt";

export type LeaguePlayer = Pick<ToolPlayer, "name" | "team" | "position" | "code" | "xp"> & { /** FPL's id for his club: the live feed's matches use it. */ teamId?: number };

/** What the hub needs to know about players: the tools' data has it, and so does the example. */
export interface LeagueData {
  byId: ReadonlyMap<number, LeaguePlayer>;
  /** The gameweek the players' expected points are for; null without any. */
  next: number | null;
  elite: ToolsData["elite"];
  season: string;
  /** Each player's points in the answer's gameweek, when they come with the page: the example's do. */
  points?: ReadonlyMap<number, number>;
  /** The build whose tools data (useToolsData) goes with these players. */
  version: string;
  /** The made-up league: nothing may be asked of the API for its teams. */
  example?: boolean;
}

export const LIST_LENGTH = 12;

export const CHIP_LABELS: Record<string, string> = { wildcard: "Wildcard", freehit: "Free Hit", bboost: "Bench Boost", "3xc": "Triple Captain" };

export const number = (n: number) => n.toLocaleString("en-GB");
export const plural = (n: number, one: string, many = `${one}s`) => `${number(n)} ${n === 1 ? one : many}`;
/** "12 ahead", "3 behind", "level". */
export const gapWords = (gap: number) => (gap === 0 ? "level" : `${number(Math.abs(gap))} ${gap > 0 ? "ahead" : "behind"}`);
export const ordinal = (n: number) => {
  const tens = n % 100;
  const suffix = tens >= 11 && tens <= 13 ? "th" : (["th", "st", "nd", "rd"][n % 10] ?? "th");
  return `${number(n)}${suffix}`;
};

export const nameOf = (data: Pick<LeagueData, "byId">, id: number) => data.byId.get(id)?.name ?? `Player ${id}`;

/** A player in a row: a small shirt on the position's tint, the name (linked) and the club's code. */
export function Player({ id, data, children }: Readonly<{ id: number; data: LeagueData; children?: React.ReactNode }>) {
  const player = data.byId.get(id);
  return (
    <span className="flex min-w-0 items-center gap-2.5">
      {player ? <PlannerShirt team={player.team} position={player.position} tile="sm" /> : <span className="shirt-tile size-[34px] rounded-[11px]" />}
      {/* One line on wide screens; on a phone the club and "You" go under the name, so neither is cut off. */}
      <span className="min-w-0 max-sm:flex max-sm:flex-col sm:truncate">
        {player ? (
          <Link href={playerPath(player)} prefetch={false} className="truncate font-[650] underline-offset-[3px] hover:underline">
            {player.name}
          </Link>
        ) : (
          // Signed since the site was last built: no name and no page yet.
          <span className="text-fg2">Player {id}</span>
        )}
        {(player || children) && (
          <span className="text-sm text-subtle sm:ml-1.5">
            {player?.team}
            {children}
          </span>
        )}
      </span>
    </span>
  );
}

export const positionOf = (data: LeagueData, id: number) => {
  const player = data.byId.get(id);
  return player ? POSITION_CLASS[player.position] : undefined;
};

export const You = () => (
  <>
    {" "}
    <span className="chip chip-plain">You</span>
  </>
);

/** Players as small shirts with their names. */
export function Squad({ ids, data, empty, className = "" }: Readonly<{ ids: readonly number[]; data: LeagueData; empty: string; className?: string }>) {
  if (ids.length === 0) return <>{empty}</>;
  return (
    <span className={`flex flex-wrap gap-1.5 ${className}`}>
      {ids.map((id) => {
        const player = data.byId.get(id);
        return (
          <span key={id} className="inline-flex items-center gap-1.5 rounded-full bg-sunk py-1 pr-2.5 pl-1.5 text-sm font-[650]">
            {player && <PlannerShirt team={player.team} size={18} className="drop-shadow-none" />}
            {nameOf(data, id)}
          </span>
        );
      })}
    </span>
  );
}

/** A card with a title and a line about it. */
export function Section({
  id,
  title,
  note,
  children,
  className = "",
}: Readonly<{ id: string; title: string; note?: React.ReactNode; children: React.ReactNode; className?: string }>) {
  return (
    <section aria-labelledby={id} className={`panel min-w-0 p-[18px] md:p-6 ${className}`}>
      <h3 id={id} className="kicker">
        {title}
      </h3>
      {note && <p className="mt-1.5 max-w-prose text-sm leading-normal text-subtle">{note}</p>}
      <div className="mt-3.5">{children}</div>
    </section>
  );
}

export const EMPTY = "text-[15px] text-subtle";
export const ROW = "border-t border-row-line py-2.5 first:border-t-0 first:pt-0 last:pb-0";
/** The gap between cards. */
export const STACK = "flex min-w-0 flex-col gap-3 md:gap-[18px]";
