// FPL's scoring rules for one season, written down once: the table at the top
// of /points/. live-points.ts works the same rules out from the points FPL
// awarded, independently, and checkScoringRules compares the two; neither is
// ever adjusted to fit the other (test/scoring-rules.test.ts).
//
// The rules are data with their season beside them. In any other season the
// page leaves the table out until somebody has read FPL's rules again and
// changed SCORING_RULES_SEASON (docs/new-season.md). The snapshot has no
// scoring rules to build this from: FPL's bootstrap has points by position
// (`game_config.scoring`), but the snapshot doesn't keep it, and in 2025/26 it
// had none of the thresholds (60 minutes, 2 goals, 3 saves, 10 or 12 defensive
// contributions).
//
// No Next.js, React or `@/` imports.

import type { Snapshot } from "../fpl";
import { pointsLive, type PositionId } from "./live-points";

/** The season the rules below were checked for. */
export const SCORING_RULES_SEASON = "2026-27";

/** Where they come from. Read on 26 December 2026. */
export const SCORING_RULES_SOURCE = {
  title: "FPL basics explained: Scoring points",
  url: "https://www.premierleague.com/en/news/2174909",
  published: "2026-07-20",
} as const;

/** That outfield players alone earn defensive contributions, and at most 2 points a match, is from here. */
export const DEFENSIVE_CONTRIBUTION_SOURCE =
  "https://www.premierleague.com/en/news/4361991/whats-happening-with-defensive-contribution-points-in-202627-fantasy";

/**
 * Two things the page says about red cards aren't in FPL's guide: a player sent
 * off is still charged with the goals the team concedes afterwards, and the -3
 * includes a yellow card in the same match. They rest on the points awarded in
 * 2026/27 (test/scoring-rules.test.ts) and on what others report of FPL's
 * help pages, which can't be read without a browser. The page says so.
 */

/**
 * - each: points for every one (a goal, a card), or for every `every` of them.
 * - reach: points once in a match, for the highest `from` the count reaches.
 */
export type ScoringRule =
  | { kind: "each"; points: number; every: number }
  | { kind: "reach"; levels: readonly { from: number; points: number }[] };

const each = (points: number, every = 1): ScoringRule => ({ kind: "each", points, every });
const reach = (...levels: [from: number, points: number][]): ScoringRule => ({
  kind: "reach",
  levels: levels.map(([from, points]) => ({ from, points })),
});
/** Worth nothing in that position. */
const NOTHING = each(0);

const all = (rule: ScoringRule): Record<PositionId, ScoringRule> => ({ 1: rule, 2: rule, 3: rule, 4: rule });

/**
 * Each action's rule by position, by FPL's identifier. Null where FPL's page
 * doesn't say: it names no position for a penalty save, and none of its pages
 * says what one by an outfield player in goal is worth.
 */
export const SCORING_RULES: Readonly<Record<string, Readonly<Record<PositionId, ScoringRule | null>>>> = {
  minutes: all(reach([1, 1], [60, 2])),
  goals_scored: { 1: each(10), 2: each(6), 3: each(5), 4: each(4) },
  assists: all(each(3)),
  clean_sheets: { 1: each(4), 2: each(4), 3: each(1), 4: NOTHING },
  saves: { 1: each(1, 3), 2: NOTHING, 3: NOTHING, 4: NOTHING },
  penalties_saved: { 1: each(5), 2: null, 3: null, 4: null },
  defensive_contribution: { 1: NOTHING, 2: reach([10, 2]), 3: reach([12, 2]), 4: reach([12, 2]) },
  bonus: all(each(1)),
  goals_conceded: { 1: each(-1, 2), 2: each(-1, 2), 3: NOTHING, 4: NOTHING },
  penalties_missed: all(each(-2)),
  yellow_cards: all(each(-1)),
  red_cards: all(each(-3)),
  own_goals: all(each(-2)),
};

/** What `value` of an action earns in one match, or undefined where the rules don't say. */
export function scoringPoints(action: string, position: number, value: number): number | undefined {
  if (value === 0) return 0;
  const rule = SCORING_RULES[action]?.[position as PositionId];
  if (!rule) return undefined;
  if (rule.kind === "each") return rule.points === 0 ? 0 : Math.floor(value / rule.every) * rule.points;
  return rule.levels.reduce((points, level) => (value >= level.from ? level.points : points), 0);
}

// ─── The table ──────────────────────────────────────────────────────────────

export interface ScoringCell {
  /** "+4", "-1", "+1 to +3", or null: worth nothing, or it doesn't come up. */
  text: string | null;
  points: number;
  /** What the position needs, where positions differ: "10 or more". */
  needs?: string;
}

export interface ScoringRow {
  id: string;
  label: string;
  note?: string;
  cells: Record<PositionId, ScoringCell>;
}

/** The rows in the order the page shows them: what earns points, then what costs them. */
const ROWS: readonly { action: string; label: string; note?: string; level?: number }[] = [
  { action: "minutes", level: 0, label: "Plays under 60 minutes" },
  { action: "minutes", level: 1, label: "Plays 60 minutes or more", note: "2 in all. Stoppage time doesn't count" },
  { action: "goals_scored", label: "Goal" },
  { action: "assists", label: "Assist" },
  { action: "clean_sheets", label: "Clean sheet", note: "60 minutes or more with no goal conceded. Goals after a substitution don't count" },
  { action: "saves", label: "Every 3 saves" },
  { action: "penalties_saved", label: "Penalty saved" },
  { action: "defensive_contribution", label: "Enough defensive contributions", note: "Once a match" },
  { action: "bonus", label: "Bonus", note: "For the best three in the match, more if they tie" },
  { action: "goals_conceded", label: "Every 2 goals conceded", note: "While on the pitch, and after being sent off" },
  { action: "penalties_missed", label: "Penalty missed" },
  { action: "yellow_cards", label: "Yellow card" },
  { action: "red_cards", label: "Red card" },
  { action: "own_goals", label: "Own goal" },
];

const signed = (n: number) => (n > 0 ? `+${n}` : String(n));

function cell(action: string, rule: ScoringRule | null, level = 0): ScoringCell {
  const points = rule === null ? 0 : rule.kind === "each" ? rule.points : rule.levels[level].points;
  if (points === 0) return { text: null, points };
  if (action === "bonus") return { text: "+1 to +3", points };
  return {
    text: signed(points),
    points,
    ...(action === "defensive_contribution" && rule?.kind === "reach" && { needs: `${rule.levels[level].from} or more` }),
  };
}

/** The rules table for a season, or null when the rules were written for another one. */
export function scoringTable(season: string): ScoringRow[] | null {
  if (season !== SCORING_RULES_SEASON) return null;
  return ROWS.map(({ action, label, note, level }) => {
    const rules = SCORING_RULES[action];
    const of = (p: PositionId) => cell(action, rules[p], level);
    return { id: level === undefined ? action : `${action}-${level}`, label, note, cells: { 1: of(1), 2: of(2), 3: of(3), 4: of(4) } };
  });
}

// ─── The check ──────────────────────────────────────────────────────────────

export interface ScoringMisfit {
  action: string;
  position: number;
  value: number;
  /** What FPL awarded. */
  awarded: number;
  /** What the rules say, or undefined when they don't. */
  expected: number | undefined;
}

export interface ScoringCheck {
  /** Lines in FPL's points breakdown for the gameweek the page reads. */
  lines: number;
  /** Of those, how many earned exactly what the rules say. */
  agree: number;
  /** One for each different line that didn't. */
  misfits: ScoringMisfit[];
}

/** Every line of FPL's own points breakdown against the rules. */
export function checkScoringRules(snapshot: Pick<Snapshot, "bootstrap" | "live"> & Pick<Partial<Snapshot>, "previousLive">): ScoringCheck {
  const positions = new Map(snapshot.bootstrap.elements.map((e) => [e.id, e.element_type]));
  const misfits = new Map<string, ScoringMisfit>();
  let lines = 0;
  let agree = 0;
  for (const player of pointsLive(snapshot)?.elements ?? []) {
    const position = positions.get(player.id);
    if (position === undefined) continue;
    for (const { identifier: action, value, points: awarded } of player.explain.flatMap((x) => x.stats)) {
      lines++;
      const expected = scoringPoints(action, position, value);
      if (expected === awarded) agree++;
      else misfits.set(`${action}:${position}:${value}:${awarded}`, { action, position, value, awarded, expected });
    }
  }
  return { lines, agree, misfits: [...misfits.values()] };
}
