// Loads the recap's optional extra facts: the tracked managers' teams
// (.data/managers.json, or $MANAGER_TEAMS_FILE) and the creators' calls
// (content/creator-calls/, or $CREATOR_CALLS_CONTENT_DIR). They are extras: a
// missing file means none, and an invalid one is reported and left out,
// never a reason to stop a recap.

import { creatorCallsContentDir, loadCreatorCalls } from "../src/lib/creator-calls";
import { loadManagerTeams, managerTeamsFile } from "../src/lib/manager-teams";
import type { GameweekContext } from "../src/lib/recap/context";
import type { PickSources } from "../src/lib/recap/picks";

export function loadPickSources(
  options: { env?: Record<string, string | undefined>; cwd?: string; log?: (line: string) => void } = {},
): PickSources {
  const { env = process.env, cwd = process.cwd(), log = () => {} } = options;
  const attempt = <T>(what: string, load: () => T, none: T): T => {
    try {
      return load();
    } catch (error) {
      log(`Writing without ${what}: ${error instanceof Error ? error.message : error}`);
      return none;
    }
  };
  return {
    managerTeams: attempt("the tracked managers' teams", () => loadManagerTeams(managerTeamsFile(env, cwd)), null),
    creatorCalls: attempt("the creators' calls", () => loadCreatorCalls(creatorCallsContentDir(env, cwd)), []),
  };
}

/** "18 tracked managers and 9 creators", or "FPL data only": what a recap can draw on, for the log. */
export function describePicks({ picks }: Pick<GameweekContext, "picks">): string {
  const parts = [picks?.managers, picks?.creators].flatMap((g) => (g ? [`${g.of} ${g.group}`] : []));
  return parts.length ? parts.join(" and ") : "FPL data only";
}
