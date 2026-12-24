// The player page's season stats: which figures each panel shows, in order.
// The page packs a player's values with this list (packPlayerStats) and the
// panels unpack them with it (player-figures.tsx), so labels and values can't
// get out of step. Not a client module, because the server calls the packing.

import type { PlayerDetail, Snapshot } from "@/lib/fpl";
import { formatNumber, formatSigned } from "./player-format";

type Stats = PlayerDetail["stats"];
export type StatValue = string | number;

/**
 * A key figure: label, value and the note under it. `lead` is the start of the
 * note set in bold ("▲ £0.4m"), in the rise or fall colour when `tone` says so
 * (the arrow carries the meaning; the colour only repeats it).
 */
export type PlayerKpi = [label: string, value: StatValue, note: string, lead?: string, tone?: "up" | "dn"];

/** One of the next fixtures in the band: gameweek, opponent's short name, 1 at home, difficulty, "26 Dec". A blank gameweek is just its number. */
export type PlayerFixture = [gameweek: number, opponent: string, home: 0 | 1, difficulty: number, date?: string] | [gameweek: number];

const FIXTURE_DATE = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: "Europe/London" });

/** How many cells the band's fixtures have. */
const NEXT_FIXTURES = 6;

/**
 * A club's next fixtures from the next deadline on, in kickoff order, six at
 * most: a double gameweek gives two of them, a blank one with no match. Empty
 * once the season's last deadline has passed, or with no match left.
 */
export function nextFixtures({ bootstrap, fixtures }: Pick<Snapshot, "bootstrap" | "fixtures">, teamId: number): PlayerFixture[] {
  const next = bootstrap.events.find((e) => e.is_next)?.id;
  if (next === undefined) return [];
  const short = new Map(bootstrap.teams.map((t) => [t.id, t.short_name]));
  const ours = fixtures
    .filter((f) => f.event !== null && f.event >= next && !f.finished && (f.team_h === teamId || f.team_a === teamId))
    .sort((a, b) => a.event! - b.event! || (a.kickoff_time ?? "").localeCompare(b.kickoff_time ?? "") || a.id - b.id);
  if (ours.length === 0) return [];
  return bootstrap.events
    .filter((e) => e.id >= next)
    .flatMap(({ id }): PlayerFixture[] => {
      const week = ours.filter((f) => f.event === id);
      if (week.length === 0) return [[id]];
      return week.map((f) => {
        const home = f.team_h === teamId;
        const fixture: PlayerFixture = [
          id,
          short.get(home ? f.team_a : f.team_h) ?? "?",
          home ? 1 : 0,
          home ? f.team_h_difficulty : f.team_a_difficulty,
        ];
        if (f.kickoff_time) fixture.push(FIXTURE_DATE.format(new Date(f.kickoff_time)));
        return fixture;
      });
    })
    .slice(0, NEXT_FIXTURES);
}

/**
 * The model's figures in the band: gameweek, expected points, the next gameweeks' (later ones counting
 * less), start chance in percent (null in a blank), and how many gameweeks the third covers when that
 * isn't three: two, or one, at the end of the season.
 */
export type PlayerXp = [gameweek: number, points: number, points3: number, start: number | null, weeks?: number];

export interface StatRow {
  label: string;
  /** The label is an abbreviation of this. */
  abbr?: string;
  /** Plain text before the abbreviation. */
  prefix?: string;
  value: (s: Stats) => StatValue;
}

export const STAT_GROUPS: { title: string; rows: StatRow[] }[] = [
  {
    title: "Attack",
    rows: [
      { label: "Goals", value: (s) => s.goals_scored },
      { label: "Assists", value: (s) => s.assists },
      { label: "xG", abbr: "Expected goals", value: (s) => s.expected_goals },
      { label: "xA", abbr: "Expected assists", value: (s) => s.expected_assists },
      { label: "xGI", abbr: "Expected goal involvements", value: (s) => s.expected_goal_involvements },
      { prefix: "Goals minus ", label: "xG", abbr: "expected goals", value: (s) => formatSigned(s.goalsMinusXg, 2) },
    ],
  },
  {
    title: "Defence",
    rows: [
      { label: "Clean sheets", value: (s) => s.clean_sheets },
      { label: "Conceded", value: (s) => s.goals_conceded },
      { label: "xGC", abbr: "Expected goals conceded", value: (s) => s.expected_goals_conceded },
      { label: "Saves", value: (s) => s.saves },
      { label: "Defensive contribution", value: (s) => s.defensive_contribution },
      { label: "Per 90 minutes", value: (s) => formatNumber(s.defensive_contribution_per_90, 2) },
    ],
  },
  {
    title: "Bonus and ICT",
    rows: [
      { label: "Bonus", value: (s) => s.bonus },
      { label: "BPS", abbr: "Bonus points system", value: (s) => s.bps },
      { label: "Influence", value: (s) => s.influence },
      { label: "Creativity", value: (s) => s.creativity },
      { label: "Threat", value: (s) => s.threat },
      { label: "ICT index", value: (s) => s.ict_index },
    ],
  },
  {
    title: "Time and cards",
    rows: [
      { label: "Minutes", value: (s) => formatNumber(s.minutes) },
      { label: "Starts", value: (s) => s.starts },
      { label: "Yellow cards", value: (s) => s.yellow_cards },
      { label: "Red cards", value: (s) => s.red_cards },
      { label: "Own goals", value: (s) => s.own_goals },
      { label: "Penalties missed", value: (s) => s.penalties_missed },
    ],
  },
];

/** Every figure in STAT_GROUPS, one list per group, in the same order. */
export function packPlayerStats(stats: Stats): StatValue[][] {
  return STAT_GROUPS.map((g) => g.rows.map((r) => r.value(stats)));
}
