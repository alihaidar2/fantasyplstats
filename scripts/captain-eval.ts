// The captain page's test (docs/captain-picker.md): the captain and vice each
// policy names from a squad, and what the armband then brought. Pure, so it can
// be tested; eval-captain.ts reads the data and prints the tables.

import { bootstrap, mean, seededRandom, type Interval } from "../src/lib/stats/projections";
import { BUDGET, MAX_PER_CLUB, POSITION_RULES } from "../src/lib/stats/tools";

export interface Choice {
  id: number;
  position: number;
  team: number;
  price: number;
  ownership: number;
  /** Expected points for the gameweek, at its deadline. */
  expected: number;
  /** What he then did. */
  points: number;
  minutes: number;
}

/** A captain and, when he doesn't play, a vice-captain. */
export type Armband = readonly [captain: number | null, vice: number | null];

const firstTwo = (list: readonly Choice[]): Armband => [list[0]?.id ?? null, list[1]?.id ?? null];
const byOwnership = (a: Choice, b: Choice) => b.ownership - a.ownership || a.id - b.id;

export const expectedArmband = (squad: readonly Choice[]): Armband => firstTwo([...squad].sort((a, b) => b.expected - a.expected || byOwnership(a, b)));
export const ownedArmband = (squad: readonly Choice[]): Armband => firstTwo([...squad].sort(byOwnership));
export const attackerArmband = (squad: readonly Choice[]): Armband => firstTwo(squad.filter((p) => p.position >= 3).sort(byOwnership));

/** The game's most-captained player when he is in the squad, then the most-owned attackers. */
export function crowdArmband(squad: readonly Choice[], mostCaptained: number | null): Armband {
  const attackers = squad.filter((p) => p.position >= 3).sort(byOwnership);
  const first = squad.find((p) => p.id === mostCaptained);
  return firstTwo(first ? [first, ...attackers.filter((p) => p !== first)] : attackers);
}

/** Who ended up with the armband: the captain if he played a minute, else the vice if he did. */
export function wore([captain, vice]: Armband, squad: readonly Choice[]): Choice | null {
  for (const id of [captain, vice]) {
    const player = squad.find((p) => p.id === id);
    if (player && player.minutes > 0) return player;
  }
  return null;
}

/** The player's own points, once: what the armband adds. */
export const armbandPoints = (armband: Armband, squad: readonly Choice[]): number => wore(armband, squad)?.points ?? 0;

/** One squad drawn with each player's chance in proportion to his ownership, within FPL's rules and £100.0m. */
export function drawSquad(players: readonly Choice[], random: () => number): Choice[] {
  for (let attempt = 0; attempt < 1000; attempt++) {
    const squad: Choice[] = [];
    const clubs = new Map<number, number>();
    for (const rule of POSITION_RULES) {
      for (let n = 0; n < rule.squad; n++) {
        const pool = players.filter((p) => p.position === rule.id && p.ownership > 0 && !squad.includes(p) && (clubs.get(p.team) ?? 0) < MAX_PER_CLUB);
        const total = pool.reduce((sum, p) => sum + p.ownership, 0);
        let left = random() * total;
        const picked = pool.find((p) => (left -= p.ownership) <= 0) ?? pool[pool.length - 1];
        if (!picked) throw new Error("Not enough players to draw a squad from");
        squad.push(picked);
        clubs.set(picked.team, (clubs.get(picked.team) ?? 0) + 1);
      }
    }
    if (squad.reduce((sum, p) => sum + p.price, 0) <= BUDGET) return squad;
  }
  throw new Error("No drawn squad fits the budget");
}

export type Policy = "expected" | "owned" | "attacker" | "crowd" | "manager";
export type Result = Partial<Record<Policy, { captain: number | null; points: number }>>;

export interface Comparison {
  squads: number;
  gameweeks: number;
  /** Expected's points minus the other's, a gameweek. */
  difference: Interval;
  /** Share of squads where the two named different captains; and of those, how often Expected's did better, worse and the same. */
  differ: number;
  better: number;
  worse: number;
  same: number;
}

/** Expected against another policy; `weeks` holds each gameweek's squads, and gameweeks are what is resampled. */
export function compare(weeks: readonly (readonly Result[])[], other: Policy): Comparison {
  const gaps = weeks.map((week) =>
    week.flatMap((r) => {
      const [a, b] = [r.expected, r[other]];
      return a && b ? [{ gap: a.points - b.points, differ: a.captain !== b.captain }] : [];
    }),
  );
  const flat = gaps.flat();
  const changed = flat.filter((g) => g.differ);
  const share = (list: readonly unknown[]) => (changed.length ? list.length / changed.length : 0);
  return {
    squads: flat.length,
    gameweeks: gaps.filter((g) => g.length > 0).length,
    difference: bootstrap(gaps, (sample) => mean(sample.flat().map((g) => g.gap))),
    differ: flat.length ? changed.length / flat.length : 0,
    better: share(changed.filter((g) => g.gap > 0)),
    worse: share(changed.filter((g) => g.gap < 0)),
    same: share(changed.filter((g) => g.gap === 0)),
  };
}

export const average = (weeks: readonly (readonly Result[])[], policy: Policy): Interval =>
  bootstrap(weeks, (sample) => mean(sample.flat().flatMap((r) => r[policy]?.points ?? [])));

export { seededRandom };
