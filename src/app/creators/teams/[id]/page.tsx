import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { JsonLd } from "@/components/common/json-ld";
import { Pitch, PlayerChips, Sec } from "@/components/features/creators/creators-ui";
import { ManagerCaptaincyPanel, SaidDidHistoryPanel } from "@/components/features/creators/elite-records";
import { WeeksTable } from "@/components/features/creators/elite-teams";
import { getCreatorCalls, getManagerTeams, getSnapshot } from "@/lib/data";
import { buildManagerCaptaincy } from "@/lib/elite-records";
import { chipsLeft } from "@/lib/elite-trends";
import { buildManagerPage, MANAGER_PLACEHOLDER_ID, managerPageIds } from "@/lib/manager-pages";
import { managerMetadata, managerNotFoundMetadata } from "@/lib/metadata";
import { managerPath, PATHS } from "@/lib/site";
import { breadcrumbJsonLd } from "@/lib/structured-data";
import { Band } from "@/components/layout/band";

// Every manager's page is generated at build time; any other URL is a 404.
export const dynamicParams = false;

// A static export refuses a dynamic route whose generateStaticParams returns
// nothing, so without the teams file the route gets one placeholder, which
// renders the not-found page (noindex, linked from nowhere).
export function generateStaticParams() {
  const ids = managerPageIds(getSnapshot(), getManagerTeams());
  return (ids.length ? ids : [MANAGER_PLACEHOLDER_ID]).map((id) => ({ id }));
}

const find = (id: string) => buildManagerPage(getSnapshot(), getManagerTeams(), getCreatorCalls(), id);

export async function generateMetadata({ params }: PageProps<"/creators/teams/[id]">): Promise<Metadata> {
  const page = find((await params).id);
  return page ? managerMetadata(page) : managerNotFoundMetadata;
}

// One tracked manager. The band holds their name, rank and key figures beside
// this gameweek's team as shirts on a pitch, captain and vice-captain marked.
// Then their moves and chips, the season week by week, who they captained,
// earlier seasons, and for a creator their podcast calls beside what they did.
export default async function ManagerPage({ params }: PageProps<"/creators/teams/[id]">) {
  const page = find((await params).id);
  if (!page) notFound();
  const { line, season } = page;
  const captaincy = buildManagerCaptaincy(getSnapshot(), getManagerTeams(), page.id);
  const left = chipsLeft(getManagerTeams(), page.id);

  const kpis: [label: string, value: React.ReactNode, note: string][] = [
    ["Overall rank", line.rank ?? "—", season?.rankGain ? `${season.rankGain} in the last 4 GWs` : `${page.seasonLabel}`],
    [`GW${page.gameweek} points`, line.points, line.hit ? `after a ${line.hit}-point hit` : (line.chip ?? "no chip")],
    ["Season points", season?.total ?? "—", season ? `${season.perWeek} a GW against the average` : ""],
    ["GWs above average", season?.weeksAbove ?? "—", season?.best ? `best ${season.best}` : ""],
  ];

  return (
    <>
      <JsonLd data={breadcrumbJsonLd(["Elite teams", PATHS.creatorTeams], [page.name, managerPath(page.id)])} />
      <Band
        title={page.name}
        crumb={
          <>
            <Link href={PATHS.creatorTeams}>Elite teams</Link>
            <span>/ Gameweek {page.gameweek}</span>
          </>
        }
        lead={
          <>
            Their real team in the FPL game.{" "}
            <a href={line.url} rel="noopener nofollow">
              See it on the FPL site
            </a>
            .
          </>
        }
        aside={
          <Pitch
            id="squad"
            title="Their team"
            lines={page.squad}
            bench={page.bench}
            formation={page.formation}
            of={page.managers}
            note={`${page.formation}. Under each name is the club and how many of the ${page.managers} tracked managers own the player. C is the captain, V the vice-captain.`}
          />
        }
      >
        <dl className="cr-facts">
          {kpis.map(([label, value, note]) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd>{value}</dd>
              {note && <dd>{note}</dd>}
            </div>
          ))}
        </dl>
      </Band>

      <div className="cr">
        <Sec id="moves" title={`Gameweek ${page.gameweek}: transfers and chips`}>
          <div className="cr-two">
            <section aria-labelledby="transfers" className="panel cr-card">
              <h3 id="transfers" className="kicker">
                GW{page.gameweek} transfers
              </h3>
              <dl className="cr-dl cr-moves mt-2">
                <div>
                  <dt>
                    <span className="cr-dn" aria-hidden="true">
                      ▼{" "}
                    </span>
                    Out
                  </dt>
                  <dd>
                    <PlayerChips players={line.out} />
                  </dd>
                </div>
                <div>
                  <dt>
                    <span className="cr-up" aria-hidden="true">
                      ▲{" "}
                    </span>
                    In
                  </dt>
                  <dd>
                    <PlayerChips players={line.in} />
                  </dd>
                </div>
                <div>
                  <dt>Captain</dt>
                  <dd>{line.captain ? <PlayerChips players={[line.captain]} /> : "—"}</dd>
                </div>
              </dl>
            </section>
            <section aria-labelledby="chips" className="panel cr-card">
              <h3 id="chips" className="kicker">
                Chips
              </h3>
              <dl className="cr-dl mt-2">
                <div>
                  <dt>Chips played</dt>
                  <dd>{season?.chips ?? "none"}</dd>
                </div>
                {left && (
                  <div>
                    <dt>Chips left</dt>
                    <dd>{left}</dd>
                  </div>
                )}
              </dl>
            </section>
          </div>
        </Sec>

        {(page.weeks.length > 0 || captaincy) && (
          <Sec id="season" title="Their season">
            <div className="cr-two">
              {page.weeks.length > 0 && <WeeksTable weeks={page.weeks} />}
              {captaincy && <ManagerCaptaincyPanel captaincy={captaincy} />}
            </div>
          </Sec>
        )}

        {page.saidDid && <SaidDidHistoryPanel history={page.saidDid} />}

        {page.past.length > 0 && (
          <Sec id="past" title="Earlier seasons" note={season?.record}>
            <dl className="panel cr-strip cr-past">
              {page.past.slice(0, 8).map((p) => (
                <div key={p.season}>
                  <dt>{p.season}</dt>
                  <dd>{p.rank ?? "—"}</dd>
                </div>
              ))}
            </dl>
          </Sec>
        )}
      </div>
    </>
  );
}
