// The Top managers page (/creators/teams/top-managers/): what the top 1,000
// and the proven managers own, captain and buy as groups, beside everyone.
// The counts come from the data branch (src/lib/creators/top-managers.ts,
// docs/top-managers.md), checked out in the same folder as the deadline
// archive. Optional: without files the page says so and is left out of the
// menu. Relative imports, not `@/`, so the Vitest tests can import it.
// Server-only: it reads the file system.

import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { playerKits, signed, type PagePlayer } from "./creator-pages";
import {
  effectiveOwnership,
  TOP_MANAGERS_FOLDER,
  topManagersFileSchema,
  topManagersPath,
  topPlayerRow,
  type TopGroup,
  type TopGroupId,
  type TopManagersFile,
  type TopPlayerRow,
} from "./creators/top-managers";
import type { Snapshot } from "./fpl";
import { AVOIDED_MIN_OVERALL, type OwnedPlayer } from "./manager-pages";
import { projectionArchiveDir } from "./projection-pages";
import { seasonOf } from "./recap/context";
import type { EliteOwnership } from "./stats/squad-vs-elite";
import { playerPath } from "./site";

/**
 * The season's files in `dir`, oldest first; only the newest `last` when
 * given. A file that can't be read is skipped with a warning: a workflow
 * writes them, and a bad one mustn't take the site down.
 */
export function loadTopManagersFiles(
  dir: string = projectionArchiveDir(),
  season: string,
  { last = Infinity, warn = console.warn }: { last?: number; warn?: (line: string) => void } = {},
): TopManagersFile[] {
  const folder = path.join(dir, TOP_MANAGERS_FOLDER, season);
  if (!existsSync(folder)) return [];
  const gameweeks = readdirSync(folder)
    .flatMap((name) => /^gw(\d{2})\.json$/.exec(name)?.[1] ?? [])
    .map(Number)
    .sort((a, b) => b - a);
  const files: TopManagersFile[] = [];
  for (const gameweek of gameweeks) {
    if (files.length >= last) break;
    const file = topManagersPath(dir, season, gameweek);
    try {
      const parsed = topManagersFileSchema.parse(JSON.parse(readFileSync(file, "utf8")));
      if (parsed.season !== season || parsed.gameweek !== gameweek) throw new Error(`it holds ${parsed.season} gameweek ${parsed.gameweek}`);
      files.unshift(parsed);
    } catch (error) {
      warn(`Skipping the top managers file ${file}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  return files;
}

// ─── The page ───────────────────────────────────────────────────────────────

export interface ShareRow extends PagePlayer {
  /** Teams, and that as a share of the group, 0 to 100. */
  count: number;
  percent: number;
}

export interface GroupView {
  id: TopGroupId;
  /** "Proven managers", "The top 1,000". */
  title: string;
  /** For the middle of a sentence. */
  short: string;
  teams: number;
  /** The top 1,000's ranks were read after the gameweek began. */
  late: boolean;
  captains: ShareRow[];
  /** Null when this group's transfers weren't looked up. */
  bought: ShareRow[] | null;
  sold: ShareRow[] | null;
  movers: number;
  backed: OwnedPlayer[];
  avoided: OwnedPlayer[];
  /** For the browser's "your squad" comparison: everyone at least one in 200 of them owns. */
  ownership: EliteOwnership;
}

export interface TopTableRow extends PagePlayer {
  position: string;
  /** Everyone's ownership, 0 to 100, one decimal. */
  overall: number;
  /** Owned and effective ownership in each group, in the order of `groups`; whole percent. */
  groups: { owned: number; effective: number }[];
}

export interface TopManagersPage {
  gameweek: number;
  captured: string;
  groups: GroupView[];
  /** Highest effective ownership in the first group. */
  top: { player: PagePlayer; effective: number; overall: number }[];
  table: TopTableRow[];
  chips: { chip: string; shares: number[]; everyone: number | null }[];
  /** Average points in the newest settled gameweek with figures: a group each, then everyone. */
  scores: { gameweek: number; groups: { short: string; net: number }[]; everyone: number } | null;
}

const TITLES: Record<TopGroupId, [title: string, short: string]> = {
  proven: ["Proven managers", "proven managers"],
  top1000: ["The top 1,000", "top 1,000"],
};
const POSITIONS: Record<number, string> = { 1: "GKP", 2: "DEF", 3: "MID", 4: "FWD" };
const CHIPS = [
  ["wildcard", "Wildcard"],
  ["freehit", "Free Hit"],
  ["bboost", "Bench Boost"],
  ["3xc", "Triple Captain"],
] as const;

export const TOP_LIST_LENGTH = 6;
/** The table lists players at least this share of a group, or of everyone, owns. */
export const TABLE_MIN_OWNED = 10;

const share = (count: number, base: number) => (base > 0 ? (100 * count) / base : 0);

/** The proven group first: it is the one that isn't picked by how this season has gone. */
const inOrder = (file: TopManagersFile): TopGroup[] => [...file.groups].sort((a, b) => Number(b.id === "proven") - Number(a.id === "proven"));

/** The page's data from the season's newest files, or null when there are none for this season. */
export function buildTopManagersPage(snapshot: Pick<Snapshot, "bootstrap" | "generatedAt">, files: readonly TopManagersFile[]): TopManagersPage | null {
  const file = files.at(-1);
  if (!file || file.season !== seasonOf(snapshot)) return null;
  const { events } = snapshot.bootstrap;
  const elements = new Map(snapshot.bootstrap.elements.map((e) => [e.id, e]));
  const kit = playerKits(snapshot);
  const player = (id: number): PagePlayer => {
    const e = elements.get(id);
    return e ? { name: e.web_name, path: playerPath(e), ...kit(id) } : { name: `Player ${id}`, path: null };
  };
  const overallOf = (id: number) => Number(elements.get(id)?.selected_by_percent ?? 0);

  const groups = inOrder(file).map((group) => ({ group, rows: new Map(group.players.map((r) => [r[0], topPlayerRow(r)])) }));

  const list = (rows: Iterable<TopPlayerRow>, pick: (r: TopPlayerRow) => number, base: number): ShareRow[] =>
    [...rows]
      .filter((r) => pick(r) > 0)
      .sort((a, b) => pick(b) - pick(a) || a.id - b.id)
      .slice(0, TOP_LIST_LENGTH)
      .map((r) => ({ ...player(r.id), count: pick(r), percent: Math.round(share(pick(r), base)) }));

  const views = groups.map(({ group, rows }): GroupView => {
    const gaps = [...elements.keys()].map((id): OwnedPlayer => {
      const row = rows.get(id);
      const elite = Math.round(share(row?.owned ?? 0, group.teams));
      const gap = elite - Math.round(overallOf(id));
      return {
        ...player(id),
        club: kit(id).club ?? "",
        position: POSITIONS[elements.get(id)!.element_type] ?? "",
        count: row?.owned ?? 0,
        elite,
        overall: overallOf(id),
        gap: signed(gap),
        gapSign: Math.sign(gap) as -1 | 0 | 1,
        started: row?.started ?? 0,
        captained: row?.captained ?? 0,
      };
    });
    const gapOf = (p: OwnedPlayer) => p.elite - p.overall;
    const known = group.movers !== null;
    return {
      id: group.id,
      title: TITLES[group.id][0],
      short: TITLES[group.id][1],
      teams: group.teams,
      late: group.ranked === "after",
      captains: list(rows.values(), (r) => r.captained, group.teams),
      bought: known ? list(rows.values(), (r) => r.bought, group.movers!) : null,
      sold: known ? list(rows.values(), (r) => r.sold, group.movers!) : null,
      movers: group.movers ?? 0,
      backed: gaps.filter((p) => gapOf(p) >= 1).sort((a, b) => gapOf(b) - gapOf(a)).slice(0, TOP_LIST_LENGTH),
      avoided: gaps
        .filter((p) => p.overall >= AVOIDED_MIN_OVERALL && gapOf(p) <= -1)
        .sort((a, b) => gapOf(a) - gapOf(b))
        .slice(0, TOP_LIST_LENGTH),
      ownership: {
        gameweek: file.gameweek,
        managers: group.teams,
        owned: [...rows.values()]
          .filter((r) => share(r.owned, group.teams) >= 0.5)
          .sort((a, b) => b.owned - a.owned || a.id - b.id)
          .map((r) => [r.id, r.owned, r.captained] as const),
      },
    };
  });

  const effective = (i: number, id: number) => {
    const row = groups[i].rows.get(id);
    return row ? Math.round(effectiveOwnership(row, groups[i].group.teams)) : 0;
  };
  const table = [...elements.values()]
    .filter((e) => overallOf(e.id) >= TABLE_MIN_OWNED || groups.some(({ group, rows }) => share(rows.get(e.id)?.owned ?? 0, group.teams) >= TABLE_MIN_OWNED))
    .map((e): TopTableRow => ({
      ...player(e.id),
      position: POSITIONS[e.element_type] ?? "",
      overall: overallOf(e.id),
      groups: groups.map(({ group, rows }, i) => ({ owned: Math.round(share(rows.get(e.id)?.owned ?? 0, group.teams)), effective: effective(i, e.id) })),
    }))
    .sort((a, b) => b.groups[0].effective - a.groups[0].effective || b.groups[0].owned - a.groups[0].owned || b.overall - a.overall || a.name.localeCompare(b.name));

  const event = events.find((e) => e.id === file.gameweek);
  const played = new Map(event?.chip_plays.map((c) => [c.chip_name, c.num_played]) ?? []);
  const chips = CHIPS.map(([key, chip]) => ({
    chip,
    shares: groups.map(({ group }) => share(group.chips[key], group.teams)),
    everyone: event && event.ranked_count > 0 && played.has(key) ? share(played.get(key)!, event.ranked_count) : null,
  }));

  const scored = [...files].reverse().find((f) => f.groups.some((g) => g.points) && events.some((e) => e.id === f.gameweek && e.finished && e.average_entry_score > 0));
  return {
    gameweek: file.gameweek,
    captured: file.capturedAt,
    groups: views,
    top: table.slice(0, TOP_LIST_LENGTH).map((row) => ({ player: { name: row.name, path: row.path, club: row.club, pos: row.pos }, effective: row.groups[0].effective, overall: row.overall })),
    table,
    chips,
    scores: scored
      ? {
          gameweek: scored.gameweek,
          groups: inOrder(scored).flatMap((g) => (g.points ? [{ short: TITLES[g.id][1], net: g.points.net }] : [])),
          everyone: events.find((e) => e.id === scored.gameweek)!.average_entry_score,
        }
      : null,
  };
}

/** For player pages: how many proven managers there are, and the share owning each player, whole percent. Null without a file. */
export function provenOwnership(snapshot: Pick<Snapshot, "bootstrap" | "generatedAt">, files: readonly TopManagersFile[]): { teams: number; percent: Map<number, number> } | null {
  const file = files.at(-1);
  const group = file?.season === seasonOf(snapshot) ? file.groups.find((g) => g.id === "proven") : undefined;
  if (!group || group.teams === 0) return null;
  return { teams: group.teams, percent: new Map(group.players.map((r) => [r[0], Math.round(share(topPlayerRow(r).owned, group.teams))])) };
}

/** How a group of managers owns the players: for pages that list players, not managers. */
export interface GroupOwnership {
  id: TopGroupId;
  /** "Proven managers", "Top 1,000". */
  short: string;
  teams: number;
  /** Percent of the group who own each player, by id; a player nobody has is absent. */
  percent: Map<number, number>;
}

const GROUP_HEADINGS: Record<TopGroupId, string> = { proven: "Proven managers", top1000: "Top 1,000" };

/** Both groups' ownership from the newest file, the proven managers first; empty without one for this season. */
export function groupOwnership(snapshot: Pick<Snapshot, "bootstrap" | "generatedAt">, files: readonly TopManagersFile[]): GroupOwnership[] {
  const file = files.at(-1);
  if (!file || file.season !== seasonOf(snapshot)) return [];
  return inOrder(file)
    .filter((g) => g.teams > 0)
    .map((g) => ({ id: g.id, short: GROUP_HEADINGS[g.id], teams: g.teams, percent: new Map(g.players.map((r) => [r[0], share(topPlayerRow(r).owned, g.teams)])) }));
}
