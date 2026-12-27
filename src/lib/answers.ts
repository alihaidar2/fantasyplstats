// The plain sentence near the top of a page that answers what people open it
// for ("who is suspended?"), built from the same data as the page's lists, so
// it can't disagree with them or go out of date. Each returns null when there
// is nothing to say. Names are the most-owned first.
//
// Pure; relative imports, not `@/`, so the Vitest tests can import it.

import { rankRuns, type FixtureMatrix } from "./fpl/transforms";
import type { SchedulePlanner } from "./stats/matches";
import type { AvailabilityGroup, HubPlayer, PriceChanges } from "./stats/players-hub";

/** How many names a sentence gives before it stops. */
const NAMES = 3;
/** A list people want whole: past this it ends "and 4 more". */
const LONG = 12;

/** "A", "A and B", "A, B and C". */
export function listWords(items: readonly string[]): string {
  return items.length < 2 ? (items[0] ?? "") : `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`;
}

/** As listWords, but at most `max` of them: "A, B and 3 more". */
const upTo = (items: readonly string[], max: number) =>
  listWords(items.length > max ? [...items.slice(0, max), `${items.length - max} more`] : items);

const named = (p: HubPlayer) => `${p.name} (${p.team})`;

/** The clubs with the easiest and hardest fixtures in the gameweeks the page opens on. Null once no deadline is left. */
export function fixturesAnswer(matrix: FixtureMatrix, clubName: (code: string) => string): string | null {
  if (matrix.next === null) return null;
  const [from, to] = matrix.defaultRange;
  const ranked = rankRuns(matrix.rows, from, to);
  if (ranked.length < NAMES * 2) return null;
  const clubs = (runs: typeof ranked) => listWords(runs.map((r) => clubName(r.team)));
  const when = from === to ? `In Gameweek ${from}` : `In Gameweeks ${from} to ${to}`;
  return `${when}, ${clubs(ranked.slice(0, NAMES))} have the easiest fixtures on average, and ${clubs(ranked.slice(-NAMES).reverse())} the hardest.`;
}

/** "The most-owned doubts are A, B and C", with the verb to match. */
const mostOwned = (what: { one: string; many: string }, players: readonly { name: string }[]) =>
  players.length === 1 ? `The only ${what.one} is ${players[0].name}` : `The most-owned ${what.many} are ${listWords(players.slice(0, NAMES).map((p) => p.name))}`;

const STATUS_WORDS = {
  injured: { one: "injured player", many: "injured players" },
  doubtful: { one: "doubt", many: "doubts" },
  suspended: { one: "suspended player", many: "suspended players" },
} as const;

/** The most-owned players FPL lists as injured, doubtful and suspended. */
export function injuriesAnswer(groups: readonly AvailabilityGroup[]): string | null {
  const parts = Object.entries(STATUS_WORDS).flatMap(([status, what]) => {
    const players = groups.find((g) => g.status === status)?.players ?? [];
    return players.length ? [`${mostOwned(what, players)}.`] : [];
  });
  return parts.length ? parts.join(" ") : null;
}

/** Everyone suspended, or the most-owned of them. */
export function suspendedAnswer(suspended: readonly HubPlayer[]): string | null {
  return suspended.length ? `Suspended now: ${upTo(suspended.map(named), LONG)}.` : "FPL lists nobody as suspended.";
}

/** The most-owned players whose price has moved. `since` is the period: "since the Gameweek 16 deadline". */
export function pricesAnswer({ risers, fallers }: Pick<PriceChanges, "risers" | "fallers">, since: string): string | null {
  const parts = ([["riser", risers], ["faller", fallers]] as const).flatMap(([word, rows]) =>
    rows.length
      ? [`the most-owned ${word}${rows.length > 1 ? "s are" : " is"} ${listWords([...rows].sort((a, b) => b.ownership - a.ownership).slice(0, NAMES).map((p) => p.name))}`]
      : [],
  );
  return parts.length ? `${since[0].toUpperCase()}${since.slice(1)}, ${parts.join(", and ")}.` : null;
}

/** When the next double and the next blank are and whose, or that there are none. Null when no gameweek is left. */
export function doublesAnswer({ weeks }: Pick<SchedulePlanner, "weeks">): string | null {
  if (weeks.length === 0) return null;
  const double = weeks.find((w) => w.doubles.length > 0);
  const blank = weeks.find((w) => w.blanks.length > 0);
  const last = weeks.at(-1)!.gameweek;
  const span = weeks.length === 1 ? `in Gameweek ${last}, the only one left` : `in each of Gameweeks ${weeks[0].gameweek} to ${last}`;
  if (!double && !blank) return `FPL has no double or blank gameweek in its fixture list at the moment: every club plays exactly once ${span}.`;
  const verb = (n: number, one: string, many: string) => (n === 1 ? one : many);
  return [
    double
      ? `The next double gameweek is Gameweek ${double.gameweek}, when ${upTo(double.doubles.map((d) => d.team.name), LONG)} ${verb(double.doubles.length, "plays", "play")} twice.`
      : "There is no double gameweek in FPL's fixture list at the moment.",
    blank
      ? `The next blank is Gameweek ${blank.gameweek}, when ${upTo(blank.blanks.map((t) => t.name), LONG)} ${verb(blank.blanks.length, "doesn't", "don't")} play.`
      : "No club has a blank.",
  ].join(" ");
}
