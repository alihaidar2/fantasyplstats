import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, ArrowRight } from "lucide-react";
import { JsonLd } from "@/components/common/json-ld";
import { Empty, linkClass, SectionCard } from "@/components/features/matches/bits";
import GameweekNumbers from "@/components/features/matches/gameweek-numbers";
import ResultsList from "@/components/features/matches/results-list";
import TeamOfTheWeek from "@/components/features/matches/team-of-the-week";
import { getSnapshot } from "@/lib/data";
import { PATHS } from "@/lib/site";
import {
  buildGameweekPage,
  GAMEWEEK_STATE_LABELS,
  gameweekMetadata,
  gameweekPath,
  matchesNotFoundMetadata,
  MATCHES_PATHS,
  seasonLabel,
  startedGameweeks,
} from "@/lib/stats/matches";
import { breadcrumbJsonLd } from "@/lib/structured-data";
import { Band } from "@/components/layout/band";

// One page per gameweek that has started; any other URL is a 404.
export const dynamicParams = false;

// A static export refuses a dynamic route with no params, so before the season
// starts the route gets one placeholder ("0"), which renders the not-found page.
export function generateStaticParams() {
  const { bootstrap, fixtures } = getSnapshot();
  const started = startedGameweeks(bootstrap.events, fixtures);
  return started.length ? started.map((gw) => ({ gw: String(gw) })) : [{ gw: "0" }];
}

function findPage(param: string) {
  if (!/^[1-9]\d?$/.test(param)) return null;
  return buildGameweekPage(getSnapshot(), Number(param));
}

export async function generateMetadata({ params }: PageProps<"/gameweeks/[gw]">): Promise<Metadata> {
  const page = findPage((await params).gw);
  return page ? gameweekMetadata(page.summary, seasonLabel(getSnapshot())) : matchesNotFoundMetadata;
}

function Neighbour({ gameweek, direction }: { gameweek: number; direction: "previous" | "next" }) {
  const previous = direction === "previous";
  return (
    <Link
      href={gameweekPath(gameweek)}
      rel={previous ? "prev" : "next"}
      className={`inline-flex items-center gap-1 text-sm ${linkClass}`}
    >
      {previous && <ArrowLeft className="h-4 w-4" aria-hidden />}
      Gameweek {gameweek}
      {!previous && <ArrowRight className="h-4 w-4" aria-hidden />}
    </Link>
  );
}

export default async function GameweekPage({ params }: PageProps<"/gameweeks/[gw]">) {
  const page = findPage((await params).gw);
  if (!page) notFound();
  const { summary, results, teamOfTheWeek, previous, next } = page;
  const season = seasonLabel(getSnapshot());

  return (
    <div className="flex flex-col gap-6">
      <JsonLd
        data={breadcrumbJsonLd(["Gameweeks", MATCHES_PATHS.gameweeks], [`Gameweek ${summary.gameweek}`, gameweekPath(summary.gameweek)])}
      />
      <Band
        title={`Gameweek ${summary.gameweek}`}
        crumb={
          <>
            <Link href={MATCHES_PATHS.gameweeks} className="inline-flex items-center gap-1">
              <ArrowLeft className="h-4 w-4" aria-hidden />
              All gameweeks
            </Link>
            <span>· {season ? `${season} ` : ""}Fantasy Premier League</span>
          </>
        }
        lead={summary.deadline ? `Deadline ${summary.deadline}` : undefined}
        actions={
          getSnapshot().live?.gameweek === summary.gameweek &&
          summary.state !== "settled" && (
            <Link href={PATHS.live} className="btn btn-brand">
              Live points for this gameweek
            </Link>
          )
        }
      >
        <p className="mt-3">
          <span className="pill">{GAMEWEEK_STATE_LABELS[summary.state]}</span>
        </p>
      </Band>

      <GameweekNumbers summary={summary} />

      <SectionCard id="results" title="Results">
        <ResultsList matches={results} />
      </SectionCard>

      <SectionCard id="team-of-the-week" title="Team of the week">
        {teamOfTheWeek ? (
          <TeamOfTheWeek team={teamOfTheWeek} />
        ) : (
          <Empty>
            The team of the week appears once FPL settles the gameweek: after the last match, when bonus points are
            confirmed and FPL has checked the data.
          </Empty>
        )}
      </SectionCard>

      {(previous || next) && (
        <nav aria-label="Other gameweeks" className="flex justify-between gap-3">
          {previous ? <Neighbour gameweek={previous} direction="previous" /> : <span />}
          {next ? <Neighbour gameweek={next} direction="next" /> : <span />}
        </nav>
      )}
    </div>
  );
}
