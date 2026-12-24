// "Your squad against the elite": a visitor's planner squad set beside what
// the tracked managers own (/creators/teams/). Runs in the browser on data the
// build ships; nothing here calls FPL. Framework-free like the rest of
// src/lib/stats.

/** A group of managers' ownership, as the page hands it to the browser: one tuple per player any of them owns. */
export interface EliteOwnership {
  gameweek: number;
  managers: number;
  /** [player id, managers who own him, managers who captained him], most owned first. */
  owned: readonly (readonly [id: number, owned: number, captained: number])[];
}

export interface ComparedPlayer {
  id: number;
  /** Managers who own the player, and that as a share of them (0 to 100). */
  owned: number;
  share: number;
}

export interface SquadComparison {
  /** Players in the squad, counted once. */
  squad: number;
  /** Players most of the managers own that the squad lacks, most owned first. */
  missing: ComparedPlayer[];
  /** Squad players most of the managers own. */
  shared: ComparedPlayer[];
  /** Squad players at most `rarelyOwned` of the managers own: where the squad goes its own way. */
  alone: ComparedPlayer[];
  /** The squad's captain, and how many of the managers captained him; null with no captain. */
  captain: (ComparedPlayer & { captained: number }) | null;
  /** Their most-captained player, when it isn't the squad's captain. */
  theirCaptain: (ComparedPlayer & { captained: number }) | null;
}

/** A player counts as widely owned from this share of the managers. */
export const MOST_SHARE = 50;
/** A player counts as rarely owned up to this share of the managers, and always up to one of them. */
export const RARE_SHARE = 3;
/** The most managers of a group who can own a player and still leave him yours alone. */
export const rarelyOwned = (managers: number) => Math.max(1, Math.floor((managers * RARE_SHARE) / 100));
/** How many missing players are listed. */
export const MISSING_LENGTH = 8;

export function compareWithElite(squadIds: readonly number[], captain: number | null, elite: EliteOwnership): SquadComparison {
  const squad = new Set(squadIds);
  const base = Math.max(1, elite.managers);
  const byId = new Map(elite.owned.map(([id, owned, captained]) => [id, { owned, captained }]));
  const compared = (id: number): ComparedPlayer => {
    const owned = byId.get(id)?.owned ?? 0;
    return { id, owned, share: Math.round((owned / base) * 100) };
  };
  const most = (p: ComparedPlayer) => p.share >= MOST_SHARE;
  const byOwned = (a: ComparedPlayer, b: ComparedPlayer) => b.owned - a.owned || a.id - b.id;

  const mine = [...squad].map(compared);
  const top = [...elite.owned].sort((a, b) => b[2] - a[2] || b[1] - a[1] || a[0] - b[0])[0];
  const withArmband = (id: number) => ({ ...compared(id), captained: byId.get(id)?.captained ?? 0 });

  return {
    squad: squad.size,
    missing: elite.owned
      .map(([id]) => compared(id))
      .filter((p) => most(p) && !squad.has(p.id))
      .sort(byOwned)
      .slice(0, MISSING_LENGTH),
    shared: mine.filter(most).sort(byOwned),
    alone: mine.filter((p) => p.owned <= rarelyOwned(elite.managers)).sort((a, b) => a.owned - b.owned || a.id - b.id),
    captain: captain !== null && squad.has(captain) ? withArmband(captain) : null,
    theirCaptain: top && top[2] > 0 && top[0] !== captain ? withArmband(top[0]) : null,
  };
}
