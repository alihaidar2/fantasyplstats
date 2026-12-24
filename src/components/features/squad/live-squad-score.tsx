"use client";

// What the saved squad has scored this gameweek, by rival analysis's own rule
// (squadScore in src/lib/stats/saved-squad.ts), from the points the live page
// shows. Fetched only for a visitor with a full saved squad.

import * as React from "react";
import type { LiveTableRow } from "@/components/features/live/live-table-data";
import { loadLiveNames } from "@/components/features/live/use-live";
import type { SavedPlan } from "@/components/features/tools/planner-storage";
import { LIVE_CHIPS, squadInGameweek, squadScore, type GameweekDeadline, type SquadBasis } from "@/lib/stats/saved-squad";
import { decodePlannerState, isPositionId, resultingSquad, type PlayerLookup } from "@/lib/stats/tools";
import type { SeasonNames } from "@/lib/stats/live-names";
import { SquadCells, SquadWait } from "./squad-card";
import { count, savedDay, savedLine } from "./squad-words";

/** The live page's names file as the planner's rules need it. Prices aren't in it, and nothing here counts money. */
function lookupOf(names: SeasonNames): PlayerLookup {
  const clubs = new Map(names.teams.map((t) => [t.id, t.short_name]));
  return new Map(
    names.elements.flatMap((e) =>
      isPositionId(e.element_type)
        ? [[e.id, { id: e.id, name: e.web_name, teamId: e.team, team: clubs.get(e.team) ?? "", position: e.element_type, price: 0, availability: null }] as const]
        : [],
    ),
  );
}

/** Which squad the total is for, in a sentence or two. */
function basisLine(basis: SquadBasis, saved: SavedPlan, gameweek: number, deadlines: readonly GameweekDeadline[], now: number): string {
  if (basis === "imported") return `Your team as FPL showed it at the Gameweek ${gameweek} deadline.${saved.at ? ` Saved on ${savedDay(saved.at)}.` : ""}`;
  if (basis === "later") return `The squad you saved on ${savedDay(saved.at!)}, after the Gameweek ${gameweek} deadline. Transfers and chips planned since don't count here. Import your team to get the one that played.`;
  return `The squad as you saved it. ${savedLine(saved.at, deadlines, now)}`;
}

export function LiveSquadScore({
  saved,
  version,
  gameweek,
  deadlines,
  players,
  onSquad,
}: Readonly<{
  saved: SavedPlan;
  version: string;
  gameweek: number;
  deadlines: GameweekDeadline[];
  players: readonly LiveTableRow[];
  onSquad: (ids: ReadonlySet<number> | null) => void;
}>) {
  const [names, setNames] = React.useState<PlayerLookup | "failed" | null>(null);
  const [now] = React.useState(() => Date.now());
  React.useEffect(() => {
    if (names !== null) return;
    let here = true;
    loadLiveNames(version).then(
      // A newer build's file may be from the next season already.
      (file) => here && setNames(file.season === saved.season ? lookupOf(file) : new Map()),
      () => here && setNames("failed"),
    );
    return () => {
      here = false;
    };
  }, [names, version, saved.season]);

  const known = names === "failed" ? null : names;
  const deadline = deadlines.find((d) => d.gameweek === gameweek)?.time;
  const counted = React.useMemo(() => {
    if (!known) return null;
    const { state, dropped } = decodePlannerState(saved.search, known);
    if (dropped > 0 || resultingSquad(state).length !== 15) return { missing: Math.max(1, dropped) };
    return { squad: squadInGameweek(state, saved, gameweek, deadline, known), ids: resultingSquad(state) };
  }, [known, saved, gameweek, deadline]);

  const ids = React.useMemo(() => {
    if (!counted || "missing" in counted) return null;
    return new Set(counted.squad === "free-hit" ? counted.ids : counted.squad.team.picks.map(([id]) => id));
  }, [counted]);
  React.useEffect(() => {
    onSquad(ids);
    return () => onSquad(null);
  }, [ids, onSquad]);

  const points = React.useMemo(() => new Map(players.map((p) => [p.id, p.projected])), [players]);

  if (names === "failed") return <SquadWait retry={() => setNames(null)}>Your squad&apos;s points couldn&apos;t be loaded.</SquadWait>;
  if (!counted || !known) return <SquadWait>Loading your squad…</SquadWait>;
  if ("missing" in counted) {
    return <SquadWait>Some of the squad saved here isn&apos;t in this season&apos;s data any more, so it can&apos;t be added up. Open the planner to import your team again.</SquadWait>;
  }
  if (counted.squad === "free-hit") {
    return (
      <SquadWait>
        You played your Free Hit in Gameweek {gameweek}. FPL has gone back to the squad before it, and that is the one saved here, so its points
        aren&apos;t yours this week.
      </SquadWait>
    );
  }
  const { basis, team } = counted.squad;
  const score = squadScore(team, points);
  const chip = team.chip && LIVE_CHIPS[team.chip];
  return (
    <SquadCells
      cells={[
        {
          label: "Points so far",
          value: score.points,
          note: [chip, score.cost > 0 && `${score.cost}-point hit taken off`].filter(Boolean).join(", ") || "With provisional bonus",
        },
        score.captain
          ? {
              label: "Captain",
              value: known.get(score.captain.id)?.name,
              word: true,
              note: `${count(score.captain.points, "point")}, counted ${score.captainTimes === 3 ? "three times" : "twice"}`,
            }
          : { label: "Captain", value: "–", none: true, note: "None in the squad as saved" },
        { label: "Have played", value: `${score.played} of ${score.counted}`, note: score.counted > 11 ? "All 15 count" : "Of your starters", none: score.played === 0 },
        score.counted > 11
          ? { label: "On the bench", value: "–", note: "Bench Boost: they count too", none: true }
          : { label: "On the bench", value: score.bench, note: "Not in the total", none: score.bench === 0 },
      ]}
      note={`${basisLine(basis, saved, gameweek, deadlines, now)} Automatic substitutions and the vice-captain aren't counted.`}
    />
  );
}
