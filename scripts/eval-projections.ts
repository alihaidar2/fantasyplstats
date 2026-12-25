// The walk-forward test of the expected-points model on this season
// (docs/projections.md): each gameweek projected from only what was known
// before its deadline, then scored beside form and the most-owned XI. The
// same run the /projections/ page shows. No network.
//
//   npm run projections:eval                    gameweeks 5 to the last settled one, from .data/snapshot.json
//   npm run projections:eval -- --from 5 --to 16 --snapshot <file> [--json]
//   npm run projections:eval -- --linear        the same test with the earlier linear minutes model ("rules-1")

import { readFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { DEFAULT_SNAPSHOT_FILE, parseSnapshot } from "../src/lib/fpl";
import { FIRST_TESTED_GAMEWEEK, testedGameweeks } from "../src/lib/projection-pages";
import { FORM, MINUTES_MODEL, MODEL, walkForward, type Interval } from "../src/lib/stats/projections";

const range = (i: Interval, digits: number) => `${i.value.toFixed(digits)} (${i.low.toFixed(digits)} to ${i.high.toFixed(digits)})`;

function main() {
  const { values } = parseArgs({
    options: {
      snapshot: { type: "string", default: DEFAULT_SNAPSHOT_FILE },
      from: { type: "string", default: String(FIRST_TESTED_GAMEWEEK) },
      to: { type: "string" },
      json: { type: "boolean", default: false },
      linear: { type: "boolean", default: false },
    },
  });
  const snapshot = parseSnapshot(JSON.parse(readFileSync(values.snapshot!, "utf8")));
  const from = Number(values.from);
  const to = values.to ? Number(values.to) : Infinity;
  const gameweeks = testedGameweeks(snapshot).filter((gw) => gw >= from && gw <= to);
  if (!gameweeks.length) {
    console.log(`No settled gameweek from ${from} on in ${values.snapshot}: nothing to test.`);
    return;
  }
  const result = walkForward(snapshot, gameweeks, values.linear ? { minutesModel: MINUTES_MODEL } : {});
  if (values.json) {
    console.log(JSON.stringify(result, null, 1));
    return;
  }

  if (values.linear) console.log('With the earlier linear minutes model ("rules-1").');
  console.log(`Walk-forward test, gameweeks ${gameweeks[0]} to ${gameweeks[gameweeks.length - 1]} (snapshot ${snapshot.generatedAt}).`);
  console.log("Relevant players: owned by 1% of managers or more, or a start in the club's last three matches.\n");
  console.log("| GW | Players | Rank corr. model | Form | Avg miss model | Form | Top 15 model | Form | Best XI model | Form | Most-owned XI |");
  console.log("|---|---|---|---|---|---|---|---|---|---|---|");
  for (const week of result.gameweeks) {
    const m = week.forecasts[MODEL];
    const f = week.forecasts[FORM];
    console.log(
      `| ${week.gameweek} | ${week.relevant} | ${m.spearman.toFixed(3)} | ${f.spearman.toFixed(3)} | ${(m.absoluteError / m.players).toFixed(2)} | ${(f.absoluteError / f.players).toFixed(2)} | ${m.topFifteen} | ${f.topFifteen} | ${m.xiPoints ?? "–"} | ${f.xiPoints ?? "–"} | ${week.templateXi ?? "–"} |`,
    );
  }
  console.log("\n| Measure (95% interval from resampling gameweeks) | Model | Form | Model minus form |");
  console.log("|---|---|---|---|");
  console.log(`| Rank correlation | ${range(result.model.spearman, 3)} | ${range(result.form.spearman, 3)} | ${range(result.modelVsForm.spearman, 3)} |`);
  console.log(`| Mean absolute error, points | ${range(result.model.mae, 3)} | ${range(result.form.mae, 3)} | ${range(result.modelVsForm.mae, 3)} |`);
  console.log(`| Root mean squared error | ${range(result.model.rmse, 3)} | ${range(result.form.rmse, 3)} | |`);
  console.log(`| Top 15 picks among the top 30 scorers | ${range(result.model.topFifteen, 2)} | ${range(result.form.topFifteen, 2)} | |`);
  console.log(`| Best XI, points a gameweek | ${range(result.model.xiPoints, 1)} | ${range(result.form.xiPoints, 1)} | ${range(result.modelVsForm.xiPoints, 1)} |`);
  console.log(`\nMost-owned XI: ${range(result.templateXi, 1)} points a gameweek.`);
  console.log(`Model's XI minus the most-owned XI: ${range(result.modelVsTemplateXi, 1)}. Form's XI minus the most-owned XI: ${range(result.formVsTemplateXi, 1)}.`);
  console.log(
    `Start chance, Brier score over ${result.starts.rows} player-matches (starts read as ${46}+ minutes): model ${result.starts.model.toFixed(4)}, ` +
      `share of last three started ${result.starts.lastThree.toFixed(4)}, the base rate for everyone ${result.starts.baseRate.toFixed(4)}.`,
  );
  console.log(`Rank correlation looking 1, 2 and 3 gameweeks ahead: ${result.horizons.map((h) => range(h, 3)).join("; ")}.`);
  console.log("\nThe same projection read up to six gameweeks early (ratios are to the next gameweek's, at the same deadlines):\n");
  console.log("| Gameweeks ahead | Deadlines | Rank correlation | Ratio | Points per point expected | Ratio |");
  console.log("|---|---|---|---|---|---|");
  for (const d of result.decay) {
    console.log(`| ${d.ahead} | ${d.deadlines} | ${range(d.spearman, 3)} | ${range(d.spearmanRatio, 2)} | ${range(d.slope, 2)} | ${range(d.slopeRatio, 2)} |`);
  }
}

main();
