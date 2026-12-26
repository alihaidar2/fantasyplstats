import { POS_CLASS } from "@/components/common/pos";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { JsonLd } from "@/components/common/json-ld";
import { PROSE_LINK_CLASS } from "@/components/common/styles";
import { Shirt } from "@/components/common/shirt";
import { Card, Fx, FxKey, Strip, Wdl, fdr, md, type Figure } from "@/components/features/matches/md";
import { AvailabilityFlag } from "@/components/common/availability-flag";
import { formatNumber, formatPrice, formatSigned } from "@/components/features/players/player-format";
import { FormGuide } from "@/components/features/teams/team-bits";
import { getSnapshot } from "@/lib/data";
import { AVERAGE_RULE } from "@/lib/fpl/transforms";
import { seasonOf } from "@/lib/recap/context";
import { pageMetadata } from "@/lib/metadata";
import { gameweekPath, matchPath, PATHS, playerPath } from "@/lib/site";
import {
  buildClubPage,
  buildClubs,
  buildLeagueTable,
  clubDescription,
  concededVsExpected,
  describeResult,
  FIXTURE_STRIP_LENGTH,
  formatMatchDate,
  positionLabel,
  TEAMS_PATH,
  XGC_UNAVAILABLE_LABELS,
  type ClubPage,
  type ClubRecord,
} from "@/lib/stats/teams";
import { breadcrumbJsonLd } from "@/lib/structured-data";
import { Band } from "@/components/layout/band";

// Every club page is generated at build time; any other slug is a 404.
export const dynamicParams = false;

export function generateStaticParams() {
  return buildClubs(getSnapshot().bootstrap.teams).map((c) => ({ slug: c.slug }));
}

let table: ReturnType<typeof buildLeagueTable> | undefined;

function findPage(slug: string): ClubPage | null {
  const snapshot = getSnapshot();
  table ??= buildLeagueTable(snapshot);
  return buildClubPage(snapshot, slug, table);
}

export async function generateMetadata({ params }: PageProps<"/teams/[slug]">): Promise<Metadata> {
  const page = findPage((await params).slug);
  if (!page) return { title: "Club not found", robots: { index: false } };
  return pageMetadata({
    title: `${page.club.fullName} FPL stats: results, fixtures and top players`,
    description: clubDescription(page),
    path: page.club.path,
  });
}

// There are 20 of these pages and each is written several times over, so rows
// carry no classes: lists and tables are styled from their container
// (md.module.css), and links to clubs, matches and players are plain <a> tags.


const EmptyNote = ({ children }: Readonly<{ children: React.ReactNode }>) => <p className={md.note}>{children}</p>;

/** The club's shirt and its opponent's name, linking to the opponent's page. */
function Opponent({ club }: Readonly<{ club: { name: string; shortName: string; path: string } }>) {
  return (
    <>
      <Shirt club={club.shortName} />
      <a href={club.path}>{club.name}</a>
    </>
  );
}

function SplitTable({ home, away }: Readonly<{ home: ClubRecord; away: ClubRecord }>) {
  const rows: [string, ClubRecord][] = [
    ["Home", home],
    ["Away", away],
  ];
  return (
    <table className={md.table}>
      <caption className="sr-only">Home and away record</caption>
      <thead>
        <tr>
          <th scope="col">
            <span className="sr-only">Venue</span>
          </th>
          <th scope="col"><abbr title="Played">P</abbr></th>
          <th scope="col"><abbr title="Won">W</abbr></th>
          <th scope="col"><abbr title="Drawn">D</abbr></th>
          <th scope="col"><abbr title="Lost">L</abbr></th>
          <th scope="col"><abbr title="Goals for">GF</abbr></th>
          <th scope="col"><abbr title="Goals against">GA</abbr></th>
          <th scope="col"><abbr title="Clean sheets">CS</abbr></th>
          <th scope="col"><abbr title="Points">Pts</abbr></th>
        </tr>
      </thead>
      <tbody>
        {rows.map(([label, r]) => (
          <tr key={label}>
            <th scope="row">{label}</th>
            <td>{r.played}</td>
            <td>{r.won}</td>
            <td>{r.drawn}</td>
            <td>{r.lost}</td>
            <td>{r.goalsFor}</td>
            <td>{r.goalsAgainst}</td>
            <td>{r.cleanSheets}</td>
            <td className="strong">{r.points}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** "2026-27", for links to matches and gameweeks. */
const season = () => seasonOf(getSnapshot());

function Results({ page }: Readonly<{ page: ClubPage }>) {
  if (page.results.length === 0) return <EmptyNote>No results yet this season.</EmptyNote>;
  const provisional = page.results.some((r) => r.provisional);
  return (
    <>
      <ul className={md.rows}>
        {page.results.map((r) => (
          <li key={r.fixtureId}>
            <Wdl outcome={r.outcome} />
            <span>
              <Opponent club={r.opponent} />
              {r.home ? "home" : "away"}
              <small>
                {r.gameweek ? <a href={gameweekPath(season(), r.gameweek)}>Gameweek {r.gameweek}</a> : "No gameweek"} ·{" "}
                {formatMatchDate(r.kickoff)}
              </small>
            </span>
            <a href={matchPath(season(), r.fixtureId)} title="Match stats">
              {r.goalsFor}–{r.goalsAgainst}
              {r.provisional && <span title="Full time; FPL hasn't confirmed the result yet">*</span>}
              <span className="sr-only">
                {" "}
                ({describeResult(r)}; match stats)
              </span>
            </a>
          </li>
        ))}
      </ul>
      {provisional && <p className={`mt-2 ${md.note}`}>* Full time; FPL hasn&apos;t confirmed the result yet.</p>}
    </>
  );
}

function TopPlayers({ page }: Readonly<{ page: ClubPage }>) {
  if (page.topPlayers.length === 0) return <EmptyNote>No players listed for this club yet.</EmptyNote>;
  return (
    <div>
      <table className={`${md.table} ${md.squad}`}>
        <caption className="sr-only">{page.club.fullName}&apos;s top FPL players by total points</caption>
        <thead>
          <tr>
            <th scope="col">Player</th>
            <th scope="col"><abbr title="Position">Pos</abbr></th>
            <th scope="col"><abbr title="Total points">Pts</abbr></th>
            <th scope="col">Form</th>
            <th scope="col">Price</th>
            <th scope="col"><abbr title="Share of FPL managers who own the player">Owned by</abbr></th>
          </tr>
        </thead>
        <tbody>
          {page.topPlayers.map((p) => (
            <tr key={p.id}>
              <th scope="row">
                <a href={playerPath(p)} title={p.fullName}>
                  {p.name}
                </a>{" "}
                <AvailabilityFlag availability={p.availability} />
              </th>
              <td>
                <span className={`pos ${POS_CLASS[p.positionId] ?? ""}`}>{p.position}</span>
              </td>
              <td>{p.totalPoints}</td>
              <td>{formatNumber(p.form, 1)}</td>
              <td>{formatPrice(p.price)}</td>
              <td>{formatNumber(p.selectedByPercent, 1)}%</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** The rest of the squad as links: few pages lead to a player who hardly plays, so the club's does. */
function OtherPlayers({ groups }: Readonly<{ groups: ClubPage["otherPlayers"] }>) {
  return (
    <dl className={md.others}>
      {groups.map(({ position, players }) => (
        <div key={position}>
          <dt>{position}</dt>
          {players.map((p) => (
            <dd key={p.code}>
              <a href={playerPath(p)}>{p.name}</a>
              {p.gone && " (left or on loan)"}
            </dd>
          ))}
        </div>
      ))}
    </dl>
  );
}

function RemainingFixtures({ page }: Readonly<{ page: ClubPage }>) {
  return (
    <ul className={`${md.rows} ${md.cols}`}>
      {page.upcoming.map((f) => (
        <li key={f.fixtureId}>
          <i>{f.gameweek ?? <abbr title="Postponed; not yet rescheduled">TBC</abbr>}</i>
          <span>
            <Opponent club={f.opponent} />
            {f.home ? "home" : "away"}
            <small>{formatMatchDate(f.kickoff)}</small>
          </span>
          <b className={`${md.diff} ${fdr(f.difficulty)}`} title={`Difficulty ${f.difficulty}`}>
            <span className="sr-only">difficulty </span>
            {f.difficulty}
          </b>
        </li>
      ))}
    </ul>
  );
}

/** The band's "one main thing": the next six gameweeks as difficulty cells, on a white card. */
function NextFixtures({ page }: Readonly<{ page: ClubPage }>) {
  const weeks = page.nextWeeks.slice(0, FIXTURE_STRIP_LENGTH);
  return (
    <section aria-labelledby="next-fixtures" className={`panel ${md.oncard}`}>
      <h2 id="next-fixtures" className="kicker">
        {weeks.length > 1 ? `Next ${weeks.length} gameweeks` : weeks.length === 1 ? "Next fixture" : "Next fixtures"}
      </h2>
      {weeks.length > 0 ? (
        <>
          <ol className="fx-weeks sm:grid-cols-6">
            {weeks.map((w) => (
              <li key={w.gameweek}>
                <small>
                  <b>GW{w.gameweek}</b>
                  {w.fixtures.length === 1 ? formatMatchDate(w.fixtures[0].kickoff) : w.fixtures.length ? "Twice" : "No match"}
                </small>
                <Fx
                  week={w.fixtures.map((f) => ({ opponent: f.opponent.shortName, home: f.home, difficulty: f.difficulty }))}
                />
              </li>
            ))}
          </ol>
          <div className="mt-3">
            <FxKey>
              {page.nextWeeksDifficulty !== null && <span>Average {formatNumber(page.nextWeeksDifficulty, 1)}</span>}
            </FxKey>
            {page.nextWeeksDifficulty !== null && <p className={md.note}>{AVERAGE_RULE}.</p>}
          </div>
        </>
      ) : page.upcoming.length > 0 ? (
        <EmptyNote>The remaining fixtures haven&apos;t been given a gameweek yet.</EmptyNote>
      ) : (
        <EmptyNote>No fixtures left this season.</EmptyNote>
      )}
    </section>
  );
}

function figures(page: ClubPage): Figure[] {
  const { row } = page;
  return [
    { label: "Position", value: `${row.position}${row.shared ? "=" : ""}`, note: `of ${page.clubs}` },
    { label: "Points", value: row.points, note: `W${row.won} D${row.drawn} L${row.lost}` },
    { label: "Goals for", value: row.goalsFor, note: `${formatNumber(row.goalsFor / row.played, 1)} a game` },
    {
      label: "Goals against",
      value: row.goalsAgainst,
      note: `${formatNumber(row.goalsAgainst / row.played, 1)} a game, GD ${formatSigned(row.goalDifference)}`,
    },
    {
      label: "Clean sheets",
      value: row.cleanSheets,
      note: `in ${row.played} ${row.played === 1 ? "game" : "games"}`,
    },
    {
      label: <abbr title="Expected goals conceded">xGC</abbr>,
      value: row.xgc.available ? formatNumber(row.xgc.value, 1) : "—",
      note: row.xgc.available
        ? `Conceded ${concededVsExpected(row.goalsAgainst, row.xgc.value)}`
        : XGC_UNAVAILABLE_LABELS[row.xgc.reason],
    },
  ];
}

export default async function ClubPageView({ params }: PageProps<"/teams/[slug]">) {
  const page = findPage((await params).slug);
  if (!page) notFound();
  const { club, row } = page;
  const played = row.played > 0;

  return (
    <div className={md.stack}>
      <JsonLd data={breadcrumbJsonLd(["Clubs", TEAMS_PATH], [club.fullName, club.path])} />
      <Band
        overlap={played}
        title={
          <span className="flex items-center gap-3 md:gap-5">
            <Shirt club={club.shortName} size={72} />
            {club.fullName}
          </span>
        }
        long={club.fullName.length > 14}
        crumb={
          <Link href={TEAMS_PATH} className="inline-flex items-center gap-1">
            <ArrowLeft className="h-4 w-4" aria-hidden />
            Premier League table
          </Link>
        }
        actions={
          <Link href={PATHS.fixtures} className="btn">
            Every club&apos;s fixtures
          </Link>
        }
        aside={<NextFixtures page={page} />}
      >
        <p className="lead flex flex-wrap items-center gap-x-3 gap-y-2">
          {played ? (
            <>
              <span>
                {positionLabel(row)} of {page.clubs} · {row.points} pts
              </span>
              <FormGuide form={row.form} onBand />
            </>
          ) : (
            <span>No results yet this season</span>
          )}
        </p>
      </Band>

      {played && <Strip label={`${club.name} in numbers`} figures={figures(page)} />}

      {page.inProgress.length > 0 && (
        <p className={`panel ${md.notice}`}>
          <span>
            {page.inProgress.map((m) => (
              <span key={m.fixtureId} className="block">
                In progress at the last update: {m.home ? "home to" : "away at"} {m.opponent.name}
                {m.goalsFor !== null && m.goalsAgainst !== null ? `, ${m.goalsFor}–${m.goalsAgainst}` : ""}. Not
                counted until full time.{" "}
                <a href={matchPath(season(), m.fixtureId)} className={PROSE_LINK_CLASS}>
                  Live match stats
                </a>
              </span>
            ))}
          </span>
        </p>
      )}

      <div className="grid gap-3.5 md:gap-[18px] lg:grid-cols-2 lg:items-start">
        <Card id="results" title="Results" note={played ? "Newest first" : undefined}>
          <Results page={page} />
        </Card>
        <div className="grid min-w-0 gap-3.5 md:gap-[18px]">
          <Card id="home-away" title="Home and away">
            {played ? <SplitTable home={page.home} away={page.away} /> : <EmptyNote>No results yet this season.</EmptyNote>}
          </Card>
          <Card
            id="top-players"
            title="Top FPL players"
            note={played ? "By total FPL points this season" : "By price, until the season's first points"}
          >
            <TopPlayers page={page} />
          </Card>
        </div>
      </div>

      {page.otherPlayers.length > 0 && (
        <Card id="other-players" title="The rest of the squad">
          <OtherPlayers groups={page.otherPlayers} />
        </Card>
      )}

      {page.upcoming.length > 0 && (
        <Card id="all-fixtures" title="All remaining fixtures" note={`${page.upcoming.length} to play, with FPL's difficulty from 1 (easiest) to 5`}>
          <RemainingFixtures page={page} />
        </Card>
      )}
    </div>
  );
}
