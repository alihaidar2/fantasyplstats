import type { Metadata } from "next";
import { CountList } from "@/components/features/creators/creator-calls";
import { ChipsPanel, JumpList, RankChartPanel, TrendsPanel } from "@/components/features/creators/elite-trends";
import { GapList, ManagersTable, OwnershipShiftsPanel, OwnershipTable, SaidDidPanel, SeasonTable, TemplatePitch } from "@/components/features/creators/elite-teams";
import { CaptaincyPanel, SaidDidSeasonPanel } from "@/components/features/creators/elite-records";
import SquadVsElite from "@/components/features/creators/squad-vs-elite";
import { getCreatorCalls, getManagerTeams, getSnapshot } from "@/lib/data";
import { buildCaptaincyPage, buildSaidDidSeason } from "@/lib/elite-records";
import { buildEliteTrends } from "@/lib/elite-trends";
import { buildTeamsPage } from "@/lib/manager-pages";
import { creatorTeamsMetadata } from "@/lib/metadata";

const page = () => buildTeamsPage(getSnapshot(), getManagerTeams(), getCreatorCalls());

export function generateMetadata(): Metadata {
  return creatorTeamsMetadata(page() !== null);
}

const UPDATED = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Europe/London" });

// The real teams of well-known top managers after the deadline: who they own
// and captain beside overall ownership, what they bought and sold, how that has
// moved over the season, their chips, each manager's week and rank, and
// creators' calls beside what they did. The most useful sections come first
// and the long reference tables last, with a jump list under the heading. Without the teams
// file it is a short explanation (and noindex).
export default function EliteTeamsPage() {
  const teams = page();

  if (!teams) {
    return (
      <div>
        <h1 className="text-[22px] font-bold tracking-[-0.01em] md:text-2xl">Elite teams</h1>
        <p className="mt-1.5 max-w-prose text-sm leading-normal text-subtle">
          The real teams of well-known top FPL managers, after each deadline. Nothing has been fetched yet: check back
          after the next deadline.
        </p>
      </div>
    );
  }

  const captaincy = buildCaptaincyPage(getSnapshot(), getManagerTeams());
  const saidDidSeason = buildSaidDidSeason(getSnapshot(), getManagerTeams(), getCreatorCalls());
  const of = `of ${teams.managers}`;
  const trends = buildEliteTrends(getSnapshot(), getManagerTeams());
  // In page order. A section that isn't shown has no link.
  const sections: [id: string, label: string, shown: boolean][] = [
    ["captains", "This week", true],
    ["template", "Template team", teams.template !== null],
    ["your-squad", "Your squad", true],
    ["backed", "Against the crowd", true],
    ["trends", "Trends", Boolean(trends?.ownership)],
    ["shifts", "First movers", teams.shifts !== null],
    ["chips", "Chips", Boolean(trends?.chips.length)],
    ["managers", "Managers", true],
    [teams.saidDid.length > 0 ? "said-did" : "said-did-season", "Said and did", teams.saidDid.length > 0 || saidDidSeason !== null],
    ["ranks", "Ranks", Boolean(trends?.ranks)],
    ["season", "Season", teams.season.length > 0],
    ["captaincy", "Captaincy", captaincy !== null],
    ["ownership", "Ownership", true],
  ];
  return (
    // A linked heading stops below the phone's sticky bar.
    <div className="flex flex-col gap-3 md:gap-4 [&_h2]:scroll-mt-20 md:[&_h2]:scroll-mt-6">
      <div>
        <h1 className="text-[22px] font-bold tracking-[-0.01em] md:text-2xl">Elite teams: Gameweek {teams.gameweek}</h1>
        <p className="mt-1.5 max-w-prose text-sm leading-normal text-subtle">
          The real teams of {teams.managers} well-known top FPL managers this gameweek, from the FPL game itself: who
          they own and captain beside everyone else, and the transfers they made. Updated{" "}
          <time dateTime={teams.updated}>{UPDATED.format(new Date(teams.updated))} UK time</time>.
        </p>
        <JumpList links={sections.flatMap(([id, label, shown]) => (shown ? [{ id, label }] : []))} />
      </div>

      <div className="flex flex-wrap gap-3 md:gap-4">
        <CountList id="captains" title="Captains" players={teams.captains} of={of} empty="No captains yet." />
        <CountList id="most-bought" title="Most bought" players={teams.bought} of={`of ${teams.movers}`} empty="Nobody made a transfer." />
        <CountList id="most-sold" title="Most sold" players={teams.sold} of={`of ${teams.movers}`} empty="Nobody made a transfer." />
      </div>

      {teams.template && <TemplatePitch template={teams.template} managers={teams.managers} />}
      <SquadVsElite version={getSnapshot().generatedAt} elite={teams.ownership} />

      <div className="flex flex-wrap gap-3 md:gap-4">
        <GapList id="backed" title="Backed more than the crowd" note="Share of these managers who own them, against overall ownership." players={teams.backed} />
        <GapList id="avoided" title="Popular, but not here" note="Widely owned players few of these managers have." players={teams.avoided} />
      </div>

      {trends?.ownership && <TrendsPanel trends={trends.ownership} />}
      {teams.shifts && <OwnershipShiftsPanel shifts={teams.shifts} />}
      {trends && trends.chips.length > 0 && <ChipsPanel sections={trends.chips} />}
      <ManagersTable lines={teams.lines} />
      {teams.saidDid.length > 0 && <SaidDidPanel lines={teams.saidDid} gameweek={teams.gameweek} />}
      {saidDidSeason && <SaidDidSeasonPanel season={saidDidSeason} />}
      {trends?.ranks && <RankChartPanel chart={trends.ranks} />}
      {teams.season.length > 0 && <SeasonTable lines={teams.season} trendWeeks={teams.trendWeeks} />}
      {captaincy && <CaptaincyPanel captaincy={captaincy} />}
      <OwnershipTable players={teams.owned} managers={teams.managers} />

      <p className="max-w-prose text-xs leading-normal text-subtle">
        Teams are public in the FPL game once a deadline passes; follow a manager&apos;s name to see theirs there.
        &quot;In&quot; and &quot;out&quot; compare this week&apos;s squad with last week&apos;s, so a Wildcard shows
        every change. {teams.managers} managers is a small group: read the shares as a guide. FPL Stats isn&apos;t
        affiliated with any of them.
      </p>
    </div>
  );
}
