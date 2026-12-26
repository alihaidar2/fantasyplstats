"use client";

import * as React from "react";
import Link from "next/link";
import { useEarlyChoice } from "@/hooks/use-early-choice";
import { Shirt } from "@/components/common/shirt";
import { md } from "@/components/features/matches/md";
import { matchesPlayerSearch } from "@/lib/fpl/transforms";
import { playerPath } from "@/lib/site";
import { livePhoneColumns, rowsInMatch, unpackLiveRows, type LiveSortKey as SortKey, type PackedLiveRow } from "./live-table-data";

interface Column {
  key: SortKey;
  /** The heading: short, because the table has up to eight figures. */
  label: string;
  /** The "Sort by" menu's name for it, where there is room for the word. */
  name: string;
  title: string;
}

const PAGE = 25;
const POSITIONS: Record<number, [label: string, className: string]> = {
  1: ["GKP", "pos-gk"],
  2: ["DEF", "pos-def"],
  3: ["MID", "pos-mid"],
  4: ["FWD", "pos-fwd"],
};

const cellClass = (...names: (string | false)[]) => names.filter(Boolean).join(" ") || undefined;

export function LivePlayersTable({
  rows: packed,
  matches,
  hasProvisional,
}: Readonly<{
  /** Packed by packLiveRows, highest projected points first. */
  rows: PackedLiveRow[];
  matches: { id: number; label: string }[];
  /** Whether any bonus is still provisional; shows the projected column. */
  hasProvisional: boolean;
}>) {
  const columns: Column[] = [
    ...(hasProvisional
      ? [{ key: "projected" as const, label: "Proj.", name: "Projected points", title: "Points including provisional bonus" }]
      : []),
    { key: "points", label: "Pts", name: "Points", title: hasProvisional ? "FPL's live points (bonus only where FPL has added it)" : "Points" },
    { key: "bonus", label: "Bonus", name: "Bonus", title: "Bonus points (provisional ones marked *)" },
    { key: "minutes", label: "Min", name: "Minutes", title: "Minutes played" },
    { key: "goals", label: "G", name: "Goals", title: "Goals" },
    { key: "assists", label: "A", name: "Assists", title: "Assists" },
    { key: "cleanSheets", label: "CS", name: "Clean sheets", title: "Clean sheets" },
    { key: "bps", label: "BPS", name: "BPS", title: "Bonus points system score" },
  ];

  const players = React.useMemo(() => unpackLiveRows(packed), [packed]);
  const [query, setQuery] = React.useState("");
  const [match, setMatch] = React.useState("all");
  const [position, setPosition] = React.useState("all");
  // Until the visitor picks a column, and if the one they picked has gone, it's the projected points while there are any.
  const [picked, setSort] = React.useState<{ key: SortKey; desc: boolean } | null>(null);
  const sort = React.useMemo(
    () => (picked && (hasProvisional || picked.key !== "projected") ? picked : { key: hasProvisional ? ("projected" as const) : ("points" as const), desc: true }),
    [picked, hasProvisional],
  );
  const [showAll, setShowAll] = React.useState(false);

  // One match's figures for a player in a double gameweek, not both together.
  const inMatch = React.useMemo(() => (match === "all" ? { rows: players, totals: 0 } : rowsInMatch(players, Number(match))), [players, match]);
  const rows = React.useMemo(() => {
    const filtered = inMatch.rows.filter(
      (p) =>
        (position === "all" || String(p.positionId) === position) &&
        matchesPlayerSearch(p, query),
    );
    const dir = sort.desc ? -1 : 1;
    return filtered.sort((a, b) => dir * ((a[sort.key] ?? -1) - (b[sort.key] ?? -1)) || b.projected - a.projected || a.id - b.id);
  }, [inMatch, position, query, sort]);

  const onPhones = livePhoneColumns(columns.map((c) => c.key), sort.key);
  const shown = showAll ? rows : rows.slice(0, PAGE);
  const doubleInFilter = match !== "all" && rows.some((p) => p.matches.length > 1);
  const toggleSort = (key: SortKey) =>
    setSort(sort.key === key ? { key, desc: !sort.desc } : { key, desc: true });
  const pickSort = (key: string) => setSort({ key: key as SortKey, desc: true });
  const queryRef = useEarlyChoice<HTMLInputElement>(query, setQuery);
  const matchRef = useEarlyChoice<HTMLSelectElement>(match, setMatch);
  const positionRef = useEarlyChoice<HTMLSelectElement>(position, setPosition);
  const sortRef = useEarlyChoice<HTMLSelectElement>(sort.key, pickSort);

  return (
    <div className={`flex flex-col gap-3.5 ${md.livemenus}`}>
      <div className="grid gap-2.5 sm:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_minmax(0,1fr)]">
        <input
          ref={queryRef}
          type="search"
          placeholder="Search by name"
          aria-label="Search players by name"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          className="field"
        />
        <select ref={matchRef} aria-label="Filter by match" value={match} onChange={(e) => setMatch(e.target.value)} className="field">
          <option value="all">All matches</option>
          {matches.map((m) => (
            <option key={m.id} value={String(m.id)}>
              {m.label}
            </option>
          ))}
        </select>
        <select ref={positionRef} aria-label="Filter by position" value={position} onChange={(e) => setPosition(e.target.value)} className="field">
          <option value="all">All positions</option>
          <option value="1">Goalkeepers</option>
          <option value="2">Defenders</option>
          <option value="3">Midfielders</option>
          <option value="4">Forwards</option>
        </select>
      </div>
      <p className={md.note} aria-live="polite">
        {rows.length} player{rows.length === 1 ? "" : "s"}
        {doubleInFilter &&
          (inMatch.totals === 0
            ? ". The figures are from this match only: players marked ×2 have played twice this gameweek."
            : ". Players marked ×2 have played twice this gameweek, and theirs are gameweek totals: they include both matches, not just this one.")}
      </p>

      {/* Phones show three figures, so the rest are sorted from this menu. */}
      <label className={md.livesort}>
        Sort by
        <select ref={sortRef} className="field" value={sort.key} onChange={(e) => pickSort(e.target.value)}>
          {columns.map((c) => (
            <option key={c.key} value={c.key}>
              {c.name}
            </option>
          ))}
        </select>
      </label>

      <div className="scroll-x" role="region" aria-label="Players this gameweek">
        <table aria-label="Players this gameweek" className={`${md.table} ${md.live}`}>
          <thead>
            <tr>
              <th scope="col">Player</th>
              {columns.map((c) => {
                const active = sort.key === c.key;
                return (
                  <th key={c.key} scope="col" aria-sort={active ? (sort.desc ? "descending" : "ascending") : undefined} className={cellClass(onPhones.includes(c.key) && "on", active && "sorted")}>
                    <button type="button" onClick={() => toggleSort(c.key)} title={c.title}>
                      {c.label}
                      {active && <span aria-hidden>{sort.desc ? "▼" : "▲"}</span>}
                    </button>
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {shown.length === 0 ? (
              <tr>
                <td colSpan={columns.length + 1} className="on left text-subtle">
                  No players match these filters.
                </td>
              </tr>
            ) : (
              shown.map((p) => {
                const [position, positionClass] = POSITIONS[p.positionId] ?? ["—", ""];
                return (
                  <tr key={p.id}>
                    <th scope="row">
                      <span className={positionClass}>
                        <i className="shirt-tile shirt-tile-sm">
                          <Shirt club={p.team} />
                        </i>
                        <span className="min-w-0">
                          <Link href={playerPath(p)} prefetch={false} className="block hover:underline" title={p.fullName}>
                            {p.name}
                          </Link>
                          <small className="block leading-tight">
                            {p.team} · {position}
                            {p.matches.length > 1 && (
                              <b title={match === "all" || inMatch.totals > 0 ? "Played twice this gameweek: the figures add both matches together" : "Played twice this gameweek: these figures are from this match only"}> ×2</b>
                            )}
                          </small>
                        </span>
                      </span>
                    </th>
                    {columns.map((c) => (
                      <td key={c.key} className={cellClass(onPhones.includes(c.key) && "on", sort.key === c.key ? "sorted" : p[c.key] === 0 && "text-subtle")}>
                        {c.key === "bonus" && p.provisionalBonus > 0 ? (
                          <span title={`${p.provisionalBonus} provisional`}>
                            {p.bonus}
                            <span aria-hidden>*</span>
                            <span className="sr-only">{`, ${p.provisionalBonus} of it provisional`}</span>
                          </span>
                        ) : (
                          (p[c.key] ?? <abbr title="FPL's breakdown doesn't say which match a forward's clean sheet was in">–</abbr>)
                        )}
                      </td>
                    ))}
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {shown.some((p) => p.provisionalBonus > 0) && <p className={md.note}>* Bonus isn&apos;t final: the projected points count what BPS would give so far.</p>}

      {rows.length > PAGE && (
        <button type="button" className="btn self-center" onClick={() => setShowAll((v) => !v)}>
          {showAll ? "Show fewer" : `Show all ${rows.length} players`}
        </button>
      )}
    </div>
  );
}
