/**
 * The class that sets a position's colours (`pos-*` in globals.css), by FPL's
 * element type: 1 goalkeeper, 2 defender, 3 midfielder, 4 forward. On a row or
 * a card it colours everything position-coloured inside: the chip
 * (`<span className="pos">MID</span>`), the tile behind a shirt
 * (`shirt-tile`) and a `bar`.
 */
export const POS_CLASS: readonly string[] = ["", "pos-gk", "pos-def", "pos-mid", "pos-fwd"];

/** The same, for a missing or unknown position: nothing. */
export const posClassOf = (positionId: number | null | undefined): string | undefined =>
  (positionId && POS_CLASS[positionId]) || undefined;
