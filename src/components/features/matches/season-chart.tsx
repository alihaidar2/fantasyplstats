"use client";

import { GameweekCharts, type ChartPanel, type TooltipLine } from "@/components/common/gameweek-charts";
import type { SeasonPoint } from "@/lib/stats/matches/gameweeks";

const HIGHEST = { label: "Highest score", color: "var(--viz-s2)" };
const AVERAGE = { label: "Average score", color: "var(--viz-s1)" };

const PANELS: ChartPanel<SeasonPoint>[] = [
  {
    series: [
      { ...HIGHEST, mark: "line", value: (r) => r.highest },
      { ...AVERAGE, mark: "line", value: (r) => r.average },
    ],
    height: 180,
    ticks: { count: 5, minStep: 1 },
    dotsUpTo: 12,
  },
];

const tooltip = (r: SeasonPoint): TooltipLine[] => [
  { ...HIGHEST, value: String(r.highest) },
  { ...AVERAGE, value: String(r.average) },
];

/** Average and highest FPL score per gameweek. The same numbers are in the table below it. */
export default function SeasonChart({ data }: Readonly<{ data: SeasonPoint[] }>) {
  return <GameweekCharts label="Average and highest score" panels={PANELS} rows={data} tooltip={tooltip} />;
}
