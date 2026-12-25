"use client";

// The availability page's lists, kept up with FPL's news since the page was
// built (/api/news, docs/news.md). A player stays in the list and the row he
// was built in, where his chance and news change; what is new, flags that
// weren't there included, goes to the top of "Latest news", which always has
// the same number of rows.

import * as React from "react";
import Link from "next/link";
import { POS_CLASS } from "@/components/common/pos";
import { Shirt } from "@/components/common/shirt";
import { InPlace, NewsAgo } from "@/components/features/news/news-bits";
import { useNews } from "@/components/features/news/use-news";
import { formatPrice } from "@/components/features/players/player-format";
import { formatUpdatedAt } from "@/lib/fpl/transforms";
import { playerPath } from "@/lib/site";
import { availabilityWords, changeWords, mergeNews, newPrice, readRows, type ListedNews, type NewsRow } from "@/lib/stats/news-feed";
import type { NewsState } from "@/lib/stats/news-store";
import { formatNewsDate } from "./hub-format";

/** Rows in "Latest news". */
const LATEST = 4;

const Context = React.createContext<{ news: NewsState | null; players: ReadonlyMap<number, ListedNews>; builtAt: string }>({
  news: null,
  players: new Map(),
  builtAt: "",
});

/** Gives the page's cells their figures: the build's `rows` until there is newer news. */
export function AvailabilityNews({ season, builtAt, rows, children }: Readonly<{ season: string; builtAt: string; rows: NewsRow[]; children: React.ReactNode }>) {
  const news = useNews(season, builtAt);
  const built = React.useMemo(() => readRows(rows), [rows]);
  const value = React.useMemo(
    () => ({ news, builtAt, players: new Map(mergeNews(built, news?.data ?? null).map((p) => [p.id, p])) }),
    [news, builtAt, built],
  );
  return <Context value={value}>{children}</Context>;
}

const chanceText = (chance: number | null | undefined) => (chance === null || chance === undefined ? "—" : `${chance}%`);

export function ChanceCell({ id }: Readonly<{ id: number }>) {
  const p = React.use(Context).players.get(id);
  return p?.changed && p.availability === null ? "100%" : chanceText(p?.availability?.chance);
}

/** `news` is what the page was built with. */
export function NewsCell({ id, news }: Readonly<{ id: number; news: string }>) {
  const p = React.use(Context).players.get(id);
  return <InPlace built={news || "—"}>{p?.changed && <b className="font-[650] text-fg">{changeWords({ now: p.availability })}</b>}</InPlace>;
}

/** `price` is in tenths of a million. */
export function PriceCell({ id, price }: Readonly<{ id: number; price: number }>) {
  const { news } = React.use(Context);
  return formatPrice(((news && newPrice(price, news.data, id)) || price) / 10);
}

/** Newest first; a flag that has gone since the page was built has no date, and is as new as any. */
const byNewest = (a: ListedNews, b: ListedNews) =>
  Number(b.changed) - Number(a.changed) || (b.added ?? (b.changed ? Infinity : 0)) - (a.added ?? (a.changed ? Infinity : 0)) || b.owned - a.owned || a.id - b.id;

/** The newest of FPL's news, everything since the page was built first. */
export function LatestNews() {
  const { news, players, builtAt } = React.use(Context);
  const [all, setAll] = React.useState(false);
  const rows = [...players.values()].sort(byNewest);
  const changes = rows.filter((p) => p.changed).length;
  return (
    <section aria-labelledby="latest" className="panel scroll-mt-4 p-4 md:p-6">
      <div className="flex min-h-7 flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2 id="latest" className="kicker">
          Latest news
        </h2>
        {changes > LATEST && (
          <button type="button" className="more" aria-expanded={all} onClick={() => setAll(!all)}>
            {all ? "Show fewer" : `Show all ${changes} changes`}
          </button>
        )}
      </div>
      <p className="mt-1 text-sm leading-normal text-subtle max-sm:min-h-[2lh]">
        {news ? (
          <>
            Injury news updated <NewsAgo state={news} />.{" "}
            {changes === 0 ? "No changes" : changes === 1 ? "One change, marked Now," : `${changes} changes, marked Now,`} since{" "}
            {formatUpdatedAt(builtAt)}.
          </>
        ) : (
          `As of ${formatUpdatedAt(builtAt)}. Anything newer appears here when you open the page.`
        )}
      </p>
      <ul className="mt-2 grid gap-x-10 md:grid-cols-2">
        {rows.slice(0, all ? Math.max(LATEST, changes) : LATEST).map((p) => (
          <li key={p.id} className={`flex items-start gap-3 border-t border-row-line py-2.5 ${POS_CLASS[p.position] ?? ""}`}>
            <span className="shirt-tile">
              <Shirt club={p.club} />
            </span>
            <span className="min-w-0 flex-1">
              <span className="flex items-baseline justify-between gap-3">
                <span className="min-w-0 truncate">
                  <Link href={playerPath(p)} prefetch={false} className="font-[650] underline-offset-[3px] hover:underline">
                    {p.name}
                  </Link>{" "}
                  <span className="text-sm text-subtle">{p.club}</span>
                </span>
                <span className="shrink-0 text-sm text-subtle">{p.added === null ? "" : formatNewsDate(new Date(p.added).toISOString())}</span>
              </span>
              <span className={`line-clamp-2 min-h-[2lh] text-sm leading-snug ${p.changed ? "font-[650] text-fg" : "text-fg2"}`}>
                {p.changed ? changeWords({ now: p.availability }) : availabilityWords(p.availability)}
              </span>
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
