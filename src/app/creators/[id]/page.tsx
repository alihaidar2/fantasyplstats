import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { JsonLd } from "@/components/common/json-ld";
import { PROSE_LINK_CLASS } from "@/components/common/styles";
import { CreatorRecord, CreatorWeeks } from "@/components/features/creators/creator-calls";
import { buildCreatorPage, CREATOR_PLACEHOLDER_ID, creatorPageIds } from "@/lib/creator-pages";
import { getCreatorCalls, getManagerTeams, getSnapshot } from "@/lib/data";
import { buildSaidDidHistory } from "@/lib/elite-records";
import { managerPageIds } from "@/lib/manager-pages";
import { creatorMetadata, creatorNotFoundMetadata } from "@/lib/metadata";
import { creatorPath, PATHS } from "@/lib/site";
import { breadcrumbJsonLd } from "@/lib/structured-data";

// Every creator with a call has a page, generated at build time; any other URL is a 404.
export const dynamicParams = false;

// A static export refuses a dynamic route whose generateStaticParams returns
// nothing, so without any calls the route gets one placeholder, which renders
// the not-found page (noindex, linked from nowhere).
export function generateStaticParams() {
  const ids = creatorPageIds(getCreatorCalls());
  return (ids.length ? ids : [CREATOR_PLACEHOLDER_ID]).map((id) => ({ id }));
}

const find = (id: string) =>
  buildCreatorPage(getSnapshot(), getCreatorCalls(), managerPageIds(getSnapshot(), getManagerTeams()), id);

export async function generateMetadata({ params }: PageProps<"/creators/[id]">): Promise<Metadata> {
  const page = find((await params).id);
  return page ? creatorMetadata({ id: page.id, name: page.name, gameweek: page.weeks[0].gameweek }) : creatorNotFoundMetadata;
}

// One creator: where their calls come from, their record this season, and
// every gameweek's call with how it did. A creator who is also a tracked
// manager links to their real team.
export default async function CreatorPage({ params }: PageProps<"/creators/[id]">) {
  const page = find((await params).id);
  if (!page) notFound();
  const { name, show, team, weeks } = page;
  const saidDid = team && buildSaidDidHistory(getSnapshot(), getManagerTeams(), getCreatorCalls(), team.id);

  return (
    <div className="flex flex-col gap-3 md:gap-4">
      <JsonLd data={breadcrumbJsonLd(["Creator calls", PATHS.creators], [name, creatorPath(page.id)])} />
      <div>
        <p className="font-mono text-xs text-subtle">
          <Link href={PATHS.creators} className={PROSE_LINK_CLASS}>
            creator calls
          </Link>{" "}
          / {weeks.length} {weeks.length === 1 ? "gameweek" : "gameweeks"}
        </p>
        <h1 className="mt-1 text-[22px] font-bold tracking-[-0.01em] md:text-2xl">{name}</h1>
        <p className="mt-1 max-w-prose text-sm leading-normal text-subtle">
          What they said they were doing before each deadline
          {show ? (
            <>
              , from {show.name ? `the ${show.name} podcast` : "their free podcast"} (
              <a href={show.feedUrl} rel="noopener nofollow" className={PROSE_LINK_CLASS}>
                RSS feed
              </a>
              ).
            </>
          ) : (
            ", from their free podcast."
          )}
        </p>
        {team && (
          <p className="mt-1 max-w-prose text-sm leading-normal text-subtle">
            {saidDid && <>Calls that matched the team they fielded exactly: {saidDid.record.asSaid}.{" "}</>}
            <Link href={team.path} prefetch={false} className={PROSE_LINK_CLASS}>
              See their real team
            </Link>
          </p>
        )}
      </div>

      <CreatorRecord record={page.record} />

      <section aria-labelledby="calls" className="flex flex-col gap-2 md:gap-2.5">
        <h2 id="calls" className="kicker">
          Calls by gameweek
        </h2>
        <CreatorWeeks weeks={weeks} />
      </section>

      <p className="max-w-prose text-xs leading-normal text-subtle">
        Calls are read from the podcast by an AI model and checked against the episode before they&apos;re published;
        follow the Listen link to hear it in their own words. Early thoughts can change before the deadline. FPL Stats
        isn&apos;t affiliated with {name}.
      </p>
    </div>
  );
}
