// The Deadline briefing's blocks: a few lines each, with a link to the page
// that has the rest. Server components with no hooks: they ship no client
// JavaScript.

import Link from "next/link";
import { Player } from "@/components/features/creators/creator-calls";
import { difficultyClass, DifficultyKey } from "@/components/features/home/home-dashboard";
import { formatOwnership } from "@/components/features/players-hub/hub-format";
import { EmptyState, PlayerName } from "@/components/features/players-hub/hub-ui";
import type {
  Briefing,
  BriefingAbsences,
  BriefingElite,
  BriefingExperts,
  BriefingFixtures,
  BriefingRecap,
  BriefingSide,
} from "@/lib/briefing";
import type { PageCount } from "@/lib/creator-pages";
import type { OwnershipShift } from "@/lib/manager-pages";
import { PATHS } from "@/lib/site";
import type { ClubSwing } from "@/lib/stats/fixture-swings";
import { cn } from "@/lib/utils";

/** The gameweek, its deadline and what the page is. */
export function BriefingHeader({ deadline }: { deadline: Briefing["deadline"] }) {
  return (
    <header>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <h1 className="text-[22px] font-bold tracking-[-0.01em] md:text-2xl">
          Deadline briefing{deadline && <>: Gameweek {deadline.gameweek}</>}
        </h1>
        {deadline && (
          <p className="font-mono text-[13px] text-subtle">
            {deadline.passed ? "deadline was" : "deadline"}{" "}
            <time dateTime={deadline.time} className="font-bold text-gold">
              {deadline.label}
            </time>
          </p>
        )}
      </div>
      <p className="mt-1.5 max-w-prose text-sm leading-normal text-subtle">
        What to check before you confirm your team. Each block links to the full page.
      </p>
    </header>
  );
}

export function SeasonOver() {
  return (
    <EmptyState title="The season's last deadline has passed.">
      There are no more teams to pick this season. The briefing returns once FPL opens the next one.
    </EmptyState>
  );
}

/** A panel with its heading, an optional line under it, and links to the full pages. */
function Block({
  id,
  title,
  note,
  links = [],
  className,
  children,
}: {
  id: string;
  title: React.ReactNode;
  note?: React.ReactNode;
  links?: { href: string; label: string }[];
  className?: string;
  children?: React.ReactNode;
}) {
  return (
    <section aria-labelledby={id} className={cn("panel min-w-0 p-4 md:p-5", className)}>
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2 id={id} className="kicker">
          {title}
        </h2>
        {links.length > 0 && (
          <p className="flex flex-wrap gap-x-4 gap-y-1">
            {links.map((l) => (
              <Link key={l.href} href={l.href} className="more">
                {l.label} →
              </Link>
            ))}
          </p>
        )}
      </div>
      {note && <p className="mt-1.5 max-w-prose text-[13px] leading-normal text-subtle">{note}</p>}
      {children}
    </section>
  );
}

const COLUMN = "min-w-0 flex-[1_1_220px]";
const ROW = "flex items-baseline justify-between gap-3 border-t border-row-line py-1.5 text-[13px]";
const FIGURE = "flex-none font-mono whitespace-nowrap tabular-nums";

function ListTitle({ children }: { children: React.ReactNode }) {
  return <h3 className="mb-1.5 text-[13px] font-medium text-fg2">{children}</h3>;
}

/** Players with how many of a group named them: "3 of 5". Narrow enough for two side by side on a phone. */
function Counts({ title, players, of, empty, wide }: { title: string; players: PageCount[]; of: number; empty: string; /** Takes a whole row on phones. */ wide?: boolean }) {
  return (
    <div className={cn("min-w-0 flex-[1_1_130px] md:basis-[220px]", wide && "max-md:basis-full")}>
      <ListTitle>{title}</ListTitle>
      {players.length ? (
        <ul>
          {players.map((p) => (
            <li key={p.path ?? p.name} className={ROW}>
              <Player player={p} className="min-w-0 truncate font-medium" />
              <span className={FIGURE}>
                {p.count} <span className="text-subtle">of {of}</span>
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-[13px] text-subtle">{empty}</p>
      )}
    </div>
  );
}

/** What creators say they're doing for this gameweek, or that nothing is captured for it yet. */
export function ExpertsBlock({
  experts,
  gameweek,
  linked,
}: {
  experts: BriefingExperts | null;
  gameweek: number;
  /** Whether the Creator calls page has anything to show. */
  linked: boolean;
}) {
  if (!experts) {
    return (
      <Block
        id="experts"
        title="What the experts say"
        note={`No creator calls for Gameweek ${gameweek} yet. They're added as creators' podcasts come out before the deadline.`}
        links={linked ? [{ href: PATHS.creators, label: "Earlier calls" }] : []}
      />
    );
  }
  const { creators, finalCount, provisionalCount } = experts;
  const final = `${finalCount} final ${finalCount === 1 ? "team" : "teams"}`;
  const status = !finalCount
    ? "early thoughts, no final teams yet"
    : provisionalCount
      ? `${final}, ${provisionalCount} still early thoughts`
      : final;
  return (
    <Block
      id="experts"
      title={`What the experts say · GW${gameweek}`}
      note={`${creators} well-known FPL ${creators === 1 ? "creator" : "creators"} so far: ${status}.`}
      links={[{ href: PATHS.creators, label: "Every call" }]}
    >
      <div className="mt-3 flex flex-wrap gap-x-6 gap-y-4 md:gap-x-8">
        <Counts wide title="Captain" players={experts.captains} of={experts.captainCalls} empty="No captain named yet." />
        <Counts title="Most bought" players={experts.bought} of={creators} empty="No transfers in named yet." />
        <Counts title="Most sold" players={experts.sold} of={creators} empty="No transfers out named yet." />
      </div>
    </Block>
  );
}

function Shifts({ title, players, of, empty }: { title: string; players: OwnershipShift[]; of: number; empty: string }) {
  return (
    <div className={COLUMN}>
      <ListTitle>{title}</ListTitle>
      {players.length ? (
        <ul>
          {players.map((p) => (
            <li key={p.path ?? p.name} className={ROW}>
              <span className="min-w-0 truncate">
                <Player player={p} className="font-medium" /> <span className="font-mono text-[11px] text-subtle">{p.club}</span>
              </span>
              <span className={FIGURE}>
                <span className="text-subtle">
                  {p.before} <span aria-hidden>→</span>
                  <span className="sr-only">to</span>
                </span>{" "}
                <span className={p.after > p.before ? "text-brand" : "text-danger"}>{p.after}</span>{" "}
                <span className="text-subtle">of {of}</span>
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-[13px] text-subtle">{empty}</p>
      )}
    </div>
  );
}

/** The tracked managers' transfers for the gameweek just gone, and who they've moved to and from lately. */
export function EliteBlock({ elite }: { elite: BriefingElite }) {
  const { shifts } = elite;
  return (
    <Block
      id="elite"
      title={`What the elite did · GW${elite.gameweek}`}
      note={`The real teams of ${elite.managers} top managers: their transfers for Gameweek ${elite.gameweek}${shifts ? `, and how many own a player now against Gameweek ${shifts.from}` : ""}.`}
      links={[{ href: PATHS.creatorTeams, label: "Their teams" }]}
    >
      <div className="mt-3 flex flex-wrap gap-x-6 gap-y-4 md:gap-x-8">
        <Counts title="Most bought" players={elite.bought} of={elite.movers} empty="Nobody bought a player." />
        <Counts title="Most sold" players={elite.sold} of={elite.movers} empty="Nobody sold a player." />
        {shifts && (
          <>
            <Shifts title={`Moving in since GW${shifts.from}`} players={shifts.rising} of={shifts.managers} empty="Nobody." />
            <Shifts title={`Moving out since GW${shifts.from}`} players={shifts.falling} of={shifts.managers} empty="Nobody." />
          </>
        )}
      </div>
    </Block>
  );
}

/** One club of a match, with the match's difficulty for it; the away side mirrors the home side. */
function Side({ side, away = false }: { side: BriefingSide; away?: boolean }) {
  const { team, difficulty } = side;
  return (
    <span className={cn("flex min-w-0 items-center gap-1.5 md:gap-2", away ? "flex-row-reverse justify-end" : "justify-end")}>
      <Link href={team.path || PATHS.teams} prefetch={false} className="truncate hover:underline">
        {team.name}
      </Link>
      <span
        className={cn("inline-flex size-[22px] flex-none items-center justify-center rounded font-mono text-[11px] font-bold", difficultyClass(difficulty))}
        title={`Difficulty for ${team.name}: ${difficulty}`}
      >
        <span className="sr-only">difficulty </span>
        {difficulty}
      </span>
    </span>
  );
}

function Swings({ title, swings, empty }: { title: string; swings: ClubSwing[]; empty: string }) {
  return (
    <div className={COLUMN}>
      <ListTitle>{title}</ListTitle>
      {swings.length ? (
        <ul>
          {swings.map((s) => (
            <li key={s.club.id} className={ROW}>
              <span className="min-w-0 truncate">
                <Link href={s.club.path} prefetch={false} className="font-medium hover:underline">
                  {s.club.name}
                </Link>{" "}
                <span className="text-subtle">from GW{s.turnsAt}</span>
              </span>
              <span className={FIGURE}>
                <span className="text-subtle">
                  {s.now.toFixed(2)} <span aria-hidden>→</span>
                  <span className="sr-only">to</span>
                </span>{" "}
                <span className={s.swing > 0 ? "text-brand" : "text-danger"}>{s.later.toFixed(2)}</span>
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-[13px] text-subtle">{empty}</p>
      )}
    </div>
  );
}

const span = ({ from, to }: { from: number; to: number }) => `GW${from}–${to}`;

/** The gameweek's matches, its doubles and blanks, and the clubs whose runs are about to turn. */
export function FixturesBlock({ fixtures, gameweek }: { fixtures: BriefingFixtures; gameweek: number }) {
  const { matches, schedule, windows } = fixtures;
  return (
    <div className="flex flex-wrap items-start gap-3 md:gap-4">
      <Block
        id="fixtures"
        title={`Fixtures · GW${gameweek}`}
        links={[{ href: PATHS.fixtures, label: "Matrix" }]}
        className="flex-[2_1_440px]"
      >
        <ul className="mt-3">
          {matches.map((m) => (
            <li
              key={m.id}
              className="grid grid-cols-[3.8rem_minmax(0,1fr)_minmax(0,1fr)] items-center gap-x-1.5 border-t border-row-line py-1.5 text-[13px] md:grid-cols-[6rem_minmax(0,1fr)_minmax(0,1fr)] md:gap-x-2 md:text-sm"
            >
              <span className="font-mono text-[11px] text-subtle md:text-xs">
                {m.kickoff ? <time dateTime={m.kickoff.time}>{m.kickoff.label}</time> : "TBC"}
              </span>
              <Side side={m.home} />
              <Side side={m.away} away />
            </li>
          ))}
        </ul>
        <p className="mt-3 flex flex-wrap gap-x-3.5 gap-y-1 text-xs text-subtle">
          <DifficultyKey />
          <span>for each club; UK time</span>
        </p>
      </Block>
      {(schedule || windows) && (
        <div className="flex min-w-0 flex-[1_1_300px] flex-col gap-3 md:gap-4">
          {schedule && (
            <Block id="doubles" title={`Doubles and blanks · GW${gameweek}`} links={[{ href: PATHS.schedule, label: "Planner" }]}>
              {schedule.doubles.length || schedule.blanks.length ? (
                <dl className="stats mt-3">
                  {schedule.doubles.length > 0 && (
                    <div>
                      <dt className="flex-none">Play twice</dt>
                      <dd className="font-sans!">{schedule.doubles.map((d) => d.team.name).join(", ")}</dd>
                    </div>
                  )}
                  {schedule.blanks.length > 0 && (
                    <div>
                      <dt className="flex-none">Don&apos;t play</dt>
                      <dd className="font-sans!">{schedule.blanks.map((t) => t.name).join(", ")}</dd>
                    </div>
                  )}
                </dl>
              ) : (
                <p className="mt-2 text-[13px] text-subtle">None: every club plays once.</p>
              )}
            </Block>
          )}
          {windows && (
            <Block
              id="swings"
              title="Runs about to turn"
              note={`Average difficulty in ${span(windows.now)}, then ${span(windows.later)}.`}
              links={[{ href: PATHS.swings, label: "Fixture swings" }]}
            >
              <div className="mt-3 flex flex-wrap gap-x-8 gap-y-4">
                <Swings title="Getting easier" swings={fixtures.easier} empty="No club's fixtures get clearly easier." />
                <Swings title="Getting harder" swings={fixtures.harder} empty="No club's fixtures get clearly harder." />
              </div>
            </Block>
          )}
        </div>
      )}
    </div>
  );
}

/** The most-owned players who might miss out now, and those a yellow card from a ban. */
export function AbsencesBlock({ absences }: { absences: BriefingAbsences }) {
  const { flagged, oneBooking } = absences;
  return (
    <Block
      id="absences"
      title="Who might not play"
      note="The most-owned players FPL flags, and the most-owned one yellow card from a ban, with how many managers own them."
      links={[
        { href: PATHS.availability, label: "Injuries" },
        { href: PATHS.suspensions, label: "Suspension watch" },
      ]}
      className="flex-[2_1_440px]"
    >
      <div className="mt-3 flex flex-wrap gap-x-8 gap-y-4">
        {flagged.length > 0 && (
          <div className="min-w-0 flex-[1_1_260px]">
            <ListTitle>Flagged</ListTitle>
            <ul>
              {flagged.map((p) => (
                <li key={p.id} className="border-t border-row-line py-1.5 text-[13px]">
                  <div className="flex items-center justify-between gap-3">
                    <span className="flex min-w-0 items-center gap-1.5">
                      <PlayerName player={p} />
                      <span className="font-mono text-[11px] text-subtle">{p.team}</span>
                    </span>
                    <span className={FIGURE}>{formatOwnership(p.ownership)}</span>
                  </div>
                  {p.news && <p className="mt-0.5 text-xs text-subtle">{p.news}</p>}
                </li>
              ))}
            </ul>
          </div>
        )}
        {oneBooking.length > 0 && (
          <div className="min-w-0 flex-[1_1_260px]">
            <ListTitle>One booking from a ban</ListTitle>
            <ul>
              {oneBooking.map((p) => (
                <li key={p.id} className="border-t border-row-line py-1.5 text-[13px]">
                  <div className="flex items-center justify-between gap-3">
                    <span className="flex min-w-0 items-center gap-1.5">
                      <PlayerName player={p} />
                      <span className="font-mono text-[11px] text-subtle">{p.team}</span>
                    </span>
                    <span className={FIGURE}>{formatOwnership(p.ownership)}</span>
                  </div>
                  <p className="mt-0.5 text-xs text-subtle">
                    {p.yellowCards} yellows; {p.matchesLeft} {p.matchesLeft === 1 ? "match" : "matches"} to the cut-off
                  </p>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </Block>
  );
}

/** The latest recap's headline and summary. */
export function RecapBlock({ latest: { recap, isLastGameweek } }: { latest: BriefingRecap }) {
  return (
    <Block
      id="last-gameweek"
      title={`${isLastGameweek ? "Last gameweek" : "Latest recap"} · GW${recap.gameweek}`}
      links={[{ href: recap.path, label: "Read the recap" }]}
    >
      <p className="mt-2 text-[17px] leading-snug font-bold tracking-[-0.01em]">
        <Link href={recap.path} className="hover:underline">
          {recap.headline}
        </Link>
      </p>
      <p className="mt-1.5 max-w-prose text-sm leading-normal text-fg2">{recap.summary}</p>
    </Block>
  );
}
