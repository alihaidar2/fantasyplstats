import type { Metadata } from "next";
import { notFound } from "next/navigation";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { AvailabilityBadge } from "@/components/features/players/availability-badge";
import PlayerCharts from "@/components/features/players/player-charts";
import {
  formatNumber,
  formatPrice,
  formatPriceChange,
  formatSigned,
  ordinal,
} from "@/components/features/players/player-format";
import { getFormColor, getPositionColor } from "@/hooks/use-player-utils";
import { getEliteStandings, getSnapshot } from "@/lib/data";
import { buildPlayerDetail, packPlayerGameweeks, type PlayerDetail, type SetPieceKind } from "@/lib/fpl";
import { seasonOf } from "@/lib/recap/context";
import { PATHS } from "@/lib/site";
import { encodeAddLink, encodeCompareIds } from "@/lib/stats/tools";
import { buildClubs } from "@/lib/stats/teams";
import { playerMetadata, playerNotFoundMetadata } from "@/lib/metadata";
import { cn } from "@/lib/utils";

// Every player page is generated at build time; unknown ids are a 404.
export const dynamicParams = false;

// There is one of these pages per player (~700), each written to out/ several
// times: the markup leans on the shared classes in globals.css (kpi, chip,
// stats, panel) rather than long utility lists.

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

type Row = [label: React.ReactNode, value: React.ReactNode];

function Group({ title, rows }: { title: string; rows: Row[] }) {
  return (
    <section className="panel px-4 py-3.5 md:px-5 md:py-[18px]">
      <h2 className="kicker">{title}</h2>
      <dl className="stats mt-1.5 grid grid-cols-2 gap-x-4 md:mt-2.5 md:grid-cols-1">
        {rows.map(([label, value], i) => (
          <div key={i}>
            <dt>{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

const Abbr = ({ title, children }: { title: string; children: string }) => (
  <abbr title={title} className="no-underline">
    {children}
  </abbr>
);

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
  const kpis: { label: string; value: React.ReactNode; note: string; className?: string }[] = [
    {
      label: "Points",
      value: formatNumber(s.total_points),
      note: `${ordinal(rank)} of ${POSITION_PLURALS[player.positionId] ?? "players"}`,
      className: "text-brand",
    },
    {
      label: "Price",
      value: formatPrice(player.price),
      note: s.priceChangeStart === 0 ? "unchanged since GW1" : `${formatPriceChange(s.priceChangeStart)} since GW1`,
    },
    { label: "Form", value: s.form, note: "last 30 days", className: getFormColor(s.form) },
    { label: "Pts / game", value: s.points_per_game, note: `${formatNumber(s.starts)} ${s.starts === 1 ? "start" : "starts"}` },
    {
      label: "Owned",
      value: `${Number(s.selected_by_percent).toFixed(1)}%`,
      // With the tracked managers' teams fetched: how many of them own the player (/creators/teams/).
      note: elite ? `${elite.byPlayer.get(player.id)?.owned ?? 0} of ${elite.managers} elite teams` : "of managers",
    },
    {
      label: "xGI",
      value: s.expected_goal_involvements,
      note: `G+A ${formatNumber(s.goals_scored + s.assists)}`,
      className: "text-gold",
    },
  ];

  const groups: { title: string; rows: Row[] }[] = [
    {
      title: "Attack",
      rows: [
        ["Goals", s.goals_scored],
        ["Assists", s.assists],
        [<Abbr key="xg" title="Expected goals">xG</Abbr>, s.expected_goals],
        [<Abbr key="xa" title="Expected assists">xA</Abbr>, s.expected_assists],
        [<Abbr key="xgi" title="Expected goal involvements">xGI</Abbr>, s.expected_goal_involvements],
        [<>Goals − <Abbr title="expected goals">xG</Abbr></>, formatSigned(s.goalsMinusXg, 2)],
      ],
    },
    {
      title: "Defence",
      rows: [
        ["Clean sheets", s.clean_sheets],
        ["Conceded", s.goals_conceded],
        [<Abbr key="xgc" title="Expected goals conceded">xGC</Abbr>, s.expected_goals_conceded],
        ["Saves", s.saves],
        ["Def. contribution", s.defensive_contribution],
        ["Def. contr. per 90", formatNumber(s.defensive_contribution_per_90, 2)],
      ],
    },
    {
      title: "Bonus and ICT",
      rows: [
        ["Bonus", s.bonus],
        [<Abbr key="bps" title="Bonus points system">BPS</Abbr>, s.bps],
        ["Influence", s.influence],
        ["Creativity", s.creativity],
        ["Threat", s.threat],
        ["ICT index", s.ict_index],
      ],
    },
    {
      title: "Time and cards",
      rows: [
        ["Minutes", formatNumber(s.minutes)],
        ["Starts", s.starts],
        ["Yellow cards", s.yellow_cards],
        ["Red cards", s.red_cards],
        ["Own goals", s.own_goals],
        ["Pens missed", s.penalties_missed],
      ],
    },
  ];

  return (
    <div className="flex flex-col gap-3 md:gap-4">
      <nav aria-label="Breadcrumb" className="flex items-center gap-2.5 font-mono text-xs text-subtle lowercase">
        <Link href={PATHS.players} aria-label="Back to all players" className="icon-btn md:hidden">
          <ArrowLeft className="size-[18px]" aria-hidden />
        </Link>
        <ol className="flex flex-wrap gap-1.5">
          <li>
            <Link href={PATHS.players} className="text-brand hover:underline">
              players
            </Link>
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

      <dl className="grid grid-cols-2 gap-2 md:grid-cols-[repeat(auto-fit,minmax(140px,1fr))] md:gap-2.5">
        {kpis.map((k) => (
          <div key={k.label} className="kpi">
            <dt>{k.label}</dt>
            <dd className={k.className}>{k.value}</dd>
            <dd>{k.note}</dd>
          </div>
        ))}
      </dl>

      {/* The history goes to this one client component, so it's serialized once. */}
      {player.history.length > 0 && <PlayerCharts packed={packPlayerGameweeks(player.history)} />}

      <div className="grid gap-3 md:grid-cols-[repeat(auto-fit,minmax(230px,1fr))] md:gap-4">
        {groups.map((g) => (
          <Group key={g.title} {...g} />
        ))}
      </div>
    </div>
  );
}
