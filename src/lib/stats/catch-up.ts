// The Mini-league hub's catch-up plan: the gap to one rival, what it takes a
// gameweek, and the transfers with the most expected points, with and without
// regard to whom the rival owns. The transfers come from the planner's exact
// solver (transfer-solver.ts), so its rules hold here: budget, three a club,
// free transfers, hits, blanks. Pure and framework-free; the page uses this
// file, and the solving itself is catch-up-solve.ts, in a Web Worker.
//
// One thing people get wrong, and the page says: who else owns a player
// doesn't change what buying him is expected to do to the gap. The rival has
// his points either way, so the expected gap moves by exactly your own gain.
// What sharing changes is how far the gap can swing around that.

import { CHIP_SETS } from "../creators/chips";
import { DEFAULT_PLAN_OPTIONS, planInput } from "./best-plan";
import type { TeamAnswer } from "./team-import";
import { chipFreesTransfers, EMPTY_STATE, SQUAD_SIZE, squadCost, type PlannerState, type PlayerLookup, type ToolsData } from "./tools";
import { CLOSE_TO_EVEN, inputProblem, type SolvedPlans, type SolveInput, type TransferPlan } from "./transfer-plan";

// ─── The gap ────────────────────────────────────────────────────────────────

export interface Gap {
  /** Your total minus theirs. */
  lead: number;
  /** Gameweeks after this one. */
  left: number;
  /** Points a gameweek, on average, that the one behind has to win by to draw level, rounded up to a tenth; null when level or with none left. */
  needed: number | null;
}

/** `gameweek` is the newest whose deadline has passed. */
export function gapOf(you: number, them: number, gameweek: number): Gap {
  const lead = you - them;
  const left = Math.max(0, CHIP_SETS.at(-1)!.to - gameweek);
  // Rounded first, so that 4.4 written as 4.400000000000001 isn't 4.5.
  return { lead, left, needed: lead === 0 || left === 0 ? null : Math.ceil(Number(((Math.abs(lead) / left) * 10).toFixed(6))) / 10 };
}

// ─── The squads ─────────────────────────────────────────────────────────────

const sameIds = (a: readonly number[], b: readonly number[]) => a.length === b.length && a.every((id) => b.includes(id));

/** A squad as the planner holds it, with nothing else known. */
export const stateOf = (squad: readonly number[], bank: number, freeTransfers: number): PlannerState => ({
  ...EMPTY_STATE,
  mode: "transfers",
  squad: [...squad],
  starters: squad.slice(0, 11),
  bank,
  freeTransfers,
});

/**
 * The planner's saved squad when it is this team: the same 15 before any
 * transfers planned in it. Then its bank, its free transfers and those
 * transfers are the visitor's own word. Null otherwise, and when a chip in it
 * makes transfers free or a sale has no replacement yet.
 */
export function savedState(saved: PlannerState, squad: readonly number[]): PlannerState | null {
  if (saved.squad.length !== SQUAD_SIZE || !sameIds(saved.squad, squad)) return null;
  if (saved.mode !== "transfers" || chipFreesTransfers(saved.chip) || saved.transfers.some((t) => t.in === null)) return null;
  return { ...saved, chip: "none" };
}

/**
 * How much less the squad would sell for than its list prices, in tenths:
 * FPL's own value for it at the deadline is at the manager's selling prices.
 * Which players it is about isn't public. 0 when it is no less.
 */
export const sellingShortfall = (team: Pick<TeamAnswer, "picks" | "value" | "bank">, players: PlayerLookup): number =>
  Math.max(0, squadCost(team.picks, players) - (team.value - team.bank));

// ─── What is asked of the solver ────────────────────────────────────────────

/** different: only buy players the rival doesn't have. cover: only buy players he does. */
export type Angle = "different" | "cover";

export interface CatchUpTask {
  /** The visitor's squad, buying anyone. */
  open: SolveInput;
  angles: { angle: Angle; input: SolveInput }[];
  /** The rival's squad, left as it is. */
  rival: SolveInput;
}

export interface CatchUpSolved {
  open: SolvedPlans;
  angles: { angle: Angle; plans: SolvedPlans }[];
  rival: TransferPlan;
}

/** Behind, being different is the choice worth weighing; ahead, covering; level, either. */
export const anglesFor = (lead: number): Angle[] => (lead < 0 ? ["different"] : lead > 0 ? ["cover"] : ["different", "cover"]);

/** Everything the solver is asked, or why it can't be. `state` has passed planBlock (best-plan.ts). Either squad may have more than three from a club. */
export function catchUpTask(
  state: PlannerState,
  rivalSquad: readonly number[],
  data: Pick<ToolsData, "players" | "byId" | "projections">,
  { lead, maxHits }: { lead: number; maxHits: number },
): { ok: true; task: CatchUpTask } | { ok: false; problem: string } {
  const theirs = new Set(rivalSquad);
  const others = data.players.filter((p) => !theirs.has(p.id)).map((p) => p.id);
  const options = { ...DEFAULT_PLAN_OPTIONS, maxHits };
  const open = planInput(state, data, options);
  const rival = planInput(stateOf(rivalSquad, 0, 0), data, { ...options, maxTransfers: 0, maxHits: 0 });
  if (!open || !rival) return { ok: false, problem: "There are no expected points by gameweek right now, so there is nothing to plan with." };
  const problem = inputProblem(open, "allow") ?? inputProblem(rival, "allow");
  if (problem) return { ok: false, problem };
  return {
    ok: true,
    task: { open, rival, angles: anglesFor(lead).map((angle) => ({ angle, input: { ...open, avoid: angle === "different" ? [...rivalSquad] : others } })) },
  };
}

// ─── What comes back ────────────────────────────────────────────────────────

export interface Move {
  gameweek: number;
  out: { id: number; shared: boolean };
  in: { id: number; shared: boolean };
}

export interface CatchUpOption {
  kind: "open" | Angle;
  moves: Move[];
  /** Expected points over the gameweeks against keeping the team, hits taken off. The expected gap moves by the same. */
  gain: number;
  /** Transfers paid for. */
  paid: number;
  /** The expected lead after the gameweeks. */
  lead: number;
  /** Players in the squad at the end that the rival doesn't have now. */
  onlyYours: number;
}

export interface CatchUp {
  gameweeks: number[];
  /** Expected points of both teams over the gameweeks if neither makes a transfer. */
  you: number;
  them: number;
  /** The expected lead after them, neither having moved. */
  keep: { lead: number; onlyYours: number };
  /** The most expected points whoever has the players. */
  open: CatchUpOption;
  /** The best within each angle. `same`: it is the open plan again. `cost`: expected points given up against it. */
  angles: (CatchUpOption & { same: boolean; cost: number })[];
  /** The best plan is keeping the team, or is too close to it to tell apart. */
  verdict: "keep" | "close" | "move";
}

export function catchUpView(solved: CatchUpSolved, { lead, rivalSquad, gameweeks }: { lead: number; rivalSquad: readonly number[]; gameweeks: readonly number[] }): CatchUp {
  const theirs = new Set(rivalSquad);
  const { best, stay } = solved.open;
  const them = solved.rival.value;
  const onlyYours = (plan: TransferPlan) => plan.weeks.at(-1)!.squad.filter((id) => !theirs.has(id)).length;
  const option = (kind: CatchUpOption["kind"], plan: TransferPlan): CatchUpOption => ({
    kind,
    moves: plan.weeks.flatMap((w, i) =>
      w.out.map((out, k) => ({ gameweek: gameweeks[i], out: { id: out, shared: theirs.has(out) }, in: { id: w.in[k], shared: theirs.has(w.in[k]) } })),
    ),
    gain: plan.value - stay.value,
    paid: plan.paid,
    lead: lead + plan.value - them,
    onlyYours: onlyYours(plan),
  });
  const same = (plan: TransferPlan) => plan.weeks.every((w, i) => sameIds(w.squad, best.weeks[i].squad));
  return {
    gameweeks: gameweeks.slice(0, best.weeks.length),
    you: stay.value,
    them,
    keep: { lead: lead + stay.value - them, onlyYours: onlyYours(stay) },
    open: option("open", best),
    angles: solved.angles.map(({ angle, plans }) => ({ ...option(angle, plans.best), same: same(plans.best), cost: Math.max(0, best.value - plans.best.value) })),
    verdict: best.transfers === 0 ? "keep" : best.value - stay.value < CLOSE_TO_EVEN ? "close" : "move",
  };
}
