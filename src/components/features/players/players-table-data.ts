// The players table's rows travel to the browser as compact arrays, since every
// player is in the page: with named keys the page was 587 KB (68 KB gzipped),
// two thirds of it repeated keys. The server packs them; the table unpacks them
// into the same PlayerRow objects. Type-only imports keep this module loadable
// by Vitest without the `@/` alias.
//
// Three things are left out because the browser can work them out exactly: the
// position's label (one per position, in `positions`), net transfers and goals
// minus xG. Decimals travel as whole numbers in FPL's own precision: tenths
// (6.2 -> 62) or hundredths (1.11 -> 111).

import type { Availability, AvailabilityStatus, PlayerRow, SetPieceKind } from "@/lib/fpl/transforms";

type NumberField = {
  [K in keyof PlayerRow]: PlayerRow[K] extends number ? K : never;
}[keyof PlayerRow];

/** The numbers in a packed row after its first four fields, in order, and what each is multiplied by. */
export const PACKED_NUMBERS = [
  ["positionId", 1],
  ["price", 10],
  ["totalPoints", 1],
  ["pointsPerGame", 10],
  ["form", 10],
  ["selectedByPercent", 10],
  ["goals", 1],
  ["assists", 1],
  ["cleanSheets", 1],
  ["xg", 100],
  ["xa", 100],
  ["xgi", 100],
  ["xgPer90", 100],
  ["xaPer90", 100],
  ["xgiPer90", 100],
  ["defensiveContribution", 1],
  ["defensiveContributionPer90", 100],
  ["cbi", 1],
  ["tackles", 1],
  ["recoveries", 1],
  ["xgcPer90", 100],
  ["savesPer90", 100],
  ["transfersInEvent", 1],
  ["transfersOutEvent", 1],
  ["priceChangeEvent", 10],
  ["priceChangeStart", 10],
  ["minutes", 1],
  ["starts", 1],
  ["bonus", 1],
  ["bps", 1],
  ["code", 1],
] as const satisfies readonly (readonly [NumberField, 1 | 10 | 100])[];

type PackedField = (typeof PACKED_NUMBERS)[number][0];
type DerivedField = "netTransfersEvent" | "goalsMinusXg";

const SET_PIECE_KINDS: readonly SetPieceKind[] = ["penalties", "freekicks", "corners"];

type PackedAvailability = [status: AvailabilityStatus, chance: number | null, news: string];

/** A player with no set-piece duties and no availability flag leaves out both; one with only duties leaves out the last. */
export type PackedPlayer = [
  id: number,
  name: string,
  /** Empty when it's the same as the name. */
  fullName: string,
  team: string,
  /** PACKED_NUMBERS, in order. */
  numbers: number[],
  /** Kind (an index into SET_PIECE_KINDS) and order, in pairs. */
  setPieces?: number[],
  availability?: PackedAvailability,
];

export interface PackedPlayers {
  /** Position id to its label ("GKP"). */
  positions: Record<number, string>;
  players: PackedPlayer[];
}

export function packPlayers(rows: readonly PlayerRow[]): PackedPlayers {
  return {
    positions: Object.fromEntries(rows.map((r) => [r.positionId, r.position])),
    players: rows.map((r) => {
      const packed: PackedPlayer = [
        r.id,
        r.name,
        r.fullName === r.name ? "" : r.fullName,
        r.team,
        PACKED_NUMBERS.map(([field, scale]) => Math.round(r[field] * scale)),
      ];
      if (r.setPieces.length > 0 || r.availability) {
        packed.push(r.setPieces.flatMap((d) => [SET_PIECE_KINDS.indexOf(d.kind), d.order]));
      }
      if (r.availability) {
        packed.push([r.availability.status, r.availability.chance, r.availability.news]);
      }
      return packed;
    }),
  };
}

function unpackSetPieces(pairs: readonly number[]): PlayerRow["setPieces"] {
  const duties: PlayerRow["setPieces"] = [];
  for (let i = 0; i < pairs.length; i += 2) {
    duties.push({ kind: SET_PIECE_KINDS[pairs[i]], order: pairs[i + 1] });
  }
  return duties;
}

function unpackAvailability(packed: PackedAvailability | undefined): Availability | null {
  return packed ? { status: packed[0], chance: packed[1], news: packed[2] } : null;
}

export function unpackPlayers({ positions, players }: PackedPlayers): PlayerRow[] {
  return players.map(([id, name, fullName, team, packed, setPieces = [], availability]) => {
    const numbers = Object.fromEntries(
      PACKED_NUMBERS.map(([field, scale], i) => [field, packed[i] / scale]),
    ) as Record<PackedField, number>;
    const row: Omit<PlayerRow, DerivedField> = {
      id,
      name,
      fullName: fullName || name,
      team,
      position: positions[numbers.positionId],
      availability: unpackAvailability(availability),
      setPieces: unpackSetPieces(setPieces),
      ...numbers,
    };
    return {
      ...row,
      goalsMinusXg: Math.round((row.goals - row.xg) * 100) / 100,
      netTransfersEvent: row.transfersInEvent - row.transfersOutEvent,
    };
  });
}
