// Grades the site's published projections (docs/projections.md): for each
// settled gameweek with a record in the deadline archive, what the site said
// before the deadline against what happened, beside FPL's own expected points
// and FPL form from the same record. Writes nothing: the build works the same
// grades out for /projections/. No network.
//
//   git fetch origin data && git worktree add .data/deadline-archive origin/data   (once)
//   npm run projections:grade [-- --dir <checkout of the data branch> --snapshot <file> --json]

import { readFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { DEFAULT_SNAPSHOT_FILE, parseSnapshot, seasonOfEvents } from "../src/lib/fpl";
import { gradeRecords, loadDeadlineRecords } from "../src/lib/projection-pages";
import { GRADED, GRADED_LABELS, hasProjections, type Interval } from "../src/lib/stats/projections";
import { deadlineArchiveDir } from "./deadline-archive-store";

const range = (i: Interval, digits: number) => `${i.value.toFixed(digits)} (${i.low.toFixed(digits)} to ${i.high.toFixed(digits)})`;

function main() {
  const { values } = parseArgs({
    options: { dir: { type: "string" }, snapshot: { type: "string", default: DEFAULT_SNAPSHOT_FILE }, json: { type: "boolean", default: false } },
  });
  const snapshot = parseSnapshot(JSON.parse(readFileSync(values.snapshot!, "utf8")));
  const season = seasonOfEvents(snapshot.bootstrap.events);
  const dir = deadlineArchiveDir(values.dir);
  const records = season ? loadDeadlineRecords(dir, season) : [];
  const record = gradeRecords(records, snapshot);
  if (values.json) {
    console.log(JSON.stringify(record, null, 1));
    return;
  }
  const without = records.filter((r) => !hasProjections(r)).map((r) => r.gameweek);
  console.log(`Deadline records for ${season ?? "an unknown season"} in ${dir}: ${records.map((r) => r.gameweek).join(", ") || "none"}.`);
  if (without.length) console.log(`No projections in the record of gameweek ${without.join(", ")} (captured before they were added, or without a snapshot).`);
  if (record.waiting.length) console.log(`Waiting for FPL to settle gameweek ${record.waiting.join(", ")}.`);
  if (!record.summary) {
    console.log("No gameweek can be graded yet.");
    return;
  }
  console.log("\n| GW | Forecast | Rank corr. (starters) | Avg miss, starters | Avg miss, everyone | Top 15 hits | Best XI |");
  console.log("|---|---|---|---|---|---|---|");
  for (const grade of record.grades) {
    for (const name of GRADED) {
      const s = grade.forecasts[name];
      console.log(
        `| ${grade.gameweek} | ${GRADED_LABELS[name]} | ${s.spearman.toFixed(3)} | ${(s.absoluteError / Math.max(1, s.players)).toFixed(2)} | ${grade.maeAll[name].toFixed(2)} | ${s.topFifteen} | ${s.xiPoints ?? "–"} |`,
      );
    }
    console.log(`| ${grade.gameweek} | Most-owned XI | | | | | ${grade.templateXi ?? "–"} |`);
    console.log(
      `| ${grade.gameweek} | Start chance (Brier, ${grade.starts.players} players) | site ${grade.starts.model.toFixed(4)} | last three ${grade.starts.lastThree.toFixed(4)} | base rate ${grade.starts.baseRate.toFixed(4)} | | |`,
    );
  }
  const s = record.summary;
  console.log(`\nThe record so far, ${s.gameweeks} gameweek${s.gameweeks === 1 ? "" : "s"} (95% intervals from resampling gameweeks):`);
  for (const name of GRADED) {
    console.log(
      `- ${GRADED_LABELS[name]}: rank correlation ${range(s.forecasts[name].spearman, 3)}, average miss ${range(s.forecasts[name].mae, 2)} among starters and ${range(s.maeAll[name], 2)} for everyone, top 15 hits ${range(s.forecasts[name].topFifteen, 1)}, best XI ${range(s.forecasts[name].xiPoints, 1)}`,
    );
  }
  console.log(`- Most-owned XI: ${range(s.templateXi, 1)}; this site's XI minus it: ${range(s.xiVersusTemplate, 1)}`);
  console.log(`- This site minus FPL's expected points, rank correlation: ${range(s.versus.fpl.spearman, 3)}; minus FPL form: ${range(s.versus.form.spearman, 3)}`);
  console.log(`- Start chance, Brier: site ${s.starts.model.toFixed(4)}, share of last three started ${s.starts.lastThree.toFixed(4)}, base rate ${s.starts.baseRate.toFixed(4)}`);
}

main();
