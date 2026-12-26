"use client";

// The watchlist page's content: a card per watched player with what has
// changed since he was added. The list is the visitor's (watch-store.ts); the
// figures come from the tools' data file, with FPL's flags and prices since the
// build in them (docs/news.md).

import Link from "next/link";
import * as React from "react";
import { AvailabilityFlag } from "@/components/common/availability-flag";
import { EmptyCard } from "@/components/common/empty-card";
import { POS_CLASS } from "@/components/common/pos";
import { Shirt } from "@/components/common/shirt";
import { AsOf, NewFlag, PriceMark } from "@/components/features/news/news-figures";
import { useNews, useNewsAsked } from "@/components/features/news/use-news";
import { formatPriceChange, formatSigned } from "@/components/features/players/player-format";
import { FixtureRun } from "@/components/features/tools/fixture-run";
import { ToolsDataStatus, useToolsData } from "@/components/features/tools/use-tools-data";
import { PATHS, playerPath } from "@/lib/site";
import { applyNews } from "@/lib/stats/planner-news";
import { changeWords } from "@/lib/stats/news-feed";
import { encodeAddLink, encodeCompareIds, formatTenths, MAX_COMPARE, positionRule, type ToolPlayer, type ToolsData } from "@/lib/stats/tools";
import {
  fitnessText,
  hasChanged,
  startSeason,
  watchable,
  watchChanges,
  withoutPlayer,
  withPlayer,
  type WatchChanges,
  type Watched,
} from "@/lib/stats/watchlist";
import { cn } from "@/lib/utils";
import { WatchButton } from "./watch-button";
import { today, updateWatchlist, useWatchlist, useWatchlistUnsaved } from "./watch-store";

const dayFormat = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
const day = (date: string) => dayFormat.format(new Date(`${date}T00:00:00Z`));

export function Watchlist({ version }: Readonly<{ version: string }>) {
  const list = useWatchlist();
  const [removed, setRemoved] = React.useState<Watched | null>(null);
  const undo = React.useRef<HTMLButtonElement>(null);
  // The card with the pressed star is gone, so the focus goes to the way back.
  React.useEffect(() => {
    if (removed) undo.current?.focus();
  }, [removed]);
  if (list === null) return <Loading />;

  const remove = (w: Watched) => {
    updateWatchlist((now) => withoutPlayer(now, w.code));
    setRemoved(w);
  };
  const isRemoved = removed && !list.some((w) => w.code === removed.code);
  return (
    <>
      {isRemoved && (
        <div role="status" className="panel flex flex-wrap items-center justify-between gap-3 px-4 py-3 md:px-6">
          <p id="off-watchlist">{removed.name} is off your watchlist.</p>
          <button
            ref={undo}
            type="button"
            aria-describedby="off-watchlist"
            className="btn"
            onClick={() => {
              updateWatchlist((now) => withPlayer(now, removed));
              setRemoved(null);
              // This button goes with the notice: on to the list, which has the player again.
              document.getElementById("main")?.focus({ preventScroll: true });
            }}
          >
            Undo
          </button>
        </div>
      )}
      {list.length === 0 ? (
        <EmptyCard
          title="No players on your watchlist yet."
          actions={
            <Link href={PATHS.players} prefetch={false} className="btn btn-brand">
              Find players
            </Link>
          }
        >
          Tap the star beside a player in the players table, in the planner&apos;s list or on their own page. They then show here, with
          every change of price or availability since you added them.
        </EmptyCard>
      ) : (
        <Players list={list} version={version} onRemove={remove} />
      )}
    </>
  );
}

const Loading = () => (
  <p role="status" className="panel px-4 py-12 text-center text-sm text-subtle">
    Loading your watchlist…
  </p>
);

/** The longest the list waits for FPL's news before it opens without it, as in the planner. */
const NEWS_PATIENCE_MS = 800;

interface Row {
  watched: Watched;
  player: ToolPlayer & { code: number };
  changes: WatchChanges;
}

function Players({ list, version, onRemove }: Readonly<{ list: readonly Watched[]; version: string; onRemove: (w: Watched) => void }>) {
  const state = useToolsData(version);
  const asked = useNewsAsked(version, NEWS_PATIENCE_MS);
  if (state.status === "loading" || (state.status === "ready" && !asked)) return <Loading />;
  if (state.status !== "ready") return <ToolsDataStatus state={state} />;
  return <Cards list={list} data={state.data} onRemove={onRemove} />;
}

function Cards({ list, data: built, onRemove }: Readonly<{ list: readonly Watched[]; data: ToolsData; onRemove: (w: Watched) => void }>) {
  const unsaved = useWatchlistUnsaved();
  const news = useNews(built.season, built.generatedAt);
  const data = React.useMemo(() => applyNews(built, news?.data ?? null), [built, news]);
  // The order the list opened in: news arriving later is marked where it stands and moves no card.
  const [opened] = React.useState(data);
  const byCode = React.useMemo(
    () => new Map(data.players.flatMap((p) => (p.code ? [[p.code, p as ToolPlayer & { code: number }] as const] : []))),
    [data.players],
  );
  // The first visit of a new season starts everyone again from this season's price.
  React.useEffect(() => {
    const now = new Map([...byCode].map(([code, p]) => [code, watchable(p)]));
    if (startSeason(list, data.season, now, today())) updateWatchlist((saved) => startSeason(saved, data.season, now, today()) ?? [...saved]);
  }, [list, data.season, byCode]);

  const changedAtFirst = ({ watched, player }: Row) => {
    const then = opened.byId.get(player.id);
    return then?.code !== undefined && hasChanged(watchChanges(watched, watchable({ ...then, code: then.code }), data.season));
  };
  // Whoever has changed first, then the newest.
  const rows = list
    .flatMap((watched): Row[] => {
      const player = byCode.get(watched.code);
      return player ? [{ watched, player, changes: watchChanges(watched, watchable(player), data.season) }] : [];
    })
    .reverse()
    .sort((a, b) => Number(changedAtFirst(b)) - Number(changedAtFirst(a)));
  const at = { season: built.season, at: built.generatedAt };
  const gone = list.filter((w) => !byCode.has(w.code));
  const compared = rows.slice(0, MAX_COMPARE);
  const changed = rows.filter((r) => hasChanged(r.changes)).length;
  const inFront = rows.slice(0, changed).every((r) => hasChanged(r.changes));

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-subtle ">
          Watching {list.length} {list.length === 1 ? "player" : "players"}
          {rows.length > 0 && (changed > 0 ? `. ${changed} changed since you added them${changed < rows.length && inFront ? ", shown first" : ""}.` : ". Nothing has changed since you added them.")}
          <span className="block text-sm">
            <AsOf built={at} what={data.projections ? "Form, transfers and estimates" : "Form and transfers"} fresh="Prices and injuries" />
          </span>
        </p>
        {compared.length > 1 && (
          <Link href={`${PATHS.compare}?${encodeCompareIds(compared.map((r) => r.player.id), data.season)}`} prefetch={false} className="btn">
            {rows.length > MAX_COMPARE ? `Compare the first ${MAX_COMPARE}` : "Compare them all"}
          </Link>
        )}
      </div>
      {unsaved && (
        <p role="status" className="panel px-4 py-3 text-[15px] md:px-6">
          Your browser won&apos;t let this site keep your list, so it lasts only until you reload or close the page.
        </p>
      )}
      {rows.length > 0 && (
        <ul className="grid gap-(--stack-gap) lg:grid-cols-2">
          {rows.map((row) => (
            <Card key={row.watched.code} row={row} data={data} onRemove={onRemove} />
          ))}
        </ul>
      )}
      {gone.length > 0 && (
        <section aria-labelledby="gone" className="panel p-4 md:p-6">
          <h2 id="gone" className="kicker">
            No longer in the game
          </h2>
          <ul>
            {gone.map((w) => (
              <li key={w.code} className="flex min-h-14 items-center justify-between gap-3 border-t border-row-line first:border-t-0">
                {w.name}
                <button type="button" className="btn" aria-label={`Remove ${w.name}`} onClick={() => onRemove(w)}>
                  Remove
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
      {data.projections && rows.length > 0 && (
        <p className="text-sm text-subtle">
          Expected points are this site&apos;s estimates:{" "}
          <Link href={PATHS.projections} prefetch={false} className="underline underline-offset-[3px]">
            how these are made and how they have done
          </Link>
          .
        </p>
      )}
    </>
  );
}

function Figure({ label, note, children }: Readonly<{ label: string; note: string; children: React.ReactNode }>) {
  return (
    <div className="min-w-0">
      <dt className="text-[13px] text-subtle">{label}</dt>
      <dd className="text-[21px] leading-tight font-[800] tracking-[-0.03em]">{children}</dd>
      <dd className="text-[13px] leading-tight text-subtle">{note}</dd>
    </div>
  );
}

function Card({ row: { watched, player: p, changes }, data, onRemove }: Readonly<{ row: Row; data: ToolsData; onRemove: (w: Watched) => void }>) {
  const net = p.transfersIn === undefined || p.transfersOut === undefined ? null : p.transfersIn - p.transfersOut;
  return (
    <li className={cn("panel flex min-w-0 flex-col gap-3.5 px-4 py-[18px] md:px-6 md:py-[22px]", POS_CLASS[p.position])}>
      <div className="flex items-center gap-3">
        <span className="shirt-tile">
          <Shirt club={p.team} />
        </span>
        <div className="min-w-0 flex-1">
          <h2 className="flex min-w-0 items-center gap-1.5 text-[17px] leading-6 font-[750] tracking-[-0.02em]">
            <Link href={playerPath(p)} prefetch={false} title={p.fullName} className="truncate underline-offset-[3px] hover:underline">
              {p.name}
            </Link>
            {p.fresh?.flag ? <NewFlag change={{ now: p.availability }} /> : <AvailabilityFlag availability={p.availability} />}
          </h2>
          <p className="truncate text-sm text-subtle">
            {positionRule(p.position).short}, {data.teams.get(p.teamId)?.name ?? p.team}
          </p>
        </div>
        <WatchButton player={watchable(p)} season={data.season} onToggle={() => onRemove(watched)} className="-mr-2.5" />
      </div>

      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Figure label="Price" note={`${formatTenths(watched.season === data.season ? watched.price : p.price)} when added`}>
          {p.fresh?.oldPrice ? <PriceMark inline now={p.price} was={p.fresh.oldPrice} /> : formatTenths(p.price)}
        </Figure>
        {net !== null && (
          <Figure label="Net transfers" note="this gameweek">
            {formatSigned(net)}
          </Figure>
        )}
        <Figure label="Form" note="last 30 days">
          {p.form.toFixed(1)}
        </Figure>
        {data.projections && p.xp !== undefined && (
          <Figure label="Expected" note={p.fresh?.flag ? "before the news" : `points, GW${data.projections.gameweek}`}>
            {p.xp.toFixed(1)}
          </Figure>
        )}
      </dl>

      {/* Room for a price and a flag to change, so news arriving after the list moves nothing. */}
      <div className="well min-h-[114px] px-3.5 py-3 text-[15px] leading-normal">
        <p className="text-sm text-subtle">Since you added him on {day(watched.added)}</p>
        {changes.price !== 0 && (
          <p>
            <span className={cn("font-[650]", changes.price > 0 ? "text-brand" : "text-danger")}>
              <span aria-hidden>{changes.price > 0 ? "▲" : "▼"} </span>
              {formatPriceChange(changes.price / 10)}
            </span>{" "}
            in price
          </p>
        )}
        {p.fresh?.flag ? (
          <p>
            <b className="font-[650]">{changeWords({ now: p.availability })}</b>
            {changes.fitness && `, was ${changes.fitness.from.toLowerCase()}`}
          </p>
        ) : (
          changes.fitness && (
            <p>
              <b className="font-[650]">{changes.fitness.to}</b>, was {changes.fitness.from.toLowerCase()}
            </p>
          )
        )}
        {!hasChanged(changes) && !p.fresh?.flag && <p>No change in price or availability{p.availability ? `: ${fitnessText(watchable(p)).toLowerCase()}` : ""}</p>}
        {p.availability?.news && !p.fresh?.flag && <p className="text-sm text-subtle">{p.availability.news}</p>}
      </div>

      {data.gameweeks.length > 0 && (
        <FixtureRun gameweeks={data.gameweeks} fixtures={data.teams.get(p.teamId)?.fixtures ?? []} />
      )}
      <div className="mt-auto flex flex-wrap gap-2.5">
        <Link href={`${PATHS.planner}?${encodeAddLink(p.id, data.season)}`} prefetch={false} aria-label={`Add to planner: ${p.name}`} className="btn">
          Add to planner
        </Link>
        <Link href={`${PATHS.compare}?${encodeCompareIds([p.id], data.season)}`} prefetch={false} aria-label={`Compare ${p.name}`} className="btn">
          Compare
        </Link>
      </div>
    </li>
  );
}
