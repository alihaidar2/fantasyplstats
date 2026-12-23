import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { JsonLd } from "@/components/common/json-ld";
import { PROSE_LINK_CLASS } from "@/components/common/styles";
import { Player } from "@/components/features/creators/creator-calls";
import { ManagerCaptaincyPanel, SaidDidHistoryPanel } from "@/components/features/creators/elite-records";
import { SquadPitch, WeeksTable } from "@/components/features/creators/elite-teams";
import { getCreatorCalls, getManagerTeams, getSnapshot } from "@/lib/data";
import { buildManagerCaptaincy } from "@/lib/elite-records";
import { chipsLeft } from "@/lib/elite-trends";
import { buildManagerPage, MANAGER_PLACEHOLDER_ID, managerPageIds } from "@/lib/manager-pages";
import { managerMetadata, managerNotFoundMetadata } from "@/lib/metadata";
import { managerPath, PATHS } from "@/lib/site";
import { breadcrumbJsonLd } from "@/lib/structured-data";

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

// One tracked manager: this gameweek's team as a pitch, their moves, the
// season week by week, earlier seasons, who they captained, and for a creator
// their podcast calls beside what they did.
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
    <div className="flex flex-col gap-3 md:gap-4">
      <JsonLd data={breadcrumbJsonLd(["Elite teams", PATHS.creatorTeams], [page.name, managerPath(page.id)])} />
      <div>
        <p className="font-mono text-xs text-subtle">
          <Link href={PATHS.creatorTeams} className={PROSE_LINK_CLASS}>
            elite teams
          </Link>{" "}
          / gameweek {page.gameweek}
        </p>
        <h1 className="mt-1 text-[22px] font-bold tracking-[-0.01em] md:text-2xl">{page.name}</h1>
        <p className="mt-1 text-sm text-subtle">
          Their real team in the FPL game.{" "}
          <a href={line.url} rel="noopener nofollow" className={PROSE_LINK_CLASS}>
            See it on the FPL site
          </a>
          .
        </p>
      </div>

      <dl className="grid grid-cols-2 gap-2 md:grid-cols-4 md:gap-2.5">
        {kpis.map(([label, value, note]) => (
          <div key={label} className="kpi">
            <dt>{label}</dt>
            <dd>{value}</dd>
            {note && <dd>{note}</dd>}
          </div>
        ))}
      </dl>

      <SquadPitch squad={page.squad} bench={page.bench} formation={page.formation} managers={page.managers} />

      <div className="flex flex-wrap gap-3 md:gap-4">
        <section aria-labelledby="moves" className="panel min-w-0 flex-[1_1_260px] p-4 md:p-5">
          <h2 id="moves" className="kicker">
            GW{page.gameweek} transfers
          </h2>
          <dl className="stats mt-3">
            {(["out", "in"] as const).map((side) => (
              <div key={side}>
                <dt>{side === "out" ? "Out" : "In"}</dt>
                <dd className="font-sans!">
                  {line[side].length
                    ? line[side].map((p, i) => (
                        <span key={i}>
                          {i > 0 && ", "}
                          <Player player={p} />
                        </span>
                      ))
                    : "—"}
                </dd>
              </div>
            ))}
            <div>
              <dt>Captain</dt>
              <dd className="font-sans!">{line.captain ? <Player player={line.captain} /> : "—"}</dd>
            </div>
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
          {page.past.length > 0 && (
            <>
              <h3 className="mt-4 font-mono text-[11px] text-subtle uppercase">Earlier seasons</h3>
              <p className="mt-1.5 text-xs text-subtle">{season?.record}</p>
              <dl className="stats mt-2">
                {page.past.slice(0, 8).map((p) => (
                  <div key={p.season}>
                    <dt>{p.season}</dt>
                    <dd>{p.rank ?? "—"}</dd>
                  </div>
                ))}
              </dl>
            </>
          )}
        </section>
        {page.weeks.length > 0 && <WeeksTable weeks={page.weeks} />}
        {captaincy && <ManagerCaptaincyPanel captaincy={captaincy} />}
      </div>

      {page.saidDid && <SaidDidHistoryPanel history={page.saidDid} />}
    </div>
  );
}
