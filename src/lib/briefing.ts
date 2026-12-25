// The Deadline briefing's view model (/briefing/): one short block per thing a
// manager checks before the next deadline, each cut from the page that covers
// it in full. It composes those pages' own builders, so a figure here is always
// the figure there. Pure; relative imports, not `@/`, so the Vitest tests can
// import it.
//
// Recaps, creator calls and the tracked managers' teams are optional: a block
// with nothing to show is null and the page leaves it out. Creator calls are
// only ever the next gameweek's own.

import { buildCreatorsPage, type PageCount } from "./creator-pages";
import type { CreatorCallsFile } from "./creators/calls";
import type { ManagerTeams } from "./creators/teams";
import { formatShortDeadline } from "./deadline";
import { currentGameweek, fixturesInGameweek, type AvailabilityStatus, type Snapshot } from "./fpl";
import { nextDeadline, priceMoves, type Deadline, type PriceMove } from "./home";
import { buildTeamsPage, type OwnershipShift } from "./manager-pages";
import { seasonOf } from "./recap/context";
import { latestRecap, type PublishedRecap } from "./recaps";
import { buildFixtureSwings, type ClubSwing, type FixtureSwings } from "./stats/fixture-swings";
import { mightMiss, newsRows, readRows, type NewsRow } from "./stats/news-feed";
import { buildSchedulePlanner, type PlannerWeek } from "./stats/matches/schedule";
import { teamRefs, type TeamRef } from "./stats/matches/shared";
import { buildAvailability, buildSuspensionWatch, type AvailabilityRow, type BookingRow } from "./stats/players-hub";

/** How many players or clubs each list side by side with another shows. */
export const BRIEFING_SHORT_LIST = 3;
/** How many players the flagged and one-booking lists show. */
export const BRIEFING_LIST = 5;

export interface BriefingExperts {
  creators: number;
  finalCount: number;
  provisionalCount: number;
  bought: PageCount[];
  sold: PageCount[];
  captains: PageCount[];
  /** Creators who named a captain: the base of the captain split. */
  captainCalls: number;
}

export interface BriefingElite {
  /** The gameweek the moves were made for. */
  gameweek: number;
  managers: number;
  /** Managers whose transfers are counted (Free Hit teams aren't). */
  movers: number;
  bought: PageCount[];
  sold: PageCount[];
  /** Biggest ownership changes over the last few gameweeks; null when nothing changed. */
  shifts: { from: number; to: number; managers: number; rising: OwnershipShift[]; falling: OwnershipShift[] } | null;
}

export interface BriefingSide {
  team: TeamRef;
  /** FPL's difficulty of the match for this club, 1 to 5. */
  difficulty: number;
}

export interface BriefingMatch {
  id: number;
  /** "Sat 15:00" (UK time), or null while FPL has no kickoff time. */
  kickoff: { time: string; label: string } | null;
  home: BriefingSide;
  away: BriefingSide;
}

export interface BriefingFixtures {
  matches: BriefingMatch[];
  /** The clubs that play twice and those that don't play; null when the planner doesn't count the gameweek as upcoming. */
  schedule: Pick<PlannerWeek, "doubles" | "blanks"> | null;
  /** The gameweeks the swings compare; null when too few are left. */
  windows: FixtureSwings["windows"];
  easier: ClubSwing[];
  harder: ClubSwing[];
}

export interface BriefingAbsences {
  /** Most-owned injured, doubtful and suspended players. */
  flagged: (AvailabilityRow & { status: AvailabilityStatus })[];
  /** Every one of them, as /api/news sends them, for the page to compare with newer news. */
  mightMiss: NewsRow[];
  /** Most-owned regulars one yellow card from a ban. */
  oneBooking: BookingRow[];
}

export interface BriefingPrices {
  /** The gameweek whose deadline FPL counts from; null before the season starts. */
  sinceGameweek: number | null;
  risers: PriceMove[];
  fallers: PriceMove[];
}

export interface BriefingRecap {
  recap: PublishedRecap;
  /** Whether it covers the gameweek just before the next deadline, so "last gameweek" is true. */
  isLastGameweek: boolean;
}

export interface Briefing {
  /** Null once the season's last deadline has passed: only the recap is left then. */
  deadline: (Deadline & { /** Whether it had passed when the data was fetched. */ passed: boolean }) | null;
  /** The next gameweek's calls; null when none are captured for it. */
  experts: BriefingExperts | null;
  /** Whether any gameweek has creator calls, so the Creator calls page has something to show. */
  hasCreatorCalls: boolean;
  elite: BriefingElite | null;
  fixtures: BriefingFixtures | null;
  absences: BriefingAbsences | null;
  prices: BriefingPrices | null;
  recap: BriefingRecap | null;
}

export interface BriefingContent {
  recaps?: readonly PublishedRecap[];
  creatorCalls?: readonly CreatorCallsFile[];
  managerTeams?: ManagerTeams | null;
}

type BriefingSnapshot = Pick<Snapshot, "bootstrap" | "fixtures" | "generatedAt"> & Partial<Pick<Snapshot, "summaries">>;

const short = <T>(rows: readonly T[]) => rows.slice(0, BRIEFING_SHORT_LIST);

function expertsBlock(snapshot: BriefingSnapshot, calls: readonly CreatorCallsFile[], season: string, gameweek: number): BriefingExperts | null {
  const file = calls.find((f) => f.season === season && f.gameweek === gameweek);
  const page = file?.calls.length ? buildCreatorsPage(snapshot, [file]).latest : null;
  if (!page) return null;
  return {
    creators: page.calls.length,
    finalCount: page.finalCount,
    provisionalCount: page.provisionalCount,
    bought: short(page.bought),
    sold: short(page.sold),
    captains: short(page.captains),
    captainCalls: page.calls.filter((c) => c.captain).length,
  };
}

function eliteBlock(snapshot: BriefingSnapshot, teams: ManagerTeams | null): BriefingElite | null {
  const page = buildTeamsPage(snapshot, teams);
  if (!page || !(page.bought.length || page.sold.length || page.shifts)) return null;
  return {
    gameweek: page.gameweek,
    managers: page.managers,
    movers: page.movers,
    bought: short(page.bought),
    sold: short(page.sold),
    shifts: page.shifts && {
      from: page.shifts.from,
      to: page.shifts.to,
      managers: page.shifts.managers,
      rising: short(page.shifts.rising),
      falling: short(page.shifts.falling),
    },
  };
}

function fixturesBlock(snapshot: BriefingSnapshot, gameweek: number): BriefingFixtures | null {
  const team = teamRefs(snapshot.bootstrap);
  const matches = fixturesInGameweek(snapshot, gameweek).map((f): BriefingMatch => ({
    id: f.id,
    kickoff: f.kickoff_time ? { time: f.kickoff_time, label: formatShortDeadline(f.kickoff_time) } : null,
    home: { team: team(f.team_h), difficulty: f.team_h_difficulty },
    away: { team: team(f.team_a), difficulty: f.team_a_difficulty },
  }));
  if (!matches.length) return null;
  const week = buildSchedulePlanner(snapshot).weeks.find((w) => w.gameweek === gameweek);
  const swings = buildFixtureSwings(snapshot);
  return {
    matches,
    schedule: week ? { doubles: week.doubles, blanks: week.blanks } : null,
    windows: swings.windows,
    easier: short(swings.improving),
    harder: short(swings.worsening),
  };
}

/** Statuses that are news for this deadline; "unavailable" (left the club) and "not eligible" players aren't. */
const MIGHT_MISS: readonly AvailabilityStatus[] = ["injured", "doubtful", "suspended"];

function absencesBlock({ bootstrap, fixtures }: BriefingSnapshot): BriefingAbsences | null {
  const flagged = buildAvailability(bootstrap)
    .filter((g) => MIGHT_MISS.includes(g.status))
    .flatMap((g) => g.players.map((p) => ({ ...p, status: g.status })))
    .sort((a, b) => b.ownership - a.ownership || a.id - b.id)
    .slice(0, BRIEFING_LIST);
  const oneBooking = buildSuspensionWatch(bootstrap, fixtures).oneAway.slice(0, BRIEFING_LIST);
  return flagged.length || oneBooking.length ? { flagged, mightMiss: newsRows(bootstrap).filter((r) => readRows([r]).some(mightMiss)), oneBooking } : null;
}

function pricesBlock({ bootstrap }: BriefingSnapshot): BriefingPrices | null {
  const { risers, fallers } = priceMoves(bootstrap);
  return risers.length || fallers.length ? { sinceGameweek: currentGameweek(bootstrap.events), risers, fallers } : null;
}

/** The page's data. `recaps` and `creatorCalls` are newest first, as their loaders return them. */
export function buildBriefing(
  snapshot: BriefingSnapshot,
  { recaps = [], creatorCalls = [], managerTeams = null }: BriefingContent = {},
): Briefing {
  const { events } = snapshot.bootstrap;
  const season = seasonOf(snapshot);
  const next = nextDeadline(events);

  // Last season's recap is not "last gameweek" before a new season starts.
  const newest = latestRecap(recaps.filter((r) => r.season === season));
  const before = next ? next.gameweek - 1 : currentGameweek(events);
  const recap = newest && { recap: newest, isLastGameweek: newest.gameweek === before };

  const hasCreatorCalls = creatorCalls.length > 0;
  if (!next) {
    return { deadline: null, experts: null, hasCreatorCalls, elite: null, fixtures: null, absences: null, prices: null, recap };
  }
  return {
    deadline: { ...next, passed: Date.parse(next.time) <= Date.parse(snapshot.generatedAt) },
    experts: expertsBlock(snapshot, creatorCalls, season, next.gameweek),
    hasCreatorCalls,
    elite: eliteBlock(snapshot, managerTeams),
    fixtures: fixturesBlock(snapshot, next.gameweek),
    absences: absencesBlock(snapshot),
    prices: pricesBlock(snapshot),
    recap,
  };
}
