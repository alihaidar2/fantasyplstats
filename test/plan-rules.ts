// FPL's rules for a transfer plan, written on their own: nothing here uses the
// solver's code, so a plan that passes has been checked by someone else.

import { expect } from "vitest";
import type { SolveInput, TransferPlan } from "../src/lib/stats/transfer-plan";

const PLACES: Record<number, number> = { 1: 2, 2: 5, 3: 5, 4: 3 };
const XI: Record<number, [number, number]> = { 1: [1, 1], 2: [3, 5], 3: [2, 5], 4: [1, 3] };
const BENCH: Record<number, number> = { 1: 0, 2: 0.1, 3: 0.1, 4: 0.1 };

/** Checks every rule and option, and returns what the plan is worth. */
export function checkPlan(input: SolveInput, plan: TransferPlan): number {
  const player = new Map(input.players.map((p) => [p.id, p]));
  const at = (id: number) => player.get(id)!;
  let squad = new Set(input.squad);
  let bank = input.bank;
  let free = input.freeTransfers;
  let value = 0;
  let made = 0;
  let paid = 0;
  expect(plan.weeks).toHaveLength(input.weights.length);
  plan.weeks.forEach((week, w) => {
    expect(new Set(week.out).size).toBe(week.out.length);
    expect(new Set(week.in).size).toBe(week.out.length);
    for (const id of week.out) {
      expect(squad.has(id)).toBe(true);
      if (input.squad.includes(id)) expect(input.keep ?? []).not.toContain(id);
      if (w === 0) expect(input.justBought ?? []).not.toContain(id);
    }
    for (const id of week.in) {
      expect(squad.has(id)).toBe(false);
      expect(at(id).buyable).toBe(true);
      expect(input.avoid ?? []).not.toContain(id);
      if (w === 0) expect(input.justSold ?? []).not.toContain(id);
    }
    expect(week.in.map((id) => at(id).position)).toEqual(week.out.map((id) => at(id).position));
    squad = new Set([...[...squad].filter((id) => !week.out.includes(id)), ...week.in]);
    expect([...squad].sort()).toEqual([...week.squad].sort());
    const count = (ids: Iterable<number>, is: (id: number) => boolean) => [...ids].filter(is).length;
    for (const p of [1, 2, 3, 4]) {
      expect(count(squad, (id) => at(id).position === p)).toBe(PLACES[p]);
      const starting = count(week.starters, (id) => at(id).position === p);
      expect(starting).toBeGreaterThanOrEqual(XI[p][0]);
      expect(starting).toBeLessThanOrEqual(XI[p][1]);
    }
    // More than three from a club can only be left over from before: nobody is bought from it.
    for (const id of squad) {
      const club = count(squad, (other) => at(other).teamId === at(id).teamId);
      if (club > 3) expect(count(week.in, (other) => at(other).teamId === at(id).teamId)).toBe(0);
    }
    for (const id of week.out) bank += at(id).price;
    for (const id of week.in) bank -= at(id).price;
    expect(bank).toBeGreaterThanOrEqual(0);
    expect(week.bank).toBe(bank);

    const extra = Math.max(0, week.in.length - free);
    expect(week).toMatchObject({ paid: extra, freeBefore: free });
    free = Math.min(5, Math.max(0, free - week.in.length) + 1);
    expect(week.freeAfter).toBe(free);
    made += week.in.length;
    paid += extra;

    expect(new Set(week.starters).size).toBe(11);
    expect([...week.starters, ...week.bench].sort()).toEqual([...week.squad].sort());
    expect(week.starters).toContain(week.captain);
    const chip = w === 0 ? input.chip : "none";
    const points = (id: number) => at(id).points[w];
    const xi = week.starters.reduce((sum, id) => sum + points(id), 0) + points(week.captain) * (chip === "triple" ? 2 : 1);
    expect(week.points).toBeCloseTo(xi, 6);
    const bench = week.bench.reduce((sum, id) => sum + points(id) * (chip === "bench" ? 1 : BENCH[at(id).position]), 0);
    value += input.weights[w] * (xi + bench) - 4 * extra;
  });
  expect(paid).toBeLessThanOrEqual(input.maxHits ?? 0);
  if (input.maxTransfers != null) expect(made).toBeLessThanOrEqual(input.maxTransfers);
  expect(plan).toMatchObject({ transfers: made, paid });
  expect(plan.value).toBeCloseTo(value, 4);
  return value;
}
