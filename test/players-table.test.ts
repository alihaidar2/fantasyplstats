import { describe, expect, it } from "vitest";
import { buildPlayerRows } from "../src/lib/fpl";
import {
  compareSetPieces,
  formatInteger,
  formatPriceChange,
  formatSignedDecimal,
  formatSignedInteger,
} from "../src/components/features/players/players-table-format";
import { packPlayers, unpackPlayers } from "../src/components/features/players/players-table-data";
import {
  ALWAYS_VISIBLE,
  PLAYERS_TABLE_VIEWS,
  getView,
  hashForView,
  phoneColumns,
  sortingForView,
  viewFromHash,
  visibilityForView,
} from "../src/components/features/players/players-table-views";
import { ordinal } from "../src/lib/stats/words";
import { loadBootstrap } from "./helpers";

import { DEFAULT_PAGE_SIZE, PAGE_SIZES, PAGE_SIZE_SCRIPT, parsePageSize, priceCaps } from "../src/components/features/players/players-table-rows";
import { livePhoneColumns } from "../src/components/features/live/live-table-data";
describe("players table views", () => {
  it("shows every PlayerRow field in some view", () => {
    const row = buildPlayerRows(loadBootstrap())[0];
    // Shown inside other cells: the code in the link, the full name as the
    // name's tooltip (and in search), positionId as the badge
    // colour and sort key, availability as the badge next to the name.
    const inOtherCells = ["id", "code", "fullName", "positionId", "availability"];
    const shown = new Set([...ALWAYS_VISIBLE, ...PLAYERS_TABLE_VIEWS.flatMap((v) => v.columns)]);
    const missing = Object.keys(row).filter((k) => !inOtherCells.includes(k) && !shown.has(k as never));
    expect(missing).toEqual([]);
  });

  it("sorts each view by one of its own columns by default", () => {
    for (const view of PLAYERS_TABLE_VIEWS) {
      expect(view.columns).toContain(view.defaultSort.id);
    }
    expect(getView("overview").defaultSort).toEqual({ id: "totalPoints", desc: true });
  });

  it("hides the columns a view doesn't list", () => {
    const visibility = visibilityForView(getView("attack"), ["name", "team", "xg", "price"]);
    expect(visibility).toEqual({ name: true, team: true, xg: true, price: false });
  });

  it("keeps a visible sort and falls back to the view's default otherwise", () => {
    const attack = getView("attack");
    expect(sortingForView([{ id: "team", desc: false }], attack)).toEqual([{ id: "team", desc: false }]);
    expect(sortingForView([{ id: "goals", desc: true }], attack)).toEqual([{ id: "goals", desc: true }]);
    expect(sortingForView([{ id: "totalPoints", desc: true }], attack)).toEqual([attack.defaultSort]);
    expect(sortingForView([], attack)).toEqual([attack.defaultSort]);
  });

  it("shows a phone three of the view's columns, the sorted one among them", () => {
    for (const view of PLAYERS_TABLE_VIEWS) {
      expect(view.phone).toHaveLength(3);
      for (const id of view.phone) expect(view.columns).toContain(id);
      expect(view.phone).toContain(view.defaultSort.id);
      for (const id of view.columns) {
        const shown = phoneColumns(view, [{ id, desc: true }]);
        expect(shown).toContain(id);
        expect(new Set(shown).size).toBe(shown.length);
        expect(shown.length).toBeLessThanOrEqual(3);
      }
    }
    const attack = getView("attack");
    // The player, position and club are not stat columns: the usual three stay.
    expect(phoneColumns(attack, [{ id: "team", desc: false }])).toEqual(attack.phone);
    expect(phoneColumns(attack, [{ id: "xg", desc: true }])).toEqual(["xg", "xgi", "goals"]);
    // Set pieces need the room of two columns.
    expect(phoneColumns(attack, [{ id: "setPieces", desc: true }])).toEqual(["setPieces", "xgi"]);
  });

  it("round-trips views through the URL hash", () => {
    for (const view of PLAYERS_TABLE_VIEWS) {
      expect(viewFromHash(hashForView(view.id))).toBe(view.id);
    }
    expect(hashForView("overview")).toBe("");
    expect(viewFromHash("#Defence")).toBe("defence");
    expect(viewFromHash("#nonsense")).toBe("overview");
  });
});

describe("players table data", () => {
  const rows = buildPlayerRows(loadBootstrap());

  it("unpacks to exactly the rows it packed, in the same order", () => {
    // What the browser gets has been through JSON.
    const sent = JSON.parse(JSON.stringify(packPlayers(rows)));
    expect(unpackPlayers(sent)).toStrictEqual(rows);
  });

  it("covers rows with and without set pieces and availability", () => {
    const base = rows[0];
    const setPieces = [{ kind: "penalties", order: 2 }, { kind: "corners", order: 1 }] as const;
    const availability = { status: "injured", chance: null, news: "Knee injury" } as const;
    const variants = [
      { ...base, setPieces: [], availability: null },
      { ...base, setPieces: [...setPieces], availability: null },
      { ...base, setPieces: [], availability },
      { ...base, setPieces: [...setPieces], availability },
      { ...base, fullName: base.name },
    ];
    expect(unpackPlayers(packPlayers(variants))).toStrictEqual(variants);
  });

  it("sends less than a quarter of the size of the plain rows", () => {
    expect(JSON.stringify(packPlayers(rows)).length).toBeLessThan(JSON.stringify(rows).length / 4);
  });
});

describe("players table formatting", () => {
  it("formats integers with en-GB thousands separators", () => {
    expect(formatInteger(1234567)).toBe("1,234,567");
    expect(formatSignedInteger(12345)).toBe("+12,345");
    expect(formatSignedInteger(-50)).toBe("−50");
    expect(formatSignedInteger(0)).toBe("0");
  });

  it("signs decimals and price changes, with zero unsigned", () => {
    expect(formatSignedDecimal(1.234)).toBe("+1.23");
    expect(formatSignedDecimal(-0.63)).toBe("−0.63");
    expect(formatSignedDecimal(-0)).toBe("0.00");
    expect(formatSignedDecimal(0.004)).toBe("0.00");
    expect(formatPriceChange(0.1)).toBe("+£0.1m");
    expect(formatPriceChange(-0.2)).toBe("−£0.2m");
    expect(formatPriceChange(0)).toBe("£0.0m");
  });

  it("writes ordinals", () => {
    expect([1, 2, 3, 4, 11, 12, 13, 21, 22].map(ordinal)).toEqual([
      "1st", "2nd", "3rd", "4th", "11th", "12th", "13th", "21st", "22nd",
    ]);
  });

  it("ranks set-piece duties by count, then best order", () => {
    const pen1 = { kind: "penalties", order: 1 } as const;
    const fk2 = { kind: "freekicks", order: 2 } as const;
    const crn3 = { kind: "corners", order: 3 } as const;
    const rows = [[], [crn3], [pen1], [fk2, crn3], [pen1, fk2]];
    const descending = [...rows].sort((a, b) => compareSetPieces(b, a));
    expect(descending).toEqual([[pen1, fk2], [fk2, crn3], [pen1], [crn3], []]);
  });
});

describe("players table rows per page and price filter", () => {
  it("uses a saved choice only when it is one of the sizes", () => {
    expect(DEFAULT_PAGE_SIZE).toBe(25);
    for (const size of PAGE_SIZES) expect(parsePageSize(String(size))).toBe(size);
    for (const saved of [null, "", "0", "1000", "25.0", "many"]) expect(parsePageSize(saved)).toBe(DEFAULT_PAGE_SIZE);
  });

  it("marks <html> before the first paint only for a saved choice other than the default", () => {
    const run = (getItem: () => string | null) => {
      const dataset: Record<string, string> = {};
      new Function("localStorage", "document", PAGE_SIZE_SCRIPT)({ getItem }, { documentElement: { dataset } });
      return dataset;
    };
    expect(run(() => "50")).toEqual({ rows: "50" });
    expect(run(() => "25")).toEqual({});
    expect(run(() => "7")).toEqual({});
    expect(run(() => null)).toEqual({});
    // A browser that blocks storage throws.
    expect(run(() => { throw new Error("blocked"); })).toEqual({});
  });

  it("offers half-million price caps, then whole millions from £10m, each leaving someone in and someone out", () => {
    expect(priceCaps([3.9, 4.6, 14.2])).toEqual([4, 4.5, 5, 5.5, 6, 6.5, 7, 7.5, 8, 8.5, 9, 9.5, 10, 11, 12, 13, 14]);
    expect(priceCaps([4.5, 6])).toEqual([4.5, 5, 5.5]);
    expect(priceCaps([])).toEqual([]);
  });
});

describe("the live table on a phone", () => {
  const columns = ["projected", "points", "bonus", "minutes", "bps"] as const;
  it("shows three figures, always with the sorted one", () => {
    expect(livePhoneColumns(columns, "points")).toEqual(["projected", "points", "bonus"]);
    expect(livePhoneColumns(columns, "bps")).toEqual(["projected", "points", "bps"]);
  });
});
