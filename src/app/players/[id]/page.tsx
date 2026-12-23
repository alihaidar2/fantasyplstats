import type { Metadata } from "next";
import { notFound } from "next/navigation";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { IntentLink } from "@/components/common/intent-link";
import { JsonLd } from "@/components/common/json-ld";
import { AvailabilityBadge } from "@/components/features/players/availability-badge";
import PlayerCharts from "@/components/features/players/player-charts";
import { PlayerKpis, PlayerStatGroups } from "@/components/features/players/player-figures";
import { packPlayerStats, type PlayerKpi } from "@/components/features/players/player-stat-groups";
import {
  formatNumber,
  formatPrice,
  formatPriceChange,
  ordinal,
} from "@/components/features/players/player-format";
import { getFormColor, getPositionColor } from "@/hooks/use-player-utils";
import { getEliteStandings, getSnapshot } from "@/lib/data";
import { buildPlayerDetail, packPlayerGameweeks, type PlayerDetail, type SetPieceKind } from "@/lib/fpl";
import { seasonOf } from "@/lib/recap/context";
import { PATHS, playerPath } from "@/lib/site";
import { encodeAddLink, encodeCompareIds } from "@/lib/stats/tools";
import { buildClubs } from "@/lib/stats/teams";
import { breadcrumbJsonLd } from "@/lib/structured-data";
import { playerMetadata, playerNotFoundMetadata } from "@/lib/metadata";
import { cn } from "@/lib/utils";

// Every player page is generated at build time; unknown ids are a 404.
export const dynamicParams = false;

// There is one of these pages per player (~700), each written to out/ several
// times: the markup leans on the shared classes in globals.css (kpi, chip,
// stats, panel) rather than long utility lists, and the figures go to client
// components as short lists of values (player-figures.tsx), because rendered
// elements take about ten times the space in each page's payloads.

export function generateStaticParams() {
  return getSnapshot().bootstrap.elements.map((e) => ({ id: String(e.id) }));
}

function findPlayer(id: string): PlayerDetail | null {
  const snapshot = getSnapshot();
  const element = snapshot.bootstrap.elements.find((e) => String(e.id) === id);
  if (!element) return null;
  return buildPlayerDetail(snapshot.bootstrap, element, snapshot.summaries[element.id]);
}

export async function generateMetadata({ params }: PageProps<"/players/[id]">): Promise<Metadata> {
  const player = findPlayer((await params).id);
  return player ? playerMetadata(player) : playerNotFoundMetadata;
}

/** The set-piece chips: "penalties 1st". */
const SET_PIECE_CHIPS: Record<SetPieceKind, string> = {
  penalties: "penalties",
  freekicks: "free kicks",
  corners: "corners",
};

/** "midfielders", for "7th of midfielders". */
const POSITION_PLURALS: Record<number, string> = { 1: "goalkeepers", 2: "defenders", 3: "midfielders", 4: "forwards" };

export default async function PlayerPage({ params }: PageProps<"/players/[id]">) {
  const player = findPlayer((await params).id);
  if (!player) notFound();
  const snapshot = getSnapshot();
  const s = player.stats;

  const club = buildClubs(snapshot.bootstrap.teams).find((c) => c.code === player.teamCode);
  const positionShort =
    snapshot.bootstrap.element_types.find((t) => t.id === player.positionId)?.singular_name_short ?? player.position;
  // Ties share a place: "7th" means six players in the position have more points.
  const rank =
    1 +
    snapshot.bootstrap.elements.filter((e) => e.element_type === player.positionId && e.total_points > s.total_points).length;
  let season: string | undefined;
  try {
    season = seasonOf(snapshot);
  } catch {
    season = undefined;
  }

  const elite = getEliteStandings();
  const kpis: PlayerKpi[] = [
    ["Points", formatNumber(s.total_points), `${ordinal(rank)} of ${POSITION_PLURALS[player.positionId] ?? "players"}`, "text-brand"],
    [
      "Price",
      formatPrice(player.price),
      s.priceChangeStart === 0 ? "unchanged since GW1" : `${formatPriceChange(s.priceChangeStart)} since GW1`,
    ],
    ["Form", s.form, "last 30 days", getFormColor(s.form)],
    ["Pts / game", s.points_per_game, `${formatNumber(s.starts)} ${s.starts === 1 ? "start" : "starts"}`],
    [
      "Owned",
      `${Number(s.selected_by_percent).toFixed(1)}%`,
      // With the tracked managers' teams fetched: how many of them own the player (/creators/teams/).
      elite ? `${elite.byPlayer.get(player.id)?.owned ?? 0} of ${elite.managers} elite teams` : "of managers",
    ],
    ["xGI", s.expected_goal_involvements, `G+A ${formatNumber(s.goals_scored + s.assists)}`, "text-gold"],
  ];

  return (
    <div className="flex flex-col gap-3 md:gap-4">
      <JsonLd data={breadcrumbJsonLd(["Players", PATHS.players], [player.name, playerPath(player.id)])} />
      <nav aria-label="Breadcrumb" className="flex items-center gap-2.5 font-mono text-xs text-subtle lowercase">
        <IntentLink href={PATHS.players} aria-label="Back to all players" className="icon-btn md:hidden">
          <ArrowLeft className="size-[18px]" aria-hidden />
        </IntentLink>
        <ol className="flex flex-wrap gap-1.5">
          <li>
            <IntentLink href={PATHS.players} className="text-brand hover:underline">
              players
            </IntentLink>
          </li>
          <li aria-hidden>/</li>
          <li>{positionShort}</li>
          <li aria-hidden>/</li>
          <li>
            {club ? (
              <Link href={club.path} prefetch={false} className="hover:underline">
                {player.teamName}
              </Link>
            ) : (
              player.teamName
            )}
          </li>
        </ol>
      </nav>

      <div className="flex flex-wrap items-end justify-between gap-3 md:gap-4">
        <div>
          <h1 className="text-[28px] leading-tight font-bold tracking-[-0.02em] md:text-[34px]">{player.name}</h1>
          <ul aria-label="Position, club and set pieces" className="mt-2 flex flex-wrap items-center gap-1.5">
            <li className={cn("chip", getPositionColor(player.positionId))}>
              <abbr title={player.position} className="no-underline">
                {positionShort}
              </abbr>
            </li>
            <li className="chip chip-plain">{player.teamName}</li>
            {player.setPieces.map((d) => (
              <li key={d.kind} className="chip chip-brand">
                {SET_PIECE_CHIPS[d.kind]} {ordinal(d.order)}
              </li>
            ))}
            {player.availability && (
              <li>
                <AvailabilityBadge availability={player.availability} />
              </li>
            )}
          </ul>
          {player.availability?.news && <p className="mt-2 max-w-prose text-sm text-subtle">{player.availability.news}</p>}
        </div>
        <div className="grid w-full grid-cols-2 gap-2 md:flex md:w-auto">
          <Link href={`${PATHS.compare}?${encodeCompareIds([player.id], season)}`} prefetch={false} className="btn">
            Compare
          </Link>
          <Link href={`${PATHS.planner}?${encodeAddLink(player.id, season)}`} prefetch={false} className="btn btn-brand">
            Add to planner
          </Link>
        </div>
      </div>

      <PlayerKpis kpis={kpis} />

      {/* The history goes to this one client component, so it's serialized once. */}
      {player.history.length > 0 && <PlayerCharts packed={packPlayerGameweeks(player.history)} />}

      <PlayerStatGroups values={packPlayerStats(s)} />
    </div>
  );
}
