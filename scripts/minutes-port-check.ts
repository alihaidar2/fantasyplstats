// Checks the TypeScript minutes model (src/lib/stats/projections/minutes-trees.ts)
// against the Python that fitted its table. Not part of CI: the reference file
// is made from the backtest's tables, which aren't in this repository
// (docs/minutes-model-evidence.md says how).
//
//   npx tsx scripts/minutes-port-check.ts --reference <port-reference.json>
//
// For every player-match of 2026/27 in the reference it rebuilds the 35 inputs
// from the player's earlier rows and runs the table, then reports the largest
// gap from the Python's inputs and outputs.

import { readFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { forecastFromTrees, TREE_INPUTS, treeInputs, type MatchRow, type Position } from "../src/lib/stats/projections";

interface Reference {
  inputs: string[];
  players: {
    code: number;
    /** [minutes, started, price, net transfers %] per club match, oldest first; nulls for a match not played yet. */
    rows: [number | null, number | null, number, number][];
    /** [earlier rows to use, gameweek, fixtures, position 0 to 3, ownership %, net transfers %, price, the 35 inputs, the 4 outputs] */
    targets: [number, number, number, number, number, number, number, number[], number[]][];
  }[];
}

function main() {
  const { values } = parseArgs({ options: { reference: { type: "string" } } });
  if (!values.reference) throw new Error("--reference <file> is required");
  const reference = JSON.parse(readFileSync(values.reference, "utf8")) as Reference;
  if (reference.inputs.join() !== TREE_INPUTS.join()) throw new Error("The reference's inputs aren't TREE_INPUTS, in order.");

  const inputGap = TREE_INPUTS.map(() => 0);
  const outputGap = [0, 0, 0, 0];
  let rows = 0;
  for (const player of reference.players) {
    const history: MatchRow[] = player.rows.map(([minutes, started, price, netTransfers]) => ({
      minutes: minutes ?? 0,
      started: (started ?? 0) > 0,
      goals: 0,
      assists: 0,
      bonus: 0,
      yellowCards: 0,
      saves: 0,
      defensiveContribution: null,
      xg: null,
      xa: null,
      teamXg: null,
      price,
      netTransfers,
    }));
    for (const [index, [earlier, gameweek, fixtures, position, ownership, netTransfers, price, inputs, outputs]] of player.targets.entries()) {
      // The gameweek not played yet: the Python's season totals for it are one match behind, and nothing was fitted or tested on it.
      if (player.rows[index][0] === null) continue;
      const mine = treeInputs(
        history.slice(0, earlier),
        { ownership, netTransfers, priceChange: 0 },
        { position: (position + 1) as Position, gameweek, fixtures, price },
      );
      TREE_INPUTS.forEach((name, i) => (inputGap[i] = Math.max(inputGap[i], Math.abs(mine[name] - inputs[i]))));
      const forecast = forecastFromTrees(mine);
      [forecast.start, forecast.play, forecast.sixty, forecast.minutes].forEach((v, i) => (outputGap[i] = Math.max(outputGap[i], Math.abs(v - outputs[i]))));
      rows++;
    }
  }
  console.log(`${rows} player-matches, ${reference.players.length} players.`);
  console.log(`Largest gap in any input: ${Math.max(...inputGap).toExponential(1)} (${TREE_INPUTS[inputGap.indexOf(Math.max(...inputGap))]})`);
  console.log(`Largest gap in start chance ${outputGap[0].toExponential(1)}, chance of playing ${outputGap[1].toExponential(1)}, chance of 60 minutes ${outputGap[2].toExponential(1)}, expected minutes ${outputGap[3].toExponential(1)}`);
  if (Math.max(...inputGap, ...outputGap) > 1e-6) {
    console.error("FAIL: a gap is over 1e-6.");
    process.exit(1);
  }
  console.log("OK: every gap is under 1e-6.");
}

main();
