// A gameweek in the middle of being played, for the live tests and the smoke
// test: a recorded gameweek (test/fixtures/gameweeks/) with some of its matches
// wound back to in play, full time or not started. Nobody has recorded FPL's
// answers during a match, so this is what they should look like by
// docs/fpl-api.md, not what they were seen to look like.

import type { EventLive, EventStatus, Fixture } from "../src/lib/fpl";
import { loadRecordedGameweek } from "./fixture-client";

export type Stage = "upcoming" | "live" | "full-time" | "confirmed";

export interface Sample {
  gameweek: number;
  fixtures: Fixture[];
  live: EventLive;
  status: EventStatus;
}

/** `stages` gives a stage per match, in kick-off order; the rest stay confirmed, as recorded. */
export function sampleGameweek(gameweek: number, stages: readonly Stage[]): Sample {
  const recorded = loadRecordedGameweek(gameweek);
  const order = [...recorded.fixtures].sort((a, b) => a.kickoff_time!.localeCompare(b.kickoff_time!) || a.id - b.id);
  const stageOf = new Map(order.map((f, i) => [f.id, stages[i] ?? "confirmed"]));
  const fixtures = order.map((f): Fixture => {
    const stage = stageOf.get(f.id)!;
    if (stage === "confirmed") return f;
    if (stage === "upcoming") {
      return { ...f, started: false, finished: false, finished_provisional: false, minutes: 0, team_h_score: null, team_a_score: null, stats: [] };
    }
    return {
      ...f,
      finished: false,
      finished_provisional: stage === "full-time",
      minutes: stage === "live" ? 67 : 90,
      stats: f.stats.map((s) => (s.identifier === "bonus" ? { ...s, h: [], a: [] } : s)),
    };
  });
  const elements = recorded.live.elements.map((e) => {
    // What the matches wound back take off his totals. Only what the pages show is kept right.
    let { minutes, total_points, bonus, goals_scored, assists, clean_sheets, bps } = e.stats;
    const explain = e.explain.map((x) => {
      const stage = stageOf.get(x.fixture);
      const line = (id: string) => x.stats.find((l) => l.identifier === id);
      if (stage === "upcoming") {
        for (const l of x.stats) total_points -= l.points;
        minutes -= line("minutes")?.value ?? 0;
        goals_scored -= line("goals_scored")?.value ?? 0;
        assists -= line("assists")?.value ?? 0;
        clean_sheets -= line("clean_sheets")?.value ?? 0;
        bonus -= line("bonus")?.value ?? 0;
        bps = 0;
        return { ...x, stats: [] };
      }
      if (stage === "live" || stage === "full-time") {
        total_points -= line("bonus")?.points ?? 0;
        bonus -= line("bonus")?.value ?? 0;
        return { ...x, stats: x.stats.filter((l) => l.identifier !== "bonus") };
      }
      return x;
    });
    return { ...e, explain, stats: { ...e.stats, minutes, total_points, bonus, goals_scored, assists, clean_sheets, bps } };
  });
  const dates = [...new Set(order.map((f) => f.kickoff_time!.slice(0, 10)))];
  const open = (date: string) => fixtures.some((f) => f.kickoff_time!.startsWith(date) && !f.finished);
  return {
    gameweek,
    fixtures,
    live: { elements },
    status: { leagues: "", status: dates.map((date) => ({ event: gameweek, date, points: open(date) ? "p" : "r", bonus_added: !open(date) })) },
  };
}
