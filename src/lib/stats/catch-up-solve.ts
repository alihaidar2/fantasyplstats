// The catch-up plan's solving, apart from catch-up.ts so that the page never
// loads the solver: only the Web Worker does (catch-up.worker.ts).

import type { CatchUpSolved, CatchUpTask } from "./catch-up";
import { solvePlans } from "./transfer-solver";

export const solveCatchUp = ({ open, angles, rival }: CatchUpTask): CatchUpSolved => ({
  open: solvePlans(open, 0),
  angles: angles.map(({ angle, input }) => ({ angle, plans: solvePlans(input, 0) })),
  rival: solvePlans(rival, 0).stay,
});
