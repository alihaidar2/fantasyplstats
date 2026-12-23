// View models for the recap pages, the archive and the gameweek stats box.
// Pure functions of the snapshot and the published recaps; relative imports,
// not `@/`, so the Vitest tests can import this file.

import type { Element, Snapshot } from "./fpl";
import { seasonOf } from "./recap/context";
import {
  adjacentRecaps,
  findRecap,
  formatSeason,
  type PublishedCard,
  type PublishedRecap,
} from "./recaps";
import { playerPath } from "./site";

type SnapshotParts = Pick<Snapshot, "bootstrap" | "generatedAt">;

export interface PlayerRef {
  id: number;
  /** FPL's short name ("Haaland"). */
  name: string;
  /** The club's short name ("MCI"). */
  team: string;
  path: string;
}

export interface GameweekStats {
  gameweek: number;
  averageScore: number;
  highestScore: number | null;
  mostCaptained: PlayerRef | null;
  topScorer: (PlayerRef & { points: number }) | null;
  chips: { chip: string; label: string; played: number }[];
}

/** FPL's chip ids in words. An unknown chip keeps its id. */
export const CHIP_LABELS: Record<string, string> = {
  bboost: "Bench Boost",
  "3xc": "Triple Captain",
  freehit: "Free Hit",
  wildcard: "Wildcard",
  manager: "Assistant Manager",
};

/** Looks players up by id and names them as the site does. */
export function playerRefs(bootstrap: Pick<SnapshotParts["bootstrap"], "elements" | "teams">) {
  const elements = new Map(bootstrap.elements.map((e) => [e.id, e]));
  const teams = new Map(bootstrap.teams.map((t) => [t.id, t.short_name]));
  const ref = (e: Element): PlayerRef => ({
    id: e.id,
    name: e.web_name.trim() || `${e.first_name} ${e.second_name}`.trim(),
    team: teams.get(e.team) ?? "—",
    path: playerPath(e.id),
  });
  return (id: number | null | undefined): PlayerRef | null => {
    const element = id == null ? undefined : elements.get(id);
    return element ? ref(element) : null;
  };
}

/**
 * The stats box for one gameweek, from the snapshot's `events` (not the
 * recap's evidence log). Null when the snapshot is from another season than
 * `season` (its events would describe the wrong gameweek), when it has no
 * such gameweek, or when the gameweek hasn't been played yet. A player FPL no
 * longer lists comes back as null rather than a wrong name.
 */
export function buildGameweekStats(
  snapshot: SnapshotParts,
  season: string,
  gameweek: number,
): GameweekStats | null {
  let snapshotSeason: string;
  try {
    snapshotSeason = seasonOf(snapshot);
  } catch {
    return null;
  }
  if (snapshotSeason !== season) return null;

  const event = snapshot.bootstrap.events.find((e) => e.id === gameweek);
  if (!event) return null;
  const played = event.finished || event.data_checked || event.average_entry_score > 0 || !!event.highest_score;
  if (!played) return null;

  const player = playerRefs(snapshot.bootstrap);
  const top = event.top_element_info;
  const topPlayer = player(top?.id);

  return {
    gameweek,
    averageScore: event.average_entry_score,
    highestScore: event.highest_score,
    mostCaptained: player(event.most_captained),
    topScorer: top && topPlayer ? { ...topPlayer, points: top.points } : null,
    chips: [...event.chip_plays]
      .sort((a, b) => b.num_played - a.num_played)
      .map((c) => ({ chip: c.chip_name, label: CHIP_LABELS[c.chip_name] ?? c.chip_name, played: c.num_played })),
  };
}

/** A player on a recap card, as the page links and badges them. */
export interface RecapPlayer {
  path: string;
  /** The club's short name ("MCI"). */
  team: string;
  /** The club's code, for its badge. */
  badge: number;
  /** For the tint behind the player's shirt and the bar's colour. */
  position?: RecapPosition;
}

/** A position as the `pos-*` classes name it ("pos-mid"). */
export type RecapPosition = "gk" | "def" | "mid" | "fwd";

const POSITIONS: Record<number, RecapPosition> = { 1: "gk", 2: "def", 3: "mid", 4: "fwd" };

/** A club on a recap card. */
export interface RecapClub {
  /** "MCI" */
  short: string;
  badge: number;
}

/**
 * Links and badges for the players (by ref, "p411") and clubs (by name) a
 * recap's cards name, from the snapshot. Empty when the snapshot is from
 * another season than the recap (player ids and clubs change between
 * seasons): the cards then show names without links or badges.
 */
export interface RecapEntities {
  players: Record<string, RecapPlayer>;
  clubs: Record<string, RecapClub>;
}

const NO_ENTITIES: RecapEntities = { players: {}, clubs: {} };

/** Every player ref and club name a recap's cards use. */
function namedOnCards(recap: PublishedRecap): { refs: Set<string>; clubs: Set<string> } {
  const refs = new Set<string>();
  const clubs = new Set<string>();
  if (recap.body.kind !== "cards") return { refs, clubs };
  for (const card of recap.body.cards) {
    switch (card.type) {
      case "captaincy":
        refs.add(card.ref);
        for (const t of card.tiles ?? []) if (t.ref) refs.add(t.ref);
        break;
      case "players":
        for (const p of card.players) refs.add(p.ref);
        break;
      case "transfers":
        for (const m of card.moves) refs.add(m.ref);
        break;
      case "notes":
        for (const n of card.items) if (n.ref) refs.add(n.ref);
        break;
      case "matches":
        for (const m of card.matches) clubs.add(m.home).add(m.away);
        break;
      case "numbers":
        break;
    }
  }
  return { refs, clubs };
}

export function buildRecapEntities(snapshot: SnapshotParts, recap: PublishedRecap): RecapEntities {
  let snapshotSeason: string;
  try {
    snapshotSeason = seasonOf(snapshot);
  } catch {
    return NO_ENTITIES;
  }
  if (snapshotSeason !== recap.season) return NO_ENTITIES;

  const { bootstrap } = snapshot;
  const teams = new Map(bootstrap.teams.map((t) => [t.id, t]));
  const elements = new Map(bootstrap.elements.map((e) => [e.id, e]));
  const named = namedOnCards(recap);
  const entities: RecapEntities = { players: {}, clubs: {} };
  for (const ref of named.refs) {
    const element = elements.get(Number(ref.slice(1)));
    const team = element ? teams.get(element.team) : undefined;
    if (element && team) {
      const position = POSITIONS[element.element_type];
      entities.players[ref] = { path: playerPath(element.id), team: team.short_name, badge: team.code, ...(position && { position }) };
    }
  }
  for (const name of named.clubs) {
    const team = bootstrap.teams.find((t) => t.name === name);
    if (team) entities.clubs[name] = { short: team.short_name, badge: team.code };
  }
  return entities;
}

const WIDE_CARDS: ReadonlySet<PublishedCard["type"]> = new Set(["numbers", "captaincy"]);

/**
 * Which cards span both columns where a recap's cards sit two across: the
 * figure strip and the captaincy always, and the last of an odd run of the
 * others between them, so no row is left with a hole.
 */
export function wideCards(types: readonly PublishedCard["type"][]): boolean[] {
  const wide = types.map((type) => WIDE_CARDS.has(type));
  let run = 0;
  for (let i = 0; i <= types.length; i++) {
    if (i < types.length && !wide[i]) {
      run++;
      continue;
    }
    if (run % 2 === 1) wide[i - 1] = true;
    run = 0;
  }
  return wide;
}

/** Who wrote the recap, in words for the note under it. */
export function authorshipNote(model: string): string {
  if (model === "hand-written") {
    return "Written by hand from verified Fantasy Premier League data. Every number was checked automatically against that data, and the recap was reviewed by a person before it was published.";
  }
  return `Written by AI (${model}) from verified Fantasy Premier League data. Every number was checked automatically against that data, and a person reviewed the recap before it was published.`;
}

export interface RecapLink {
  path: string;
  /** "GW3" or "2025/26 GW38" when it's from another season. */
  label: string;
  headline: string;
}

export interface RecapPage {
  recap: PublishedRecap;
  /** The day it was written, in UK time: "22 Dec 2026". */
  writtenLabel: string;
  /** "2026/27" */
  seasonLabel: string;
  stats: GameweekStats | null;
  entities: RecapEntities;
  note: string;
  /** The next older recap. */
  previous: RecapLink | null;
  /** The next newer recap. */
  next: RecapLink | null;
}

function linkTo(target: PublishedRecap | null, from: PublishedRecap): RecapLink | null {
  if (!target) return null;
  const label =
    target.season === from.season ? `GW${target.gameweek}` : `${formatSeason(target.season)} GW${target.gameweek}`;
  return { path: target.path, label, headline: target.headline };
}

/** Everything /recap/<season>/gw<N>/ shows, or null if there's no such recap. */
export function buildRecapPage(
  snapshot: SnapshotParts,
  recaps: readonly PublishedRecap[],
  season: string,
  gameweek: number,
): RecapPage | null {
  const recap = findRecap(recaps, season, gameweek);
  if (!recap) return null;
  const { previous, next } = adjacentRecaps(recaps, recap);
  return {
    recap,
    writtenLabel: writtenFormat.format(new Date(recap.generatedAt)),
    seasonLabel: formatSeason(recap.season),
    stats: buildGameweekStats(snapshot, recap.season, recap.gameweek),
    entities: buildRecapEntities(snapshot, recap),
    note: authorshipNote(recap.model),
    previous: linkTo(previous, recap),
    next: linkTo(next, recap),
  };
}

export interface ArchiveRecap {
  path: string;
  gameweek: number;
  headline: string;
  /** The recap's plain-text summary; the archive card clamps it. */
  summary: string;
  /** When the recap was written (ISO), for `<time dateTime>`. */
  writtenAt: string;
  /** That day in UK time: "22 Dec 2026". */
  writtenLabel: string;
  /** The first two figures of the recap's numbers card ("68", "average score"); none for a recap without one. */
  figures: { value: string; label: string }[];
  /** The most-captained player and their score, from the captaincy card. */
  captain: ArchiveCaptain | null;
}

export interface ArchiveCaptain {
  player: string;
  points: number;
  /** The club's short name and the position, when the snapshot given is of the recap's season and knows the player. */
  team?: string;
  position?: RecapPosition;
}

/** The archive card's key figures, from the recap's own cards. */
function archiveFigures(recap: PublishedRecap, snapshot?: SnapshotParts): Pick<ArchiveRecap, "figures" | "captain"> {
  if (recap.body.kind !== "cards") return { figures: [], captain: null };
  const numbers = recap.body.cards.find((c) => c.type === "numbers");
  const captaincy = recap.body.cards.find((c) => c.type === "captaincy");
  const known = captaincy && snapshot ? buildRecapEntities(snapshot, recap).players[captaincy.ref] : undefined;
  return {
    figures: (numbers?.items ?? []).slice(0, 2).map(({ value, label }) => ({ value, label })),
    captain: captaincy
      ? {
          player: captaincy.player,
          points: captaincy.points,
          ...(known && { team: known.team }),
          ...(known?.position && { position: known.position }),
        }
      : null,
  };
}

export interface ArchiveSeason {
  season: string;
  label: string;
  recaps: ArchiveRecap[];
}

const writtenFormat = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Europe/London",
  day: "numeric",
  month: "short",
  year: "numeric",
});

/**
 * The archive, grouped by season, newest first. Expects newest-first recaps.
 * With a snapshot, the captains of its season get their club and position
 * (for a shirt on the card).
 */
export function buildRecapArchive(recaps: readonly PublishedRecap[], snapshot?: SnapshotParts): ArchiveSeason[] {
  const seasons: ArchiveSeason[] = [];
  for (const r of recaps) {
    let group = seasons.at(-1);
    if (group?.season !== r.season) {
      group = { season: r.season, label: formatSeason(r.season), recaps: [] };
      seasons.push(group);
    }
    group.recaps.push({
      path: r.path,
      gameweek: r.gameweek,
      headline: r.headline,
      summary: r.summary,
      writtenAt: r.generatedAt,
      writtenLabel: writtenFormat.format(new Date(r.generatedAt)),
      ...archiveFigures(r, snapshot),
    });
  }
  return seasons;
}

/**
 * The one route a static export gets while no recap is published: Next.js
 * refuses a dynamic route whose generateStaticParams returns nothing. The page
 * renders the not-found page for it ("gw0" never parses as a gameweek).
 */
export const RECAP_PLACEHOLDER_PARAMS = { season: "none", gameweek: "gw0" } as const;

/** Route params for every recap page. */
export function recapParams(recaps: readonly PublishedRecap[]): { season: string; gameweek: string }[] {
  return recaps.map((r) => ({ season: r.season, gameweek: `gw${r.gameweek}` }));
}
