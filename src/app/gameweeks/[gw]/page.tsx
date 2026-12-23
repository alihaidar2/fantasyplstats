import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { JsonLd } from "@/components/common/json-ld";
import { Empty } from "@/components/features/matches/bits";
import GameweekNumbers, { GameweekStrip } from "@/components/features/matches/gameweek-numbers";
import { Card, md } from "@/components/features/matches/md";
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

function Neighbour({ gameweek, direction }: Readonly<{ gameweek: number; direction: "previous" | "next" }>) {
  const previous = direction === "previous";
  return (
    <Link href={gameweekPath(gameweek)} rel={previous ? "prev" : "next"} className="btn">
      {previous && <span aria-hidden>←</span>}
      Gameweek {gameweek}
      {!previous && <span aria-hidden>→</span>}
    </Link>
  );
}

export default async function GameweekPage({ params }: PageProps<"/gameweeks/[gw]">) {
  const page = findPage((await params).gw);
  if (!page) notFound();
  const { summary, results, teamOfTheWeek, previous, next } = page;
  const season = seasonLabel(getSnapshot());
  const live = getSnapshot().live?.gameweek === summary.gameweek && summary.state !== "settled";

  return (
    <div className={md.stack}>
      <JsonLd
        data={breadcrumbJsonLd(["Gameweeks", MATCHES_PATHS.gameweeks], [`Gameweek ${summary.gameweek}`, gameweekPath(summary.gameweek)])}
      />
      <Band
        overlap
        title={`Gameweek ${summary.gameweek}`}
        long={Boolean(teamOfTheWeek)}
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
          live && (
            <Link href={PATHS.live} className="btn btn-brand">
              Live points for this gameweek
            </Link>
          )
        }
        aside={teamOfTheWeek ? <TeamOfTheWeek team={teamOfTheWeek} /> : undefined}
      >
        <p className="mt-3">
          <span className="pill">{GAMEWEEK_STATE_LABELS[summary.state]}</span>
        </p>
      </Band>

      <GameweekStrip summary={summary} />

      <div className="grid gap-3.5 md:gap-[18px] lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)] lg:items-start">
        <Card id="results" title="Results">
          <ResultsList matches={results} />
        </Card>
        <div className="grid min-w-0 gap-3.5 md:gap-[18px]">
          <GameweekNumbers summary={summary} />
          {!teamOfTheWeek && (
            <Card id="team-of-the-week" title="Team of the week">
              <Empty>
                The team of the week appears once FPL settles the gameweek: after the last match, when bonus points
                are confirmed and FPL has checked the data.
              </Empty>
            </Card>
          )}
        </div>
      </div>

      {(previous || next) && (
        <nav aria-label="Other gameweeks" className="mt-2 flex justify-between gap-3">
          {previous ? <Neighbour gameweek={previous} direction="previous" /> : <span />}
          {next ? <Neighbour gameweek={next} direction="next" /> : <span />}
        </nav>
      )}
    </div>
  );
}
