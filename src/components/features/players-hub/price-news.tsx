"use client";

// The prices page's line on what FPL has changed since the page was built
// (/api/news, docs/news.md), with a list behind a button: most of those
// players are in none of the page's own lists yet. Their names are in a file
// the live pages use, fetched when the list is opened. The line keeps its room
// in every state, so nothing under it moves until the button is pressed.

import * as React from "react";
import Link from "next/link";
import { POS_CLASS } from "@/components/common/pos";
import { Shirt } from "@/components/common/shirt";
import { NewsAgo } from "@/components/features/news/news-bits";
import type { Built } from "@/components/features/news/news-figures";
import { useNews } from "@/components/features/news/use-news";
import { formatPrice } from "@/components/features/players/player-format";
import { formatFrom } from "@/lib/fpl/transforms";
import { playerPath } from "@/lib/site";
import { LIVE_NAMES_PATH, type LiveNamesFile } from "@/lib/stats/live-names";
import { pricesSince } from "@/lib/stats/table-news";
import { createVersionedRequest } from "@/lib/stats/versioned-request";

const namesFile = createVersionedRequest<LiveNamesFile>(async (version) => {
  const response = await fetch(`${LIVE_NAMES_PATH}?v=${encodeURIComponent(version)}`);
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return (await response.json()) as LiveNamesFile;
});

type Change = ReturnType<typeof pricesSince>[number];

/** `prices` is every player's price in the build, in tenths, at the place of his id. */
export function PriceNews({ built, prices }: Readonly<{ built: Built; prices: readonly number[] }>) {
  const news = useNews(built.season, built.at);
  const changes = React.useMemo(() => (news ? pricesSince(prices, news.data) : []), [prices, news]);
  const [open, setOpen] = React.useState(false);
  const up = changes.filter((c) => c.now > c.was).length;
  const count = [up > 0 && `${up} up`, changes.length > up && `${changes.length - up} down`].filter(Boolean).join(" and ");
  return (
    <section aria-label="Price changes since this page was built" className="panel px-4 py-3 md:px-6">
      <p className="min-h-[4lh] text-[15px] leading-normal text-fg2 sm:min-h-[2lh] xl:min-h-[1lh]">
        {!news ? (
          `Prices from ${formatFrom(built.at)}. Any price FPL has changed since shows here when you open the page.`
        ) : changes.length === 0 ? (
          <>
            Prices updated <NewsAgo state={news} />. No price has changed since {formatFrom(built.at)}.
          </>
        ) : (
          <>
            Prices updated <NewsAgo state={news} />. <b className="font-[650] text-fg">New since {formatFrom(built.at)}: {count}</b>, marked ▲ or ▼ in the lists
            below.{" "}
            <button type="button" className="font-[650] text-fg underline underline-offset-[3px] hover:decoration-2" aria-expanded={open} onClick={() => setOpen(!open)}>
              {open ? "Hide the new ones" : "Show the new ones"}
            </button>
          </>
        )}
      </p>
      {open && changes.length > 0 && <List changes={changes} built={built} />}
    </section>
  );
}

function List({ changes, built }: Readonly<{ changes: readonly Change[]; built: Built }>) {
  const [names, setNames] = React.useState<LiveNamesFile | "failed" | null>(null);
  const [attempt, setAttempt] = React.useState(0);
  React.useEffect(() => {
    let here = true;
    namesFile.load(built.at).then(
      // A newer build's file can be from the next season, when the ids are other players'.
      (file) => here && setNames(file.season === built.season ? file : "failed"),
      () => here && setNames("failed"),
    );
    return () => {
      here = false;
    };
  }, [built, attempt]);

  if (names === null) return <p className="py-3 text-sm text-subtle">Loading the names…</p>;
  if (names === "failed") {
    return (
      <p className="py-3 text-sm text-subtle">
        The players&apos; names couldn&apos;t be loaded.{" "}
        <button
          type="button"
          className="font-[650] text-fg underline underline-offset-[3px]"
          onClick={() => {
            setNames(null);
            setAttempt((n) => n + 1);
          }}
        >
          Try again
        </button>
      </p>
    );
  }
  const players = new Map(names.players.map((p) => [p[0], p]));
  const clubs = new Map(names.teams.map(([id, , , short]) => [id, short]));
  return (
    <ul className="mt-1 mb-1 grid gap-x-10 sm:grid-cols-2 xl:grid-cols-3">
      {changes.map(({ id, was, now }) => {
        const p = players.get(id);
        if (!p) return null;
        const [, name, , team, position, code] = p;
        const club = clubs.get(team) ?? "";
        const up = now > was;
        return (
          <li key={id} className={`flex min-h-14 items-center gap-3 border-t border-row-line py-1.5 ${POS_CLASS[position] ?? ""}`}>
            <span className="shirt-tile">
              <Shirt club={club} />
            </span>
            <span className="min-w-0 flex-1">
              <Link href={playerPath({ code })} prefetch={false} className="block truncate leading-6 font-[650] underline-offset-[3px] hover:underline">
                {name}
              </Link>
              <span className="block text-sm text-subtle">{club}</span>
            </span>
            <span className="text-right leading-tight font-[750] whitespace-nowrap">
              <span className={up ? "text-brand" : "text-danger"}>
                <span aria-hidden>{up ? "▲" : "▼"}</span>
                <span className="sr-only">{up ? "Up to" : "Down to"}</span>
              </span>{" "}
              {formatPrice(now / 10)}
              <span className="block text-sm font-normal text-subtle">was {formatPrice(was / 10)}</span>
            </span>
          </li>
        );
      })}
    </ul>
  );
}
