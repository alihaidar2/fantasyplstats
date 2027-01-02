// <head> metadata for the matches and gameweeks pages, built with the site's
// shared pageMetadata so titles, canonicals and Open Graph match other pages.
// (No import from "next" here: the return types come from pageMetadata.)

import type { Snapshot } from "../../fpl";
import { pageMetadata, truncateDescription } from "../../metadata";
import { seasonOf } from "../../recap/context";
import { formatSeason } from "../../recaps";
import type { GameweekSummary } from "./gameweeks";
import type { MatchPageData } from "./match";
import { gameweekPath, MATCHES_PATHS, matchPath } from "./shared";

/** "2026/27", or null if the snapshot can't say which season it is. */
export function seasonLabel(snapshot: Pick<Snapshot, "bootstrap" | "generatedAt">): string | null {
  try {
    return formatSeason(seasonOf(snapshot));
  } catch {
    return null;
  }
}

/** The list of gameweeks. `latest` is the newest one whose scores are final: one still being played has an average of a few points. */
export function gameweeksMetadata(season: string | null, latest?: Pick<GameweekSummary, "gameweek" | "averageScore" | "highestScore">) {
  const scores =
    latest && latest.averageScore !== null && latest.highestScore !== null
      ? `The average FPL score in Gameweek ${latest.gameweek} was ${latest.averageScore} and the highest ${latest.highestScore}. `
      : "";
  return pageMetadata({
    title: `FPL average and highest scores by gameweek${season ? `, ${season}` : ""}`,
    description: `${scores}Every gameweek this season: average and highest scores, top scorer, most captained and chips played.`,
    path: MATCHES_PATHS.gameweeks,
  });
}

/** `season` as people write it, "2026/27"; null when the snapshot can't say. */
export const scheduleMetadata = (season: string | null) =>
  pageMetadata({
    title: `FPL deadlines, double and blank gameweeks${season ? ` ${season}` : ""}`,
    description:
      "Every FPL deadline still to come, and which Premier League clubs play twice or don't play in each gameweek, from FPL's current fixture list.",
    path: MATCHES_PATHS.schedule,
  });

const s = (n: number) => (n === 1 ? "" : "s");

export function gameweekMetadata(summary: GameweekSummary, seasonId: string) {
  const season = formatSeason(seasonId);
  const facts = [
    summary.averageScore !== null ? `average ${summary.averageScore}` : null,
    summary.highestScore !== null ? `highest ${summary.highestScore}` : null,
    summary.topScorer ? `top scorer ${summary.topScorer.name} (${summary.topScorer.points} pt${s(summary.topScorer.points)})` : null,
    summary.mostCaptained ? `most captained ${summary.mostCaptained.name}` : null,
  ].filter(Boolean);
  const what = `FPL ${season} Gameweek ${summary.gameweek} stats`;
  return pageMetadata({
    title: `FPL Gameweek ${summary.gameweek} stats, results and team of the week`,
    description: truncateDescription(
      `${what}${facts.length ? `: ${facts.join(", ")}.` : "."} Results, team of the week and chips played.`,
    ),
    path: gameweekPath(seasonId, summary.gameweek),
  });
}

/** "Arsenal 3–0 Leeds" (or "Arsenal v Leeds" with no score yet). */
export function matchTitle(match: Pick<MatchPageData, "home" | "away">): string {
  const { home, away } = match;
  return home.score !== null && away.score !== null
    ? `${home.team.name} ${home.score}–${away.score} ${away.team.name}`
    : `${home.team.name} v ${away.team.name}`;
}

export function matchMetadata(match: MatchPageData, seasonId: string) {
  const season = formatSeason(seasonId);
  const status = { finished: null, provisional: "provisional", live: "in progress", upcoming: null, postponed: "postponed" }[match.state];
  const when = [match.gameweek ? `GW${match.gameweek}` : null, season, status].filter(Boolean).join(", ");
  return pageMetadata({
    title: `${matchTitle(match)}${when ? ` (${when})` : ""}: FPL match stats`,
    description: truncateDescription(
      `${matchTitle(match)} in FPL${match.gameweek ? ` Gameweek ${match.gameweek}` : ""} (${season}): ` +
        "goals, assists, cards, saves, bonus points, BPS and defensive contributions for every player.",
    ),
    path: matchPath(seasonId, match.id),
    openGraph: { type: "article" },
    // Nothing to find on it yet, and the sitemap leaves it out too.
    ...(match.state === "upcoming" && { robots: { index: false } }),
  });
}

/** For an unknown gameweek or match. dynamicParams = false makes this unreachable in the export, but keep it safe. */
export const matchesNotFoundMetadata = {
  title: "Page not found",
  robots: { index: false },
} as const;
