import type { Metadata } from "next";
import Link from "next/link";
import { EmptyCard } from "@/components/common/empty-card";
import { IntentLink } from "@/components/common/intent-link";
import { PROSE_LINK_CLASS } from "@/components/common/styles";
import { CallCards, ConsensusPanels, ConsensusPicks, GradedPanel, RecordsPanel } from "@/components/features/creators/creator-calls";
import { Sec } from "@/components/features/creators/creators-ui";
import { buildCreatorsPage } from "@/lib/creator-pages";
import { getCreatorCalls, getManagerTeams, getSnapshot } from "@/lib/data";
import { buildSaidDidSeason } from "@/lib/elite-records";
import { creatorsMetadata } from "@/lib/metadata";
import { ACTIVE_CREATORS } from "@/lib/creators/sources";
import { showName } from "@/lib/creators/shows";
import { FEED_PATH, PATHS } from "@/lib/site";
import { Band } from "@/components/layout/band";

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
    <>
      <Band
        aside={latest && <ConsensusPicks gameweek={latest} />}
        title={latest ? `Creator calls: Gameweek ${latest.gameweek}${latest.lastSeason ? `, ${latest.seasonLabel}` : ""}` : "Creator calls"}
        crumb={
          latest && (
            <p>
              {latest.deadline.passed ? "Deadline was" : "Deadline"}{" "}
              <time dateTime={latest.deadline.time}>{latest.deadline.label}</time>
            </p>
          )
        }
        lead={
          latest ? (
            <>
              What {latest.calls.length} well-known FPL {latest.calls.length === 1 ? "manager" : "managers"}{" "}
              {latest.deadline.passed ? "said they were doing" : "say they're doing"} {latest.lastSeason ? "that gameweek" : `for Gameweek ${latest.gameweek}`}, taken from their
              free podcasts: {latest.finalCount} final {latest.finalCount === 1 ? "team" : "teams"}
              {latest.provisionalCount > 0 && <>, {latest.provisionalCount} still early thoughts</>}. Plans change up to
              the deadline, so early thoughts are a guide, not a team sheet.
            </>
          ) : (
            "What well-known FPL managers say they're doing before each deadline, taken from their free podcasts. Nothing has been captured yet: check back before the next deadline."
          )
        }
      />

      <div className="cr">
        {!latest && (
          <>
            <EmptyCard
              title="No creator calls yet."
              actions={
                <>
                  <IntentLink href={PATHS.briefing} className="btn btn-brand">
                    Deadline briefing
                  </IntentLink>
                  <a href={FEED_PATH} className="btn">
                    Get calls by RSS
                  </a>
                </>
              }
            >
              Calls are added as the podcasts come out, in the last four days before each deadline. Each one lists the transfers, the
              captain and any chip, and once the gameweek is over it is graded here.
            </EmptyCard>
            <Sec id="listening" title="Who we listen to" note="The free podcasts the calls are read from.">
              <ul className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
                {ACTIVE_CREATORS.map((creator) => (
                  <li key={creator.id} className="panel px-[18px] py-3.5">
                    <span className="block font-[650]">{creator.name}</span>
                    <span className="block text-sm text-subtle">{showName(creator.feedUrl) ?? "Podcast"}</span>
                  </li>
                ))}
              </ul>
            </Sec>
          </>
        )}
        {latest && (
          <>
            <Sec id="consensus" title="What most of them are doing" note="How many creators named each player, and the captaincy split among those who named a captain.">
              <ConsensusPanels gameweek={latest} />
            </Sec>
            <Sec
              id="calls"
              title="Each creator’s call"
              note={latest.missing.length > 0 && !latest.lastSeason ? `Final teams first. No clear call yet from ${latest.missing.join(", ")}.` : "Final teams first."}
            >
              <CallCards calls={latest.calls} />
            </Sec>
          </>
        )}

        {(graded || records.length > 0 || saidDid) && (
          <Sec id="results" title="How their calls did">
            {graded && <GradedPanel graded={graded} />}
            {records.length > 0 && <RecordsPanel records={records} />}
            {saidDid && (
              <p className="cr-note">
                Did they do what they said? {saidDid.total.asSaid} {saidDid.total.compared === 1 ? "call" : "calls"} matched
                the team fielded exactly, over {saidDid.gameweeks} {saidDid.gameweeks === 1 ? "gameweek" : "gameweeks"} so
                far.{" "}
                <Link href={`${PATHS.creatorTeams}#said-did-season`} prefetch={false} className={PROSE_LINK_CLASS}>
                  Each creator&apos;s record
                </Link>
              </p>
            )}
          </Sec>
        )}

        {earlier.length > 0 && (
          <Sec id="earlier" title="Earlier gameweeks">
            <div className="panel cr-card">
              <table aria-labelledby="earlier" className="cr-tblx cr-stack two cr-ear">
                <thead>
                  <tr>
                    <th scope="col">Gameweek</th>
                    <th scope="col">Creators</th>
                    <th scope="col">Top captain</th>
                    <th scope="col">Most bought</th>
                    <th scope="col">Most sold</th>
                  </tr>
                </thead>
                <tbody>
                  {earlier.map((gw) => (
                    <tr key={`${gw.season}-${gw.gameweek}`}>
                      <th scope="row">
                        {gw.seasonLabel} GW{gw.gameweek}
                      </th>
                      <td>{gw.creators}</td>
                      <td>{gw.topCaptain ?? "—"}</td>
                      <td>{gw.topBought ?? "—"}</td>
                      <td>{gw.topSold ?? "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Sec>
        )}

        <p className="cr-note">
          AI models read each creator&apos;s public podcast, and every call is checked against the episode before
          it&apos;s published; follow the Listen link to hear it in their own words. FPL Stats isn&apos;t affiliated with
          any of them.
        </p>
      </div>
    </>
  );
}
