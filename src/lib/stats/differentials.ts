// The Differentials page (/players/differentials/): low-owned players by
// expected points. This is the part the browser shares with the build: the
// page's rows, its filters and how they are kept in the address. It imports
// nothing but types, so the page loads no schemas. src/lib/differential-pages.ts
// builds the rows; docs/differentials.md has the rules and the test.

/** The ownership limits offered, in percent. The first list uses DEFAULT_LIMIT. */
export const OWNERSHIP_LIMITS = [5, 10, 15] as const;
export type OwnershipLimit = (typeof OWNERSHIP_LIMITS)[number];
export const DEFAULT_LIMIT: OwnershipLimit = 10;

/** The most a player on the list may cost, in tenths of £1m; no choice is any price. */
export const PRICE_LIMITS = [45, 50, 55, 60, 70, 80, 100] as const;

export type Match = readonly [opponent: string, home: 0 | 1, difficulty: number];

/** One player, packed: about 150 of them travel to the browser. */
export type DifferentialRow = readonly [
  /** FPL's `code`, his page's address. */
  code: number,
  name: string,
  /** Index into `clubs`. */
  club: number,
  /** 1 goalkeeper to 4 forward. */
  position: number,
  /** Tenths of £1m. */
  price: number,
  /** Tenths of a percent of all managers. */
  owned: number,
  /** Expected points in the next gameweek, in hundredths. */
  points: number,
  /** Over the next three, later ones counting less, in hundredths. */
  points3: number,
  /** Whole percent; null when his club has no match in the next gameweek. */
  start: number | null,
  /** The share of each group in `groups` who own him, in tenths of a percent. */
  groups: readonly number[],
  /** FPL's status, chance of playing and news, when it has flagged him. */
  availability?: readonly [status: string, chance: number | null, news: string],
];

export interface DifferentialClub {
  /** "ARS". */
  short: string;
  /** His club's matches in each gameweek of `gameweeks`: none in a blank, two in a double. */
  weeks: readonly (readonly Match[])[];
}

export interface DifferentialsData {
  /** The next gameweek, and up to two after it. */
  gameweeks: number[];
  clubs: DifferentialClub[];
  /** The managers' groups the build has counts for: "Proven managers", "Top 1,000". */
  groups: { short: string; teams: number }[];
  /** Highest expected points in the next gameweek first. */
  rows: DifferentialRow[];
}

export type FigureKey = "points" | "start" | "points3" | "owned" | "price" | "group0" | "group1";

export interface DifferentialsView {
  limit: OwnershipLimit;
  /** 1 to 4; null for every position. */
  position: number | null;
  /** The highest price, in tenths of £1m; null for any. */
  price: number | null;
  sort: FigureKey;
  /** Highest first. */
  desc: boolean;
}

export const DEFAULT_VIEW: DifferentialsView = { limit: DEFAULT_LIMIT, position: null, price: null, sort: "points", desc: true };

const POSITION_CODES = ["", "gk", "def", "mid", "fwd"] as const;
/** The columns' names in the address. */
const SORT_CODES: Readonly<Record<FigureKey, string>> = {
  points: "points",
  start: "start",
  points3: "next3",
  owned: "owned",
  price: "price",
  group0: "proven",
  group1: "top1000",
};

const oneOf = <T>(list: readonly T[], value: unknown): T | undefined => list.find((item) => item === value);

/** The view in an address's query. Anything unknown is the default, so an old or mistyped link still opens the page. */
export function decodeView(search: string): DifferentialsView {
  const params = new URLSearchParams(search);
  const position = POSITION_CODES.indexOf((params.get("pos") ?? "") as (typeof POSITION_CODES)[number]);
  const [column, direction] = (params.get("sort") ?? "").split("-");
  const sort = (Object.keys(SORT_CODES) as FigureKey[]).find((key) => SORT_CODES[key] === column);
  return {
    limit: oneOf(OWNERSHIP_LIMITS, Number(params.get("own"))) ?? DEFAULT_VIEW.limit,
    position: position > 0 ? position : null,
    price: oneOf(PRICE_LIMITS, Number(params.get("price")) * 10) ?? null,
    sort: sort ?? DEFAULT_VIEW.sort,
    desc: sort ? direction !== "low" : true,
  };
}

/** The query for a view, without what is the default: "" for the page as it opens. */
export function encodeView(view: DifferentialsView): string {
  const params = new URLSearchParams();
  if (view.limit !== DEFAULT_VIEW.limit) params.set("own", String(view.limit));
  if (view.position !== null) params.set("pos", POSITION_CODES[view.position]);
  if (view.price !== null) params.set("price", String(view.price / 10));
  if (view.sort !== DEFAULT_VIEW.sort || !view.desc) params.set("sort", `${SORT_CODES[view.sort]}${view.desc ? "" : "-low"}`);
  return params.toString();
}

/** A row's figure in a column, in its packed unit; null for the start chance in a blank. */
export function figureOf(row: DifferentialRow, key: FigureKey): number | null {
  switch (key) {
    case "price":
      return row[4];
    case "owned":
      return row[5];
    case "points":
      return row[6];
    case "points3":
      return row[7];
    case "start":
      return row[8];
    case "group0":
      return row[9][0] ?? null;
    case "group1":
      return row[9][1] ?? null;
  }
}

/** The players a view shows, in its order. The rows arrive by expected points, which settles ties. */
export function differentials(rows: readonly DifferentialRow[], view: DifferentialsView): DifferentialRow[] {
  const shown = rows.filter(
    (row) => row[5] <= view.limit * 10 && (view.position === null || row[3] === view.position) && (view.price === null || row[4] <= view.price),
  );
  // Nothing to compare in a blank: such a player goes last either way.
  return shown.sort((a, b) => {
    const [x, y] = [figureOf(a, view.sort), figureOf(b, view.sort)];
    if (x === null || y === null) return Number(x === null) - Number(y === null);
    return view.desc ? y - x : x - y;
  });
}
