import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, ArrowRight } from "lucide-react";
import { JsonLd } from "@/components/common/json-ld";
import GameweekStatsBox from "@/components/features/recap/gameweek-stats-box";
import RecapCards from "@/components/features/recap/recap-cards";
import { getRecaps, getSnapshot } from "@/lib/data";
import { recapMetadata, recapNotFoundMetadata } from "@/lib/metadata";
import { buildRecapPage, RECAP_PLACEHOLDER_PARAMS, recapParams, type RecapLink } from "@/lib/recap-pages";
import { parseGameweekParam } from "@/lib/recaps";
import { PATHS } from "@/lib/site";
import { recapJsonLd } from "@/lib/structured-data";
import { Band } from "@/components/layout/band";

// Every recap page is generated at build time; any other URL is a 404.
export const dynamicParams = false;

// A static export refuses a dynamic route whose generateStaticParams returns
// nothing, so until the first recap is published the route gets one
// placeholder, which renders the not-found page (noindex, linked from nowhere).
export function generateStaticParams() {
  const params = recapParams(getRecaps());
  return params.length ? params : [RECAP_PLACEHOLDER_PARAMS];
}

function findPage(season: string, gameweekParam: string) {
  const gameweek = parseGameweekParam(gameweekParam);
  if (gameweek === null) return null;
  return buildRecapPage(getSnapshot(), getRecaps(), season, gameweek);
}

export async function generateMetadata({ params }: PageProps<"/recap/[season]/[gameweek]">): Promise<Metadata> {
  const { season, gameweek } = await params;
  const page = findPage(season, gameweek);
  return page ? recapMetadata(page.recap) : recapNotFoundMetadata;
}

function NeighbourLink({ link, direction }: { link: RecapLink; direction: "previous" | "next" }) {
  const previous = direction === "previous";
  return (
    <Link
      href={link.path}
      rel={previous ? "prev" : "next"}
      className={`panel group flex min-w-0 flex-1 flex-col gap-1.5 p-[18px] md:p-6 ${previous ? "items-start text-left" : "items-end text-right"}`}
    >
      <span className="flex items-center gap-1.5 text-[15px] font-[650] text-brand">
        {previous && <ArrowLeft className="h-4 w-4" aria-hidden />}
        {previous ? "Previous" : "Next"}: {link.label}
        {!previous && <ArrowRight className="h-4 w-4" aria-hidden />}
      </span>
      <span className="text-[19px] leading-tight font-[750] tracking-[-0.02em] text-balance underline-offset-[3px] group-hover:underline">
        {link.headline}
      </span>
    </Link>
  );
}

export default async function RecapPage({ params }: PageProps<"/recap/[season]/[gameweek]">) {
  const { season, gameweek } = await params;
  const page = findPage(season, gameweek);
  if (!page) notFound();
  const { recap, writtenLabel, stats, entities, note, previous, next, seasonLabel } = page;
  const { body } = recap;
  const statsBox = stats && (
    <aside aria-label={`Gameweek ${recap.gameweek} stats`} className="min-w-0 lg:sticky lg:top-4">
      <GameweekStatsBox stats={stats} />
    </aside>
  );

  return (
    <div className="flex flex-col">
      <JsonLd data={recapJsonLd(recap)} />
      <Band
        overlap={body.kind === "cards" && body.cards[0]?.type === "numbers"}
        title={recap.headline}
        long
        crumb={
          <Link href={PATHS.recaps} className="inline-flex min-h-6 items-center gap-1">
            <ArrowLeft className="h-4 w-4" aria-hidden />
            All recaps
          </Link>
        }
        lead={
          <>
            {seasonLabel} · Gameweek {recap.gameweek} recap · <time dateTime={recap.generatedAt}>{writtenLabel}</time>
          </>
        }
        actions={
          (previous || next) && (
            <>
              {previous && (
                <Link href={previous.path} prefetch={false} className="btn">
                  <ArrowLeft className="h-4 w-4" aria-hidden />
                  {previous.label}
                </Link>
              )}
              {next && (
                <Link href={next.path} prefetch={false} className="btn">
                  {next.label}
                  <ArrowRight className="h-4 w-4" aria-hidden />
                </Link>
              )}
            </>
          )
        }
      >
        <p className="mt-4 mb-2">
          <span className="pill">
            {recap.model === "hand-written" ? "Written by hand" : "Written by AI"}, every number checked against FPL data
          </span>
        </p>
      </Band>

      <article>
        {body.kind === "cards" ? (
          <RecapCards cards={body.cards} entities={entities} footer={note} aside={statsBox} />
        ) : (
          <div className="grid items-start gap-3 md:gap-[18px] lg:grid-cols-[minmax(0,1fr)_320px]">
            <div className="flex min-w-0 flex-col gap-3 md:gap-[18px]">
              <div className="panel flex flex-col gap-4 p-[18px] text-[17px] leading-relaxed text-fg2 md:p-7 md:text-lg">
                {body.paragraphs.map((paragraph, i) => (
                  <p key={i} className="max-w-prose">
                    {paragraph}
                  </p>
                ))}
              </div>
              <p className="px-1 text-sm leading-normal text-subtle md:px-2">{note}</p>
            </div>
            {statsBox}
          </div>
        )}
      </article>

      {(previous || next) && (
        <nav aria-label="More recaps" className="mt-10 flex flex-col gap-3 sm:flex-row md:mt-[52px] md:gap-[18px]">
          {previous ? <NeighbourLink link={previous} direction="previous" /> : <div className="hidden flex-1 sm:block" />}
          {next ? <NeighbourLink link={next} direction="next" /> : <div className="hidden flex-1 sm:block" />}
        </nav>
      )}
    </div>
  );
}
