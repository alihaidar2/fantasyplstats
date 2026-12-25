"use client";

import Link from "next/link";
import { useMemo, useState, useSyncExternalStore } from "react";
import { useEarlyChoice } from "@/hooks/use-early-choice";
import { AvailabilityFlag } from "@/components/common/availability-flag";
import { Fx } from "@/components/common/fx";
import { POS_CLASS } from "@/components/common/pos";
import { Shirt } from "@/components/common/shirt";
import type { AvailabilityStatus } from "@/lib/fpl/transforms";
import { playerPath } from "@/lib/site";
import {
  DEFAULT_VIEW,
  decodeView,
  differentials,
  encodeView,
  figureOf,
  OWNERSHIP_LIMITS,
  PRICE_LIMITS,
  type DifferentialRow,
  type DifferentialsData,
  type DifferentialsView,
  type FigureKey,
} from "@/lib/stats/differentials";
import css from "./differentials.module.css";

const POSITIONS = ["", "GKP", "DEF", "MID", "FWD"] as const;
const POSITION_FILTERS = ["All", "Goalkeepers", "Defenders", "Midfielders", "Forwards"] as const;
const ROWS = 20;

const price = (tenths: number) => `£${(tenths / 10).toFixed(1)}m`;

/** A share in tenths of a percent, to a whole percent: "12%", "<1%", "0%". */
const share = (tenths: number) => (tenths > 0 && tenths < 10 ? "<1%" : `${Math.round(tenths / 10)}%`);

function figure(row: DifferentialRow, key: FigureKey): string {
  const value = figureOf(row, key);
  if (value === null) return "–";
  switch (key) {
    case "price":
      return price(value);
    case "points":
    case "points3":
      return (value / 100).toFixed(1);
    case "start":
      return `${value}%`;
    case "owned":
      return `${(value / 10).toFixed(1)}%`;
    default:
      return share(value);
  }
}

interface Column {
  key: FigureKey;
  label: string;
  title: string;
}

/** The three figures a phone shows beside the player; the sorted one takes the last place when it isn't among them. */
const ON_PHONES: readonly FigureKey[] = ["points", "start", "owned"];
const phoneColumns = (sorted: FigureKey): readonly FigureKey[] => (ON_PHONES.includes(sorted) ? ON_PHONES : [ON_PHONES[0], ON_PHONES[1], sorted]);

// The view lives in the address, and nowhere else: a shared link opens the same
// list, and the server's HTML is the default view.
const CHANGED = "differentials-view";
function subscribe(onChange: () => void) {
  window.addEventListener("popstate", onChange);
  window.addEventListener(CHANGED, onChange);
  return () => {
    window.removeEventListener("popstate", onChange);
    window.removeEventListener(CHANGED, onChange);
  };
}
const readSearch = () => window.location.search;
const serverSearch = () => "";

/** The view an address asks for, as far as the data has it. */
function viewOf(search: string, groups: number): DifferentialsView {
  const decoded = decodeView(search);
  const known = (decoded.sort !== "group0" || groups > 0) && (decoded.sort !== "group1" || groups > 1);
  return known ? decoded : { ...decoded, sort: DEFAULT_VIEW.sort, desc: true };
}

/** The players, with the filters over them. Filtering and sorting run in the browser on the rows it is given. */
export function DifferentialsTable({ data }: Readonly<{ data: DifferentialsData }>) {
  const { gameweeks, clubs, groups, rows } = data;
  const [gameweek] = gameweeks;
  const search = useSyncExternalStore(subscribe, readSearch, serverSearch);
  const [all, setAll] = useState(false);

  const columns: Column[] = [
    { key: "points", label: "Exp. points", title: `Expected points in Gameweek ${gameweek}` },
    { key: "start", label: "Start chance", title: "Chance he starts his club's next match" },
    { key: "points3", label: "Next 3", title: "Expected points over the next three gameweeks, later ones counting less" },
    { key: "owned", label: "Owned by", title: "Share of all FPL managers who own him" },
    ...groups.map((g, i): Column => ({ key: i === 0 ? "group0" : "group1", label: g.short, title: `Share of the ${g.teams.toLocaleString("en-GB")} teams counted that own him` })),
    { key: "price", label: "Price", title: "Price now" },
  ];
  const view = useMemo(() => viewOf(search, groups.length), [search, groups.length]);
  const listed = useMemo(() => differentials(rows, view), [rows, view]);

  const change = (part: Partial<DifferentialsView>) => {
    // From the address itself: as the page starts, `view` is still the default one.
    const query = encodeView({ ...viewOf(readSearch(), groups.length), ...part });
    window.history.replaceState(window.history.state, "", `${window.location.pathname}${query ? `?${query}` : ""}${window.location.hash}`);
    window.dispatchEvent(new Event(CHANGED));
  };
  const toggle = (key: FigureKey) => change(view.sort === key ? { desc: !view.desc } : { sort: key, desc: true });

  const sorted = `${view.sort}:${view.desc ? "desc" : "asc"}`;
  const pickPrice = (value: string) => change({ price: Number(value) || null });
  const pickSort = (value: string) => {
    const [key, direction] = value.split(":");
    change({ sort: key as FigureKey, desc: direction === "desc" });
  };
  const priceRef = useEarlyChoice<HTMLSelectElement>(String(view.price ?? ""), pickPrice);
  const sortRef = useEarlyChoice<HTMLSelectElement>(sorted, pickSort);

  const onPhones = phoneColumns(view.sort);
  const cellClass = (key: FigureKey) => [onPhones.includes(key) && "on", key === view.sort && "sorted"].filter(Boolean).join(" ") || undefined;
  const shown = all ? listed : listed.slice(0, ROWS);

  return (
    <div className={css.root}>
      <div className={css.filters}>
        <div role="group" aria-label="Owned by at most" className={css.limit}>
          <span aria-hidden>Owned by at most</span>
          <div className="seg">
            {OWNERSHIP_LIMITS.map((limit) => (
              <button key={limit} type="button" aria-pressed={view.limit === limit} onClick={() => change({ limit })}>
                {limit}%
              </button>
            ))}
          </div>
        </div>
        <label className={css.field}>
          Price
          <select ref={priceRef} className="field" value={view.price ?? ""} onChange={(event) => pickPrice(event.target.value)}>
            <option value="">Any price</option>
            {PRICE_LIMITS.map((limit) => (
              <option key={limit} value={limit}>
                Up to {price(limit)}
              </option>
            ))}
          </select>
        </label>
        <div role="group" aria-label="Position" className={css.positions}>
          {POSITION_FILTERS.map((label, i) => (
            <button key={label} type="button" className="fchip" aria-pressed={(view.position ?? 0) === i} onClick={() => change({ position: i || null })}>
              {label}
            </button>
          ))}
        </div>
      </div>
      {/* Phones show three figures, so the rest are sorted from this menu. */}
      <label className={`${css.field} ${css.sort}`}>
        Sort by
        <select
          className="field"
          ref={sortRef}
          value={sorted}
          onChange={(event) => pickSort(event.target.value)}
        >
          {columns.flatMap((c) => [
            <option key={`${c.key}:desc`} value={`${c.key}:desc`}>
              {c.label}, highest first
            </option>,
            <option key={`${c.key}:asc`} value={`${c.key}:asc`}>
              {c.label}, lowest first
            </option>,
          ])}
        </select>
      </label>

      <p role="status" className="mb-1 text-sm text-subtle">
        {listed.length === 1 ? "1 player" : `${listed.length} players`} owned by {view.limit}% or fewer
        {view.position !== null && `, ${POSITION_FILTERS[view.position].toLowerCase()}`}
        {view.price !== null && `, up to ${price(view.price)}`}
      </p>
      {listed.length === 0 ? (
        <p className="py-4 text-[15px] text-fg2">Nobody fits all of these. Try a higher price or ownership.</p>
      ) : (
        <div className={`${css.wrap} fx-dense`} tabIndex={0} role="group" aria-label="Low-owned players">
          <table>
            <caption className="sr-only">
              Players owned by {view.limit}% of managers or fewer, with their expected points for Gameweek {gameweek}. Column headers with a button sort the table.
            </caption>
            <thead>
              <tr>
                <th scope="col" className="n1">
                  Player
                </th>
                <th scope="col" className="tx">
                  Pos
                </th>
                {columns.map((c) => (
                  <th key={c.key} scope="col" className={onPhones.includes(c.key) ? "on" : undefined} aria-sort={view.sort === c.key ? (view.desc ? "descending" : "ascending") : undefined}>
                    <button type="button" title={c.title} onClick={() => toggle(c.key)}>
                      {c.label}
                    </button>
                  </th>
                ))}
                {gameweeks.map((gw) => (
                  <th key={gw} scope="col" className="fxh">
                    GW{gw}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {shown.map((row) => {
                const [code, name, at, position, cost, , , , , , flag] = row;
                const club = clubs[at];
                return (
                  <tr key={code} className={POS_CLASS[position]}>
                    <th scope="row" className="n1">
                      <span className="pn">
                        <span className="shirt-tile">
                          <Shirt club={club.short} />
                        </span>
                        <span className="nm">
                          <Link href={playerPath({ code })} prefetch={false}>
                            {name}
                          </Link>
                          <small>
                            {club.short}
                            {/* The position and price have no column on a phone. */}
                            <i>
                              {" "}
                              {POSITIONS[position]} · {price(cost)}
                            </i>
                          </small>
                        </span>
                        {flag && <AvailabilityFlag availability={{ status: flag[0] as AvailabilityStatus, chance: flag[1], news: flag[2] }} />}
                      </span>
                      <span className="fxs">
                        {club.weeks.map((week, i) => (
                          <span key={i}>{week.map(([opponent, home]) => `${opponent} (${home ? "H" : "A"})`).join(" + ") || "no match"}</span>
                        ))}
                      </span>
                    </th>
                    <td className="tx">
                      <span className="pos">{POSITIONS[position]}</span>
                    </td>
                    {columns.map((c) => (
                      <td key={c.key} className={cellClass(c.key)}>
                        {figure(row, c.key)}
                      </td>
                    ))}
                    {club.weeks.map((week, i) => (
                      <td key={i} className="fxc">
                        <Fx week={week.map(([opponent, home, difficulty]) => ({ opponent, home: home === 1, difficulty }))} />
                      </td>
                    ))}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {listed.length > ROWS && (
        <button type="button" className="btn mt-3" onClick={() => setAll((on) => !on)}>
          {all ? "Show fewer" : `Show all ${listed.length} players`}
        </button>
      )}
    </div>
  );
}
