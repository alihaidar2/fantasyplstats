import type { GameweekContext } from "../context";
import { captaincy } from "./captaincy";
import { creatorCalls, eliteManagers } from "./picks";
import { defensiveContributions } from "./defensive-contributions";
import { disciplineAndAvailability } from "./discipline-and-availability";
import { expectedVsActual } from "./expected-vs-actual";
import { findPlayers } from "./find-players";
import { gameweekSummary } from "./gameweek-summary";
import { ownershipOutcomes } from "./ownership-outcomes";
import { playerStory } from "./player-story";
import { priceChanges } from "./price-changes";
import { seasonRecords } from "./season-records";
import { storyCandidates } from "./story-candidates";
import { submitRecap } from "./submit-recap";
import { teamStory } from "./team-story";
import type { RecapTool } from "./tool";
import { topPerformers } from "./top-performers";
import { transferStory } from "./transfer-story";

/** The tools every recap has, in the order they are offered. */
export const RECAP_TOOLS: readonly RecapTool[] = [
  gameweekSummary,
  storyCandidates,
  captaincy,
  transferStory,
  topPerformers,
  playerStory,
  findPlayers,
  ownershipOutcomes,
  expectedVsActual,
  defensiveContributions,
  teamStory,
  disciplineAndAvailability,
  priceChanges,
  seasonRecords,
  submitRecap,
];

/** The tools for one gameweek: RECAP_TOOLS, and one for each group there are picks for, ahead of submit_recap. */
export function recapToolsFor(context: Pick<GameweekContext, "picks">): readonly RecapTool[] {
  const extra: RecapTool[] = [
    ...(context.picks?.managers ? [eliteManagers] : []),
    ...(context.picks?.creators ? [creatorCalls] : []),
  ];
  return extra.length ? [...RECAP_TOOLS.filter((t) => t !== submitRecap), ...extra, submitRecap] : RECAP_TOOLS;
}

export {
  captaincy,
  creatorCalls,
  defensiveContributions,
  disciplineAndAvailability,
  eliteManagers,
  expectedVsActual,
  findPlayers,
  gameweekSummary,
  ownershipOutcomes,
  playerStory,
  priceChanges,
  seasonRecords,
  storyCandidates,
  submitRecap,
  teamStory,
  topPerformers,
  transferStory,
};
export * from "./tool";
