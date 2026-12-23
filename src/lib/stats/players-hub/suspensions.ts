// Suspension watch: who is close to a ban for accumulated yellow cards, and
// who is banned now. FPL's `yellow_cards` is the league total, which is what
// the FA counts. It doesn't include the yellows of a two-yellow sending-off
// (FPL records only the red card).

import type { Fixture } from "../../fpl/schemas";
import { isResult, isUpcoming } from "../teams";
import { byOwnership, hubPlayers, type HubBootstrap, type HubPlayer } from "./common";

export interface BookingThreshold {
  /** League yellow cards that bring the ban. */
  cards: number;
  /** The last of the club's league matches in which reaching `cards` still brings it. */
  byMatch: number;
  /** Length of the ban, in matches. */
  banMatches: number;
}

/** A club's league matches in a season. */
export const SEASON_MATCHES = 38;

/**
 * The FA's Premier League thresholds for 2026/27 (Essential Information for
 * Players 2026-27), in order. A cut-off counts the club's own league matches
 * played, not gameweeks, and includes the match itself. Check them each summer.
 */
export const BOOKING_THRESHOLDS: readonly BookingThreshold[] = [
  { cards: 5, byMatch: 19, banMatches: 1 },
  { cards: 10, byMatch: 32, banMatches: 2 },
  { cards: 15, byMatch: SEASON_MATCHES, banMatches: 3 },
];

/** Players must have played at least this share of their club's league minutes to be listed as close to a ban. */
export const MIN_MINUTES_SHARE = 0.25;
/** How many players the "two bookings away" list shows. */
export const TWO_AWAY_LIST_LENGTH = 15;

export interface BookingStatus {
  /** The next threshold that still applies to the player's club. */
  threshold: BookingThreshold;
  /** Yellow cards until the player reaches it (at least 1). */
  cardsAway: number;
  /** The club's league matches up to and including the cut-off that aren't finished. */
  matchesLeft: number;
}

/**
 * The next ban a player can reach: the first threshold above their count whose
 * cut-off their club hasn't played yet. Null when none is left. Bans already
 * served and red cards don't reset the count, so they play no part.
 */
export function nextBooking(yellowCards: number, clubMatchesPlayed: number): BookingStatus | null {
  const threshold = BOOKING_THRESHOLDS.find((t) => yellowCards < t.cards && clubMatchesPlayed < t.byMatch);
  return threshold
    ? { threshold, cardsAway: threshold.cards - yellowCards, matchesLeft: threshold.byMatch - clubMatchesPlayed }
    : null;
}

export interface NextFixture {
  /** Null while FPL hasn't put the match in a gameweek. */
  gameweek: number | null;
  /** Opponent's short name ("LIV"). */
  opponent: string;
  home: boolean;
}

export interface BookingRow extends HubPlayer, BookingStatus {
  yellowCards: number;
  /** The club's next match that hasn't kicked off; null when there is none. */
  nextFixture: NextFixture | null;
}

export interface SuspendedRow extends HubPlayer {
  yellowCards: number;
  redCards: number;
  news: string;
}

export interface SuspensionWatch {
  /** Every regular one yellow card from a ban, most-owned first. */
  oneAway: BookingRow[];
  /** The most-owned regulars two yellow cards from a ban. */
  twoAway: BookingRow[];
  /** How many players are two away, before the list is cut to its length. */
  twoAwayTotal: number;
  /** Players FPL marks as suspended, most-owned first. */
  suspended: SuspendedRow[];
}

/**
 * The three lists. Players who left the league ("u") and those who have played
 * less than MIN_MINUTES_SHARE of their club's minutes are left out of the first
 * two, as is anyone with too few matches left to collect the cards: two yellows
 * in one match are a sending-off, so a player can add only one per match.
 */
export function buildSuspensionWatch(
  bootstrap: HubBootstrap,
  fixtures: readonly Fixture[],
  twoAwayLimit = TWO_AWAY_LIST_LENGTH,
): SuspensionWatch {
  const toPlayer = hubPlayers(bootstrap);
  const shortNames = new Map(bootstrap.teams.map((t) => [t.id, t.short_name]));
  const clubs = new Map(
    bootstrap.teams.map((t) => {
      const own = fixtures.filter((f) => f.team_h === t.id || f.team_a === t.id);
      const next = own
        // A postponed match with no date yet isn't the next one while others are scheduled.
        .filter(isUpcoming)
        .sort((a, b) => (a.kickoff_time ?? "9999").localeCompare(b.kickoff_time ?? "9999") || a.id - b.id)[0];
      const home = next?.team_h === t.id;
      const nextFixture: NextFixture | null = next
        ? { gameweek: next.event, opponent: shortNames.get(home ? next.team_a : next.team_h) ?? "—", home }
        : null;
      return [t.id, { played: own.filter(isResult).length, nextFixture }] as const;
    }),
  );

  const close: BookingRow[] = [];
  const suspended: SuspendedRow[] = [];
  for (const e of [...bootstrap.elements].sort(byOwnership)) {
    const cards = { yellowCards: e.yellow_cards };
    if (e.status === "s") {
      suspended.push({ ...toPlayer(e), ...cards, redCards: e.red_cards, news: e.news.trim() });
    }
    const club = clubs.get(e.team);
    if (!club || e.status === "u" || e.minutes < club.played * 90 * MIN_MINUTES_SHARE) continue;
    const booking = nextBooking(e.yellow_cards, club.played);
    if (!booking || booking.cardsAway > 2 || booking.matchesLeft < booking.cardsAway) continue;
    close.push({ ...toPlayer(e), ...cards, ...booking, nextFixture: club.nextFixture });
  }

  const twoAway = close.filter((r) => r.cardsAway === 2);
  return {
    oneAway: close.filter((r) => r.cardsAway === 1),
    twoAway: twoAway.slice(0, twoAwayLimit),
    twoAwayTotal: twoAway.length,
    suspended,
  };
}
