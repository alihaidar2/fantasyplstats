import type { Metadata } from "next";
import Link from "next/link";
import { LeadersBoard } from "@/components/features/leaders/leaders-board";
import { formatNumber } from "@/components/features/players/player-format";
import { BandFigures, EmptyState, HubPage, Section } from "@/components/features/players-hub/hub-ui";
import { PROSE_LINK_CLASS } from "@/components/common/styles";
import { getSnapshot } from "@/lib/data";
import { formatUpdatedAt } from "@/lib/fpl";
import { pageMetadata } from "@/lib/metadata";
import { PATHS } from "@/lib/site";
import { buildLeaders, DEFAULT_LEADERS_VIEW, leadersOf, type LeadersData, type LeaderStat } from "@/lib/stats/leaders";

export const metadata: Metadata = pageMetadata({
  title: "FPL season leaders: points, goals, assists, xG, clean sheets and more",
  description:
    "Who leads the Premier League and Fantasy Premier League this season: points, goals, assists, expected goals, clean sheets, defensive contributions, saves, bonus and minutes, in total, per 90 or over the last five gameweeks.",
  path: PATHS.leaders,
});

const IN_BAND: readonly [LeaderStat, string][] = [
  ["points", "Points"],
  ["goals", "Goals"],
  ["assists", "Assists"],
];

/** The band's main thing: who leads the three lists people ask about first. */
function TopThree({ data }: Readonly<{ data: LeadersData }>) {
  return (
    <BandFigures
      label="Leading the season"
      figures={IN_BAND.flatMap(([stat, label]) => {
        const { leaders, more } = leadersOf(data, stat, DEFAULT_LEADERS_VIEW, 1);
        const [first] = leaders;
        return first ? [{ label, value: formatNumber(first.value), note: more ? `${first.row[1]} and ${more} more` : `${first.row[1]}, ${data.clubs[first.row[2]]}`, href: `#l-${stat}` }] : [];
      })}
    />
  );
}

// The season's leaders at a glance. src/lib/stats/leaders.ts packs the
// players and ranks them, here for the HTML and in the browser for the view
// chosen; the players table has everyone's figures.
export default function LeadersPage() {
  const snapshot = getSnapshot();
  const data = buildLeaders(snapshot);
  return (
    <HubPage
      path={PATHS.leaders}
      title="Season leaders"
      intro={<p>Who has the most of everything FPL counts: over the season or lately, in total or per 90 minutes, by position.</p>}
      note={
        <>
          As of <time dateTime={snapshot.generatedAt}>{formatUpdatedAt(snapshot.generatedAt)}</time>.
        </>
      }
      aside={data && <TopThree data={data} />}
    >
      {!data ? (
        <EmptyState title="No leaders yet.">
          <p>The lists start with the season&apos;s first match.</p>
        </EmptyState>
      ) : (
        <>
          <LeadersBoard data={data} />
          <Section id="reading" title="Reading the lists">
            <div className="max-w-prose space-y-2 text-[15px] leading-normal text-fg2">
              <p>
                Level players share a place, marked with =. Among them, the one with fewer minutes comes first. Players who have since left the league keep their place.
              </p>
              <p>
                Expected goals (xG) add up how often shots like a player&apos;s are scored. Goals above or below it say how his finishing has gone so far, not how it will go.
              </p>
              <p>
                Per 90 lists need half the minutes of the gameweeks they cover, and at least one full match, so that one short cameo can&apos;t lead them. The{" "}
                <Link href={PATHS.value} prefetch={false} className={PROSE_LINK_CLASS}>
                  value rankings
                </Link>{" "}
                use the same rule and compare points, xGI and form with price, position by position.
              </p>
            </div>
          </Section>
        </>
      )}
    </HubPage>
  );
}
