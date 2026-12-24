// npm run league-sim:eval: fits the league simulator on the tune half of the
// recorded teams and tests it on the other half, as docs/league-simulator.md
// describes. No network.
//
//   --quick        fewer leagues and resamples (a plumbing check)
//   --json         print the whole report as JSON
//   --chart <file> write the calibration chart (SVG)
//   --parts        also score the model with each part switched off (not part of the test)
//   --data <file>  another recorded file (default evals/league-sim/recorded.json)
//   --report <file> print a saved report (and draw its chart) instead of running the test

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { LEAGUE_SIM_PARAMS } from "../src/lib/stats/league-sim";
import { calibrationChart } from "./league-sim-chart";
import { DEFAULT_OPTIONS, evaluate, type EvalReport, type Recorded, type Score } from "./league-sim-eval";

const args = process.argv.slice(2);
const flag = (name: string) => args.includes(name);
const value = (name: string) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined);

const recorded = JSON.parse(readFileSync(value("--data") ?? join("evals", "league-sim", "recorded.json"), "utf8")) as Recorded;
const started = Date.now();
const saved = value("--report");
const report = saved
  ? (JSON.parse(readFileSync(saved, "utf8")) as EvalReport)
  : evaluate(recorded, flag("--quick") ? { ...DEFAULT_OPTIONS, repeats: 3, resamples: 100, runs: 1000 } : DEFAULT_OPTIONS);

const f = (v: number, places = 4) => v.toFixed(places);
const pct = (v: number) => `${(100 * v).toFixed(1)}%`;
const scores = (s: Score) => `${f(s.brier)} / ${f(s.log)}`;

function text(r: EvalReport): string {
  const lines: string[] = [];
  lines.push(`Fitted on ${r.fit.teams} tune teams (${r.fit.squadTeams} with squads), Gameweeks 1 to ${r.fit.gameweeks}:`, JSON.stringify(r.fit.params), "");
  lines.push(`Random walk's weekly spread: ${r.fit.randomWalkSpread}. Similarity kept, measured: ${r.fit.keptMeasured.join(", ")}; fitted: ${r.fit.keptFitted.join(", ")}`, "");
  if (JSON.stringify(r.fit.params) !== JSON.stringify(LEAGUE_SIM_PARAMS)) lines.push("WARNING: these differ from LEAGUE_SIM_PARAMS in src/lib/stats/league-sim/params.ts.", "");
  lines.push("| Set | Forecast | Forecasts | Model Brier / log | Random walk | Leader | Log gain over walk (95%) | Brier gain (95%) | Slope | Gap |", "|---|---|---|---|---|---|---|---|---|---|");
  for (const set of ["squads", "histories"] as const) {
    for (const target of ["win", "above"] as const) {
      const t = r.results[set][target];
      lines.push(
        `| ${set} (${r.teams[set]} teams) | ${target} | ${t.forecasts} | ${scores(t.model)} | ${scores(t.walk)} | ${scores(t.leader)} | ${f(t.gain.log)} (${f(t.gain.logInterval[0])} to ${f(t.gain.logInterval[1])}) | ${f(t.gain.brier)} (${f(t.gain.brierInterval[0])} to ${f(t.gain.brierInterval[1])}) | ${f(t.calibration.slope, 2)} | ${pct(t.calibration.gap)} |`,
      );
    }
  }
  lines.push("", `Both sets, above: log gain ${f(r.pooledAbove.log)} (${f(r.pooledAbove.logInterval[0])} to ${f(r.pooledAbove.logInterval[1])})`, "");
  for (const set of ["squads", "histories"] as const) {
    for (const target of ["win", "above"] as const) {
      const t = r.results[set][target];
      lines.push(`Calibration, ${set}, ${target} (stated → observed, forecasts):`);
      lines.push(t.calibration.bins.map((b) => (b.count ? `${pct(b.stated)} → ${pct(b.observed)} (${b.count})` : "–")).join("; "));
      lines.push(`  random walk: slope ${f(t.walkCalibration.slope, 2)}, gap ${pct(t.walkCalibration.gap)}`);
      lines.push(`  strict (starts 10, 12): model ${scores(r.strict[set][target].model)}, walk ${scores(r.strict[set][target].walk)}, ${r.strict[set][target].forecasts} forecasts`);
      for (const [name, s] of [...Object.entries(r.byStart[set][target]).map(([k, v]) => [`from GW${k}`, v] as const), ...Object.entries(r.byKind[set][target])])
        lines.push(`  ${name}: model ${scores(s.model)}, walk ${scores(s.walk)}, leader ${scores(s.leader)} (${s.forecasts})`);
      const l = r.long[set][target];
      lines.push(`  long run from GW4: model ${scores(l.model)}, walk ${scores(l.walk)}, leader ${scores(l.leader)}, slope ${f(l.slope, 2)}, gap ${pct(l.gap)} (${l.forecasts})`, "");
    }
    const range = r.range[set];
    lines.push(`Range, ${set}: 80% range covered ${pct(range.coverage)} of ${range.forecasts}; average width ${f(range.width, 0)} points; by start ${Object.entries(range.byStart).map(([k, v]) => `GW${k} ${pct(v)}`).join(", ")}; long run ${pct(r.long.range[set])}`, "");
  }
  lines.push(`Season totals: the model implies a spread (standard deviation) of ${f(r.seasonSpread.implied, 0)} points over 38 gameweeks; last season's totals of ${r.seasonSpread.lastSeasonTeams} test teams had ${f(r.seasonSpread.lastSeason, 0)}.`, "");
  lines.push("Ship rule:");
  for (const rule of r.rule) lines.push(`  ${rule.pass ? "PASS" : "FAIL"}  ${rule.name}: ${rule.detail}`);
  lines.push("", `Chances: ${r.ship.chances ? "SHIP" : "DO NOT SHIP"}. Points range: ${r.ship.range ? "SHIP" : "DO NOT SHIP"}.`);
  return lines.join("\n");
}

if (flag("--json")) console.log(JSON.stringify(report, null, 1));
else console.log(text(report));
if (flag("--parts")) {
  console.log("\nThe model with one part switched off (Brier / log; fewer leagues, so compare the rows with each other only):");
  const options = { ...DEFAULT_OPTIONS, repeats: 5, resamples: 1 };
  for (const without of [[], ["skill"], ["chips"], ["squads"], ["skill", "chips"], ["skill", "chips", "squads"]] as const) {
    const r = evaluate(recorded, { ...options, without });
    const cells = (["squads", "histories"] as const).flatMap((set) => (["win", "above"] as const).map((target) => `${set} ${target} ${scores(r.results[set][target].model)}`));
    console.log(`  without ${without.join(", ") || "nothing"}: ${cells.join("; ")}; walk: ${scores(r.results.squads.above.walk)} / ${scores(r.results.histories.above.walk)}`);
  }
}
const chart = value("--chart");
if (chart) {
  mkdirSync(dirname(chart), { recursive: true });
  writeFileSync(chart, calibrationChart(report));
}
if (!saved) {
  const out = join("evals", "results", "league-sim");
  mkdirSync(out, { recursive: true });
  writeFileSync(join(out, "report.json"), JSON.stringify(report, null, 1));
  writeFileSync(join(out, "report.txt"), text(report));
  console.error(`Took ${Math.round((Date.now() - started) / 1000)} s. Report in ${out}/.`);
}
