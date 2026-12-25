"use client";

// The figures in the home page's "Your squad" card, from the planner's own
// data file, with FPL's flags and prices since the build in them (docs/news.md).
// Fetched only for a visitor with a full saved squad.

import * as React from "react";
import { isDoubt } from "@/components/common/availability-flag";
import { NewsAgo } from "@/components/features/news/news-bits";
import { useNews, useNewsAsked } from "@/components/features/news/use-news";
import type { SavedPlan } from "@/components/features/tools/planner-storage";
import { useToolsData } from "@/components/features/tools/use-tools-data";
import { readViews } from "@/components/features/tools/view-storage";
import { formatFrom } from "@/lib/fpl/transforms";
import { applyNews } from "@/lib/stats/planner-news";
import { deadlineSince, LOW_START_LABEL, planAfterDeadline, squadReport, type GameweekDeadline, type SquadReport } from "@/lib/stats/saved-squad";
import { decodePlannerState, resultingSquad, type ToolsData } from "@/lib/stats/tools";
import { applyViews } from "@/lib/stats/your-view";
import { SquadCells, SquadWait, type Cell } from "./squad-card";
import { count, savedLine, someNames } from "./squad-words";

const signed = (tenths: number) => `${tenths > 0 ? "+" : "−"}£${(Math.abs(tenths) / 10).toFixed(1)}m`;

/** The longest the card waits for FPL's news before it opens without it, as in the planner. */
const NEWS_PATIENCE_MS = 800;

/** `newlyFlagged` are the squad's players whose flag has changed since the build made its estimates. */
function cellsOf(report: SquadReport, data: ToolsData, newlyFlagged: readonly number[]): Cell[] {
  const name = (id: number) => data.byId.get(id)?.name ?? "";
  const names = (ids: readonly number[]) => someNames(ids.map(name));
  const { expected, flagged, lowStart, nearBan, prices, blank, double } = report;
  const times = expected?.captainTimes ?? 1;
  const beforeNews = newlyFlagged.length > 0 && `From before the news on ${someNames(newlyFlagged.map(name), 2)}`;
  const moved = prices?.reduce((sum, p) => sum + p.change, 0) ?? 0;
  const people = (label: string, ids: readonly number[], note: string, nobody: string): Cell => ({ label, value: ids.length, note: ids.length ? note : nobody, none: ids.length === 0 });
  return [
    {
      label: "Expected points",
      value: expected ? expected.points.toFixed(1) : "–",
      none: !expected,
      note: !expected
        ? "None published for this gameweek yet"
        : beforeNews || `${expected.players > 11 ? "All 15 players" : `Your ${expected.players === 11 ? "XI" : `${expected.players} starters`}`}${times > 1 ? `, captain counted ${times === 3 ? "three times" : "twice"}` : ", with no captain"}`,
    },
    people(
      "Doubtful or out",
      flagged,
      someNames(
        flagged.map((id) => `${name(id)} (${newlyFlagged.includes(id) ? "now " : ""}${isDoubt(data.byId.get(id)!.availability!) ? "doubt" : "out"})`),
        2,
      ),
      "Nobody in your 15",
    ),
    expected
      ? people("Low start chance", lowStart, names(lowStart), beforeNews || `No starter is ${LOW_START_LABEL}`)
      : { label: "Low start chance", value: "–", note: "None published for this gameweek yet", none: true },
    nearBan
      ? people("Near a ban", nearBan, names(nearBan), "Nobody is one yellow card away")
      : { label: "Near a ban", value: "–", note: "Not known", none: true },
    prices
      ? {
          label: "Price changes",
          value: prices.length === 0 ? "£0.0m" : moved === 0 ? "£0.0m" : signed(moved),
          note: prices.length === 0 ? "None since you saved them" : someNames(prices.map((p) => `${name(p.id)} ${signed(p.change)}`), 2),
          none: prices.length === 0,
        }
      : { label: "Price changes", value: "–", note: "Counted from your next change to the squad", none: true },
    {
      label: "Blank or double",
      value: blank.length + double.length,
      none: blank.length + double.length === 0,
      note:
        [blank.length > 0 && `No match: ${someNames(blank.map(name), 2)}`, double.length > 0 && `Two: ${someNames(double.map(name), 2)}`].filter(Boolean).join(". ") ||
        "One match each",
    },
  ];
}

export function HomeSquadReport({ saved, version, deadlines }: Readonly<{ saved: SavedPlan; version: string; deadlines: GameweekDeadline[] }>) {
  const state = useToolsData(version);
  const asked = useNewsAsked(version, NEWS_PATIENCE_MS);
  if (state.status === "loading" || (state.status === "ready" && !asked)) return <SquadWait>Loading your squad…</SquadWait>;
  if (state.status === "error") return <SquadWait retry={state.retry}>{state.message}</SquadWait>;
  return <Figures built={state.data} saved={saved} deadlines={deadlines} />;
}

function Figures({ built, saved, deadlines }: Readonly<{ built: ToolsData; saved: SavedPlan; deadlines: GameweekDeadline[] }>) {
  const [now] = React.useState(() => Date.now());
  const news = useNews(built.season, built.generatedAt);
  const found = React.useMemo(() => {
    // A newer build's file may be from the next season already.
    if (built.season !== saved.season) return null;
    const ready = applyNews(built, news?.data ?? null);
    // The visitor's own figures count here as they do in the planner.
    const data = applyViews(ready, readViews(ready.season, ready.projections?.gameweek));
    const { state, dropped } = decodePlannerState(saved.search, data.byId);
    const plan = planAfterDeadline(state, deadlineSince(saved.at, deadlines, now));
    const fresh = resultingSquad(plan).filter((id) => data.byId.get(id)?.fresh);
    return { data, dropped, fresh, report: dropped === 0 ? squadReport(plan, data, saved.prices) : null };
  }, [built, news, saved, deadlines, now]);

  if (!found?.report) {
    return (
      <SquadWait>
        {found && found.dropped > 0
          ? `${count(found.dropped, "player")} in the squad saved here ${found.dropped === 1 ? "isn't" : "aren't"} in this season's data any more. Open the planner to fill the gap, or import your team again.`
          : "The squad saved here can't be read with this season's data. Open the planner to import your team again."}
      </SquadWait>
    );
  }
  const { report, data, fresh } = found;
  return (
    <SquadCells
      cells={cellsOf(
        report,
        data,
        fresh.filter((id) => data.byId.get(id)?.fresh?.flag),
      )}
      note={
        <>
          {news && fresh.length > 0 && (
            <>
              Injuries and prices updated <NewsAgo state={news} />, with news on {someNames(fresh.map((id) => data.byId.get(id)?.name ?? ""))}.{" "}
            </>
          )}
          {report.gameweek === null ? "Figures" : `For Gameweek ${report.gameweek}, with figures`} from {formatFrom(data.generatedAt)}.{" "}
          {savedLine(saved.at, deadlines, now)}
          {report.planned > 0 && ` Counts your ${count(report.planned, "planned transfer")}${report.hit > 0 ? `, before their ${report.hit}-point hit` : ""}.`}
          {report.overLimit && ` ${report.overLimit}`}
          {report.own > 0 && ` Uses your own figures for ${count(report.own, "player")}.`}
        </>
      }
    />
  );
}
