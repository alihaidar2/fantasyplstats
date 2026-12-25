import type { Metadata } from "next";
import Link from "next/link";
import { EmptyCard } from "@/components/common/empty-card";
import { PROSE_LINK_CLASS } from "@/components/common/styles";
import { Sec } from "@/components/features/creators/creators-ui";
import { GapList } from "@/components/features/creators/elite-teams";
import { JumpList } from "@/components/features/creators/elite-trends";
import SquadVsElite from "@/components/features/creators/squad-vs-elite";
import { EffectiveCard, GroupChips, GroupTable, GroupWeek } from "@/components/features/creators/top-managers";
import { Band } from "@/components/layout/band";
import { PROVEN_MIN_FINISHES } from "@/lib/creators/top-managers";
import { getManagerTeams, getSnapshot, getTopManagersPage } from "@/lib/data";
import { topManagersMetadata } from "@/lib/metadata";
import { seasonOf } from "@/lib/recap/context";
import { PATHS } from "@/lib/site";
import { nearDeadlines } from "@/lib/stats/saved-squad";

export function generateMetadata(): Metadata {
  return topManagersMetadata(getTopManagersPage() !== null);
}

const EVIDENCE_URL = "https://github.com/alihaidar2/fantasyplstats/blob/master/docs/top-managers-evidence.md";
const COUNTED = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Europe/London" });

const Crumb = () => (getManagerTeams() ? <Link href={PATHS.creatorTeams}>Elite teams</Link> : null);

// Two large groups of managers, counted and never named: "proven" ones with
// several top-10k finishes, and the current top 1,000. The band holds the
// players who matter most to the proven group; then the week's captains and
// transfers, where each group differs from everyone, chips, the full table,
// and whether any of it predicts points. Without counts it is a short
// explanation (and noindex). docs/top-managers.md.
export default function TopManagersPage() {
  const page = getTopManagersPage();
  if (!page) {
    return (
      <>
        <Band
          title="Top managers"
          crumb={<Crumb />}
          lead="What the top 1,000 FPL managers, and managers with several top-10k finishes, own, captain and buy as groups."
        />
        <EmptyCard
          title="No gameweek has been counted yet."
          actions={
            <Link href={PATHS.creatorTeams} className="btn">
              Elite teams
            </Link>
          }
        >
          Teams become public at each deadline, and are counted within a few hours of the next one.
        </EmptyCard>
      </>
    );
  }

  const { groups, scores } = page;
  const [first] = groups;
  const late = groups.find((g) => g.late);
  return (
    <>
      <Band
        long
        title={`Top managers: Gameweek ${page.gameweek}`}
        crumb={<Crumb />}
        lead={
          <>
            What two large groups own, captain and buy, beside everyone in the game. They are counted as groups: nobody
            is named or stored. Counted{" "}
            <time dateTime={page.captured}>{COUNTED.format(new Date(page.captured))} UK time</time>.
          </>
        }
        aside={<EffectiveCard top={page.top} of={`${first.teams.toLocaleString("en-GB")} ${first.short}`} />}
      >
        <dl className="cr-facts">
          {groups.map((g) => (
            <div key={g.id}>
              <dt>{g.title}</dt>
              <dd>{g.teams.toLocaleString("en-GB")}</dd>
              <dd>{g.id === "proven" ? `${PROVEN_MIN_FINISHES} or more top-10k finishes before this season` : "ranked highest in the game"}</dd>
            </div>
          ))}
        </dl>
        {scores && (
          <p className="lead">
            {`Gameweek ${scores.gameweek} average: ${scores.groups.map((g) => `${g.short} ${g.net.toFixed(1)}`).join(", ")}, everyone ${scores.everyone}.`}
          </p>
        )}
      </Band>

      <div className="cr">
        <JumpList
          links={[
            { id: "this-week", label: "This week" },
            { id: "your-squad", label: "Your squad" },
            { id: "crowd", label: "Against the crowd" },
            { id: "chips", label: "Chips" },
            { id: "ownership", label: "Who they own" },
            { id: "evidence", label: "Does copying them work?" },
          ]}
        />

        <Sec id="this-week" title="What they did this week" note="Teams as picked at the deadline, before automatic substitutions. Free Hit teams don't count as transfers: they are handed back next week.">
          {groups.map((g) => (
            <GroupWeek key={g.id} group={g} />
          ))}
        </Sec>

        <SquadVsElite
          season={seasonOf(getSnapshot())}
          version={getSnapshot().generatedAt}
          deadlines={nearDeadlines(getSnapshot().bootstrap.events)}
          title="Your squad against theirs"
          groups={groups.map((g) => ({ id: g.id, name: g.title, whose: g.id === "proven" ? "the proven managers' teams" : "the top 1,000's teams", ownership: g.ownership }))}
        />

        <Sec id="crowd" title="Where they differ from the crowd" note="Share of each group who own a player, beside everyone in the game.">
          <div className="cr-two">
            {groups.flatMap((g) => [
              <GapList key={`${g.id}-backed`} id={`${g.id}-backed`} title={`${g.title}: back more`} players={g.backed} managers={g.teams} />,
              <GapList key={`${g.id}-avoided`} id={`${g.id}-avoided`} title={`${g.title}: back less`} players={g.avoided} managers={g.teams} />,
            ])}
          </div>
        </Sec>

        <Sec id="chips" title="Chips they played" note={`Share of each group playing a chip in Gameweek ${page.gameweek}.`}>
          <GroupChips chips={page.chips} groups={groups} />
        </Sec>

        <Sec
          id="ownership"
          title="Who they own"
          note="Players at least 10% of either group, or of everyone, have. Effective ownership (Eff) is the share starting a player plus the share captaining him (a Triple Captain counts twice). Above 100% means that, on average, the group gets his points more than once, so not having him costs you ground when he scores."
        >
          <GroupTable rows={page.table} groups={groups} />
        </Sec>

        {/* The figures are from docs/top-managers-evidence.md: change them only with a new run of the test. */}
        <Sec id="evidence" title="Does copying them work?">
          <div className="panel cr-card">
            <div className="max-w-prose space-y-3 text-[15px] leading-normal text-fg2">
              <p>
                <b>Not shown so far.</b> We tested the proven managers on Gameweeks 5 to 16 of 2026/27, using only what
                was public before each deadline.
              </p>
              <ul className="list-disc space-y-2 pl-5">
                <li>
                  <b>Who they own leans the right way.</b> Between players alike in price, ownership, transfers and
                  expected points, one owned by 10 percentage points more of them scored 0.1 points more in the next
                  gameweek and 0.8 more over five. That rests on a few players, and is within the margin of error once
                  that is counted.
                </li>
                <li>
                  <b>Who they buy says nothing extra.</b> Their five most-bought players weren&apos;t shown
                  to do better than the crowd&apos;s five.
                </li>
                <li>
                  <b>Forecasts didn&apos;t improve</b> when either was added to them.
                </li>
              </ul>
              <p>
                So these figures are here to show what good managers do. They don&apos;t change the site&apos;s transfer
                ideas or expected points.{" "}
                <a href={EVIDENCE_URL} rel="noopener" className={PROSE_LINK_CLASS}>
                  Read the full test
                </a>
                .
              </p>
            </div>
          </div>
        </Sec>

        <p className="cr-note">
          {`The proven managers are the ones with ${PROVEN_MIN_FINISHES} or more finishes in the top 10,000 among the first teams registered this season, so how they are doing now plays no part in who is counted. The top 1,000 are there because their picks have scored well this season. `}
          {late && `For Gameweek ${page.gameweek} their ranks were read after it was played, so their picks look better than they will in a gameweek counted at its deadline. `}
          Only the counts are kept: no names, team names or team numbers. For managers you can name, see{" "}
          <Link href={PATHS.creatorTeams} prefetch={false} className={PROSE_LINK_CLASS}>
            Elite teams
          </Link>
          .
        </p>
      </div>
    </>
  );
}
