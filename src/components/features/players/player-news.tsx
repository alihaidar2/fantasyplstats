"use client";

// The player page's availability and price, kept up with FPL's news since the
// page was built (/api/news, docs/news.md). Everything is drawn in the place
// the built page has for it: there is always a line about his availability,
// two lines high, so news arriving a moment after the page moves nothing.

import type { AvailabilityStatus } from "@/lib/fpl/transforms";
import { AVAILABILITY_LABELS, formatUpdatedAt } from "@/lib/fpl/transforms";
import { changeWords, newPrice, newsChange } from "@/lib/stats/news-feed";
import { NewsAgo } from "@/components/features/news/news-bits";
import { useNews } from "@/components/features/news/use-news";
import { formatPrice } from "./player-format";
import type { PlayerKpi } from "./player-stat-groups";

/** What the page was built with, in one object that its parts share. */
export interface PlayerNow {
  id: number;
  season: string;
  /** When the build's data is from. */
  at: string;
  /** Tenths of a million. */
  price: number;
  /** [status, chance, news]; left out when he is available. */
  flag?: [status: AvailabilityStatus, chance: number | null, news: string];
}

function usePlayerNews(now: PlayerNow) {
  const news = useNews(now.season, now.at);
  const before = now.flag ? { status: now.flag[0], chance: now.flag[1], news: now.flag[2] } : null;
  return {
    news,
    change: news && newsChange(before, news.data, now.id),
    price: news && newPrice(now.price, news.data, now.id),
  };
}

/** Never colour alone: "?" while there's a chance of playing, "!" when ruled out. */
const mark = (status: AvailabilityStatus, chance: number | null) => <b aria-hidden>{status === "doubtful" || (chance ?? 0) > 0 ? "?" : "!"}</b>;

/** The band's chips (club, set pieces, FPL's flag) and the line about his availability. */
export function PlayerStatus({ chips, now }: Readonly<{ chips: string[]; now: PlayerNow }>) {
  const { news, change } = usePlayerNews(now);
  const { flag } = now;
  const chip = flag && (
    <>
      {mark(flag[0], flag[1])}
      {AVAILABILITY_LABELS[flag[0]]}
      {flag[1] !== null && `, ${flag[1]}% chance of playing`}
    </>
  );
  const after = change?.now;
  return (
    <>
      <ul aria-label="Club, set pieces and availability" className="tags">
        {chips.map((c) => (
          <li key={c} className="chip">
            {c}
          </li>
        ))}
        {chip && (
          // The built chip keeps its room under the new one, so the chips don't wrap differently.
          <li className={change ? "grid justify-items-start *:[grid-area:1/1]" : "chip"}>
            {change ? (
              <>
                <span aria-hidden className="chip invisible">
                  {chip}
                </span>
                <span className="chip">
                  {after ? (
                    <>
                      {mark(after.status, after.chance)}
                      {AVAILABILITY_LABELS[after.status]}
                      {after.chance ? `, ${after.chance}%` : ""}
                    </>
                  ) : (
                    "Available"
                  )}
                </span>
              </>
            ) : (
              chip
            )}
          </li>
        )}
      </ul>
      <p className="lead now">
        {change && news ? (
          <>
            {changeWords(change)}. Updated <NewsAgo state={news} />
          </>
        ) : flag ? (
          flag[2] || "FPL gives no more detail."
        ) : (
          `No injury or suspension news from FPL as of ${formatUpdatedAt(now.at)}.`
        )}
      </p>
    </>
  );
}

/** The key figures with today's price: "£8.6m, ▲ £0.1m, was £8.5m". */
export function usePriceKpi(kpis: PlayerKpi[], now: PlayerNow): PlayerKpi[] {
  const { price } = usePlayerNews(now);
  if (!price) return kpis;
  const up = price > now.price;
  return kpis.map((kpi) =>
    kpi[0] === "Price"
      ? ["Price", formatPrice(price / 10), `, was ${formatPrice(now.price / 10)}`, `${up ? "▲" : "▼"} ${formatPrice(Math.abs(price - now.price) / 10)}`, up ? "up" : "dn"]
      : kpi,
  );
}

/** What the expected points say of themselves: that they are from before the news, when they are. */
export function ExpectedNote({ now, children }: Readonly<{ now: PlayerNow; children: string }>) {
  return usePlayerNews(now).change ? <b>Worked out before FPL&apos;s latest news on him.</b> : children;
}
