"use client";

// A player's flag and price in a page built hours ago, kept up with FPL's news
// since (/api/news, docs/news.md). Each part draws what the page was built
// with until there is something newer, then the new figure in the same place.
// One look on every page: a new price has an arrow and is bold, a new flag has
// a ring round it. No `cn` here: this is on the home page.

import * as React from "react";
import { AvailabilityFlag, isDoubt } from "@/components/common/availability-flag";
import { formatPrice } from "@/components/features/players/player-format";
import { formatFrom, type Availability } from "@/lib/fpl/transforms";
import { changeWords, newPrice, newsChange, type NewsChange } from "@/lib/stats/news-feed";
import { NewsAgo } from "./news-bits";
import { useNews } from "./use-news";

/** Which build the page is from. One object for the whole page, so it is written into the page once. */
export interface Built {
  season: string;
  at: string;
}

// ─── The marks ──────────────────────────────────────────────────────────────

/** A price FPL has changed since the page was built, in tenths: "▲ £8.6m". The arrow hangs in the space before it, or on a phone the space after it with `after`, so the figure takes no more room than the old one; `inline` gives it its own. */
export function PriceMark({ now, was, inline = false, after = false }: Readonly<{ now: number; was: number; inline?: boolean; after?: boolean }>) {
  const up = now > was;
  const before = `was ${formatPrice(was / 10)}`;
  return (
    <b className="relative font-[750] whitespace-nowrap" title={`Now ${formatPrice(now / 10)}, ${before}`}>
      <span aria-hidden className={`text-[12px] ${up ? "text-brand" : "text-danger"} ${inline ? "mr-0.5" : `absolute inset-y-0 flex items-center ${after ? "left-full ml-px md:right-full md:left-auto md:mr-px" : "right-full mr-px"}`}`}>
        {up ? "▲" : "▼"}
      </span>
      {formatPrice(now / 10)}
      <span className="sr-only">, {before}</span>
    </b>
  );
}

/** A flag that isn't what the page was built with, ringed: "?" or "!" as ever, "✓" when FPL no longer has news on him. */
export function NewFlag({ change }: Readonly<{ change: NewsChange }>) {
  const words = changeWords(change);
  const { now } = change;
  return (
    <span className={`flag flag-new ${now && !isDoubt(now) ? "flag-out" : ""}`} role="img" aria-label={words} title={words}>
      {now ? (isDoubt(now) ? "?" : "!") : "✓"}
    </span>
  );
}

// ─── In a page the server drew ──────────────────────────────────────────────

interface Placed {
  id: number;
  built: Built;
}

function useChange({ id, built }: Placed, flag: Availability | null) {
  const news = useNews(built.season, built.at);
  return news && newsChange(flag, news.data, id);
}

function usePrice({ id, built }: Placed, price: number) {
  const news = useNews(built.season, built.at);
  return news && newPrice(price, news.data, id);
}

/**
 * When the figures beside it are from, and apart from that when the newer ones
 * among them are: "Estimates from 23 Dec, 00:28. Injury news updated 6 minutes
 * ago." `what` is the build's for good; `fresh` keeps up with FPL. The second
 * sentence has its room before it comes.
 */
export function AsOf({ built, what, fresh }: Readonly<{ built: Built; what: string; fresh: string }>) {
  const news = useNews(built.season, built.at);
  const from = `${what} from ${formatFrom(built.at)}.`;
  return (
    <span data-room={`${from} ${fresh} updated 59 minutes ago.`} className="grid *:[grid-area:1/1] before:invisible before:[grid-area:1/1] before:content-[attr(data-room)]">
      <span>
        {from}
        {news && (
          <>
            {" "}
            {fresh} updated <NewsAgo state={news} />.
          </>
        )}
      </span>
    </span>
  );
}

/** His flag. */
export function FlagNow({ flag = null, ...player }: Placed & Readonly<{ flag?: Availability | null }>) {
  const change = useChange(player, flag);
  return change ? <NewFlag change={change} /> : <AvailabilityFlag availability={flag} />;
}

/** `children` until his flag changes, then `news`, or what FPL says of him now. */
export function UnlessNews({ flag = null, news, children, ...player }: Placed & Readonly<{ flag?: Availability | null; news?: string; children: React.ReactNode }>) {
  const change = useChange(player, flag);
  if (!change) return children;
  return news ?? <b className="font-[650] text-fg">{changeWords(change)}</b>;
}

/** His price, in tenths. */
export function PriceNow({ price, inline, ...player }: Placed & Readonly<{ price: number; inline?: boolean }>) {
  const now = usePrice(player, price);
  return now ? <PriceMark now={now} was={price} inline={inline} after /> : formatPrice(price / 10);
}

/**
 * How far his price has moved, in tenths, from where the page counts to now:
 * what FPL has changed since the build is added to it. "+£0.2m", coloured by
 * its sign.
 */
export function PriceMoved({ price, change, ...player }: Placed & Readonly<{ price: number; change: number }>) {
  const now = usePrice(player, price);
  const moved = change + (now ? now - price : 0);
  return (
    <span className={moved > 0 ? "up" : moved < 0 ? "dn" : "z"}>
      {moved > 0 ? "+" : moved < 0 ? "−" : ""}
      {formatPrice(Math.abs(moved) / 10)}
    </span>
  );
}

/** His price over what it has moved since the deadline, or over what it was when FPL has changed it since the page was built. */
export function PriceAndMove({ price, change, ...player }: Placed & Readonly<{ price: number; change: number }>) {
  const now = usePrice(player, price);
  const small = "block text-sm font-[650] tracking-normal whitespace-nowrap";
  if (now) {
    const up = now > price;
    return (
      <>
        {formatPrice(now / 10)}
        <span className={`${small} text-fg`}>
          <span aria-hidden className={`max-sm:hidden ${up ? "text-brand" : "text-danger"}`}>
            {up ? "▲" : "▼"}{" "}
          </span>
          was {formatPrice(price / 10)}
        </span>
      </>
    );
  }
  return (
    <>
      {formatPrice(price / 10)}
      <span className={`${small} ${change > 0 ? "text-brand" : change < 0 ? "text-danger" : "text-subtle"}`}>
        <span aria-hidden>{change > 0 ? "▲" : "▼"} </span>
        <span className="sr-only">{change > 0 ? "up " : "down "}</span>
        {formatPrice(Math.abs(change) / 10)}
      </span>
    </>
  );
}
