import type { Metadata } from "next";
import Link from "next/link";
import { PROSE_LINK_CLASS } from "@/components/common/styles";
import { CallCards, ConsensusPanels, GradedPanel, RecordsPanel } from "@/components/features/creators/creator-calls";
import { buildCreatorsPage } from "@/lib/creator-pages";
import { getCreatorCalls, getManagerTeams, getSnapshot } from "@/lib/data";
import { buildSaidDidSeason } from "@/lib/elite-records";
import { creatorsMetadata } from "@/lib/metadata";
import { PATHS } from "@/lib/site";

export function generateMetadata(): Metadata {
  return creatorsMetadata(getCreatorCalls().length);
}

// What well-known FPL creators say they're doing before the deadline, taken
// from their free podcasts: the consensus, then one card each. With nothing
// captured yet it is a short explanation (and noindex). Once a gameweek with
// calls settles, how those calls did and each creator's record follow.
export default function CreatorsPage() {
  const { latest, earlier, graded, records } = buildCreatorsPage(getSnapshot(), getCreatorCalls());
  const saidDid = buildSaidDidSeason(getSnapshot(), getManagerTeams(), getCreatorCalls());

  return (
    <div className="flex flex-col gap-3 md:gap-4">
      <div>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <h1 className="text-[22px] font-bold tracking-[-0.01em] md:text-2xl">
            Creator calls{latest && <>: Gameweek {latest.gameweek}</>}
          </h1>
          {latest && (
            <p className="font-mono text-[13px] text-subtle">
              {latest.deadline.passed ? "deadline was" : "deadline"}{" "}
              <time dateTime={latest.deadline.time} className="font-bold text-gold">
                {latest.deadline.label}
              </time>
            </p>
          )}
        </div>
        <p className="mt-1.5 max-w-prose text-sm leading-normal text-subtle">
          {latest ? (
            <>
              What {latest.calls.length} well-known FPL {latest.calls.length === 1 ? "manager" : "managers"}{" "}
              {latest.deadline.passed ? "said they were doing" : "say they're doing"} this gameweek, taken from their
              free podcasts: {latest.finalCount} final {latest.finalCount === 1 ? "team" : "teams"}
              {latest.provisionalCount > 0 && <>, {latest.provisionalCount} still early thoughts</>}. Plans change up to
              the deadline, so early thoughts are a guide, not a team sheet.
            </>
          ) : (
            "What well-known FPL managers say they're doing before each deadline, taken from their free podcasts. Nothing has been captured yet: check back before the next deadline."
          )}
        </p>
      </div>

      {latest && (
        <>
          <ConsensusPanels gameweek={latest} />
          <section aria-labelledby="calls" className="flex flex-col gap-3 md:gap-4">
            <h2 id="calls" className="sr-only">
              Each creator&apos;s call
            </h2>
            <CallCards calls={latest.calls} />
          </section>
          {latest.missing.length > 0 && (
            <p className="text-[13px] text-subtle">No team episode yet from {latest.missing.join(", ")}.</p>
          )}
        </>
      )}

      {(graded || records.length > 0) && (
        <div className="flex flex-wrap gap-3 md:gap-4">
          {graded && <GradedPanel graded={graded} />}
          {records.length > 0 && <RecordsPanel records={records} />}
        </div>
      )}

      {saidDid && (
        <p className="max-w-prose text-[13px] text-subtle">
          Did they do what they said? {saidDid.total.asSaid} {saidDid.total.compared === 1 ? "call" : "calls"} matched the
          team fielded exactly, over {saidDid.gameweeks} {saidDid.gameweeks === 1 ? "gameweek" : "gameweeks"} so far.{" "}
          <Link href={`${PATHS.creatorTeams}#said-did-season`} prefetch={false} className={PROSE_LINK_CLASS}>
            Each creator&apos;s record
          </Link>
        </p>
      )}

      {earlier.length > 0 && (
        <section aria-labelledby="earlier" className="panel p-4 md:p-5">
          <h2 id="earlier" className="kicker">
            Earlier gameweeks
          </h2>
          <div className="mt-3 overflow-x-auto" tabIndex={0} role="group" aria-labelledby="earlier">
            <table className="w-full text-left text-[13px]">
              <thead className="font-mono text-[11px] text-subtle uppercase">
                <tr>
                  <th scope="col" className="py-1.5 pr-4 font-normal">Gameweek</th>
                  <th scope="col" className="py-1.5 pr-4 font-normal">Creators</th>
                  <th scope="col" className="py-1.5 pr-4 font-normal">Top captain</th>
                  <th scope="col" className="py-1.5 pr-4 font-normal">Most bought</th>
                  <th scope="col" className="py-1.5 font-normal">Most sold</th>
                </tr>
              </thead>
              <tbody>
                {earlier.map((gw) => (
                  <tr key={`${gw.season}-${gw.gameweek}`} className="border-t border-row-line">
                    <td className="py-1.5 pr-4 font-mono whitespace-nowrap">
                      {gw.seasonLabel} GW{gw.gameweek}
                    </td>
                    <td className="py-1.5 pr-4 font-mono tabular-nums">{gw.creators}</td>
                    <td className="py-1.5 pr-4 whitespace-nowrap">{gw.topCaptain ?? "—"}</td>
                    <td className="py-1.5 pr-4 whitespace-nowrap">{gw.topBought ?? "—"}</td>
                    <td className="py-1.5 whitespace-nowrap">{gw.topSold ?? "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      <p className="max-w-prose text-xs leading-normal text-subtle">
        Calls are read from each creator&apos;s public podcast by an AI model and checked against the episode before
        they&apos;re published; follow the Listen link to hear it in their own words. FPL Stats isn&apos;t affiliated
        with any of them.
      </p>
    </div>
  );
}
