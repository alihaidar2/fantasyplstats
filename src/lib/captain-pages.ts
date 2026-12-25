// The build's side of the captain comparison (/tools/captain/): the facts the
// tools' data file doesn't have. What each club has conceded, penalties, each
// player's latest matches, the tracked managers' last captains and the
// creators' captains for the next gameweek. Transcript quotes never leave the
// calls file. Relative imports, not `@/`, so the Vitest tests can import it.

import type { CreatorCallsFile } from "./creators/calls";
import type { ManagerTeams } from "./creators/teams";
import { creatorName } from "./creator-pages";
import { setPieceDuties } from "./fpl/transforms";
import type { Snapshot } from "./fpl/snapshot-schema";
import { eliteStandings } from "./manager-pages";
import { seasonOf } from "./recap/context";
import { creatorPath } from "./site";
import { CAPTAIN_MATCHES, type CaptainClub, type CaptainFile, type CaptainPlayerTuple, type CreatorCaptain, type MatchTuple, type VenueTuple } from "./stats/captain";
import { clubResults, isInProgress, summarise, teamXgc, type ClubResult } from "./stats/teams";

const venue = (results: readonly ClubResult[]): VenueTuple => {
  const { played, goalsAgainst, cleanSheets } = summarise(results);
  return [played, goalsAgainst, cleanSheets];
};

function clubFacts({ bootstrap, fixtures }: Pick<Snapshot, "bootstrap" | "fixtures">): Record<string, CaptainClub> {
  return Object.fromEntries(
    bootstrap.teams.map((team) => {
      const results = clubResults(fixtures, team.id);
      const inProgress = fixtures.some((f) => (f.team_h === team.id || f.team_a === team.id) && isInProgress(f));
      const xgc = teamXgc(bootstrap.elements, team.id, summarise(results).goalsAgainst, inProgress);
      return [team.short_name, { home: venue(results.filter((r) => r.home)), away: venue(results.filter((r) => !r.home)), xgc: xgc.available ? xgc.value : null }];
    }),
  );
}

/** Players who can be picked, with their latest finished matches; one without a history is left out. */
function playerFacts({ bootstrap, fixtures, summaries }: Pick<Snapshot, "bootstrap" | "fixtures" | "summaries">): CaptainPlayerTuple[] {
  const over = new Set(fixtures.filter((f) => f.finished || f.finished_provisional).map((f) => f.id));
  return bootstrap.elements
    .filter((e) => e.element_type >= 1 && e.element_type <= 4)
    .flatMap((e): CaptainPlayerTuple[] => {
      const history = summaries[String(e.id)]?.history;
      if (!history) return [];
      const latest = history
        .filter((h) => over.has(h.fixture))
        .sort((a, b) => (b.kickoff_time ?? "").localeCompare(a.kickoff_time ?? "") || b.fixture - a.fixture)
        .slice(0, CAPTAIN_MATCHES);
      const penalties = setPieceDuties(e).find((d) => d.kind === "penalties")?.order ?? 0;
      return [[e.id, penalties, latest.length, ...latest.filter((h) => h.minutes > 0).map((h): MatchTuple => [h.round, h.minutes, h.total_points, Math.round(Number(h.expected_goals) * 100) / 100])]];
    });
}

/** The creators' captains for one gameweek, final calls first; null when no calls are published for it. */
export function creatorCaptains(files: readonly CreatorCallsFile[], season: string, gameweek: number | null): CreatorCaptain[] | null {
  const file = files.find((f) => f.season === season && f.gameweek === gameweek);
  if (!file) return null;
  return file.calls
    .map((call) => ({
      name: creatorName(call.creatorId),
      path: creatorPath(call.creatorId),
      episode: call.episode.title,
      url: call.episode.url,
      final: call.status === "final",
      captain: call.captain?.id ?? null,
    }))
    .sort((a, b) => Number(b.final) - Number(a.final) || a.name.localeCompare(b.name));
}

export function buildCaptainFile(snapshot: Snapshot, teams: ManagerTeams | null, files: readonly CreatorCallsFile[]): CaptainFile {
  const { events } = snapshot.bootstrap;
  const season = seasonOf(snapshot);
  const gameweek = events.find((e) => e.is_next)?.id ?? null;
  const elite = eliteStandings(snapshot, teams);
  const crowd = events.filter((e) => e.most_captained !== null && (gameweek === null || e.id < gameweek)).sort((a, b) => b.id - a.id)[0];
  return {
    season,
    gameweek,
    clubs: clubFacts(snapshot),
    players: playerFacts(snapshot),
    elite: elite && {
      gameweek: elite.gameweek,
      managers: elite.managers,
      captained: [...elite.byPlayer].flatMap(([id, standing]) => (standing.captained > 0 ? [[id, standing.captained] as [number, number]] : [])),
    },
    creators: creatorCaptains(files, season, gameweek),
    crowd: crowd ? { gameweek: crowd.id, id: crowd.most_captained! } : null,
  };
}
