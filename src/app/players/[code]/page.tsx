import { POS_CLASS } from "@/components/common/pos";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import Link from "next/link";
import { IntentLink } from "@/components/common/intent-link";
import { JsonLd } from "@/components/common/json-ld";
import { Shirt } from "@/components/common/shirt";
import PlayerCharts from "@/components/features/players/player-charts";
import { PlayerFixtures, PlayerKpis, PlayerStatGroups } from "@/components/features/players/player-figures";
import { packPlayerStats, type PlayerFixture, type PlayerKpi } from "@/components/features/players/player-stat-groups";
import {
  formatNumber,
  formatPrice,
  ordinal,
} from "@/components/features/players/player-format";
import { WatchPlayerButton } from "@/components/features/watchlist/watch-button";
import { getEliteStandings, getOpinions, getProvenOwnership, getSnapshot } from "@/lib/data";
import { AVAILABILITY_LABELS, buildPlayerDetail, packPlayerGameweeks, type PlayerDetail, type SetPieceKind } from "@/lib/fpl";
import type { Snapshot } from "@/lib/fpl/snapshot-schema";
import { seasonOf } from "@/lib/recap/context";
import { PATHS, playerPath } from "@/lib/site";
import { encodeAddLink, encodeCompareIds } from "@/lib/stats/tools";
import { buildClubs } from "@/lib/stats/teams";
import { breadcrumbJsonLd } from "@/lib/structured-data";
import { playerMetadata, playerNotFoundMetadata } from "@/lib/metadata";
import { playerExpected } from "@/lib/projection-pages";
import { Band } from "@/components/layout/band";

// Every player page is generated at build time; unknown codes are a 404.
export const dynamicParams = false;

// There is one of these pages per player (~700), each written to out/ several
// times: the markup leans on a few classes (the shared ones in globals.css and
// the page's own in src/app/player-page.css) rather than long utility lists,
// and the figures go to client components as short lists of values
// (player-figures.tsx), because rendered elements take about ten times the
// space in each page's payloads.

export function generateStaticParams() {
  const players = getSnapshot().bootstrap.elements.filter((e) => e.code > 0);
  if (players.length === 0) throw new Error("The FPL snapshot has no player codes, which player pages are named by. Run `npm run fetch`.");
  return players.map((e) => ({ code: String(e.code) }));
}

/** By `code`, which stays with a player for good; FPL gives his `id` to someone else next season. */
function findPlayer(code: string): PlayerDetail | null {
  const snapshot = getSnapshot();
  const element = snapshot.bootstrap.elements.find((e) => e.code > 0 && String(e.code) === code);
  if (!element) return null;
  return buildPlayerDetail(snapshot.bootstrap, element, snapshot.summaries[element.id]);
}

export async function generateMetadata({ params }: PageProps<"/players/[code]">): Promise<Metadata> {
  const player = findPlayer((await params).code);
  return player ? playerMetadata(player) : playerNotFoundMetadata;
}

/** The set-piece chips: "Penalties 1st". */
const SET_PIECE_CHIPS: Record<SetPieceKind, string> = {
  penalties: "Penalties",
  freekicks: "Free kicks",
  corners: "Corners",
};

/** "midfielders", for "7th of 240 midfielders". */
const POSITION_PLURALS: Record<number, string> = { 1: "goalkeepers", 2: "defenders", 3: "midfielders", 4: "forwards" };

/** The pos-* class (globals.css) by FPL's element_type; none for a manager (type 5). */

const FIXTURE_DATE = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: "Europe/London" });

/**
 * A club's next six fixtures from the next deadline on, in kickoff order: a
 * double gameweek gives two of them, a blank none. Empty once the season's
 * last deadline has passed.
 */
function nextFixtures({ bootstrap, fixtures }: Snapshot, teamId: number): PlayerFixture[] {
  const next = bootstrap.events.find((e) => e.is_next)?.id;
  if (next === undefined) return [];
  const short = new Map(bootstrap.teams.map((t) => [t.id, t.short_name]));
  return fixtures
    .filter((f) => f.event !== null && f.event >= next && !f.finished && (f.team_h === teamId || f.team_a === teamId))
    .sort((a, b) => a.event! - b.event! || (a.kickoff_time ?? "").localeCompare(b.kickoff_time ?? "") || a.id - b.id)
    .slice(0, 6)
    .map((f): PlayerFixture => {
      const home = f.team_h === teamId;
      const fixture: PlayerFixture = [
        f.event!,
        short.get(home ? f.team_a : f.team_h) ?? "?",
        home ? 1 : 0,
        home ? f.team_h_difficulty : f.team_a_difficulty,
      ];
      if (f.kickoff_time) fixture.push(FIXTURE_DATE.format(new Date(f.kickoff_time)));
      return fixture;
    });
}

export default async function PlayerPage({ params }: PageProps<"/players/[code]">) {
  const player = findPlayer((await params).code);
  if (!player) notFound();
  const snapshot = getSnapshot();
  const s = player.stats;

  const club = buildClubs(snapshot.bootstrap.teams).find((c) => c.code === player.teamCode);
  const positionShort =
    snapshot.bootstrap.element_types.find((t) => t.id === player.positionId)?.singular_name_short ?? player.position;
  const inPosition = snapshot.bootstrap.elements.filter((e) => e.element_type === player.positionId);
  // Ties share a place: "7th" means six players in the position have more points.
  const rank = 1 + inPosition.filter((e) => e.total_points > s.total_points).length;
  const seasonStarted = snapshot.fixtures.some((f) => f.started);
  let season: string | undefined;
  try {
    season = seasonOf(snapshot);
  } catch {
    season = undefined;
  }

  const elite = getEliteStandings();
  const eliteOwned = elite ? (elite.byPlayer.get(player.id)?.owned ?? 0) : 0;
  const proven = getProvenOwnership();
  const goalsAndAssists = s.goals_scored + s.assists;
  const kpis: PlayerKpi[] = [
    ["Points", formatNumber(s.total_points), !seasonStarted ? "no matches yet this season" : `${ordinal(rank)} of ${inPosition.length} ${POSITION_PLURALS[player.positionId] ?? "players"}`],
    s.priceChangeStart === 0
      ? ["Price", formatPrice(player.price), "unchanged since GW1"]
      : [
          "Price",
          formatPrice(player.price),
          " since GW1",
          `${s.priceChangeStart > 0 ? "▲" : "▼"} ${formatPrice(Math.abs(s.priceChangeStart))}`,
          s.priceChangeStart > 0 ? "up" : "dn",
        ],
    ["Form", s.form, "last 30 days"],
    ["Per game", s.points_per_game, `points, ${formatNumber(s.starts)} ${s.starts === 1 ? "start" : "starts"}`],
    [
      "Owned by",
      `${Number(s.selected_by_percent).toFixed(1)}%`,
      // With the tracked managers' teams fetched: how many of them own the player (/creators/teams/).
      elite ? `${eliteOwned} of ${elite.managers} elite teams` : "of all managers",
    ],
    ["xGI", s.expected_goal_involvements, `${formatNumber(goalsAndAssists)} ${goalsAndAssists === 1 ? "goal or assist" : "goals and assists"}`],
  ];
  const fixtures = club ? nextFixtures(snapshot, club.id) : [];
  const availability = player.availability;
  // The model's figures for the next gameweek (docs/projections.md), from the run the build already makes; absent for a player it didn't project.
  const xp = playerExpected(snapshot).get(player.id);

  return (
    <div className="pp">
      <JsonLd data={breadcrumbJsonLd(["Players", PATHS.players], [player.name, playerPath(player)])} />
      <Band
        overlap
        title={player.name}
        crumb={
          <nav aria-label="Breadcrumb">
            <ol>
              <li>
                <IntentLink href={PATHS.players}>Players</IntentLink>
              </li>
              <li>{player.position}</li>
              <li>
                {club ? (
                  <Link href={club.path} prefetch={false}>
                    {player.teamName}
                  </Link>
                ) : (
                  player.teamName
                )}
              </li>
            </ol>
          </nav>
        }
        actions={
          <>
            <Link href={`${PATHS.planner}?${encodeAddLink(player.id, season)}`} prefetch={false} className="btn btn-brand">
              Add to planner
            </Link>
            <Link href={`${PATHS.compare}?${encodeCompareIds([player.id], season)}`} prefetch={false} className="btn">
              Compare
            </Link>
            {season && (
              <WatchPlayerButton
                p={availability ? [player.code, player.name, Math.round(player.price * 10), availability.status, availability.chance] : [player.code, player.name, Math.round(player.price * 10)]}
                season={season}
              />
            )}
          </>
        }
        aside={(fixtures.length > 0 || xp) && <PlayerFixtures fixtures={fixtures} xp={xp} opinions={getOpinions()?.lines.get(player.id)} />}
      >
        {/* The shirt is decoration: the club is named in the breadcrumb and the chips. */}
        <span className={`tile ${POS_CLASS[player.positionId] ?? ""}`}>
          <abbr title={player.position} className="pos">
            {positionShort}
          </abbr>
          {club && <Shirt club={club.shortName} size={112} />}
        </span>
        <ul aria-label="Club, set pieces and availability" className="tags">
          <li className="chip">{player.teamName}</li>
          {player.setPieces.map((d) => (
            <li key={d.kind} className="chip">
              {`${SET_PIECE_CHIPS[d.kind]} ${ordinal(d.order)}`}
            </li>
          ))}
          {availability && (
            <li className="chip">
              {/* Never colour alone: "?" while there's a chance of playing, "!" when ruled out. */}
              <b aria-hidden>{availability.status === "doubtful" || (availability.chance ?? 0) > 0 ? "?" : "!"}</b>
              {AVAILABILITY_LABELS[availability.status]}
              {availability.chance !== null && `, ${availability.chance}% chance of playing`}
            </li>
          )}
        </ul>
        {availability?.news && <p className="lead">{availability.news}</p>}
      </Band>

      <PlayerKpis kpis={kpis} />

      {/* The history goes to this one client component, so it's serialized once. */}
      {player.history.length > 0 && (
        <PlayerCharts
          packed={packPlayerGameweeks(player.history)}
          position={player.positionId}
          owned={elite ? [eliteOwned, elite.managers, Number(s.selected_by_percent)] : undefined}
          {...(proven && { proven: [proven.teams, proven.percent.get(player.id) ?? 0] as const })}
        />
      )}

      <PlayerStatGroups values={packPlayerStats(s)} />
    </div>
  );
}
