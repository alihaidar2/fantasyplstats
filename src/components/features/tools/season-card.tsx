"use client";

// "Share your season" on /tools/season/: a picture of the season to post in a
// group chat. What it says is src/lib/stats/season-card.ts's, read from the
// page's own review; how it is made and shared is picture-maker.tsx's.

import * as React from "react";
import { cardAlt, cardOptions, hasFigures, seasonCard, type CardPartId } from "@/lib/stats/season-card";
import type { SeasonReview } from "@/lib/stats/season-review";
import { PictureMaker } from "./picture-maker";

export function SeasonCard({ review, season, example }: Readonly<{ review: SeasonReview; season: string; example: boolean }>) {
  const [without, setWithout] = React.useState<ReadonlySet<CardPartId>>(new Set());
  const card = React.useMemo(() => seasonCard(review, { season, example, without }), [review, season, example, without]);
  const parts = React.useMemo(() => cardOptions(seasonCard(review, { season, example })), [review, season, example]);
  const toggle = (id: CardPartId) =>
    setWithout((now) => {
      const next = new Set(now);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  return (
    <PictureMaker
      id="share-season"
      title={example ? "Share your season as a picture" : "Share your season"}
      lead={
        example
          ? "Your own season can be made into a picture for your group chat. Try it with the made-up team: its picture says it is an example."
          : "A picture of these figures for your group chat. It is made in your browser and goes nowhere unless you send it."
      }
      startLabel={example ? "Make the example picture" : "Make my picture"}
      cardKey={JSON.stringify(card)}
      alt={cardAlt(card)}
      enough={hasFigures(card)}
      draw={async () => (await import("./season-card-draw")).drawSeasonCard(card)}
      fileName={`${example ? "example" : "my"}-fpl-season-gw${review.through}.png`}
      parts={parts}
      without={without}
      onToggle={toggle}
    />
  );
}
