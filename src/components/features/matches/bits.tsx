// Small server-rendered pieces shared by the gameweek, match and planner pages.

import type { GameweekState, MatchState } from "@/lib/stats/matches";
// Not the index: a page that updates in the browser uses this file, and the index reads recaps from disk.
import { GAMEWEEK_STATE_LABELS } from "@/lib/stats/matches/shared";
import { matchStageLabel, type MatchStage } from "@/lib/stats/words";
import { md } from "./md";

/** The match pages' states as stages (words.ts). */
const STAGE = { finished: "confirmed", provisional: "full-time", live: "live", upcoming: "upcoming", postponed: "postponed" } as const satisfies Record<MatchState, MatchStage>;

/** A match's state as a pill. The words carry it: no state has a colour of its own. */
export function MatchStateBadge({ state, minutes }: Readonly<{ state: MatchState; minutes?: number }>) {
  return <span className="pill">{matchStageLabel(STAGE[state], "page", { minutes })}</span>;
}

export function GameweekStateBadge({ state }: Readonly<{ state: GameweekState }>) {
  return <span className="pill">{GAMEWEEK_STATE_LABELS[state]}</span>;
}

export function Empty({ children }: Readonly<{ children: React.ReactNode }>) {
  return <p className={md.note}>{children}</p>;
}
