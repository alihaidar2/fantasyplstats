import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { JsonLd } from "@/components/common/json-ld";
import { MatchStats, PlayerTable, ScoreDetails, ScoreTitle } from "@/components/features/matches/match-view";
import { LiveMatch } from "@/components/features/matches/live-match";
import { md } from "@/components/features/matches/md";
import { getSnapshot } from "@/lib/data";
import {
  buildMatchPageOrSoon,
  builtMatchIds,
  gameweekPath,
  matchesNotFoundMetadata,
  MATCHES_PATHS,
  matchMetadata,
  matchPath,
  matchTitle,
  seasonLabel,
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
  const ids = builtMatchIds(getSnapshot());
  return ids.length ? ids.map((id) => ({ id: String(id) })) : [{ id: "0" }];
}

function findMatch(param: string) {
  if (!/^[1-9]\d*$/.test(param)) return null;
  return buildMatchPageOrSoon(getSnapshot(), Number(param));
}

export async function generateMetadata({ params }: PageProps<"/matches/[id]">): Promise<Metadata> {
  const match = findMatch((await params).id);
  return match ? matchMetadata(match, seasonLabel(getSnapshot())) : matchesNotFoundMetadata;
}

export default async function MatchPage({ params }: PageProps<"/matches/[id]">) {
  const match = findMatch((await params).id);
  if (!match) notFound();
  const snapshot = getSnapshot();
  const season = seasonLabel(snapshot);
  // The page can come before its gameweek's: that one waits for the deadline.
  const gameweekHref =
    match.gameweek && startedGameweeks(snapshot.bootstrap.events, snapshot.fixtures).includes(match.gameweek)
      ? gameweekPath(match.gameweek)
      : MATCHES_PATHS.gameweeks;
  const crumb = (
    <>
      <Link href={gameweekHref} className="inline-flex items-center gap-1">
        <ArrowLeft className="h-4 w-4" aria-hidden />
        {match.gameweek ? `Gameweek ${match.gameweek}` : "All gameweeks"}
      </Link>
      {season && <span>· {season}</span>}
    </>
  );

  return (
    <div className={md.stack}>
      <JsonLd
        data={breadcrumbJsonLd(
          [match.gameweek && gameweekHref !== MATCHES_PATHS.gameweeks ? `Gameweek ${match.gameweek}` : "Gameweeks", gameweekHref],
          [matchTitle(match), matchPath(match.id)],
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
        <LiveMatch initial={match} builtAt={snapshot.generatedAt} crumb={crumb} />
      )}
    </div>
  );
}
