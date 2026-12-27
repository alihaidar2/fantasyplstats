"use client";

import * as React from "react";
import type { LiveTableRow } from "@/components/features/live/live-table-data";
import type { GameweekDeadline } from "@/lib/stats/saved-squad";
import { SquadCard, SquadWait } from "./squad-card";
import { useChunk, useSavedPlan } from "./use-saved-plan";
import styles from "./your-squad.module.css";

const loadScore = () => import("./live-squad-score");

/** The live page's "Your squad": a shell until a full saved squad is found. `onSquad` gets its players, or null. */
export function LiveSquad({
  id,
  season,
  version,
  gameweek,
  deadlines,
  players,
  onSquad,
  className,
}: Readonly<{
  id?: string;
  season: string;
  version: string;
  gameweek: number;
  deadlines: GameweekDeadline[];
  players: readonly Pick<LiveTableRow, "id" | "projected">[];
  onSquad: (ids: ReadonlySet<number> | null) => void;
  className?: string;
}>) {
  const { saved, state } = useSavedPlan(season);
  const { chunk, failed, retry } = useChunk(loadScore, state === "full");
  const Score = chunk?.LiveSquadScore;
  return (
    <SquadCard id={id} className={className} title={`Your squad in Gameweek ${gameweek}`} cells={4}>
      {Score && saved && state === "full" ? (
        <Score key={saved.search} saved={saved} version={version} gameweek={gameweek} deadlines={deadlines} players={players} onSquad={onSquad} />
      ) : (
        <SquadWait retry={failed ? retry : undefined}>{failed ? "Your squad's points couldn't be loaded." : "Loading your squad…"}</SquadWait>
      )}
    </SquadCard>
  );
}

/** "Your squad (9 played)" over the table: shows only the saved squad's players. Its room is held like the card's. */
export function SquadFilter({
  squad,
  players,
  on,
  onChange,
}: Readonly<{ squad: ReadonlySet<number> | null; players: readonly LiveTableRow[]; on: boolean; onChange: (on: boolean) => void }>) {
  const played = squad ? players.filter((p) => squad.has(p.id)).length : 0;
  return (
    <div className={styles.filter}>
      <button type="button" className="fchip" aria-pressed={on && squad !== null} disabled={!squad} onClick={() => onChange(!on)}>
        Your squad only{squad && ` (${played} played)`}
      </button>
    </div>
  );
}
