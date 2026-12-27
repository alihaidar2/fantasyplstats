"use client";

// The Mini-league hub's picture for the league's chat: who the visitor is
// cheering for and hoping against, and the table around them, as they stand.
// What it says is src/lib/stats/cheer-card.ts's, read from the hub's own
// lines and live table; how it is made and shared is picture-maker.tsx's,
// the season card's way.

import * as React from "react";
import type { GameweekFacts } from "@/lib/stats/auto-subs";
import { cheerCard, cheerCardAlt, cheerCardHasFigures, cheerCardOptions, type CheerPartId } from "@/lib/stats/cheer-card";
import type { Cheer, LiveLeague } from "@/lib/stats/league-live";
import type { RivalsAnswer } from "@/lib/stats/rivals";
import { nameOf, type LeagueData } from "./league-ui";
import { PictureMaker } from "./picture-maker";

export function CheerPicture({
  cheer,
  league,
  answer,
  data,
  facts,
  at,
  example,
}: Readonly<{ cheer: Cheer; league: LiveLeague; answer: RivalsAnswer; data: LeagueData; facts: GameweekFacts; /** When FPL was asked for these points; null in the example. */ at: number | null; example: boolean }>) {
  const [without, setWithout] = React.useState<ReadonlySet<CheerPartId>>(new Set());
  const phase = facts.over || cheer.left === 0 ? "over" : facts.inPlay ? "playing" : "before";
  const input = React.useMemo(
    () => ({ cheer, league, gameweek: answer.gameweek, phase, at, example, name: (id: number) => nameOf(data, id), club: (id: number) => data.byId.get(id)?.team ?? "" }) as const,
    [cheer, league, answer.gameweek, phase, at, example, data],
  );
  const card = React.useMemo(() => cheerCard({ ...input, without }), [input, without]);
  const parts = React.useMemo(() => cheerCardOptions(cheerCard(input)), [input]);
  const toggle = (id: CheerPartId) =>
    setWithout((now) => {
      const next = new Set(now);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  // Before kick-off, with no season totals, there is nothing to show but names.
  if (parts.every((p) => p.id === "team")) return null;
  const lines = phase !== "over";
  return (
    <PictureMaker
      id="cheer-picture"
      title="Share it with your league"
      lead={
        example
          ? "With your own league this makes a picture for the group chat. Try it with the made-up one: its picture says it is an example."
          : lines
            ? "A picture for the group chat: who you're cheering for, who you're hoping against, and the table around you. It shows your rivals' team names as FPL shows them to the league, and says when it was true. It is made in your browser and goes nowhere unless you send it."
            : "A picture of the table for the group chat. It shows your rivals' team names as FPL shows them to the league, and says when it was true. It is made in your browser and goes nowhere unless you send it."
      }
      startLabel={example ? "Make the example picture" : "Make my picture"}
      cardKey={JSON.stringify(card)}
      alt={cheerCardAlt(card)}
      enough={cheerCardHasFigures(card)}
      nothing="Tick at least one part."
      draw={async () => (await import("./season-card-draw")).drawCheerCard(card)}
      fileName={`${example ? "example" : "my"}-fpl-league-gw${answer.gameweek}.png`}
      parts={parts}
      without={without}
      onToggle={toggle}
      narrow
    />
  );
}
