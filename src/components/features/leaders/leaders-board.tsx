"use client";

import Link from "next/link";
import { useMemo, useState, useSyncExternalStore } from "react";
import { POS_CLASS } from "@/components/common/pos";
import { Shirt } from "@/components/common/shirt";
import { PATHS, playerPath } from "@/lib/site";
import {
  decimalsOf,
  decodeLeadersView,
  encodeLeadersView,
  hasList,
  leadersOf,
  LONG_LIST,
  RECENT_GAMEWEEKS,
  SHORT_LIST,
  type LeadersData,
  type LeaderStat,
  type LeadersView,
} from "@/lib/stats/leaders";
import css from "./leaders.module.css";

const POSITION_FILTERS = ["All", "Goalkeepers", "Defenders", "Midfielders", "Forwards"] as const;

interface List {
  stat: LeaderStat;
  title: string;
  note?: string;
}

/** The lists, in groups, each with the players table's view that has everyone's figures. */
const GROUPS: readonly { id: string; title: string; table: { href: string; label: string }; lists: readonly List[] }[] = [
  {
    id: "attack",
    title: "Goals and assists",
    table: { href: `${PATHS.players}#attack`, label: "Every player's attacking figures" },
    lists: [
      { stat: "goals", title: "Goals" },
      { stat: "assists", title: "Assists" },
      { stat: "xg", title: "Expected goals (xG)" },
      { stat: "xa", title: "Expected assists (xA)" },
      { stat: "over", title: "Most goals above xG", note: "Goals minus expected goals" },
      { stat: "under", title: "Most goals below xG", note: "Goals minus expected goals" },
    ],
  },
  {
    id: "points",
    title: "Points and minutes",
    table: { href: PATHS.players, label: "Every player's points" },
    lists: [
      { stat: "points", title: "Points" },
      { stat: "value", title: "Points per £m", note: "Of his price now" },
      { stat: "bonus", title: "Bonus points" },
      { stat: "minutes", title: "Minutes" },
    ],
  },
  {
    id: "defence",
    title: "Defending",
    table: { href: `${PATHS.players}#defence`, label: "Every player's defensive figures" },
    lists: [
      { stat: "cleanSheets", title: "Clean sheets" },
      { stat: "defensive", title: "Defensive contributions", note: "Clearances, blocks, interceptions, tackles and, for midfielders and forwards, recoveries" },
      { stat: "saves", title: "Saves" },
    ],
  },
];

// The view lives in the address, and nowhere else: a shared link opens the same
// lists, and the server's HTML is the default view.
const CHANGED = "leaders-view";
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

const format = (value: number, decimals: number, signed: boolean) => {
  const text = Math.abs(value).toLocaleString("en-GB", { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
  return value < 0 ? `−${text}` : signed ? `+${text}` : text;
};

function Leaders({ list, data, view, size }: Readonly<{ list: List; data: LeadersData; view: LeadersView; size: number }>) {
  const { leaders, more } = useMemo(() => leadersOf(data, list.stat, view, size), [data, list.stat, view, size]);
  if (leaders.length === 0) return null;
  const decimals = decimalsOf(list.stat, view);
  const signed = list.stat === "over";
  const show = (value: number) => format(value, decimals, signed);
  return (
    <section aria-labelledby={`l-${list.stat}`} className="panel p-4 md:p-5">
      <h3 id={`l-${list.stat}`} className="kicker">
        {list.title}
        {view.per90 && " per 90"}
      </h3>
      {list.note && <p className={css.note}>{list.note}</p>}
      <ol className={css.list}>
        {leaders.map(({ row: [code, name, club, position], place, tied, value }) => (
          <li key={code} className={POS_CLASS[position]}>
            {/* "=2" for a shared second place. */}
            <span className="pl">
              <span className="sr-only">{tied ? "Joint " : "Place "}</span>
              <span aria-hidden>{tied && "="}</span>
              {place}
            </span>
            <span className="shirt-tile">
              <Shirt club={data.clubs[club]} />
            </span>
            <Link href={playerPath({ code })} prefetch={false}>
              {name}
            </Link>
            <small>{data.clubs[club]}</small>
            <b>{show(value)}</b>
          </li>
        ))}
      </ol>
      {more > 0 && (
        <p className={css.more}>
          and {more} more on {show(leaders[leaders.length - 1].value)}
        </p>
      )}
    </section>
  );
}

/** Every list for the view chosen. Ranking runs in the browser on the rows it is given. */
export function LeadersBoard({ data }: Readonly<{ data: LeadersData }>) {
  const search = useSyncExternalStore(subscribe, readSearch, serverSearch);
  const [size, setSize] = useState(SHORT_LIST);
  const view = useMemo(() => {
    const decoded = decodeLeadersView(search);
    return data.recent ? decoded : { ...decoded, recent: false };
  }, [search, data.recent]);
  const change = (part: Partial<LeadersView>) => {
    const query = encodeLeadersView({ ...view, ...part });
    window.history.replaceState(window.history.state, "", `${window.location.pathname}${query ? `?${query}` : ""}${window.location.hash}`);
    window.dispatchEvent(new Event(CHANGED));
  };

  const groups = GROUPS.map((g) => ({ ...g, lists: g.lists.filter((l) => hasList(l.stat, view) && leadersOf(data, l.stat, view, 1).leaders.length > 0) })).filter(
    (g) => g.lists.length > 0,
  );

  return (
    <div className={css.root}>
      <div className={css.filters}>
        {data.recent && (
          <div role="group" aria-label="Over" className="seg seg-page">
            <button type="button" aria-pressed={!view.recent} onClick={() => change({ recent: false })}>
              Season
            </button>
            <button type="button" aria-pressed={view.recent} onClick={() => change({ recent: true })}>
              Last {RECENT_GAMEWEEKS} gameweeks
            </button>
          </div>
        )}
        <div role="group" aria-label="Count" className="seg seg-page">
          <button type="button" aria-pressed={!view.per90} onClick={() => change({ per90: false })}>
            Total
          </button>
          <button type="button" aria-pressed={view.per90} onClick={() => change({ per90: true })}>
            Per 90
          </button>
        </div>
        <div role="group" aria-label="Places" className="seg seg-page">
          {[SHORT_LIST, LONG_LIST].map((places) => (
            <button key={places} type="button" aria-pressed={size === places} onClick={() => setSize(places)}>
              Top {places}
            </button>
          ))}
        </div>
        <div role="group" aria-label="Position" className={css.positions}>
          {POSITION_FILTERS.map((label, i) => (
            <button key={label} type="button" className="fchip" aria-pressed={(view.position ?? 0) === i} onClick={() => change({ position: i || null })}>
              {label}
            </button>
          ))}
        </div>
      </div>
      <p role="status" className={css.status}>
        {view.recent && data.recent ? `Gameweeks ${data.recent.from} to ${data.recent.to}` : "The season so far"}
        {view.position !== null && `, ${POSITION_FILTERS[view.position].toLowerCase()} only`}
        {view.per90 && `, per 90 minutes, for players with at least ${data.floors[view.recent ? "recent" : "season"].toLocaleString("en-GB")} minutes`}.
        {view.recent && " FPL's match figures don't include clean sheets, so they are in the season's lists only."}
      </p>
      {groups.length === 0 && <p className="panel p-5 text-[15px] text-fg2">Nobody has played enough minutes for these lists yet.</p>}
      {groups.map((g) => (
        <section key={g.id} aria-labelledby={g.id} className={css.group}>
          <div className={css.head}>
            <h2 id={g.id} className="sec-title">
              {g.title}
            </h2>
            <Link href={g.table.href} prefetch={false} className="more">
              {g.table.label}
            </Link>
          </div>
          <div className={css.grid}>
            {g.lists.map((list) => (
              <Leaders key={list.stat} list={list} data={data} view={view} size={size} />
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}
