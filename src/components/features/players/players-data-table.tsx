"use client";

import * as React from "react";
import Link from "next/link";
import {
  SortingState,
  getCoreRowModel,
  getPaginationRowModel,
  getSortedRowModel,
  useReactTable,
  type Column,
} from "@tanstack/react-table";

import { Shirt } from "@/components/common/shirt";
import { AvailabilityFlag } from "@/components/common/availability-flag";
import { HubNav } from "@/components/features/players-hub/hub-nav";
import { NewsAgo } from "@/components/features/news/news-bits";
import { NewFlag, PriceMark } from "@/components/features/news/news-figures";
import { useNews } from "@/components/features/news/use-news";
import { WatchButton } from "@/components/features/watchlist/watch-button";
import { useWatchedCodes } from "@/components/features/watchlist/watch-store";
import { Band } from "@/components/layout/band";
import { useEarlyChoice } from "@/hooks/use-early-choice";
import { formatUpdatedAt, matchesPlayerSearch, type PlayerRow } from "@/lib/fpl/transforms";
import { PATHS, playerPath, teamPath } from "@/lib/site";
import type { NewsState } from "@/lib/stats/news-store";
import { isOldOrder, newsCounts, rowsNow, type TableNews } from "@/lib/stats/table-news";
import { watchable } from "@/lib/stats/watchlist";
import { cn } from "@/lib/utils";
import { PLAYER_COLUMNS, PLAYER_COLUMN_IDS, PLAYER_COLUMN_SPECS } from "./players-table-columns";
import { unpackPlayers, type PackedPlayers } from "./players-table-data";
import { formatInteger } from "./players-table-format";
import {
  DEFAULT_PAGE_SIZE,
  PAGE_SIZE_KEY,
  PAGE_SIZES,
  parsePageSize,
  priceCaps,
  type PageSize,
} from "./players-table-rows";
import { PlayersTableTabs, tabIdFor } from "./players-table-tabs";
import {
  DEFAULT_VIEW,
  PLAYERS_TABLE_VIEWS,
  getView,
  hashForView,
  phoneColumns,
  sortingForView,
  viewFromHash,
  visibilityForView,
  type PlayersTableViewId,
} from "./players-table-views";
import css from "./players-table.module.css";

const PANEL_ID = "players-table-panel";
const VIEW_CHANGE_EVENT = "players-table-view-change";

function subscribeToView(onChange: () => void) {
  window.addEventListener("hashchange", onChange);
  window.addEventListener(VIEW_CHANGE_EVENT, onChange);
  return () => {
    window.removeEventListener("hashchange", onChange);
    window.removeEventListener(VIEW_CHANGE_EVENT, onChange);
  };
}

/**
 * The selected view lives in the URL hash (#attack) so a view is linkable.
 * The page is a static export, so the server render (and hydration) use the
 * default view and the hash takes over right after.
 */
function useSelectedView(): [PlayersTableViewId, (view: PlayersTableViewId) => void] {
  const view = React.useSyncExternalStore(
    subscribeToView,
    () => viewFromHash(window.location.hash),
    () => DEFAULT_VIEW,
  );
  const selectView = (next: PlayersTableViewId) => {
    const { pathname, search } = window.location;
    // replaceState doesn't fire hashchange, so announce the change ourselves.
    window.history.replaceState(null, "", `${pathname}${search}${hashForView(next)}`);
    window.dispatchEvent(new Event(VIEW_CHANGE_EVENT));
  };
  return [view, selectView];
}

const COMPACT_KEY = "players-table-compact";
const COMPACT_CHANGE_EVENT = "players-table-compact-change";

function subscribeToCompact(onChange: () => void) {
  window.addEventListener("storage", onChange);
  window.addEventListener(COMPACT_CHANGE_EVENT, onChange);
  return () => {
    window.removeEventListener("storage", onChange);
    window.removeEventListener(COMPACT_CHANGE_EVENT, onChange);
  };
}

function readCompact(): boolean {
  try {
    return window.localStorage.getItem(COMPACT_KEY) === "1";
  } catch {
    return false;
  }
}

/**
 * Compact rows, remembered in this browser (localStorage). The static HTML and
 * hydration use the usual rows; a saved choice takes over right after.
 */
function useCompactRows(): [boolean, (compact: boolean) => void] {
  const compact = React.useSyncExternalStore(subscribeToCompact, readCompact, () => false);
  const setCompact = (next: boolean) => {
    try {
      if (next) window.localStorage.setItem(COMPACT_KEY, "1");
      else window.localStorage.removeItem(COMPACT_KEY);
    } catch {
      // Storage is blocked: the switch does nothing rather than break the table.
    }
    window.dispatchEvent(new Event(COMPACT_CHANGE_EVENT));
  };
  return [compact, setCompact];
}

const PAGE_SIZE_CHANGE_EVENT = "players-table-rows-change";
/** The choice made on this page, which also stands in for storage when the browser blocks it. */
let chosenPageSize: PageSize | null = null;

function subscribeToPageSize(onChange: () => void) {
  const onStorage = (event: StorageEvent) => {
    if (event.key !== PAGE_SIZE_KEY) return;
    chosenPageSize = null;
    onChange();
  };
  window.addEventListener("storage", onStorage);
  window.addEventListener(PAGE_SIZE_CHANGE_EVENT, onChange);
  return () => {
    window.removeEventListener("storage", onStorage);
    window.removeEventListener(PAGE_SIZE_CHANGE_EVENT, onChange);
  };
}

function readPageSize(): PageSize {
  if (chosenPageSize !== null) return chosenPageSize;
  try {
    return parsePageSize(window.localStorage.getItem(PAGE_SIZE_KEY));
  } catch {
    return DEFAULT_PAGE_SIZE;
  }
}

/**
 * Rows per page, remembered in this browser. The static HTML and hydration use
 * the default; PAGE_SIZE_SCRIPT holds a saved choice's room until it takes over.
 */
function useRowsPerPage(): [PageSize, (size: PageSize) => void] {
  const pageSize = React.useSyncExternalStore(subscribeToPageSize, readPageSize, () => DEFAULT_PAGE_SIZE);
  React.useLayoutEffect(() => {
    const { dataset } = document.documentElement;
    if (dataset.rows === String(pageSize)) delete dataset.rows;
  }, [pageSize]);
  const setPageSize = (size: PageSize) => {
    chosenPageSize = size;
    try {
      window.localStorage.setItem(PAGE_SIZE_KEY, String(size));
    } catch {
      // Storage is blocked: the choice lasts until the page is reloaded.
    }
    window.dispatchEvent(new Event(PAGE_SIZE_CHANGE_EVENT));
  };
  return [pageSize, setPageSize];
}

/** The filter chips, in FPL's position order, with the row class that carries each position's colours. */
const POSITIONS = [
  { id: 1, label: "Goalkeepers", className: "pos-gk" },
  { id: 2, label: "Defenders", className: "pos-def" },
  { id: 3, label: "Midfielders", className: "pos-mid" },
  { id: 4, label: "Forwards", className: "pos-fwd" },
] as const;
const POSITION_CLASS: Record<number, string> = Object.fromEntries(POSITIONS.map((p) => [p.id, p.className]));

/** Page numbers to offer around the current one; null is a gap. Pages count from 1. */
function pageList(current: number, count: number): (number | null)[] {
  const wanted = [1, current - 1, current, current + 1, count].filter((n) => n >= 1 && n <= count);
  // Near either end, show the first or last four rather than a gap of one.
  if (current <= 3) wanted.push(2, 3, 4);
  if (current >= count - 2) wanted.push(count - 3, count - 2, count - 1);
  const pages = [...new Set(wanted.filter((n) => n >= 1 && n <= count))].sort((a, b) => a - b);
  return pages.flatMap((n, i) => (i > 0 && n - pages[i - 1] > 1 ? [null, n] : [n]));
}

const firstSortIsDescending = (column: Column<PlayerRow, unknown>) => column.getFirstSortDir() === "desc";

interface PlayersDataTableProps {
  /** Every player, packed by packPlayers. */
  packed: PackedPlayers;
  /** Each club's name and its page's slug by short name ("ARS"), for the club filter and the club codes' links. */
  clubs: Readonly<Record<string, readonly [name: string, slug: string]>>;
  /** Whether the Second opinions page is linked. */
  opinions: boolean;
  /** "2026-27", kept with a watched player's price. */
  season: string;
  /** When the page's figures are from. */
  builtAt: string;
  /** The first deadline after that; null after the last. */
  deadline: string | null;
}

/** When the figures are from, and what FPL has changed since: the same room in every state, so the table never moves. */
function TableNewsLine({ builtAt, news, latest, old, onReorder }: Readonly<{ builtAt: string; news: NewsState | null; latest: TableNews; /** The order is from before the new prices. */ old: boolean; onReorder: () => void }>) {
  const line = React.useRef<HTMLParagraphElement>(null);
  const since = formatUpdatedAt(builtAt);
  const counts = newsCounts(latest);
  return (
    <p ref={line} tabIndex={-1} className={css.news}>
      {!news ? (
        `As of ${since}. Newer injuries and prices are marked here when you open the page.`
      ) : (
        <>
          Updated <NewsAgo state={news} />.{" "}
          {old ? (
            <>
              This list was put together before {latest.prices === 1 ? "a price" : `${latest.prices} prices`} changed (▲▼).{" "}
              <button
                type="button"
                onClick={() => {
                  onReorder();
                  // The button goes, so the focus goes to where it was.
                  line.current?.focus();
                }}
              >
                Use the new prices
              </button>
            </>
          ) : counts ? (
            `New since ${since}: ${counts}.`
          ) : (
            `No new injuries or prices since ${since}.`
          )}
        </>
      )}
    </p>
  );
}

/** The whole players page: the band with the search, the players pages' links, the position chips and the table. */
export function PlayersDataTable({ packed, clubs, opinions, season, builtAt, deadline }: PlayersDataTableProps) {
  const built = React.useMemo(() => unpackPlayers(packed), [packed]);
  // FPL's flags and prices since the build are drawn in every row at once, but
  // the order, the filters and so the pages are made with `used`: the news
  // there was when the visitor last sorted or filtered. A row never moves by itself.
  const news = useNews(season, builtAt);
  const [used, setUsed] = React.useState<NewsState | null>(null);
  const latest = React.useMemo(() => rowsNow(built, news?.data ?? null, deadline), [built, news, deadline]);
  const inUse = React.useMemo(() => (used === news ? latest : rowsNow(built, used?.data ?? null, deadline)), [built, used, news, latest, deadline]);
  const players = inUse.rows;
  /** Around a setter that puts the list together again anyway. */
  const refresh =
    <T,>(set: (value: T) => void) =>
    (value: T) => {
      setUsed(news);
      set(value);
    };
  const [viewId, selectView] = useSelectedView();
  const view = getView(viewId);
  const [compact, setCompact] = useCompactRows();

  const [sorting, setSorting] = React.useState<SortingState>([{ ...view.defaultSort }]);
  const [pageSize, setPageSize] = useRowsPerPage();
  const [pageIndex, setPageIndex] = React.useState(0);
  const [query, setQuery] = React.useState("");
  const [club, setClub] = React.useState("all");
  const [maxPrice, setMaxPrice] = React.useState<number | null>(null);
  const [positionFilter, setPositionFilter] = React.useState<number | null>(null);
  // Who was watched when the filter was turned on, or null when it is off: a
  // player unstarred since keeps his row, so a slip can be put right.
  const watchedCodes = useWatchedCodes();
  const [watchedOnly, setWatchedOnly] = React.useState<ReadonlySet<number> | null>(null);

  // On a view change (tab, hash link or the hash read after hydration), keep
  // the sort if its column is still visible, else use the view's default, and
  // go back to the first page. Adjusting state while rendering avoids a
  // render with a sort on a hidden column.
  const [renderedViewId, setRenderedViewId] = React.useState(viewId);
  if (renderedViewId !== viewId) {
    setRenderedViewId(viewId);
    setSorting((current) => sortingForView(current, view));
    setPageIndex(0);
    setUsed(news);
  }

  const columnVisibility = React.useMemo(
    () => visibilityForView(view, PLAYER_COLUMN_IDS),
    [view],
  );

  const clubOptions = React.useMemo(
    () =>
      [...new Set(players.map((p) => p.team))]
        .map((code) => ({ code, name: clubs[code]?.[0] ?? code }))
        .sort((a, b) => a.name.localeCompare(b.name, "en")),
    [players, clubs],
  );

  const caps = React.useMemo(() => priceCaps(built.map((p) => p.price)), [built]);

  // The search (short, first, second and full names), the club and the price narrow the
  // list; the chips' counts are of what is left, by position.
  const searched = React.useMemo(
    () =>
      players.filter(
        (p) =>
          (watchedOnly === null || watchedOnly.has(p.code)) &&
          (club === "all" || p.team === club) && (maxPrice === null || p.price <= maxPrice) && matchesPlayerSearch(p, query),
      ),
    [players, watchedOnly, club, maxPrice, query],
  );
  const filteredPlayers = React.useMemo(
    () => (positionFilter === null ? searched : searched.filter((p) => p.positionId === positionFilter)),
    [searched, positionFilter],
  );

  const pagination = { pageIndex, pageSize };
  const table = useReactTable({
    data: filteredPlayers,
    columns: PLAYER_COLUMNS,
    onSortingChange: refresh(setSorting),
    onPaginationChange: (update) => setPageIndex((typeof update === "function" ? update(pagination) : update).pageIndex),
    getCoreRowModel: getCoreRowModel(),
    getPaginationRowModel: getPaginationRowModel(),
    getSortedRowModel: getSortedRowModel(),
    state: {
      sorting,
      columnVisibility,
      pagination,
    },
  });

  const [nameColumn, ...statColumns] = table.getVisibleLeafColumns();
  const columnsWidth = 46 + nameColumn.getSize() + statColumns.reduce((sum, column) => sum + column.getSize(), 0);
  const onPhones = new Set<string>(phoneColumns(view, sorting));
  const sortedId = sorting[0]?.id;
  const rows = table.getRowModel().rows;
  // The rows of the page, with the newest there is about each.
  const drawn = rows.map(({ original }) => {
    const { row: player, change, was } = latest.fresh.get(original.id) ?? { row: original, change: null, was: null };
    return { player, change, was };
  });
  const total = filteredPlayers.length;
  const firstRank = pageIndex * pageSize + 1;
  const pageCount = Math.max(1, table.getPageCount());
  const page = pageIndex + 1;

  // What each control does with a value, whether React hears of the change or finds it made already.
  const pickPrice = refresh((value: string) => setMaxPrice(value ? Number(value) : null));
  const pickSort = refresh((value: string) => {
    const column = table.getColumn(value);
    if (column) setSorting([{ id: column.id, desc: firstSortIsDescending(column) }]);
  });
  const search = refresh(setQuery);
  const pickClub = refresh(setClub);
  const pickPosition = refresh(setPositionFilter);
  const pickPageSize = (value: string) => {
    const size = parsePageSize(value);
    // Keep the first player on the page in view.
    setPageIndex(Math.floor((pageIndex * pageSize) / size));
    setPageSize(size);
  };
  const queryRef = useEarlyChoice<HTMLInputElement>(query, search);
  const clubRef = useEarlyChoice<HTMLSelectElement>(club, pickClub);
  const priceRef = useEarlyChoice<HTMLSelectElement>(String(maxPrice ?? ""), pickPrice);
  const sortRef = useEarlyChoice<HTMLSelectElement>(sortedId ?? "", pickSort);
  const pageSizeRef = useEarlyChoice<HTMLSelectElement>(String(pageSize), pickPageSize);

  const ariaSort = (column: Column<PlayerRow, unknown>) => {
    const sorted = column.getIsSorted();
    return sorted === "asc" ? "ascending" : sorted === "desc" ? "descending" : undefined;
  };
  // Unsorted columns start descending for numbers and ascending for text,
  // then each click flips the direction.
  const toggleSort = (column: Column<PlayerRow, unknown>) => {
    const sorted = column.getIsSorted();
    column.toggleSorting(sorted ? sorted === "asc" : firstSortIsDescending(column));
  };

  return (
    <div className={cn(css.root, compact && css.compact)}>
      <Band
        title={`All ${formatInteger(players.length)} players`}
        lead="Every player in the game. Pick a column to sort, or search by name."
        aside={
          <div className={css.search}>
            <label>
              <input
                ref={queryRef}
                type="search"
                placeholder="Search by name"
                aria-label="Search players by name"
                value={query}
                onChange={(event) => search(event.target.value)}
              />
            </label>
            <select
              ref={clubRef}
              className="field"
              aria-label="Filter by club"
              value={club}
              onChange={(event) => pickClub(event.target.value)}
            >
              <option value="all">All clubs</option>
              {clubOptions.map((c) => (
                <option key={c.code} value={c.code}>
                  {c.name}
                </option>
              ))}
            </select>
            <select
              ref={priceRef}
              className="field"
              aria-label="Filter by price"
              value={maxPrice ?? ""}
              onChange={(event) => pickPrice(event.target.value)}
            >
              <option value="">Any price</option>
              {caps.map((cap) => (
                <option key={cap} value={cap}>
                  Up to £{cap.toFixed(1)}m
                </option>
              ))}
            </select>
          </div>
        }
      />
      <HubNav current={PATHS.players} opinions={opinions} />

      <div role="group" aria-label="Filter by position" className={css.chips}>
        <button
          type="button"
          className="fchip"
          aria-pressed={positionFilter === null}
          onClick={() => pickPosition(null)}
        >
          All {formatInteger(searched.length)}
        </button>
        {POSITIONS.map((p) => (
          <button
            key={p.id}
            type="button"
            className={`fchip ${p.className}`}
            aria-pressed={positionFilter === p.id}
            onClick={() => pickPosition(positionFilter === p.id ? null : p.id)}
          >
            {p.label} {formatInteger(searched.filter((player) => player.positionId === p.id).length)}
          </button>
        ))}
        <button type="button" className="fchip" aria-pressed={watchedOnly !== null} onClick={() => refresh(setWatchedOnly)(watchedOnly ? null : watchedCodes)}>
          Watched only
        </button>
      </div>

      <div className={`panel ${css.card}`}>
        <div className={css.head}>
          <PlayersTableTabs
            views={PLAYERS_TABLE_VIEWS}
            selected={viewId}
            onSelect={selectView}
            panelId={PANEL_ID}
          />
          <p role="status">
            {total === 0
              ? "No players"
              : `${formatInteger(firstRank)} to ${formatInteger(firstRank + rows.length - 1)} of ${formatInteger(total)}`}
          </p>
          <button
            type="button"
            className={css.compactButton}
            aria-pressed={compact}
            onClick={() => setCompact(!compact)}
          >
            Compact rows
          </button>
          {/* Phones show three columns, so the rest are sorted from this menu. */}
          <label className={css.sort}>
            Sort by
            <select
              ref={sortRef}
              className="field"
              value={sortedId ?? ""}
              onChange={(event) => pickSort(event.target.value)}
            >
              <option value={nameColumn.id}>Player</option>
              {statColumns.map((column) => (
                <option key={column.id} value={column.id}>
                  {PLAYER_COLUMN_SPECS.get(column.id)?.header}
                </option>
              ))}
            </select>
          </label>
        </div>

        <TableNewsLine builtAt={builtAt} news={news} latest={latest} old={isOldOrder(inUse, latest, sortedId, maxPrice !== null)} onReorder={() => setUsed(news)} />

        {/*
          Fixed layout: every column keeps its share of the width whatever the
          rows on the page. On a wide screen all of a view's columns fit; below
          that the region scrolls sideways (the table is never narrower than
          its columns), and a phone shows the player and the three "on" columns.
        */}
        <div
          id={PANEL_ID}
          role="tabpanel"
          aria-labelledby={tabIdFor(viewId)}
          className={css.wrap}
        >
          <table aria-label="Players" style={{ minWidth: columnsWidth }}>
            <thead>
              <tr>
                <th scope="col" className="rk">
                  <span className="sr-only">Rank</span>
                </th>
                <th scope="col" className="n1" aria-sort={ariaSort(nameColumn)} style={{ width: nameColumn.getSize() }}>
                  <button type="button" onClick={() => toggleSort(nameColumn)}>
                    Player
                  </button>
                </th>
                {statColumns.map((column) => {
                  const spec = PLAYER_COLUMN_SPECS.get(column.id);
                  return (
                    <th
                      key={column.id}
                      scope="col"
                      className={onPhones.has(column.id) ? cn("on", spec?.phone) : undefined}
                      aria-sort={ariaSort(column)}
                      style={{ width: column.getSize() }}
                    >
                      <button type="button" title={spec?.title} onClick={() => toggleSort(column)}>
                        {spec?.header}
                      </button>
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody>
              {rows.length ? (
                drawn.map(({ player, change, was }, index) => (
                  <tr key={player.id} className={POSITION_CLASS[player.positionId]}>
                    <td className="rk">{firstRank + index}</td>
                    <th scope="row" className="n1">
                      <span className="pn">
                        <WatchButton player={watchable({ ...player, price: Math.round(player.price * 10) })} season={season} />
                        <span className="shirt-tile">
                          <Shirt club={player.team} />
                        </span>
                        <Link href={playerPath(player)} prefetch={false} title={player.fullName}>
                          {player.name}
                        </Link>
                        {change ? <NewFlag change={change} /> : <AvailabilityFlag availability={player.availability} />}
                        <span className="s">
                          {/* A new price goes first, so a narrow phone cuts off the rest. */}
                          {was ? <PriceMark inline now={Math.round(player.price * 10)} was={was} /> : null} {player.position} {player.team}
                          {!was && ` £${player.price.toFixed(1)}m`}
                        </span>
                      </span>
                    </th>
                    {statColumns.map((column) => {
                      const spec = PLAYER_COLUMN_SPECS.get(column.id);
                      if (!spec) return null;
                      // The club's code links to its page: a plain cell for a club with none.
                      const slug = column.id === "team" ? clubs[player.team]?.[1] : undefined;
                      const value = slug ? (
                        <Link href={teamPath(slug)} prefetch={false} title={clubs[player.team][0]}>
                          {player.team}
                        </Link>
                      ) : column.id === "price" && was ? (
                        <PriceMark now={Math.round(player.price * 10)} was={was} />
                      ) : (
                        spec.format(player)
                      );
                      const className =
                        cn(
                          onPhones.has(column.id) && "on",
                          column.id === sortedId && "sorted",
                          spec.className ? spec.className(player) : value === 0 && "z",
                        ) || undefined;
                      return (
                        <td key={column.id} className={className}>
                          {spec.short ? (
                            <>
                              <span className="ex">{value}</span>
                              <span className="sm">{spec.short(player)}</span>
                            </>
                          ) : (
                            value
                          )}
                        </td>
                      );
                    })}
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan={statColumns.length + 2} className={`on ${css.empty}`}>
                    {watchedOnly?.size === 0
                      ? "You aren't watching anyone yet. Turn this filter off, then tap the star beside a player."
                      : "No results. Try another name, club, price or position."}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        <div className={css.foot}>
          <label>
            Show
            <select
              ref={pageSizeRef}
              className="field"
              aria-label="Players per page"
              value={pageSize}
              onChange={(event) => pickPageSize(event.target.value)}
            >
              {PAGE_SIZES.map((size) => (
                <option key={size} value={size}>
                  {size}
                </option>
              ))}
            </select>
            per page
          </label>
          <nav aria-label="Pages" className={css.pager}>
            <button
              type="button"
              className={css.step}
              // aria-disabled, not disabled: at the first or last page the keyboard stays on the button.
              onClick={() => table.getCanPreviousPage() && table.previousPage()}
              aria-disabled={!table.getCanPreviousPage()}
            >
              Previous
            </button>
            {pageList(page, pageCount).map((n, i) =>
              n === null ? (
                <span key={`gap-${i}`} aria-hidden="true">
                  …
                </span>
              ) : (
                <button
                  key={n}
                  type="button"
                  aria-label={`Page ${n}`}
                  aria-current={n === page ? "page" : undefined}
                  onClick={() => table.setPageIndex(n - 1)}
                >
                  {n}
                </button>
              ),
            )}
            <p>
              Page {page} of {pageCount}
            </p>
            <button
              type="button"
              className={css.step}
              onClick={() => table.getCanNextPage() && table.nextPage()}
              aria-disabled={!table.getCanNextPage()}
            >
              Next
            </button>
          </nav>
        </div>
      </div>
    </div>
  );
}
