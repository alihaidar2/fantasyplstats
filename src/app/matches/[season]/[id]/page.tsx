import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { JsonLd } from "@/components/common/json-ld";
import { MatchStats, PlayerTable, ScoreDetails, ScoreTitle } from "@/components/features/matches/match-view";
import { LiveMatch } from "@/components/features/matches/live-match";
import { md } from "@/components/features/matches/md";
import { getSnapshot } from "@/lib/data";
import { seasonOf } from "@/lib/recap/context";
import { formatSeason } from "@/lib/recaps";
import {
  buildMatchPageOrSoon,
  builtMatchIds,
  gameweekPath,
  matchesNotFoundMetadata,
  MATCHES_PATHS,
  matchMetadata,
  matchPath,
  matchTitle,
  startedGameweeks,
} from "@/lib/stats/matches";
import { breadcrumbJsonLd } from "@/lib/structured-data";
import { Band } from "@/components/layout/band";

// One page per fixture that has kicked off or is about to (so there is a page
// to follow it live on); any other URL is a 404.
export const dynamicParams = false;

// A static export refuses a dynamic route with no params, so before the first
// kickoff the route gets one placeholder ("0"), which renders the not-found page.
export function generateStaticParams() {
  const snapshot = getSnapshot();
  const season = seasonOf(snapshot);
  const ids = builtMatchIds(snapshot);
  return ids.length ? ids.map((id) => ({ season, id: String(id) })) : [{ season, id: "0" }];
}

type Params = Awaited<PageProps<"/matches/[season]/[id]">["params"]>;

/** Only this season's matches: FPL reuses fixture ids, so another season's address must never show one of them. */
function findMatch({ season, id }: Params) {
  const snapshot = getSnapshot();
  if (season !== seasonOf(snapshot) || !/^[1-9]\d*$/.test(id)) return null;
  return buildMatchPageOrSoon(snapshot, Number(id));
}

export async function generateMetadata({ params }: PageProps<"/matches/[season]/[id]">): Promise<Metadata> {
  const match = findMatch(await params);
  return match ? matchMetadata(match, seasonOf(getSnapshot())) : matchesNotFoundMetadata;
}

export default async function MatchPage({ params }: PageProps<"/matches/[season]/[id]">) {
  const match = findMatch(await params);
  if (!match) notFound();
  const snapshot = getSnapshot();
  const season = seasonOf(snapshot);
  // The page can come before its gameweek's: that one waits for the deadline.
  const gameweekHref =
    match.gameweek && startedGameweeks(snapshot.bootstrap.events, snapshot.fixtures).includes(match.gameweek)
      ? gameweekPath(season, match.gameweek)
      : MATCHES_PATHS.gameweeks;
  const crumb = (
    <>
      <Link href={gameweekHref} className="inline-flex items-center gap-1">
        <ArrowLeft className="h-4 w-4" aria-hidden />
        {match.gameweek ? `Gameweek ${match.gameweek}` : "All gameweeks"}
      </Link>
      <span>· {formatSeason(season)}</span>
    </>
  );

  return (
    <div className={md.stack}>
      <JsonLd
        data={breadcrumbJsonLd(
          [match.gameweek && gameweekHref !== MATCHES_PATHS.gameweeks ? `Gameweek ${match.gameweek}` : "Gameweeks", gameweekHref],
          [matchTitle(match), matchPath(season, match.id)],
        )}
      />
      {match.state === "finished" ? (
        <>
          <Band title={<ScoreTitle match={match} />} crumb={crumb}>
            <ScoreDetails match={match} />
          </Band>
          <div className="grid gap-3.5 md:gap-[18px] lg:grid-cols-2 lg:items-start">
            <MatchStats match={match} />
            <PlayerTable match={match} />
          </div>
        </>
      ) : (
        <LiveMatch season={season} initial={match} builtAt={snapshot.generatedAt} crumb={crumb} />
      )}
    </div>
  );
}
