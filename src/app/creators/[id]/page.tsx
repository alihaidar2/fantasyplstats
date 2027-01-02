import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { JsonLd } from "@/components/common/json-ld";
import { CreatorRecord, CreatorWeeks } from "@/components/features/creators/creator-calls";
import { Player, Sec, Tile } from "@/components/features/creators/creators-ui";
import { buildCreatorPage, CREATOR_PLACEHOLDER_ID, creatorPageIds } from "@/lib/creator-pages";
import { getCreatorCalls, getManagerTeams, getSnapshot } from "@/lib/data";
import { buildSaidDidHistory } from "@/lib/elite-records";
import { managerPageIds } from "@/lib/manager-pages";
import { creatorMetadata, creatorNotFoundMetadata } from "@/lib/metadata";
import { creatorPath, PATHS } from "@/lib/site";
import { breadcrumbJsonLd } from "@/lib/structured-data";
import { Band } from "@/components/layout/band";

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
  if (!page) return creatorNotFoundMetadata;
  const { gameweek, call } = page.weeks[0];
  const said = [...call.in.map((p) => `${p.name} in`), ...call.out.map((p) => `${p.name} out`), ...(call.captain ? [`${call.captain.name} captain`] : [])];
  return creatorMetadata({ id: page.id, name: page.name, gameweek, call: said.join(", ") });
}

// One creator: where their calls come from, their record this season, and
// every gameweek's call with how it did. A creator who is also a tracked
// manager links to their real team.
export default async function CreatorPage({ params }: PageProps<"/creators/[id]">) {
  const page = find((await params).id);
  if (!page) notFound();
  const { name, show, team, weeks } = page;
  const saidDid = team && buildSaidDidHistory(getSnapshot(), getManagerTeams(), getCreatorCalls(), team.id);
  // The band's main thing: their newest call, as shirt cards.
  const newest = weeks[0];
  const picks = [
    ["Captain", newest.call.captain],
    ["Bought", newest.call.in[0]],
    ["Sold", newest.call.out[0]],
  ] as const;

  return (
    <>
      <JsonLd data={breadcrumbJsonLd(["Creator calls", PATHS.creators], [name, creatorPath(page.id)])} />
      <Band
        title={name}
        crumb={
          <>
            <Link href={PATHS.creators}>Creator calls</Link>
            <span>
              / {weeks.length} {weeks.length === 1 ? "gameweek" : "gameweeks"}
            </span>
          </>
        }
        lead={
          <>
            <p>
              What they said they were doing before each deadline
              {show ? (
                <>
                  , from {show.name ? `the ${show.name} podcast` : "their free podcast"} (
                  <a href={show.feedUrl} rel="noopener nofollow">
                    RSS feed
                  </a>
                  ).
                </>
              ) : (
                ", from their free podcast."
              )}
            </p>
            {team && saidDid && <p>Calls that matched the team they fielded exactly: {saidDid.record.asSaid}.</p>}
          </>
        }
        actions={
          team && (
            <Link href={team.path} prefetch={false} className="btn btn-brand">
              See their real team
            </Link>
          )
        }
        aside={
          picks.some(([, player]) => player) && (
            <section aria-labelledby="newest">
              <h2 id="newest" className="mb-3 text-[19px] font-[750] tracking-[-0.02em]">
                Gameweek {newest.gameweek}: {newest.call.status === "final" ? "their final team" : "early thoughts"}
              </h2>
              <ul className="cr-picks">
                {picks.map(
                  ([label, player]) =>
                    player && (
                      <li key={label} className="panel">
                        <Tile player={player} size={34} />
                        <span>
                          <small>{label}</small>
                          <b>
                            <Player player={player} />
                          </b>
                          {player.club && <small>{player.club}</small>}
                        </span>
                      </li>
                    ),
                )}
              </ul>
            </section>
          )
        }
      />

      <div className="cr">
        <CreatorRecord record={page.record} />

        <Sec id="calls" title="Calls by gameweek">
          <CreatorWeeks weeks={weeks} />
        </Sec>

        <p className="cr-note">
          Calls are read from the podcast by an AI model and checked against the episode before they&apos;re published;
          follow the Listen link to hear it in their own words. Early thoughts can change before the deadline. FPL Stats
          isn&apos;t affiliated with {name}.
        </p>
      </div>
    </>
  );
}
