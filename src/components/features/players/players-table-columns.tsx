import type * as React from "react";
import type { ColumnDef, SortingFn } from "@tanstack/react-table";

import { formatCompact } from "@/components/features/players/player-format";
import {
  SET_PIECE_LABELS,
  type PlayerRow,
  type SetPieceDuty,
  type SetPieceKind,
} from "@/lib/fpl/transforms";
import {
  compareSetPieces,
  formatInteger,
  formatPriceChange,
  formatSignedDecimal,
  formatSignedInteger,
  signOf,
  type Sign,
} from "./players-table-format";
import { ordinal } from "@/lib/stats/words";
import type { PlayerColumnId } from "./players-table-views";

// One column list for every view; players-table-views picks which are visible.
// Cells only format: the values come ready-made from buildPlayerRows. The table
// (players-data-table.tsx) draws the heading buttons and the cells, and the
// look is in players-table.module.css: a column says only what goes in it.

/** Rises in the action green, falls in red; the sign is always in the text too. */
const SIGN_CLASS: Record<Sign, string | undefined> = {
  positive: "up",
  negative: "dn",
  zero: "z",
};

/** Width of the player column on a wide screen, in px; it takes up any room left over. */
export const PLAYER_COLUMN_SIZE = 200;
/** Default width of a stat column; long labels or values set their own. */
const STAT_COLUMN_SIZE = 72;

export interface PlayerColumnSpec {
  /** The heading. */
  header: string;
  /** Explains the heading, e.g. what an abbreviation stands for. */
  title?: string;
  /** The cell's text (or element). */
  format: (row: PlayerRow) => React.ReactNode;
  /** A short form for phones, where three columns share the width: 307,412 -> "307k". */
  short?: (row: PlayerRow) => string;
  /** A class for the cell: "up", "dn" or "z" (muted). A plain 0 is muted without it. */
  className?: (row: PlayerRow) => string | undefined;
  /** How much of a phone's width the column needs: "wd" for a price, "xl" for set pieces. */
  phone?: "wd" | "xl";
}

interface StatOptions extends PlayerColumnSpec {
  /** Column width in pixels on a wide screen; STAT_COLUMN_SIZE by default. */
  size?: number;
  /** Sort value when it isn't the field itself. */
  accessor?: (row: PlayerRow) => number | string;
  sortingFn?: SortingFn<PlayerRow>;
  sortDescFirst?: boolean;
}

const specs = new Map<string, PlayerColumnSpec>();

function stat(id: PlayerColumnId, options: StatOptions): ColumnDef<PlayerRow> {
  const { size, accessor, sortingFn, sortDescFirst, ...spec } = options;
  specs.set(id, spec);
  return {
    id,
    accessorFn: accessor ?? ((row) => row[id]),
    size: size ?? STAT_COLUMN_SIZE,
    ...(sortingFn && { sortingFn }),
    ...(sortDescFirst !== undefined && { sortDescFirst }),
  };
}

const decimal = (digits: number) => (value: number) => value.toFixed(digits);
const two = decimal(2);

/** Signed values: green above zero, red below, muted at zero. */
const signClass = (value: (row: PlayerRow) => number, digits: number) => (row: PlayerRow) =>
  SIGN_CLASS[signOf(value(row), digits)];

/** A signed count in short form: 307412 -> "+307k". */
const shortSigned = (n: number) => (n > 0 ? "+" : n < 0 ? "−" : "") + formatCompact(Math.abs(n));

const SET_PIECE_SHORT: Record<SetPieceKind, string> = {
  penalties: "PEN",
  freekicks: "FK",
  corners: "CRN",
};

function SetPieceBadges({ duties }: Readonly<{ duties: readonly SetPieceDuty[] }>) {
  if (duties.length === 0) {
    return (
      <>
        <span aria-hidden="true">—</span>
        <span className="sr-only">None</span>
      </>
    );
  }
  return (
    <span className="sp">
      {duties.map((duty) => {
        const description = `${SET_PIECE_LABELS[duty.kind]}: ${ordinal(duty.order)} choice`;
        return (
          // First choice in ink, the rest plain: green is kept for actions.
          <span
            key={duty.kind}
            className={duty.order === 1 ? "chip first" : "chip"}
            title={description}
            role="img"
            aria-label={description}
          >
            {SET_PIECE_SHORT[duty.kind]} {duty.order}
          </span>
        );
      })}
    </span>
  );
}

const PER_90 = "per 90 minutes played";

export const PLAYER_COLUMNS: ColumnDef<PlayerRow>[] = [
  // Every view. The table draws the player cell itself: shirt, name, flag.
  { id: "name", accessorKey: "name", size: PLAYER_COLUMN_SIZE },
  stat("position", {
    header: "Pos",
    title: "Position",
    size: 58,
    accessor: (row) => row.positionId,
    sortDescFirst: false,
    format: (row) => <span className="pos">{row.position}</span>,
  }),
  stat("team", { header: "Club", size: 56, format: (row) => row.team }),

  // Overview
  stat("price", {
    header: "Price",
    title: "Current price",
    size: 78,
    phone: "wd",
    format: (row) => `£${row.price.toFixed(1)}m`,
  }),
  stat("totalPoints", {
    header: "Points",
    size: 80,
    title: "Total points this season",
    format: (row) => row.totalPoints,
  }),
  stat("pointsPerGame", {
    header: "Per game",
    size: 86,
    title: "Points per game",
    format: (row) => row.pointsPerGame.toFixed(1),
  }),
  stat("form", {
    header: "Form",
    title: "Average points per match over the last 30 days",
    format: (row) => row.form.toFixed(1),
  }),
  stat("selectedByPercent", {
    header: "Owned by",
    size: 156,
    title: "Percentage of FPL managers who own the player",
    // The bar is in the player's position colour (the row's pos-* class).
    format: (row) => (
      <span className="ob">
        <span className="bar">
          <span style={{ width: `${Math.min(100, row.selectedByPercent)}%` }} />
        </span>
        <b>{row.selectedByPercent.toFixed(1)}%</b>
      </span>
    ),
  }),
  stat("goals", { header: "Goals", size: 68, format: (row) => row.goals }),
  stat("assists", { header: "Assists", size: 78, format: (row) => row.assists }),
  stat("cleanSheets", { header: "Clean sheets", size: 108, format: (row) => row.cleanSheets }),

  // Attack
  stat("xg", { header: "xG", size: 60, title: "Expected goals", format: (row) => two(row.xg) }),
  stat("xa", { header: "xA", size: 60, title: "Expected assists", format: (row) => two(row.xa) }),
  stat("xgi", {
    header: "xGI",
    size: 66,
    title: "Expected goal involvements (xG + xA)",
    format: (row) => two(row.xgi),
  }),
  stat("xgPer90", {
    header: "xG/90",
    size: 76,
    title: `Expected goals ${PER_90}`,
    format: (row) => two(row.xgPer90),
  }),
  stat("xaPer90", {
    header: "xA/90",
    size: 76,
    title: `Expected assists ${PER_90}`,
    format: (row) => two(row.xaPer90),
  }),
  stat("xgiPer90", {
    header: "xGI/90",
    size: 82,
    title: `Expected goal involvements ${PER_90}`,
    format: (row) => two(row.xgiPer90),
  }),
  stat("goalsMinusXg", {
    header: "G − xG",
    size: 78,
    title: "Goals minus expected goals: positive means finishing above expectation",
    format: (row) => formatSignedDecimal(row.goalsMinusXg, 2),
    className: signClass((row) => row.goalsMinusXg, 2),
  }),
  stat("setPieces", {
    header: "Set pieces",
    size: 160,
    phone: "xl",
    title:
      "Set-piece duties and order: PEN penalties, FK direct free kicks, CRN corners and indirect free kicks",
    accessor: (row) => row.setPieces.length,
    sortingFn: (a, b) => compareSetPieces(a.original.setPieces, b.original.setPieces),
    format: (row) => <SetPieceBadges duties={row.setPieces} />,
  }),

  // Defence
  stat("defensiveContribution", {
    header: "DC",
    size: 64,
    title:
      "Defensive contribution: clearances, blocks, interceptions and tackles, plus recoveries for midfielders and forwards",
    format: (row) => row.defensiveContribution,
  }),
  stat("defensiveContributionPer90", {
    header: "DC/90",
    size: 76,
    title: `Defensive contribution ${PER_90}`,
    format: (row) => two(row.defensiveContributionPer90),
  }),
  stat("cbi", {
    header: "CBI",
    size: 64,
    title: "Clearances, blocks and interceptions",
    format: (row) => row.cbi,
  }),
  stat("tackles", { header: "Tackles", size: 84, format: (row) => row.tackles }),
  stat("recoveries", { header: "Recoveries", size: 104, format: (row) => row.recoveries }),
  stat("xgcPer90", {
    header: "xGC/90",
    size: 84,
    title: `Expected goals conceded ${PER_90} (lower is better)`,
    format: (row) => two(row.xgcPer90),
  }),
  stat("savesPer90", {
    header: "Saves/90",
    size: 96,
    title: `Saves ${PER_90}`,
    format: (row) => two(row.savesPer90),
  }),

  // Transfers and price
  stat("transfersInEvent", {
    header: "In",
    size: 96,
    title: "Transfers in this gameweek",
    format: (row) => formatInteger(row.transfersInEvent),
    short: (row) => formatCompact(row.transfersInEvent),
  }),
  stat("transfersOutEvent", {
    header: "Out",
    size: 96,
    title: "Transfers out this gameweek",
    format: (row) => formatInteger(row.transfersOutEvent),
    short: (row) => formatCompact(row.transfersOutEvent),
  }),
  stat("netTransfersEvent", {
    header: "Net",
    size: 104,
    title: "Net transfers this gameweek (in minus out)",
    format: (row) => formatSignedInteger(row.netTransfersEvent),
    short: (row) => shortSigned(row.netTransfersEvent),
    className: signClass((row) => row.netTransfersEvent, 0),
  }),
  stat("priceChangeEvent", {
    header: "± GW",
    size: 84,
    phone: "wd",
    title: "Price change this gameweek",
    format: (row) => formatPriceChange(row.priceChangeEvent),
    className: signClass((row) => row.priceChangeEvent, 1),
  }),
  stat("priceChangeStart", {
    header: "± Season",
    size: 100,
    phone: "wd",
    title: "Price change since the start of the season",
    format: (row) => formatPriceChange(row.priceChangeStart),
    className: signClass((row) => row.priceChangeStart, 1),
  }),

  // Minutes and bonus
  stat("minutes", { header: "Minutes", size: 88, format: (row) => formatInteger(row.minutes) }),
  stat("starts", { header: "Starts", format: (row) => row.starts }),
  stat("bonus", { header: "Bonus", size: 80, title: "Bonus points", format: (row) => row.bonus }),
  stat("bps", {
    header: "BPS",
    size: 72,
    title: "Bonus points system score, which decides each match's bonus points",
    format: (row) => formatInteger(row.bps),
  }),
];

export const PLAYER_COLUMN_IDS: readonly string[] = PLAYER_COLUMNS.map((c) => c.id!);

/** What each stat column shows, by column id (every column but the player's). */
export const PLAYER_COLUMN_SPECS: ReadonlyMap<string, PlayerColumnSpec> = specs;
