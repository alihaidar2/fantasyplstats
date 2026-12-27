"use client";

import type { GameweekDeadline } from "@/lib/stats/saved-squad";
import { SquadCard, SquadWait } from "./squad-card";
import { useChunk, useSavedPlan } from "./use-saved-plan";

const loadReport = () => import("./home-squad-report");

/** The home page's "Your squad": a shell until a full saved squad is found. It is about the next gameweek; `title` says so beside the live one. */
export function HomeSquad({ title = "Your squad", season, version, deadlines, className }: Readonly<{ title?: string; season: string; version: string; deadlines: GameweekDeadline[]; className?: string }>) {
  const { saved, state } = useSavedPlan(season);
  const { chunk, failed, retry } = useChunk(loadReport, state === "full");
  const Report = chunk?.HomeSquadReport;
  return (
    <SquadCard title={title} cells={6} className={className}>
      {Report && saved && state === "full" ? (
        <Report key={saved.search} saved={saved} version={version} deadlines={deadlines} />
      ) : (
        <SquadWait retry={failed ? retry : undefined}>{failed ? "Your squad's figures couldn't be loaded." : "Loading your squad…"}</SquadWait>
      )}
    </SquadCard>
  );
}
