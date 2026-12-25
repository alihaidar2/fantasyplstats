import type { Metadata } from "next";
import Link from "next/link";
import { Shirt } from "@/components/common/shirt";
import { getRecaps, getSnapshot } from "@/lib/data";
import { recapArchiveMetadata } from "@/lib/metadata";
import {
  buildRecapArchive,
  type ArchiveCaptain,
  type ArchiveRecap,
} from "@/lib/recap-pages";
import { PATHS } from "@/lib/site";
import { Band } from "@/components/layout/band";

export function generateMetadata(): Metadata {
  return recapArchiveMetadata(getRecaps().length);
}

function Captain({ captain }: { captain: ArchiveCaptain }) {
  return (
    <div className={`well relative min-w-0 px-3 py-2.5 ${captain.team ? "pl-14" : ""}`}>
      <dt className="truncate text-[13px] text-subtle">
        {captain.team && (
          <span
            className={`shirt-tile shirt-tile-sm absolute top-1/2 left-3 -translate-y-1/2 bg-panel! ${captain.position ? `pos-${captain.position}` : ""}`}
          >
            <Shirt club={captain.team} />
          </span>
        )}
        <span className="sr-only">Captain </span>
        <span className="font-[650] text-fg">{captain.player}</span> <span aria-hidden>(C)</span>
      </dt>
      <dd className={FIGURE}>
        {captain.points}{" "}
        <abbr
          title="points"
          className="text-sm font-[650] tracking-normal no-underline"
        >
          pts
        </abbr>
      </dd>
    </div>
  );
}

const FIGURE = "text-[22px] leading-tight font-[850] tracking-[-0.04em]";

/** One recap: the gameweek, the headline (the card's link), one or two key figures and the day it was written. */
function RecapCard({ recap, lead }: { recap: ArchiveRecap; lead: boolean }) {
  const figure = recap.figures[0];
  return (
    <li
      className={`panel group relative flex flex-col gap-3 p-[18px] md:p-6 ${lead ? "sm:col-span-2 sm:gap-4" : ""}`}
    >
      <p className="flex items-center justify-between gap-3">
        <span className="pill">Gameweek {recap.gameweek}</span>
        {lead && <span className="text-sm font-[650] text-subtle">Latest</span>}
      </p>
      <h3
        className={
          lead
            ? "text-[25px] leading-[1.1] font-[850] tracking-[-0.035em] text-balance md:text-[34px]"
            : "text-[19px] leading-[1.2] font-[750] tracking-[-0.02em] text-balance"
        }
      >
        <Link
          href={recap.path}
          className="underline-offset-[3px] group-hover:underline after:absolute after:inset-0 after:rounded-[22px] md:after:rounded-card"
        >
          {recap.headline}
        </Link>
      </h3>
      {lead && (
        <p className="line-clamp-3 max-w-prose text-[15.5px] leading-normal text-fg2">
          {recap.summary}
        </p>
      )}
      {(figure || recap.captain) && (
        <dl className="mt-auto grid auto-cols-[minmax(0,1fr)] grid-flow-col gap-2.5 pt-1">
          {figure && (
            <div className="well min-w-0 px-3 py-2.5">
              <dt className="truncate text-[13px] text-subtle first-letter:uppercase">
                {figure.label}
              </dt>
              <dd className={FIGURE}>{figure.value}</dd>
            </div>
          )}
          {recap.captain && <Captain captain={recap.captain} />}
        </dl>
      )}
      <p
        className={`flex items-center justify-between gap-3 text-sm text-subtle ${figure || recap.captain ? "" : "mt-auto"}`}
      >
        <span>
          Written <time dateTime={recap.writtenAt}>{recap.writtenLabel}</time>
        </span>
        <span className="text-[15px] font-[650] text-brand" aria-hidden>
          Read it →
        </span>
      </p>
    </li>
  );
}

// Every published recap, newest first, one card each under its season. With
// none published it is a short explanation and two links.
export default function RecapArchivePage() {
  const seasons = buildRecapArchive(getRecaps(), getSnapshot());
  const latest = seasons[0]?.recaps[0];

  return (
    <>
      <Band
        title="Gameweek recaps"
        lead="A short recap of every Fantasy Premier League gameweek, written by AI from verified FPL data. Every number is checked automatically, and a person reviews each recap before it is published."
        actions={
          latest && (
            <Link href={latest.path} prefetch={false} className="btn btn-brand">
              Read the Gameweek {latest.gameweek} recap
            </Link>
          )
        }
      />
      <div className="flex flex-col gap-10 md:gap-[52px]">
        {seasons.length === 0 ? (
          <div className="panel max-w-prose p-[18px] md:p-6">
            <h2 className="kicker">No recaps yet</h2>
            <p className="mt-2 text-[15.5px] leading-normal text-fg2">
              The first one will appear here once a gameweek has finished and
              its recap has been reviewed.
            </p>
            <div className="mt-4 flex flex-wrap gap-3">
              <Link href={PATHS.fixtures} className="btn">
                Fixture difficulty
              </Link>
              <Link href={PATHS.players} className="btn">
                Player stats
              </Link>
            </div>
          </div>
        ) : (
          seasons.map((season, i) => (
            <section
              key={season.season}
              className="flex flex-col gap-4 md:gap-5"
              aria-labelledby={`season-${season.season}`}
            >
              <div className="flex items-baseline justify-between gap-3">
                <h2 id={`season-${season.season}`} className="sec-title">
                  {season.label} season
                </h2>
                <p className="text-[15px] text-subtle">
                  {season.recaps.length}{" "}
                  {season.recaps.length === 1 ? "recap" : "recaps"}
                </p>
              </div>
              <ul className="grid gap-3 sm:grid-cols-2 md:gap-[18px] lg:grid-cols-3">
                {season.recaps.map((r, j) => (
                  <RecapCard
                    key={r.path}
                    recap={r}
                    lead={i === 0 && j === 0 && season.recaps.length > 1}
                  />
                ))}
              </ul>
            </section>
          ))
        )}
      </div>
    </>
  );
}
