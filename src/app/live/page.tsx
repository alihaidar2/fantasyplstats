import type { Metadata } from "next";
import Link from "next/link";
import { LiveBoard } from "@/components/features/live/live-board";
import { packLiveRows } from "@/components/features/live/live-table-data";
import { LIVE_PATHS } from "@/components/features/live/shared";
import { Card, Message, md } from "@/components/features/matches/md";
import { squadScript } from "@/components/features/tools/planner-storage";
import { getSnapshot } from "@/lib/data";
import { nextDeadline } from "@/lib/home";
import { pageMetadata } from "@/lib/metadata";
import { PATHS } from "@/lib/site";
import { bonusCheck, buildLivePage } from "@/lib/stats/live";
import { seasonOf } from "@/lib/recap/context";
import { openKickoffs } from "@/lib/stats/live-feed";
import { nearDeadlines } from "@/lib/stats/saved-squad";
import { builtMatchIds, startedGameweeks } from "@/lib/stats/matches";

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
  const { bootstrap, fixtures, generatedAt } = snapshot;
  const page = buildLivePage(snapshot);
  const check = bonusCheck(fixtures);
  const next = bootstrap.events.find((e) => e.is_next)?.id;

  return (
    <div className={md.stack}>
      {/* A saved squad's card holds its room before the first paint. */}
      <script dangerouslySetInnerHTML={{ __html: squadScript(seasonOf(snapshot)) }} />
      <LiveBoard
        season={seasonOf(snapshot)}
        initial={page && { ...page, players: packLiveRows(page.players) }}
        builtAt={generatedAt}
        // The next gameweek too: its first match can kick off before the site is built again.
        kickoffs={openKickoffs(fixtures, [page?.gameweek ?? 0, next ?? 0])}
        matchPages={builtMatchIds(snapshot, [page?.gameweek ?? 0, next ?? 0])}
        gameweekPages={startedGameweeks(bootstrap.events, fixtures).filter((gw) => gw === page?.gameweek)}
        deadlines={nearDeadlines(bootstrap.events)}
        noGameweek={<NoGameweek />}
      />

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
