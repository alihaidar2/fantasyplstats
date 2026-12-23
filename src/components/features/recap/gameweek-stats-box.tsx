import Link from "next/link";
import { Shirt } from "@/components/common/shirt";
import { formatNumber } from "@/components/features/players/player-format";
import type { GameweekStats, PlayerRef } from "@/lib/recap-pages";
import { gameweekPath } from "@/lib/site";

/** A player as a small shirt with their name (linked) and club beside it. */
function Player({ player }: { player: PlayerRef }) {
  return (
    <span className="flex min-w-0 items-center gap-2.5">
      <span className="shirt-tile size-[34px] rounded-[11px]">
        <Shirt club={player.team} size={24} />
      </span>
      <span className="min-w-0 truncate">
        <Link href={player.path} prefetch={false} className="font-[650] underline-offset-[3px] hover:underline">
          {player.name}
        </Link>{" "}
        <span className="text-sm text-subtle">{player.team}</span>
      </span>
    </span>
  );
}

const ROW = "flex min-h-[52px] items-center justify-between gap-3 border-t border-row-line py-2 first:border-t-0";
const LABEL = "text-sm text-subtle";
const FIGURE = "text-[17px] font-extrabold tracking-[-0.03em] whitespace-nowrap";

/** The gameweek's numbers from FPL itself (the snapshot's `events`), shown beside a recap. */
export default function GameweekStatsBox({ stats, className }: { stats: GameweekStats; className?: string }) {
  const mostPlayed = Math.max(1, ...stats.chips.map((c) => c.played));
  return (
    <div className={`panel flex flex-col p-[18px] md:p-6 ${className ?? ""}`}>
      <h2 className="kicker">Gameweek {stats.gameweek} in numbers</h2>
      <dl className="mt-2">
        <div className={ROW}>
          <dt className={LABEL}>Average score</dt>
          <dd className={FIGURE}>{formatNumber(stats.averageScore)} pts</dd>
        </div>
        {stats.highestScore != null && (
          <div className={ROW}>
            <dt className={LABEL}>Highest score</dt>
            <dd className={FIGURE}>{formatNumber(stats.highestScore)} pts</dd>
          </div>
        )}
        {stats.topScorer && (
          <div className={`${ROW} flex-wrap`}>
            <dt className={`${LABEL} w-full`}>Top scorer</dt>
            <dd className="flex min-w-0 flex-1 items-center justify-between gap-3">
              <Player player={stats.topScorer} />
              <span className={FIGURE}>{stats.topScorer.points} pts</span>
            </dd>
          </div>
        )}
        {stats.mostCaptained && (
          <div className={`${ROW} flex-wrap`}>
            <dt className={`${LABEL} w-full`}>Most captained</dt>
            <dd className="flex min-w-0 flex-1">
              <Player player={stats.mostCaptained} />
            </dd>
          </div>
        )}
        {stats.chips.length > 0 && (
          <div className="border-t border-row-line pt-3">
            <dt className={LABEL}>Chips played</dt>
            <dd className="mt-2">
              <ul className="flex flex-col gap-2.5">
                {stats.chips.map((c) => (
                  <li key={c.chip}>
                    <span className="flex items-baseline justify-between gap-3 text-[15px]">
                      <span className="font-[650]">{c.label}</span>
                      <span className="font-[750]">{formatNumber(c.played)}</span>
                    </span>
                    <span className="bar mt-1.5 h-2" aria-hidden>
                      <span className="bg-fg2!" style={{ width: `${Math.max(1.5, (c.played / mostPlayed) * 100)}%` }} />
                    </span>
                  </li>
                ))}
              </ul>
            </dd>
          </div>
        )}
      </dl>
      {/* Stats only exist for a played gameweek of the snapshot's season, which always has a page. */}
      <Link href={gameweekPath(stats.gameweek)} prefetch={false} className="btn mt-5">
        Results and team of the week
      </Link>
    </div>
  );
}
