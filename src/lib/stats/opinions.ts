// Second opinions: how several sources (the site's model, the tracked
// managers, creators, the crowd ...) read the same player, put on one scale
// of three levels, and where they agree and disagree. Framework-free and
// import-free: the page's table uses it in the browser too.
//
// There is deliberately no combined score. The site has no evidence for how
// much each source should count, so each keeps its own reading and the rules
// below only say when two readings are on opposite sides.

/** 1 = high, 0 = middle, -1 = low, null = the source says nothing about him. */
export type View = 1 | 0 | -1 | null;

export const VIEW_LABELS = { "1": "High", "0": "Middle", "-1": "Low" } as const;

// ─── One reading: the rules per kind of source ─────────────────────────────

/**
 * How many places count as a source's top group, by FPL position: three for
 * each place in a squad (2 goalkeepers, 5 defenders, 5 midfielders, 3
 * forwards).
 */
export const TOP_PLACES: Readonly<Record<number, number>> = { 1: 6, 2: 15, 3: 15, 4: 9 };

export interface Place {
  /** Ties share the best place: two players level behind the leader are both 2nd. */
  place: number;
  /** The last place his tie reaches (3 for those two). */
  last: number;
  /** Players ranked in the position. */
  of: number;
}

/** Each player's place within his position, highest value first. */
export function placesInPosition(players: readonly { id: number; position: number; value: number }[]): Map<number, Place> {
  const byPosition = new Map<number, { id: number; value: number }[]>();
  for (const p of players) byPosition.set(p.position, [...(byPosition.get(p.position) ?? []), p]);
  const places = new Map<number, Place>();
  for (const group of byPosition.values()) {
    const sorted = [...group].sort((a, b) => b.value - a.value);
    for (let i = 0; i < sorted.length; ) {
      let end = i;
      while (end + 1 < sorted.length && sorted[end + 1].value === sorted[i].value) end++;
      for (let j = i; j <= end; j++) places.set(sorted[j].id, { place: i + 1, last: end + 1, of: sorted.length });
      i = end + 1;
    }
  }
  return places;
}

/**
 * A forecast's reading: high inside its top group for the position, low
 * outside twice that group. A tie across the edge of the top group is only in
 * it if all of it fits. A forecast of nothing is low whatever its place.
 */
export function placeView({ place, last }: Place, position: number, value: number): View {
  const top = TOP_PLACES[position] ?? 0;
  if (value <= 0 || place > top * 2) return -1;
  return last <= top ? 1 : 0;
}

/** Ownership in a group of managers: high from this share of them ... */
export const HIGH_SHARE = 0.25;
/** ... and low under this one. */
export const LOW_SHARE = 0.1;

/** A group of managers' reading, from how many of them own him. */
export function shareView(owners: number, managers: number): View {
  if (managers <= 0) return null;
  const share = owners / managers;
  return share >= HIGH_SHARE ? 1 : share < LOW_SHARE ? -1 : 0;
}

/** Net buying or selling by this share of all managers since the last deadline moves the crowd's reading one level. */
export const MOVE_SHARE = 0.01;

/** A reading moved one level by what the group has done since: up when it is buying him in numbers, down when selling. */
export function movedView(view: View, net: number, managers: number): View {
  if (view === null || managers <= 0) return view;
  const share = net / managers;
  if (share >= MOVE_SHARE) return view === -1 ? 0 : 1;
  if (share <= -MOVE_SHARE) return view === 1 ? 0 : -1;
  return view;
}

/** Creators' reading: high when more are buying or captaining him than selling him, low the other way, middle when level, none when nobody named him. */
export function callView(backing: number, selling: number): View {
  if (backing + selling === 0) return null;
  return backing > selling ? 1 : backing < selling ? -1 : 0;
}

// ─── Several readings of one player ────────────────────────────────────────

/** At least two sources have a reading, and every one of them is high. */
export function allHigh(views: readonly View[]): boolean {
  const said = views.filter((v) => v !== null);
  return said.length >= 2 && said.every((v) => v === 1);
}

/** One source reads him high and another reads him low. A middle reading, or none, disagrees with nobody. */
export function disagree(views: readonly View[]): boolean {
  return views.includes(1) && views.includes(-1);
}

export interface OpinionPlayer {
  id: number;
  /** FPL's overall ownership, percent: settles ties in the lists. */
  owned: number;
  /** One per source, in the sources' order. */
  views: readonly View[];
  /** How strongly each source has him, for ordering within that source only; null without a reading. */
  strengths: readonly (number | null)[];
}

const byOwned = (a: OpinionPlayer, b: OpinionPlayer) => b.owned - a.owned || a.id - b.id;

/** Players every source with a reading has high: those more sources have spoken on first, then the most owned. */
export function agreedPlayers<T extends OpinionPlayer>(players: readonly T[]): T[] {
  const said = (p: T) => p.views.filter((v) => v !== null).length;
  return players.filter((p) => allHigh(p.views)).sort((a, b) => said(b) - said(a) || byOwned(a, b));
}

export interface OddOneOut<T> {
  player: T;
  /** Index of the source that stands apart, and how it reads him. */
  source: number;
  view: 1 | -1;
  /** Indexes of the sources on the opposite side. */
  against: number[];
}

/**
 * The biggest disagreements: for each source, the player it reads high that
 * the most other sources read low (then the one it has highest), and after
 * those, for each source, the player it reads low that the most others read
 * high (then the most owned). Each player appears once.
 */
export function oddOnesOut<T extends OpinionPlayer>(players: readonly T[], sources: number): OddOneOut<T>[] {
  const used = new Set<number>();
  const found: OddOneOut<T>[] = [];
  for (const view of [1, -1] as const) {
    for (let source = 0; source < sources; source++) {
      const candidates = players
        .filter((p) => !used.has(p.id) && p.views[source] === view)
        .map((player) => ({ player, source, view, against: player.views.flatMap((v, i) => (v === -view ? [i] : [])) }))
        .filter((c) => c.against.length > 0)
        .sort(
          (a, b) =>
            b.against.length - a.against.length ||
            (view === 1 ? (b.player.strengths[source] ?? 0) - (a.player.strengths[source] ?? 0) : 0) ||
            byOwned(a.player, b.player),
        );
      if (!candidates.length) continue;
      used.add(candidates[0].player.id);
      found.push(candidates[0]);
    }
  }
  return found;
}

/** A player owned by this percentage of all managers is worth a row even when no source reads him high. */
export const MIN_OWNED = 5;

/** Whether a player is worth discussing: high with at least one source, or owned by MIN_OWNED% or more. */
export const worthDiscussing = (p: Pick<OpinionPlayer, "owned" | "views">): boolean => p.owned >= MIN_OWNED || p.views.includes(1);
