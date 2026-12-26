"use client";

// The briefing's flagged players, kept up with FPL's news since the
// page was built (/api/news, docs/news.md). A client component, so it repeats
// the few classes it needs from home-dashboard.tsx, which would otherwise
// come into the page's JavaScript whole.

import * as React from "react";
import Link from "next/link";
import { AvailabilityFlag } from "@/components/common/availability-flag";
import { POS_CLASS } from "@/components/common/pos";
import { Shirt } from "@/components/common/shirt";
import { AsOf, type Built } from "@/components/features/news/news-figures";
import { useNews } from "@/components/features/news/use-news";
import { formatOwnership } from "@/components/features/players-hub/hub-format";
import { AVAILABILITY_LABELS } from "@/lib/fpl/transforms";
import { playerPath } from "@/lib/site";
import { changeWords, mostOwnedNews, readRows, type NewsRow } from "@/lib/stats/news-feed";

/**
 * The most-owned flagged players, `count` of them whatever the news: a player
 * whose flag has changed or gone since the page was built is marked "Now", and
 * a newly flagged one takes his place by ownership. `rows` are all those the
 * build has flags for.
 */
export function FlaggedPlayers({ rows, count, built }: Readonly<{ rows: NewsRow[]; count: number; built: Built }>) {
  const news = useNews(built.season, built.at);
  const before = React.useMemo(() => readRows(rows), [rows]);
  return (
    <>
      <p className="-mt-1 mb-1 text-sm text-subtle"><AsOf built={built} what="Ownership" fresh="Injury news" /></p>
      <ul>
        {mostOwnedNews(before, news?.data ?? null, count).map((p) => (
          <li key={p.id} className={`flex gap-3 border-t border-row-line py-2.5 first:border-t-0 ${POS_CLASS[p.position] ?? ""}`}>
            <span className="shirt-tile">
              <Shirt club={p.club} />
            </span>
            <div className="min-w-0 flex-1">
              <div className="flex items-baseline justify-between gap-3">
                <span className="flex min-w-0 items-center gap-1.5">
                  <Link href={playerPath(p)} prefetch={false} className="block truncate leading-6 font-[650] tracking-[-0.01em] underline-offset-[3px] hover:underline">
                    {p.name}
                  </Link>
                  <AvailabilityFlag availability={p.availability} />
                </span>
                <span className="text-[17px] leading-tight font-[750] tracking-[-0.02em] whitespace-nowrap">
                  {formatOwnership(p.owned)} <span className="text-sm font-normal tracking-normal text-subtle">own</span>
                </span>
              </div>
              {/* Two lines on a phone whatever it says, so news arriving after the page moves nothing. */}
              <p className="text-sm leading-snug text-subtle max-sm:min-h-[2lh]">
                {p.club} ·{" "}
                {p.changed ? (
                  <b className="font-[650] text-fg">{changeWords({ now: p.availability })}</b>
                ) : (
                  p.availability && <Flagged {...p.availability} />
                )}
              </p>
              <span aria-hidden className="bar mt-2 h-2">
                <span style={{ width: `${Math.min(100, Math.max(1, p.owned))}%` }} />
              </span>
            </div>
          </li>
        ))}
      </ul>
    </>
  );
}

function Flagged({ status, chance, news }: Readonly<{ status: keyof typeof AVAILABILITY_LABELS; chance: number | null; news: string }>) {
  const label = AVAILABILITY_LABELS[status];
  if (news) return `${label}. ${news}`;
  return status === "doubtful" && chance !== null ? `${label}, ${chance}% chance of playing` : label;
}
