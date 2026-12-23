// Runs the test in docs/top-managers-evidence.md on the files the site has:
// does what the proven managers own or buy predict points beyond price,
// ownership, the crowd's transfers and the site's expected points? No network.
//
//   npm run top-managers:eval                         # .data/deadline-archive and .data/snapshot.json
//   npm run top-managers:eval -- --dir <data branch checkout> --snapshot <file> [--group top1000] [--from 5] [--json]

import { readFileSync } from "node:fs";
import { parseArgs } from "node:util";
import type { TopGroupId, TopManagersFile } from "../src/lib/creators/top-managers";
import { DEFAULT_SNAPSHOT_FILE, parseSnapshot, seasonOfEvents, settledGameweeks } from "../src/lib/fpl";
import type { Interval } from "../src/lib/stats/projections";
import { deadlineArchiveDir } from "./deadline-archive-store";
import { addedPoints, addedPointsByPlayer, comparePicks, evalWeeks, forecastGain, HORIZONS, rankCorrelations } from "./top-managers-eval";
import { listTopManagers, loadTopManagers } from "./top-managers-store";

const { values } = parseArgs({
  options: {
    dir: { type: "string" },
    snapshot: { type: "string", default: DEFAULT_SNAPSHOT_FILE },
    group: { type: "string", default: "proven" },
    from: { type: "string", default: "5" },
    json: { type: "boolean", default: false },
  },
});

const show = (i: Interval, digits = 2) => {
  const f = (v: number) => (Math.abs(v) < 0.5 * 10 ** -digits ? 0 : v).toFixed(digits).replace("-", "−");
  return `${i.value > 0 ? "+" : ""}${f(i.value)} (${f(i.low)} to ${f(i.high)})`;
};
const line = (cells: readonly (string | number)[]) => console.log(`| ${cells.join(" | ")} |`);

const snapshot = parseSnapshot(JSON.parse(readFileSync(values.snapshot!, "utf8")));
const season = seasonOfEvents(snapshot.bootstrap.events)!;
const dir = deadlineArchiveDir(values.dir);
const files = listTopManagers(dir, season).map((gw) => loadTopManagers(dir, season, gw)!) as TopManagersFile[];
const to = Math.max(0, ...settledGameweeks(snapshot.bootstrap.events));
const from = Number(values.from);
const all = evalWeeks(snapshot, files, values.group as TopGroupId, 2, to);
const weeks = all.filter((w) => w.gameweek >= from);

if (weeks.length < 2) {
  console.log(`Too few gameweeks with files in ${dir} to test anything (${weeks.length}).`);
} else {
  const report = HORIZONS.map((h) => ({
    horizon: h,
    added: {
      owned: addedPoints(weeks, "owned", h),
      net: addedPoints(weeks, "net", h),
      ownedByPlayer: addedPointsByPlayer(weeks, "owned", h),
      netByPlayer: addedPointsByPlayer(weeks, "net", h),
      ownedLogControl: addedPoints(weeks, "owned", h, (r) => [Math.log(r.overall + 0.1)]),
      ownedNow: addedPoints(weeks, "ownedNow", h),
      netNow: addedPoints(weeks, "netNow", h),
    },
    forecast: forecastGain(all, from, h),
    forecastOwned: forecastGain(all, from, h, ["owned"]),
    bought: comparePicks(weeks, (r) => r.net, h),
    boughtNow: comparePicks(weeks, (r) => r.netNow, h),
    gap: comparePicks(weeks, (r) => r.owned - r.overall, h),
    ranks: rankCorrelations(weeks, h),
  }));
  if (values.json) console.log(JSON.stringify(report, null, 1));
  else {
    console.log(`Group "${values.group}", deadlines of gameweeks ${weeks[0].gameweek} to ${weeks[weeks.length - 1].gameweek}, ${Math.round(weeks.reduce((s, w) => s + w.rows.length, 0) / weeks.length)} players a gameweek.\n`);
    line(["", ...HORIZONS.map((h) => `Next ${h}`)]);
    line(["---", ...HORIZONS.map(() => "---")]);
    const row = (label: string, pick: (r: (typeof report)[number]) => Interval, digits = 2) => line([label, ...report.map((r) => show(pick(r), digits))]);
    line(["Gameweeks", ...report.map((r) => r.added.owned.weeks)]);
    row("A. Per +10 points owned", (r) => r.added.owned);
    row("A. Per +10 points net bought", (r) => r.added.net);
    row("A. Owned, players resampled", (r) => r.added.ownedByPlayer);
    row("A. Net bought, players resampled", (r) => r.added.netByPlayer);
    row("A. Owned, with log ownership held too", (r) => r.added.ownedLogControl);
    line(["B. Gameweeks forecast", ...report.map((r) => r.forecast.weeks)]);
    row("B. Rank correlation", (r) => r.forecast.spearman, 3);
    row("B. Typical miss (RMSE)", (r) => r.forecast.rmse, 3);
    row("B. Points of the 15 rated highest", (r) => r.forecast.topFifteen);
    row("B. Ownership alone: rank correlation", (r) => r.forecastOwned.spearman, 3);
    row("B. Ownership alone: typical miss", (r) => r.forecastOwned.rmse, 3);
    row("B. Ownership alone: points of the 15 rated highest", (r) => r.forecastOwned.topFifteen);
    row("C. Their 5 most bought: points each", (r) => r.bought.group);
    row("C. minus the crowd's 5, same gameweek", (r) => r.bought.versusCrowdThen);
    row("C. minus the crowd's 5, this deadline", (r) => r.bought.versusCrowdNow);
    row("C. minus same-price regulars", (r) => r.bought.versusSamePrice);
    row("C. 5 furthest above the crowd, minus same-price regulars", (r) => r.gap.versusSamePrice);
    row("D. Same week: per +10 points owned", (r) => r.added.ownedNow);
    row("D. Same week: per +10 points net bought", (r) => r.added.netNow);
    row("D. Same week: their 5 most bought minus the crowd's 5", (r) => r.boughtNow.versusCrowdNow);
    row("D. Same week: minus same-price regulars", (r) => r.boughtNow.versusSamePrice);
    for (const key of ["owned", "overall", "net", "crowdNet", "xp"] as const) row(`Alone, rank correlation: ${key}`, (r) => r.ranks[key], 3);
  }
}
