import type { Metadata } from "next";
import Link from "next/link";
import { Shirt } from "@/components/common/shirt";
import { LivePlayersTable } from "@/components/features/live/live-players-table";
import { packLiveRows } from "@/components/features/live/live-table-data";
import { MatchCard } from "@/components/features/live/match-card";
import { Freshness, LIVE_PATHS, PlayerLink } from "@/components/features/live/shared";
import { Card, Group, Message, Strip, md, type Figure } from "@/components/features/matches/md";
import { getSnapshot } from "@/lib/data";
import { nextDeadline } from "@/lib/home";
import { pageMetadata } from "@/lib/metadata";
import { gameweekPath, PATHS } from "@/lib/site";
import { bonusCheck, buildLivePage, dayPointsLabel, type LiveDay, type LivePage } from "@/lib/stats/live";
import { startedGameweeks } from "@/lib/stats/matches";
import { Band } from "@/components/layout/band";

const TOP_SCORERS = 10;

export function generateMetadata(): Metadata {
  const page = buildLivePage(getSnapshot());
  return pageMetadata({
    title: page ? `FPL live points: Gameweek ${page.gameweek}` : "FPL live gameweek points",
    description: page
      ? `Fantasy Premier League Gameweek ${page.gameweek} live points: top scorers so far, provisional bonus from BPS in every match, and every player's points, minutes, goals, assists and BPS.`
      : "Fantasy Premier League live gameweek points with provisional bonus from BPS, updated through every match day.",
    path: LIVE_PATHS.live,
  });
}

function DayStatus({ status }: Readonly<{ status: LiveDay["status"] }>) {
  if (!status) return null;
  return (
    <span className="flex flex-wrap gap-2">
      <span className="pill">{dayPointsLabel(status.points)}</span>
      <span className="pill">{status.bonus_added ? "Bonus added" : "Bonus not added yet"}</span>
    </span>
  );
}

function summary(page: LivePage): Figure[] {
  const { counts } = page;
  return [
    { label: "Confirmed", value: counts.confirmed, note: "matches" },
    { label: "Full time", value: counts.finished, note: "provisional" },
    { label: "Live", value: counts.live, note: "being played" },
    { label: "To play", value: counts.upcoming, note: "matches" },
    { label: "Goals", value: page.goals, note: "so far" },
  ];
}

const POSITION_CLASS: Record<number, string> = { 1: "pos-gk", 2: "pos-def", 3: "pos-mid", 4: "pos-fwd" };

function TopScorers({ page }: Readonly<{ page: LivePage }>) {
  const top = page.players.slice(0, TOP_SCORERS);
  return (
    <Card id="top-scorers" title="Top scorers so far">
      <ol className={md.top}>
        {top.map((p, i) => (
          <li key={p.id} className={POSITION_CLASS[p.positionId]}>
            <span>{i + 1}</span>
            <span className="shirt-tile">
              <Shirt club={p.team} size={28} />
            </span>
            <span>
              <PlayerLink id={p.id} name={p.name} />
              <small>
                {p.team} · {p.position}
                {p.provisionalBonus > 0 && ` · incl. ${p.provisionalBonus} provisional bonus`}
              </small>
            </span>
            <span>
              {p.projected}
              <small>pts</small>
            </span>
          </li>
        ))}
      </ol>
    </Card>
  );
}

function NoGameweek() {
  const deadline = nextDeadline(getSnapshot().bootstrap.events);
  return (
    <Message title="No gameweek is in progress.">
      <p>
        {deadline ? (
          <>
            Live points start once Gameweek {deadline.gameweek} kicks off (deadline{" "}
            <time dateTime={deadline.time}>{deadline.label}</time>).
          </>
        ) : (
          "The season is over. Live points return when the next season starts."
        )}
      </p>
      <p className="mt-4 flex flex-wrap gap-3">
        <Link href={PATHS.fixtures} className="btn">
          Fixture difficulty
        </Link>
        <Link href={LIVE_PATHS.points} className="btn">
          How FPL points work
        </Link>
      </p>
    </Message>
  );
}

export default function LivePointsPage() {
  const snapshot = getSnapshot();
  const page = buildLivePage(snapshot);
  const started = page ? page.matches.length - page.counts.upcoming : 0;
  const hasProvisional = page?.players.some((p) => p.provisionalBonus > 0) ?? false;
  const check = bonusCheck(snapshot.fixtures);

  return (
    <div className={md.stack}>
      <Band
        title="Live gameweek points"
        crumb={
          page &&
          (startedGameweeks(snapshot.bootstrap.events, snapshot.fixtures).includes(page.gameweek) ? (
            <Link href={gameweekPath(page.gameweek)}>Gameweek {page.gameweek}</Link>
          ) : (
            `Gameweek ${page.gameweek}`
          ))
        }
        lead={
          <>
            Every player&apos;s points so far, with provisional bonus worked out from each match&apos;s BPS until FPL
            adds the real thing. New to the scoring? <Link href={LIVE_PATHS.points}>See how FPL points work</Link>.
          </>
        }
        aside={
          <div className={md.turf}>
            <Freshness generatedAt={snapshot.generatedAt} />
          </div>
        }
      />

      {!page ? (
        <NoGameweek />
      ) : (
        <>
          <Strip label={`Gameweek ${page.gameweek} so far`} figures={summary(page)} lift />

          {started === 0 && (
            <Message title={`Gameweek ${page.gameweek} hasn't kicked off yet.`}>
              {page.matches[0]?.kickoff && (
                <>
                  The first match is {page.matches[0].label} on {page.days[0].label} at {page.matches[0].kickoffLabel}{" "}
                  UK time.{" "}
                </>
              )}
              Points appear here after the next update once it starts.
            </Message>
          )}

          {started > 0 && page.players.length > 0 && (
            <div className="grid gap-3.5 md:gap-[18px] lg:grid-cols-[23rem_minmax(0,1fr)] lg:items-start">
              <TopScorers page={page} />
              <Card id="all-players" title="Every player who has played">
                <LivePlayersTable
                  rows={packLiveRows(page.players)}
                  matches={page.matches.filter((m) => m.state !== "upcoming").map((m) => ({ id: m.id, label: m.label }))}
                  hasProvisional={hasProvisional}
                />
                {hasProvisional && (
                  <p className={`mt-3 ${md.note}`}>
                    * includes provisional bonus. Proj. is FPL&apos;s live points plus provisional bonus; Pts is
                    FPL&apos;s figure, which only includes bonus once FPL adds it.
                  </p>
                )}
              </Card>
            </div>
          )}

          <Group id="matches" title="Matches">
            <div className="flex flex-col gap-7">
              {page.days.map((day) => (
                <section key={day.date ?? "tbc"} aria-labelledby={`day-${day.date ?? "tbc"}`}>
                  <div className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-2">
                    <h3 id={`day-${day.date ?? "tbc"}`} className="text-[19px] font-[750] tracking-[-0.02em]">
                      {day.label}
                    </h3>
                    <DayStatus status={day.status} />
                  </div>
                  <div className="grid gap-3.5 sm:grid-cols-2 md:gap-[18px] xl:grid-cols-3">
                    {day.matches.map((m) => (
                      <MatchCard key={m.id} match={m} />
                    ))}
                  </div>
                </section>
              ))}
            </div>
          </Group>
        </>
      )}

      <Card id="about-bonus" title="How provisional bonus works" className="mt-2">
        <div className="max-w-prose space-y-3 text-base leading-normal text-fg2">
          <p>
            In each match, the three players with the highest BPS (bonus points system) score get 3, 2 and 1 bonus
            points. Tied players share the higher award and the next player drops down: two players tied on top both
            get 3 and the next gets 1; a tie for second gives 3, 2 and 2; a tie for third gives 3, 2, 1 and 1.
          </p>
          <p>
            Until FPL adds a match&apos;s bonus (usually about an hour after full time), this page works it out from the
            BPS so far, so it can change while a match is being played.
            {check.matches > 0 && (
              <>
                {" "}
                Checked against every confirmed match this season: it gives exactly FPL&apos;s bonus in {check.agree} of{" "}
                {check.matches}.
              </>
            )}
          </p>
          <p>
            Match states come from FPL: <strong>live</strong> once kicked off, <strong>full time, provisional</strong>{" "}
            at the final whistle, and <strong>confirmed</strong> once FPL has confirmed the result and bonus. The
            labels beside each day are FPL&apos;s own status for that day&apos;s points and bonus.
          </p>
        </div>
      </Card>
    </div>
  );
}
