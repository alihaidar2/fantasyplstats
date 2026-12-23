// The Elite teams page's charts and chip tracker: how many of the managers
// owned a player by gameweek, each manager's overall rank through the season,
// and the chips they have played and still hold. Everything is worked out at
// build time, down to the SVG paths, so the page draws it with no JavaScript.
// Pure; relative imports, not `@/`, so the Vitest tests can import it.

import { playerKits, type PagePlayer } from "./creator-pages";
import { areaPath, linearScale, linePath, logScale, rankTicks, round1, spreadLabels, type Point } from "./stats/chart-geometry";
import { CHIP_NAMES, CHIP_SETS, chipTracker, openSet, type ChipName, type ChipState, type ChipTracker } from "./creators/chips";
import { MANAGERS } from "./creators/managers";
import { ownershipHistory, ownershipMovers, teamStats } from "./creators/team-stats";
import type { ManagerTeams } from "./creators/teams";
import { formatDeadline } from "./deadline";
import type { Snapshot } from "./fpl";
import { seasonOf } from "./recap/context";
import { managerPath, playerPath } from "./site";

const RANK = new Intl.NumberFormat("en-GB");
const COMPACT = new Intl.NumberFormat("en-GB", { notation: "compact", maximumSignificantDigits: 3 });
/** "8.47k", "115k", "1.38m": the way FPL managers write ranks. */
const shortRank = (rank: number) => COMPACT.format(rank).toLowerCase();

// ─── Ownership trends ───────────────────────────────────────────────────────

/** A sparkline's viewBox. The y axis always runs from nobody to every manager. */
export const SPARK = { width: 160, height: 56, pad: 4 } as const;
/** Charts in each group: 12 in all, a full row of four on a wide screen. */
export const TRENDS_PER_GROUP = 4;

export interface TrendChart extends PagePlayer {
  club: string;
  /** Managers with the player in the first and the newest gameweek drawn. */
  start: number;
  end: number;
  line: string;
  area: string;
  /** Where the line ends. */
  dot: Point;
  /** The whole series in words. */
  label: string;
}

export interface TrendGroup {
  title: string;
  charts: TrendChart[];
}

export interface OwnershipTrends {
  /** The gameweeks at either end of every chart, and the managers at the top of it. */
  from: number;
  to: number;
  managers: number;
  groups: TrendGroup[];
}

type TrendSnapshot = Pick<Snapshot, "bootstrap" | "generatedAt">;

/** The biggest risers and fallers of the last few gameweeks, and the most-owned of the rest. Null before two gameweeks. */
export function buildOwnershipTrends(snapshot: Pick<Snapshot, "bootstrap">, teams: ManagerTeams): OwnershipTrends | null {
  const history = ownershipHistory(teams);
  const from = history[0]?.gameweek;
  const to = teams.gameweek;
  if (from === undefined || from >= to) return null;
  // Everyone followed, not only this week's: a chart can't have more owners than its top.
  const managers = Math.max(...history.map((w) => w.holders));
  if (managers === 0) return null;

  const elements = new Map(snapshot.bootstrap.elements.map((e) => [e.id, e]));
  const clubs = new Map(snapshot.bootstrap.teams.map((t) => [t.id, t.short_name]));
  const kit = playerKits(snapshot);
  const weeks = new Map(history.map((w) => [w.gameweek, w]));
  const x = linearScale([from, to], [SPARK.pad, SPARK.width - SPARK.pad]);
  const y = linearScale([0, managers], [SPARK.height - SPARK.pad, SPARK.pad]);

  const chart = (element: number): TrendChart => {
    const e = elements.get(element);
    // A gameweek with nobody's squad has no count, which isn't the same as nobody owning the player.
    const counts = Array.from({ length: to - from + 1 }, (_, i) => {
      const week = weeks.get(from + i);
      return week && week.holders > 0 ? { gameweek: from + i, count: week.held.get(element) ?? 0 } : null;
    });
    const points = counts.map((c): Point | null => (c ? [x(c.gameweek), y(c.count)] : null));
    const known = counts.filter((c) => c !== null);
    const last = known[known.length - 1];
    const name = e?.web_name ?? `Player ${element}`;
    return {
      name,
      path: e ? playerPath(element) : null,
      ...kit(element),
      club: e ? (clubs.get(e.team) ?? "") : "",
      start: known[0].count,
      end: last.count,
      line: linePath(points),
      area: areaPath(points, SPARK.height - SPARK.pad),
      dot: [round1(x(last.gameweek)), round1(y(last.count))],
      label: `${name}: owned by how many of the ${managers} managers, by gameweek. ${counts.map((c, i) => `GW${from + i} ${c ? c.count : "not known"}`).join(", ")}.`,
    };
  };

  const taken = new Set<number>();
  const take = (ids: readonly number[]) => {
    const picked = ids.filter((id) => !taken.has(id)).slice(0, TRENDS_PER_GROUP);
    for (const id of picked) taken.add(id);
    return picked.map(chart);
  };
  const movers = ownershipMovers(teams);
  const newest = [...(weeks.get(to)?.held ?? [])].sort(([a, m], [b, n]) => n - m || a - b).map(([element]) => element);
  const groups = [
    { title: `Biggest risers since GW${movers?.from ?? from}`, charts: take(movers?.rising.map((m) => m.element) ?? []) },
    { title: `Biggest fallers since GW${movers?.from ?? from}`, charts: take(movers?.falling.map((m) => m.element) ?? []) },
    { title: "Most owned of the rest", charts: take(newest) },
  ].filter((g) => g.charts.length > 0);
  return groups.length ? { from, to, managers, groups } : null;
}

// ─── Rank through the season ────────────────────────────────────────────────

/**
 * The rank chart's plot, in units the page stretches to whatever width it has:
 * every position is also given as a percentage for the HTML labels over it.
 */
export const RANK_PLOT = { width: 600, height: 460, pad: 8 } as const;
/** The room each end label needs, in plot units (the plot is drawn at its own height, so also in px). */
const LABEL_GAP = 16;
/** How many managers are picked out at each end of the table. */
export const RANK_HIGHLIGHTS = 3;

export interface RankLine {
  id: string;
  name: string;
  line: string;
  /** Among the best or worst few now; null for the rest. */
  group: "top" | "bottom" | null;
  /** The line's last point, and where its label sits once labels are moved apart, in plot units. */
  end: Point;
  labelY: number;
  /** "8.47k". */
  now: string;
  /** For the table: the full figure now, then the first, best and worst with their gameweeks. */
  rank: string;
  /** "68,962 (GW1)". */
  first: string;
  best: string;
  worst: string;
}

export interface RankChart {
  from: number;
  to: number;
  /** Best rank now first. */
  lines: RankLine[];
  highlighted: number;
  yTicks: { label: string; y: number }[];
  xTicks: { label: string; x: number }[];
  /** The chart in words. */
  label: string;
}

/** Null until two managers have a rank in two gameweeks. */
export function buildRankChart(teams: ManagerTeams): RankChart | null {
  const names = new Map(MANAGERS.map((m) => [m.id, m.name]));
  const to = teams.gameweek;
  const managers = teams.managers
    .map((m) => ({ id: m.id, weeks: m.season.flatMap((w) => (w.overallRank === null ? [] : [{ gameweek: w.gameweek, rank: w.overallRank }])) }))
    .filter((m) => m.weeks.length > 0);
  const drawn = managers.filter((m) => m.weeks.length > 1);
  if (drawn.length < 2) return null;

  const last = (m: (typeof managers)[number]) => m.weeks[m.weeks.length - 1];
  managers.sort((a, b) => last(a).rank - last(b).rank || a.id.localeCompare(b.id));
  const from = Math.min(...managers.map((m) => m.weeks[0].gameweek));
  const ticks = rankTicks(managers.flatMap((m) => m.weeks.map((w) => w.rank)));
  const x = linearScale([from, to], [RANK_PLOT.pad, RANK_PLOT.width - RANK_PLOT.pad]);
  const y = logScale([ticks[0], ticks[ticks.length - 1]], [RANK_PLOT.pad, RANK_PLOT.height - RANK_PLOT.pad]);
  const labels = spreadLabels(managers.map((m) => y(last(m).rank)), LABEL_GAP, [LABEL_GAP / 2, RANK_PLOT.height - LABEL_GAP / 2]);
  const highlighted = Math.min(RANK_HIGHLIGHTS, Math.floor(managers.length / 2));

  const lines = managers.map((m, i): RankLine => {
    const byGameweek = new Map(m.weeks.map((w) => [w.gameweek, w.rank]));
    const points = Array.from({ length: to - from + 1 }, (_, k): Point | null => {
      const rank = byGameweek.get(from + k);
      return rank === undefined ? null : [x(from + k), y(rank)];
    });
    const best = m.weeks.reduce((a, w) => (w.rank < a.rank ? w : a));
    const worst = m.weeks.reduce((a, w) => (w.rank > a.rank ? w : a));
    const dated = (w: { gameweek: number; rank: number }) => `${RANK.format(w.rank)} (GW${w.gameweek})`;
    const now = last(m);
    return {
      id: m.id,
      name: names.get(m.id) ?? m.id,
      line: linePath(points),
      group: i < highlighted ? "top" : i >= managers.length - highlighted ? "bottom" : null,
      end: [round1(x(now.gameweek)), round1(y(now.rank))],
      labelY: round1(labels[i]),
      now: shortRank(now.rank),
      rank: RANK.format(now.rank),
      first: dated(m.weeks[0]),
      best: dated(best),
      worst: dated(worst),
    };
  });

  const step = Math.max(1, Math.ceil((to - from) / 5));
  const xTicks = Array.from({ length: to - from + 1 }, (_, i) => to - i)
    .filter((gw) => (to - gw) % step === 0)
    .reverse();
  const best = lines[0];
  const worst = lines[lines.length - 1];
  return {
    from,
    to,
    lines,
    highlighted,
    yTicks: ticks.map((t) => ({ label: shortRank(t), y: round1(y(t)) })),
    xTicks: xTicks.map((gw) => ({ label: `GW${gw}`, x: round1(x(gw)) })),
    label: `Overall rank of ${lines.length} managers from Gameweek ${from} to ${to}, best at the top. ${best.name} is highest now at ${best.rank}; ${worst.name} is lowest at ${worst.rank}. The table below has each manager's figures.`,
  };
}

// ─── Chips ──────────────────────────────────────────────────────────────────

export const CHIP_LABELS: Record<ChipName, string> = { wildcard: "Wildcard", freehit: "Free Hit", bboost: "Bench Boost", "3xc": "Triple Captain" };

const CHIP_CODES: Record<ChipName, string> = { wildcard: "WC", freehit: "FH", bboost: "BB", "3xc": "TC" };

export interface ChipPanel {
  name: ChipName;
  label: string;
  /** "WC", for narrow columns. */
  code: string;
  /** "3 of 18 still have it", "All 18 have played it", "2 of 18 never played it". */
  summary: string;
  /** Who still has it, best rank first. */
  left: string[];
  /** Managers who played it in each gameweek of the set. */
  bars: number[];
  /** The histogram in words. */
  barsLabel: string;
}

export interface ChipSection {
  /** "First set", "Second set". */
  title: string;
  from: number;
  to: number;
  /** Where the set stands: when it must be played by, or that it has gone. */
  note: string;
  managers: number;
  panels: ChipPanel[];
  /** The tallest bar of any of the four histograms, so they share a scale. */
  tallest: number;
  /** One cell per chip, in the panels' order. */
  rows: { name: string; path: string; chips: ChipState[] }[];
}

function chipSection(snapshot: Pick<Snapshot, "bootstrap">, tracker: ChipTracker, gameweek: number): ChipSection {
  const names = new Map(MANAGERS.map((m) => [m.id, m.name]));
  const nameOf = (id: string) => names.get(id) ?? id;
  const { set, counts } = tracker;
  const total = tracker.managers.length;
  const open = gameweek < set.to;
  const deadline = snapshot.bootstrap.events.find((e) => e.id === set.to)?.deadline_time;
  return {
    title: tracker.index === 0 ? "First set" : "Second set",
    from: set.from,
    to: set.to,
    note: open
      ? `To be played by the Gameweek ${set.to} deadline${deadline ? ` (${formatDeadline(deadline)})` : ""}, or lost.${tracker.index === 0 ? ` Everyone gets a second set from Gameweek ${set.to + 1}.` : ""}`
      : `The Gameweek ${set.to} deadline has passed, so chips not played from this set are gone.`,
    managers: total,
    panels: counts.map((c): ChipPanel => {
      const unplayed = total - c.played;
      const played = c.byGameweek.flatMap((n, i) => (n ? [`${n} in GW${set.from + i}`] : []));
      return {
        name: c.name,
        label: CHIP_LABELS[c.name],
        code: CHIP_CODES[c.name],
        summary: unplayed === 0 ? `All ${total} have played it` : open ? `${unplayed} of ${total} still ${unplayed === 1 ? "has" : "have"} it` : `${unplayed} of ${total} never played it`,
        left: c.left.map(nameOf),
        bars: c.byGameweek,
        barsLabel: played.length ? `When they played it: ${played.join(", ")}.` : "Nobody has played it yet.",
      };
    }),
    tallest: Math.max(1, ...counts.flatMap((c) => c.byGameweek)),
    rows: tracker.managers.map((m) => ({ name: nameOf(m.id), path: managerPath(m.id), chips: m.chips })),
  };
}

/** The set that can be played now, then (from Gameweek 19) the one before it. Empty when the rules or histories aren't known. */
export function buildChipSections(snapshot: Pick<Snapshot, "bootstrap">, teams: ManagerTeams): ChipSection[] {
  const now = openSet(teams.gameweek);
  return CHIP_SETS.map((_, i) => i)
    .filter((i) => i <= now)
    .reverse()
    .flatMap((i) => {
      const tracker = chipTracker(teams, i);
      return tracker ? [chipSection(snapshot, tracker, teams.gameweek)] : [];
    });
}

/** For a manager's own page: "Wildcard, Free Hit (by GW19)", "none", or null when it isn't known. */
export function chipsLeft(teams: ManagerTeams | null, id: string): string | null {
  const tracker = teams && chipTracker(teams);
  const manager = tracker?.managers.find((m) => m.id === id);
  if (!tracker || !manager) return null;
  const left = CHIP_NAMES.filter((_, i) => manager.chips[i].state === "left").map((name) => CHIP_LABELS[name]);
  return left.length ? `${left.join(", ")} (by GW${tracker.set.to})` : "none";
}

// ─── All of it ──────────────────────────────────────────────────────────────

export interface EliteTrends {
  ownership: OwnershipTrends | null;
  ranks: RankChart | null;
  chips: ChipSection[];
}

/** Null on the same terms as buildTeamsPage: no file, another season's, or no manager with a team. */
export function buildEliteTrends(snapshot: TrendSnapshot, teams: ManagerTeams | null): EliteTrends | null {
  if (!teams || teams.season !== seasonOf(snapshot) || teamStats(teams).managers === 0) return null;
  return { ownership: buildOwnershipTrends(snapshot, teams), ranks: buildRankChart(teams), chips: buildChipSections(snapshot, teams) };
}
