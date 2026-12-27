// The home page's pieces that are drawn by the build and, while a gameweek is
// on, by the browser too (live-top.tsx). No hooks, and no `cn`: with it the
// page would load its class merging.

import Link from "next/link";
import { IntentLink } from "@/components/common/intent-link";
import { LocalDeadline } from "@/components/common/local-time";
import { Shirt } from "@/components/common/shirt";
import { formatNumber } from "@/components/features/players/player-format";
import { PATHS, REMINDERS_ID } from "@/lib/site";
import { Countdown } from "./countdown";

/** The `pos-*` class of a position code, which sets the position's colour and tint for a chip, a tile or a bar. */
export function posClass(position: string | null | undefined): string | undefined {
  return position === "GKP" ? "pos-gk" : position === "DEF" ? "pos-def" : position === "MID" ? "pos-mid" : position === "FWD" ? "pos-fwd" : undefined;
}

/** A top scorer: HomeScorer from the build, RoundScorer while a gameweek is on. */
interface Scorer {
  id: number;
  name: string;
  path: string;
  team: string;
  clubName: string;
  position: string | null;
  points: number;
  detail: string;
}

/** A player as a card: the shirt on the position's tint, the name, a line and a big figure. The whole card is the link. */
export function PlayerCard({
  player,
  club,
  position,
  sub,
  shirt,
  className = "",
  children,
}: {
  player: { name: string; path: string };
  club: string;
  position: string | null;
  sub: React.ReactNode;
  /** The shirt's width in px. */
  shirt: number;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <Link
      href={player.path}
      prefetch={false}
      className={`flex h-full min-w-0 flex-col rounded-[18px] bg-panel p-1.5 text-fg shadow-card transition-transform hover:-translate-y-[3px] ${posClass(position) ?? ""} ${className}`}
    >
      <span className="relative grid place-items-center rounded-[13px] bg-(--pos-tint,var(--sunk)) pt-8 pb-2.5 md:pt-3.5">
        {position && <span className="pos absolute top-[7px] left-[7px]">{position}</span>}
        <Shirt club={club} size={shirt} />
      </span>
      <span className="flex min-w-0 flex-1 flex-col px-1.5 pt-2 pb-1.5">
        <span className="block truncate leading-tight font-[750] tracking-[-0.02em]">{player.name}</span>
        <span className="block text-[13px] leading-[1.35] text-subtle">{sub}</span>
        {children}
      </span>
    </Link>
  );
}

/**
 * The gameweek's top scorers as three shirt cards, the best in the middle and
 * a step higher. `live`: they change while the page is open, so what the
 * points came from always takes the same room.
 */
export function Podium({ label, scorers, live }: { label: string; scorers: readonly Scorer[]; live?: boolean }) {
  const podium = scorers.length === 3;
  const order = podium ? [scorers[1], scorers[0], scorers[2]] : scorers;
  const step = ["mt-7 md:mt-11", "", "mt-10 md:mt-16"];
  return (
    <ol aria-label={label} className="grid max-w-[620px] grid-cols-[1fr_1.12fr_1fr] items-start gap-2 md:gap-3.5">
      {order.map((p, i) => (
        <li key={p.id} className={`min-w-0 ${podium ? step[i] : ""}`}>
          <PlayerCard
            player={p}
            club={p.team}
            position={p.position}
            shirt={84}
            className="max-md:rounded-2xl max-md:[&_svg]:h-14 max-md:[&_svg]:w-[58px]"
            sub={
              <span className={`block min-h-[3.4rem] md:min-h-9 ${live ? "max-h-[3.4rem] overflow-hidden md:max-h-9" : ""}`}>
                {live ? (
                  // The code on a very small screen, so that what the points came from is never cut short.
                  <>
                    <span className="max-[24rem]:hidden">{p.clubName || p.team}</span>
                    <span className="min-[24rem]:hidden">{p.team}</span>
                  </>
                ) : (
                  p.clubName || p.team
                )}
                {p.detail && `, ${p.detail}`}
              </span>
            }
          >
            <span className="mt-auto block pt-1 text-[22px] leading-[1.1] font-[850] tracking-[-0.04em] whitespace-nowrap max-[24rem]:text-[19px] md:text-[32px]">
              {formatNumber(p.points)} <abbr title="points" className="no-underline">pts</abbr>
            </span>
          </PlayerCard>
        </li>
      ))}
    </ol>
  );
}

/** A clock, for the deadline line (the top bar's icon). */
function Clock() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden className="shrink-0">
      <circle cx="12" cy="13" r="8" />
      <path d="M12 9v4l3 2M9 2h6" />
    </svg>
  );
}

/** The next deadline under the band's buttons, with its countdown. Null once the season has none left. */
export function DeadlineLine({ deadline }: { deadline: { gameweek: number; time: string; label: string } | null }) {
  return (
    <p className="mt-2 flex basis-full items-start gap-2.5 text-[15px] md:mt-4 md:text-base">
      <span className="mt-0.5">
        <Clock />
      </span>
      {deadline ? (
        <span className="flex flex-wrap gap-x-2.5">
          <span>
            <span className="sr-only">Next deadline: </span>
            <time dateTime={deadline.time} className="font-bold">
              Gameweek {deadline.gameweek}, {deadline.label}
            </time>
            <LocalDeadline iso={deadline.time} />
          </span>
          {/* On a line of its own: its room is wider than its words, so a link beside it would move when they come. */}
          <Countdown iso={deadline.time} className="basis-full" />
          <IntentLink href={PATHS.briefing} className="font-bold underline decoration-white/50 underline-offset-[3px] hover:decoration-white">
            Deadline briefing
          </IntentLink>
          <IntentLink href={`${PATHS.briefing}#${REMINDERS_ID}`} className="font-bold underline decoration-white/50 underline-offset-[3px] hover:decoration-white">
            Get reminders
          </IntentLink>
        </span>
      ) : (
        "The season's last deadline has passed."
      )}
    </p>
  );
}
