import type { Metadata } from "next";
import Link from "next/link";
import { Shirt } from "@/components/common/shirt";
import { AvailabilityFlag } from "@/components/features/players/availability-flag";
import { ordinal } from "@/components/features/players/player-format";
import { EmptyState, HubPage, hubCss } from "@/components/features/players-hub/hub-ui";
import { getSnapshot } from "@/lib/data";
import { pageMetadata } from "@/lib/metadata";
import { playerPath } from "@/lib/site";
import { buildSetPieces, hasSetPieceData, PLAYERS_HUB_PATHS, type ClubSetPieces } from "@/lib/stats/players-hub";

const PATH = PLAYERS_HUB_PATHS.setPieces;

export const metadata: Metadata = pageMetadata({
  title: "FPL set-piece takers: penalties, free kicks and corners",
  description:
    "Who takes penalties, direct free kicks and corners at every Premier League club, in Fantasy Premier League's order of preference.",
  path: PATH,
});

function ClubCard({ club }: Readonly<{ club: ClubSetPieces }>) {
  const headingId = `club-${club.shortName.toLowerCase()}`;
  return (
    <section aria-labelledby={headingId} className="panel scroll-mt-4 p-4 md:p-5">
      <h2 id={headingId} className="flex items-center gap-2.5 text-[19px] leading-tight font-[750] tracking-[-0.02em]">
        <span className="shirt-tile">
          <Shirt club={club.shortName} />
        </span>
        {club.path ? (
          <a href={club.path} className="hover:underline">
            {club.name}
          </a>
        ) : (
          club.name
        )}
      </h2>
      <dl className="mt-3.5 flex flex-col gap-3 text-[15px]">
        {club.duties.map((d) => (
          <div key={d.kind}>
            <dt className="kicker">{d.label}</dt>
            <dd className="mt-1">
              {d.takers.length === 0 ? (
                <span className="text-subtle">Not listed</span>
              ) : (
                <ol className={hubCss.takers}>
                  {d.takers.map((t) => (
                    <li key={t.id}>
                      <b className={t.order === 1 ? "first" : undefined} title={`${ordinal(t.order)} choice`}>
                        {t.order}
                      </b>
                      <Link href={playerPath(t.id)} prefetch={false} title={t.fullName}>
                        {t.name}
                      </Link>
                      <AvailabilityFlag availability={t.availability} />
                    </li>
                  ))}
                </ol>
              )}
            </dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

export default function SetPiecesPage() {
  const clubs = buildSetPieces(getSnapshot().bootstrap);
  const listed = hasSetPieceData(clubs);

  return (
    <HubPage
      path={PATH}
      title="Set-piece takers"
      intro={
        <>
          <p>
            Who is on penalties, direct free kicks, and corners and indirect free kicks at every club, in FPL&apos;s
            order of preference (1 is first choice). A flag marks a taker who is injured, doubtful or suspended,
            so you can see who is next in line.
          </p>
        </>
      }
      note="FPL updates these orders by hand and irregularly, sometimes weeks after a change on the pitch. Treat them as a guide and check recent matches before relying on one."
      aside={
        listed && (
          <nav aria-label="Clubs" className={hubCss.clubs}>
            {clubs.map((c) => (
              <a key={c.teamId} href={`#club-${c.shortName.toLowerCase()}`} title={c.name}>
                <Shirt club={c.shortName} size={26} />
                {c.shortName}
              </a>
            ))}
          </nav>
        )
      }
    >
      {listed ? (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 md:gap-[18px] lg:grid-cols-3">
          {clubs.map((c) => (
            <ClubCard key={c.teamId} club={c} />
          ))}
        </div>
      ) : (
        <EmptyState title="No set-piece takers yet.">
          FPL hasn&apos;t published its set-piece orders for this season. They usually appear before the first
          gameweek.
        </EmptyState>
      )}
    </HubPage>
  );
}
