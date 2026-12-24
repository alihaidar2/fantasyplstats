// The Deadline briefing in the Matchday design: the band carries the gameweek,
// its deadline and the countdown; under it, one section per thing to check,
// each a few cards with a link to the page that has the rest. It is the page
// people open on a phone before a deadline, so every list is 56 px rows that
// fit 390 px without scrolling sideways. Server components with no hooks (the
// countdown aside): they ship no client JavaScript.

import Link from "next/link";
import { AvailabilityFlag } from "@/components/common/availability-flag";
import { EmptyCard, EmptyLine } from "@/components/common/empty-card";
import { fdr, FxKey } from "@/components/common/fx";
import { IntentLink } from "@/components/common/intent-link";
import { Shirt } from "@/components/common/shirt";
import { Countdown } from "@/components/features/home/countdown";
import {
  CARD,
  CardHead,
  MORE,
  NAME,
  PlayerLink,
  posClass,
  PricesPanel,
  ROW,
  SECTION,
  SectionHead,
  SUB,
  Tile,
} from "@/components/features/home/home-dashboard";
import { formatOwnership } from "@/components/features/players-hub/hub-format";
import { Band } from "@/components/layout/band";
import type { Availability } from "@/lib/fpl/transforms";
import type {
  Briefing,
  BriefingAbsences,
  BriefingElite,
  BriefingExperts,
  BriefingFixtures,
  BriefingPrices,
  BriefingRecap,
  BriefingSide,
} from "@/lib/briefing";
import type { PageCount } from "@/lib/creator-pages";
import { AVAILABILITY_LABELS, AVERAGE_RULE } from "@/lib/fpl/transforms";
import type { KitLookup } from "@/lib/home";
import type { OwnershipShift } from "@/lib/manager-pages";
import { FEED_PATH, PATHS, playerPath, REMINDERS_ID } from "@/lib/site";
import type { ClubSwing } from "@/lib/stats/fixture-swings";
import type { HubPlayer } from "@/lib/stats/players-hub";
import { cn } from "@/lib/utils";

const GRID = "grid gap-3 md:gap-[18px]";
const FIGURE = "text-[17px] leading-tight font-[750] tracking-[-0.02em] whitespace-nowrap";
const UNDERLINE = "underline-offset-[3px] hover:underline";

/** The time left, as a pill in the deadline card (the `pill` class is restyled for the grass inside the band). */
const LEFT = "mt-3 inline-flex rounded-[10px] bg-soft px-2.5 py-1 text-[15px] font-[650] text-fg";

/** A link in a section's corner. */
function More({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <IntentLink href={href} className={MORE}>
      {children}
    </IntentLink>
  );
}

/** The deadline as a card on the grass: the day and time, big, and how long is left. */
function DeadlineCard({ deadline, firstMatch }: { deadline: NonNullable<Briefing["deadline"]>; firstMatch: BriefingFixtures["matches"][number] | undefined }) {
  return (
    <div className="max-w-[460px] rounded-card bg-panel px-5 py-[18px] text-fg shadow-card md:px-6 md:py-[22px] lg:ml-auto">
      <p className="text-sm font-[650] text-subtle">
        Gameweek {deadline.gameweek} {deadline.passed ? "deadline was" : "deadline"}
      </p>
      <p className="mt-0.5 text-[29px] leading-[1.1] font-[850] tracking-[-0.04em] md:text-[38px]">
        <time dateTime={deadline.time}>{deadline.label.replace(" UK time", "")}</time>
      </p>
      <p className="mt-1 text-sm text-subtle">
        UK time
        {firstMatch?.kickoff && (
          <>
            . First match <time dateTime={firstMatch.kickoff.time}>{firstMatch.kickoff.label}</time>, {firstMatch.home.team.name} v{" "}
            {firstMatch.away.team.name}
          </>
        )}
      </p>
      {deadline.passed ? (
        <p className={LEFT}>Teams are locked for Gameweek {deadline.gameweek}</p>
      ) : (
        <Countdown iso={deadline.time} className={LEFT} />
      )}
      <p className="mt-1 -mb-2.5">
        <a href={`#${REMINDERS_ID}`} className="more inline-block py-2.5 text-brand">
          Get deadline reminders
        </a>
      </p>
    </div>
  );
}

/** The band: the gameweek, what the page is, and the deadline with its countdown on the right. */
export function BriefingHeader({ deadline, firstMatch }: { deadline: Briefing["deadline"]; firstMatch?: BriefingFixtures["matches"][number] }) {
  return (
    <Band
      title={deadline ? `Deadline briefing: Gameweek ${deadline.gameweek}` : "Deadline briefing"}
      long={false}
      lead="What to check before you confirm your team. Each block links to the full page."
      actions={
        deadline && (
          <IntentLink href={PATHS.planner} className="btn btn-brand">
            Plan my squad
          </IntentLink>
        )
      }
      aside={deadline ? <DeadlineCard deadline={deadline} firstMatch={firstMatch} /> : undefined}
    />
  );
}

/** Links to the page's sections: a row of pills that swipes sideways on a phone. */
export function BriefingNav({ sections }: { sections: { id: string; label: string }[] }) {
  if (sections.length < 2) return null;
  return (
    <nav aria-label="On this page" className="min-w-0">
      <ul className="relative -mx-4 flex gap-2 overflow-x-auto px-4 py-1 [scrollbar-width:none] md:mx-0 md:flex-wrap md:px-0">
        {sections.map((s) => (
          <li key={s.id} className="shrink-0">
            <a href={`#${s.id}`} className="fchip">
              {s.label}
            </a>
          </li>
        ))}
      </ul>
    </nav>
  );
}

export function SeasonOver() {
  return (
    <EmptyCard
      title="The season's last deadline has passed."
      actions={
        <IntentLink href={PATHS.recaps} className="btn">
          Look back at the season
        </IntentLink>
      }
    >
      There are no more teams to pick this season. The briefing returns once FPL opens the next one.
    </EmptyCard>
  );
}

/** Players with how many of a group named them, "3 of 5", each with a bar of that share in the position's colour. */
function Counts({ title, players, of, empty, kits }: { title: string; players: PageCount[]; of: number; empty: string; kits: KitLookup }) {
  return (
    <div className={CARD}>
      <CardHead title={title} />
      {players.length ? (
        <ul>
          {players.map((p) => {
            const kit = kits(p.path);
            return (
              <li key={p.path ?? p.name} className={cn(ROW, posClass(kit?.position))}>
                {kit && <Tile club={kit.club} position={kit.position} />}
                <span className="min-w-0 flex-1">
                  <PlayerLink player={p} className={NAME} />
                  {kit && <span className={SUB}>{kit.clubName}</span>}
                </span>
                <span className="w-[72px] shrink-0 text-right">
                  <span className={FIGURE}>
                    {p.count} <span className="text-sm font-normal tracking-normal text-subtle">of {of}</span>
                  </span>
                  <span aria-hidden className="bar mt-1.5 h-2">
                    <span style={{ width: `${of > 0 ? Math.min(100, (p.count / of) * 100) : 0}%` }} />
                  </span>
                </span>
              </li>
            );
          })}
        </ul>
      ) : (
        <EmptyLine>{empty}</EmptyLine>
      )}
    </div>
  );
}

/** What creators say they're doing for this gameweek, or that nothing is captured for it yet. */
export function ExpertsBlock({
  experts,
  gameweek,
  linked,
  kits,
}: {
  experts: BriefingExperts | null;
  gameweek: number;
  /** Whether the Creator calls page has anything to show. */
  linked: boolean;
  kits: KitLookup;
}) {
  if (!experts) {
    return (
      <section aria-labelledby="experts" className={SECTION}>
        <SectionHead id="experts" title="What the experts say">
          {linked && <More href={PATHS.creators}>Earlier calls</More>}
        </SectionHead>
        <EmptyCard
          title={`No creator calls for Gameweek ${gameweek} yet.`}
          actions={
            <>
              <IntentLink href={PATHS.projections} className="btn">
                Expected points
              </IntentLink>
              <a href={FEED_PATH} className="btn">
                Get calls by RSS
              </a>
            </>
          }
        >
          They&apos;re added as creators&apos; podcasts come out before the deadline. Until then, the rest of this page is up to date.
        </EmptyCard>
      </section>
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
    <section aria-labelledby="experts" className={SECTION}>
      <SectionHead
        id="experts"
        title="What the experts say"
        note={`${creators} well-known FPL ${creators === 1 ? "creator" : "creators"} on Gameweek ${gameweek} so far: ${status}.`}
      >
        <More href={PATHS.creators}>Every call</More>
      </SectionHead>
      <div className={cn(GRID, "md:grid-cols-3")}>
        <Counts title="Captain" players={experts.captains} of={experts.captainCalls} empty="No captain named yet." kits={kits} />
        <Counts title="Most bought" players={experts.bought} of={creators} empty="No transfers in named yet." kits={kits} />
        <Counts title="Most sold" players={experts.sold} of={creators} empty="No transfers out named yet." kits={kits} />
      </div>
    </section>
  );
}

function Shifts({ title, players, of, empty, kits }: { title: string; players: OwnershipShift[]; of: number; empty: string; kits: KitLookup }) {
  return (
    <div className={CARD}>
      <CardHead title={title} />
      {players.length ? (
        <ul>
          {players.map((p) => {
            const kit = kits(p.path);
            return (
              <li key={p.path ?? p.name} className={ROW}>
                <Tile club={p.club} position={kit?.position} />
                <span className="min-w-0 flex-1">
                  <PlayerLink player={p} className={NAME} />
                  <span className={SUB}>{kit?.clubName ?? p.club}</span>
                </span>
                <span className="shrink-0 text-right">
                  <span className={cn(FIGURE, "block")}>
                    <span className="font-normal text-subtle">
                      {p.before} <span aria-hidden>→</span>
                      <span className="sr-only">to</span>
                    </span>{" "}
                    {p.after}
                  </span>
                  <span className="block text-sm text-subtle">of {of}</span>
                </span>
              </li>
            );
          })}
        </ul>
      ) : (
        <EmptyLine>{empty}</EmptyLine>
      )}
    </div>
  );
}

/** The tracked managers' transfers for the gameweek just gone, and who they've moved to and from lately. */
export function EliteBlock({ elite, kits }: { elite: BriefingElite; kits: KitLookup }) {
  const { shifts } = elite;
  return (
    <section aria-labelledby="elite" className={SECTION}>
      <SectionHead
        id="elite"
        title="What the elite did"
        note={`The real teams of ${elite.managers} top managers: their transfers for Gameweek ${elite.gameweek}${shifts ? `, and how many own a player now against Gameweek ${shifts.from}` : ""}.`}
      >
        <More href={PATHS.creatorTeams}>Their teams</More>
      </SectionHead>
      <div className={cn(GRID, "sm:grid-cols-2", shifts && "xl:grid-cols-4")}>
        <Counts title="Most bought" players={elite.bought} of={elite.movers} empty="Nobody bought a player." kits={kits} />
        <Counts title="Most sold" players={elite.sold} of={elite.movers} empty="Nobody sold a player." kits={kits} />
        {shifts && (
          <>
            <Shifts title={`Moving in since GW${shifts.from}`} players={shifts.rising} of={shifts.managers} empty="Nobody." kits={kits} />
            <Shifts title={`Moving out since GW${shifts.from}`} players={shifts.falling} of={shifts.managers} empty="Nobody." kits={kits} />
          </>
        )}
      </div>
    </section>
  );
}

const DIFFICULTY_WORD = (d: number) => (d <= 2 ? "easy" : d === 3 ? "medium" : "hard");

/**
 * One club of a match: its shirt and name (its code on a phone), and the
 * match's difficulty for it as an `fx` cell with the word, never the colour
 * alone. The away side mirrors the home side.
 */
function Side({ side, away = false }: { side: BriefingSide; away?: boolean }) {
  const { team, difficulty } = side;
  return (
    <span className={cn("flex min-w-0 items-center gap-2 md:gap-3", away ? "flex-row-reverse justify-end" : "justify-end")}>
      <Link href={team.path || PATHS.teams} prefetch={false} className={cn("flex min-h-11 min-w-0 items-center gap-1.5 font-[650] md:gap-2.5", UNDERLINE, away && "flex-row-reverse")}>
        <span className="truncate max-sm:hidden">{team.name}</span>
        <abbr title={team.name} className="no-underline sm:hidden">
          {team.short}
        </abbr>
        <Shirt club={team.short} size={26} />
      </Link>
      <span className={cn("fx w-12 shrink-0 md:w-16", fdr(difficulty))}>
        <b>
          <span className="sr-only">difficulty </span>
          {difficulty}
        </b>
        <small>{DIFFICULTY_WORD(difficulty)}</small>
      </span>
    </span>
  );
}

function Swings({ title, swings, empty }: { title: string; swings: ClubSwing[]; empty: string }) {
  return (
    <div className="min-w-0">
      <h4 className="text-[15px] font-[650] text-subtle">{title}</h4>
      {swings.length ? (
        <ul>
          {swings.map((s) => (
            <li key={s.club.id} className={ROW}>
              <Shirt club={s.club.shortName} size={30} />
              <span className="min-w-0 flex-1">
                <Link href={s.club.path} prefetch={false} className={cn(NAME, UNDERLINE)}>
                  {s.club.name}
                </Link>
                <span className={SUB}>from Gameweek {s.turnsAt}</span>
              </span>
              <span className={FIGURE}>
                <span className="font-normal text-subtle">
                  {s.now.toFixed(2)} <span aria-hidden>→</span>
                  <span className="sr-only">to</span>
                </span>{" "}
                {s.later.toFixed(2)}
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <div className="mt-2">
          <EmptyLine>{empty}</EmptyLine>
        </div>
      )}
    </div>
  );
}

const span = ({ from, to }: { from: number; to: number }) => `Gameweeks ${from} to ${to}`;

/** Clubs as shirts with their names, for the doubles and the blanks. */
function Clubs({ clubs }: { clubs: { name: string; short: string }[] }) {
  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-2">
      {clubs.map((c) => (
        <li key={c.short} className="flex items-center gap-2 font-[650]">
          <Shirt club={c.short} size={26} />
          {c.name}
        </li>
      ))}
    </ul>
  );
}

/** The gameweek's matches, its doubles and blanks, and the clubs whose runs are about to turn. */
export function FixturesBlock({ fixtures, gameweek }: { fixtures: BriefingFixtures; gameweek: number }) {
  const { matches, schedule, windows } = fixtures;
  return (
    <section aria-labelledby="fixtures" className={SECTION}>
      <SectionHead id="fixtures" title={`Gameweek ${gameweek} fixtures`} note="Each club with how hard FPL rates the match for it">
        <More href={PATHS.fixtures}>Matrix</More>
      </SectionHead>
      <div className={cn(GRID, "items-start", (schedule || windows) && "lg:grid-cols-[1.35fr_1fr]")}>
        <div className={cn(CARD, !(schedule || windows) && "max-w-[760px]")}>
          <ul>
            {matches.map((m) => (
              <li
                key={m.id}
                className="grid min-h-16 grid-cols-[2.4rem_minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-x-1.5 border-t border-row-line py-1.5 first:border-t-0 sm:grid-cols-[5.5rem_minmax(0,1fr)_auto_minmax(0,1fr)] md:gap-x-3"
              >
                <span className="text-[13px] leading-tight text-subtle sm:text-sm">
                  {m.kickoff ? <time dateTime={m.kickoff.time}>{m.kickoff.label}</time> : "TBC"}
                </span>
                <Side side={m.home} />
                <span className="text-sm text-subtle">v</span>
                <Side side={m.away} away />
              </li>
            ))}
          </ul>
          <div className="mt-2.5">
            <FxKey>
              <span>for each club; UK time</span>
            </FxKey>
          </div>
        </div>
        {(schedule || windows) && (
          <div className={GRID}>
            {schedule && (
              <div className={CARD}>
                <CardHead id="doubles" title="Doubles and blanks">
                  <More href={PATHS.schedule}>Planner</More>
                </CardHead>
                {schedule.doubles.length || schedule.blanks.length ? (
                  <dl className="flex flex-col gap-3">
                    {schedule.doubles.length > 0 && (
                      <div>
                        <dt className="mb-1.5 text-[15px] font-[650] text-subtle">Play twice</dt>
                        <dd>
                          <Clubs clubs={schedule.doubles.map((d) => d.team)} />
                        </dd>
                      </div>
                    )}
                    {schedule.blanks.length > 0 && (
                      <div>
                        <dt className="mb-1.5 text-[15px] font-[650] text-subtle">Don&apos;t play</dt>
                        <dd>
                          <Clubs clubs={schedule.blanks} />
                        </dd>
                      </div>
                    )}
                  </dl>
                ) : (
                  <EmptyLine>None: every club plays once.</EmptyLine>
                )}
              </div>
            )}
            {windows && (
              <div className={CARD}>
                <CardHead id="swings" title="Runs about to turn">
                  <More href={PATHS.swings}>Fixture swings</More>
                </CardHead>
                <p className="text-sm text-subtle">
                  Average difficulty in {span(windows.now)}, then {span(windows.later)}. {AVERAGE_RULE}.
                </p>
                <div className="mt-3 flex flex-col gap-4">
                  <Swings title="Getting easier" swings={fixtures.easier} empty="No club's fixtures get clearly easier." />
                  <Swings title="Getting harder" swings={fixtures.harder} empty="No club's fixtures get clearly harder." />
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </section>
  );
}

/** A flagged or booked player: shirt, name, a line of news, and how many own them as a figure and a bar. */
function AbsenceRow({ player, flag, children }: { player: HubPlayer; flag?: Availability; children: React.ReactNode }) {
  return (
    <li className={cn("flex gap-3 border-t border-row-line py-2.5 first:border-t-0", posClass(player.position))}>
      <Tile club={player.team} position={player.position} />
      <div className="min-w-0 flex-1">
        <div className="flex items-baseline justify-between gap-3">
          <span className="flex min-w-0 items-center gap-1.5">
            <Link href={playerPath(player)} prefetch={false} title={player.fullName} className={cn(NAME, UNDERLINE)}>
              {player.name}
            </Link>
            <AvailabilityFlag availability={flag} />
          </span>
          <span className={FIGURE}>
            {formatOwnership(player.ownership)} <span className="text-sm font-normal tracking-normal text-subtle">own</span>
          </span>
        </div>
        <p className="text-sm leading-snug text-subtle">{children}</p>
        <span aria-hidden className="bar mt-2 h-2">
          <span style={{ width: `${Math.min(100, Math.max(1, player.ownership))}%` }} />
        </span>
      </div>
    </li>
  );
}

/** The most-owned players who might miss out now, and those a yellow card from a ban. */
export function AbsencesBlock({ absences }: { absences: BriefingAbsences }) {
  const { flagged, oneBooking } = absences;
  return (
    <section aria-labelledby="absences" className={SECTION}>
      <SectionHead
        id="absences"
        title="Who might not play"
        note="The most-owned players FPL flags, and the most-owned one yellow card from a ban, with how many managers own them."
      />
      <div className={cn(GRID, "items-start", flagged.length > 0 && oneBooking.length > 0 && "lg:grid-cols-2")}>
        {flagged.length > 0 && (
          <div className={CARD}>
            <CardHead title="Flagged">
              <More href={PATHS.availability}>Injuries</More>
            </CardHead>
            <ul>
              {flagged.map((p) => {
                const status = AVAILABILITY_LABELS[p.status];
                const label = p.status === "doubtful" && p.chance != null ? `${status}, ${p.chance}% chance of playing` : status;
                return (
                  <AbsenceRow key={p.id} player={p} flag={{ status: p.status, chance: p.chance ?? null, news: p.news ?? "" }}>
                    {p.team} · {p.news ? `${status}. ${p.news}` : label}
                  </AbsenceRow>
                );
              })}
            </ul>
          </div>
        )}
        {oneBooking.length > 0 && (
          <div className={CARD}>
            <CardHead title="One booking from a ban">
              <More href={PATHS.suspensions}>Suspension watch</More>
            </CardHead>
            <ul>
              {oneBooking.map((p) => (
                <AbsenceRow key={p.id} player={p}>
                  {p.team} · {p.yellowCards} yellows; {p.matchesLeft} {p.matchesLeft === 1 ? "match" : "matches"} to the cut-off
                </AbsenceRow>
              ))}
            </ul>
          </div>
        )}
      </div>
    </section>
  );
}

/** Price rises and falls since the last deadline: the home page's two cards under their own section title. */
export function PricesBlock({ prices }: { prices: BriefingPrices }) {
  return (
    <section aria-labelledby="prices" className={SECTION}>
      <SectionHead
        id="prices"
        title="Prices on the move"
        note={prices.sinceGameweek ? `Since the Gameweek ${prices.sinceGameweek} deadline` : "Since the last deadline"}
      />
      <PricesPanel data={prices} />
    </section>
  );
}

/** The latest recap's headline and summary. */
export function RecapBlock({ latest: { recap, isLastGameweek } }: { latest: BriefingRecap }) {
  return (
    <section aria-labelledby="last-gameweek" className={SECTION}>
      <SectionHead id="last-gameweek" title={isLastGameweek ? "Last gameweek" : "Latest recap"} note={`The AI recap of Gameweek ${recap.gameweek}`} />
      <div className={cn(CARD, "md:p-7")}>
        <h3 className="text-[25px] leading-[1.1] font-[850] tracking-[-0.04em] text-balance md:text-[32px]">
          <IntentLink href={recap.path} className={UNDERLINE}>
            {recap.headline}
          </IntentLink>
        </h3>
        <p className="mt-3 max-w-prose text-fg2 md:text-[17px]">{recap.summary}</p>
        <p className="mt-5">
          <IntentLink href={recap.path} className="btn min-h-[50px] px-6 max-sm:w-full">
            Read the recap
          </IntentLink>
        </p>
      </div>
    </section>
  );
}

