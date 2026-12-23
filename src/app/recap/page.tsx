import type { Metadata } from "next";
import Link from "next/link";
import { getRecaps } from "@/lib/data";
import { recapArchiveMetadata } from "@/lib/metadata";
import { buildRecapArchive } from "@/lib/recap-pages";
import { PATHS } from "@/lib/site";

export function generateMetadata(): Metadata {
  return recapArchiveMetadata(getRecaps().length);
}

// Every published recap, newest first, one card each under its season. With
// none published it is a short explanation and two links.
export default function RecapArchivePage() {
  const seasons = buildRecapArchive(getRecaps());

  return (
    <div className="flex flex-col gap-3 md:gap-4">
      <div>
        <h1 className="text-[22px] font-bold tracking-[-0.01em] md:text-2xl">Gameweek recaps</h1>
        <p className="mt-1.5 max-w-prose text-sm leading-normal text-subtle">
          A short recap of every Fantasy Premier League gameweek, written by AI from verified FPL data. Every number
          is checked automatically, and a person reviews each recap before it is published.
        </p>
      </div>

      {seasons.length === 0 ? (
        <div className="panel max-w-prose p-4 md:p-5">
          <p className="kicker">Nothing published</p>
          <p className="mt-1.5 text-[17px] leading-tight font-bold tracking-[-0.01em]">No recaps yet.</p>
          <p className="mt-1.5 text-sm leading-normal text-fg2">
            The first one will appear here once a gameweek has finished and its recap has been reviewed.
          </p>
          <div className="mt-3 flex flex-wrap gap-x-5 gap-y-2">
            <Link href={PATHS.fixtures} className="more">
              Fixture difficulty
            </Link>
            <Link href={PATHS.players} className="more">
              Player stats
            </Link>
          </div>
        </div>
      ) : (
        seasons.map((season) => (
          <section
            key={season.season}
            className="flex flex-col gap-3 not-first:mt-2 md:gap-4"
            aria-labelledby={`season-${season.season}`}
          >
            <div className="flex items-baseline justify-between gap-3">
              <h2 id={`season-${season.season}`} className="kicker text-brand!">
                {season.label} season
              </h2>
              <p className="font-mono text-xs text-subtle">
                {season.recaps.length} {season.recaps.length === 1 ? "recap" : "recaps"}
              </p>
            </div>
            <ul className="grid gap-3 sm:grid-cols-2 md:gap-4 xl:grid-cols-3">
              {season.recaps.map((r) => (
                <li
                  key={r.path}
                  className="panel relative flex flex-col p-4 transition-colors focus-within:border-brand hover:border-brand md:p-5"
                >
                  <p className="kicker">
                    {season.label} · GW{r.gameweek}
                  </p>
                  <h3 className="mt-1.5 text-[17px] leading-snug font-bold tracking-[-0.01em]">
                    <Link href={r.path} className="after:absolute after:inset-0 after:rounded-[10px] hover:underline">
                      {r.headline}
                    </Link>
                  </h3>
                  <p className="mt-2 line-clamp-3 text-sm leading-normal text-fg2">{r.summary}</p>
                  <div className="mt-auto flex items-baseline justify-between gap-3 pt-3">
                    <p className="font-mono text-xs text-subtle">
                      Written <time dateTime={r.writtenAt}>{r.writtenLabel}</time>
                    </p>
                    <span className="more" aria-hidden>
                      Read it →
                    </span>
                  </div>
                </li>
              ))}
            </ul>
          </section>
        ))
      )}
    </div>
  );
}
