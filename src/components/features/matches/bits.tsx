// Small server-rendered pieces shared by the gameweek, match and planner pages.

import type { GameweekState, MatchState } from "@/lib/stats/matches";
// Not the index: a page that updates in the browser uses this file, and the index reads recaps from disk.
import { GAMEWEEK_STATE_LABELS } from "@/lib/stats/matches/shared";
import { md } from "./md";

const MATCH_STATE: Record<MatchState, string> = {
  finished: "Full time",
  provisional: "Provisional",
  live: "Live",
  upcoming: "Not started",
  postponed: "Postponed",
};

/** A match's state as a pill. The words carry it: no state has a colour of its own. */
export function MatchStateBadge({ state, minutes }: Readonly<{ state: MatchState; minutes?: number }>) {
  return <span className="pill">{state === "live" && minutes ? `Live, ${minutes}'` : MATCH_STATE[state]}</span>;
}

export function GameweekStateBadge({ state }: Readonly<{ state: GameweekState }>) {
  return <span className="pill">{GAMEWEEK_STATE_LABELS[state]}</span>;
}

export function Empty({ children }: Readonly<{ children: React.ReactNode }>) {
  return <p className={md.note}>{children}</p>;
}
