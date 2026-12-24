// The comparison's expected-points rows: the site's own estimates for the next
// gameweek beside the season's figures (docs/projections.md). Optional: a data
// file without projections has none.

import { bestIndexes, horizonLabel, type ToolPlayer, type ToolsProjections } from "./tools";

export interface ExpectedRow {
  id: "startChance" | "xp" | "xp3";
  label: string;
  hint: string;
  /** Each player's figure as text, in order; "—" when there is no match to start. */
  text: string[];
  /** The players with the highest figure, as in the other rows: none when all are level. */
  best: number[];
}

export function expectedRows(
  players: readonly Pick<ToolPlayer, "xp" | "xp3" | "startChance">[],
  projections: Pick<ToolsProjections, "gameweek" | "gameweeks"> | null | undefined,
): ExpectedRow[] {
  if (!projections || players.length === 0 || players.some((p) => p.xp === undefined)) return [];
  const row = (id: ExpectedRow["id"], label: string, hint: string, text: (value: number) => string, scale: number): ExpectedRow => {
    // Compared as shown, so two players who both read 5.1 are level.
    const values = players.map((p) => {
      const value = p[id];
      return value === null || value === undefined ? null : Math.round(value * scale);
    });
    return { id, label, hint, text: values.map((v) => (v === null ? "—" : text(v / scale))), best: bestIndexes(values, "higher") };
  };
  const one = (v: number) => v.toFixed(1);
  return [
    row("startChance", "Start chance", `Of starting his club's match in Gameweek ${projections.gameweek}`, (v) => `${Math.round(v * 100)}%`, 100),
    row("xp", "Expected points", `In Gameweek ${projections.gameweek}`, one, 10),
    ...(projections.gameweeks.length > 1
      ? [row("xp3", `Expected points, next ${projections.gameweeks.length}`, `Over ${horizonLabel(projections.gameweeks)}, later ones counting less`, one, 10)]
      : []),
  ];
}
