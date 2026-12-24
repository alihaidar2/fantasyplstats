import type { Metadata } from "next";
import Link from "next/link";
import { CountList } from "@/components/features/creators/creator-calls";
import { Pitch, posClass, Sec, Tile } from "@/components/features/creators/creators-ui";
import { ChipsPanel, JumpList, RankChartPanel, TrendsPanel } from "@/components/features/creators/elite-trends";
import { GapList, ManagerCards, OwnershipShiftsPanel, OwnershipTable, SaidDidCards, SeasonTable } from "@/components/features/creators/elite-teams";
import { CaptaincyPanel, SaidDidSeasonPanel } from "@/components/features/creators/elite-records";
import SquadVsElite from "@/components/features/creators/squad-vs-elite";
import { getCreatorCalls, getManagerTeams, getSnapshot, getTopManagersPage } from "@/lib/data";
import { buildCaptaincyPage, buildSaidDidSeason } from "@/lib/elite-records";
import { buildEliteTrends } from "@/lib/elite-trends";
import { buildTeamsPage } from "@/lib/manager-pages";
import { playerKits } from "@/lib/creator-pages";
import { creatorTeamsMetadata } from "@/lib/metadata";
import { seasonOf } from "@/lib/recap/context";
import { PATHS, playerPath } from "@/lib/site";
import { nearDeadlines } from "@/lib/stats/saved-squad";
import { Band } from "@/components/layout/band";
import { EmptyCard } from "@/components/common/empty-card";
import { IntentLink } from "@/components/common/intent-link";
import { buildTemplateTeam, type HubPlayer } from "@/lib/stats/players-hub";

const page = () => buildTeamsPage(getSnapshot(), getManagerTeams(), getCreatorCalls());

export function generateMetadata(): Metadata {
  return creatorTeamsMetadata(page() !== null);
}

const UPDATED = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Europe/London" });

// The real teams of well-known top managers after the deadline. The band holds
// the page's one main thing: the squad they own most, as shirts on a pitch,
// beside the title, the top captain and the key counts. Then what they did
// this week, the visitor's own squad against theirs, where they differ from
// the crowd, how ownership has moved, chips, each manager's week and rank,
// creators' calls beside what they did, and the long reference tables last,
// with a jump list under the band. Without the teams file it is a short
// explanation (and noindex).
export default function EliteTeamsPage() {
  const teams = page();

  if (!teams) {
    // Until there are elite teams, the pitch holds the whole game's most-owned squad, and says so.
    const template = buildTemplateTeam(getSnapshot().bootstrap);
    const kits = playerKits(getSnapshot());
    const pitchPlayer = (p: HubPlayer) => ({
      name: p.name,
      path: playerPath(p),
      ...kits(p.id),
      count: Math.round(p.ownership),
      captain: p.id === template?.captain?.id,
    });
    return (
      <>
        <Band
          title="Elite teams"
          lead="The real teams of well-known top FPL managers, after each deadline. Nothing has been fetched yet: check back after the next deadline."
          aside={
            template && (
              <>
              <p className="mb-2.5 text-[15px] font-[650]">Meanwhile, the whole game&apos;s template team</p>
              <Pitch
                id="template"
                title="The whole game's template team"
                lines={template.lines.map((line) => ({ label: line.label, players: line.players.map(pitchPlayer) }))}
                bench={template.bench.map(pitchPlayer)}
                formation={template.formation}
                of={100}
                mark="most captained"
                note="Not the elite's: this is the squad all FPL managers own most between them, with how many in every 100 own each player. The elite's own takes its place here."
              />
              </>
            )
          }
        />
        <EmptyCard
          title="No elite teams yet."
          actions={
            <>
              <IntentLink href={PATHS.template} className="btn">
                Template team
              </IntentLink>
              <IntentLink href={PATHS.planner} className="btn">
                Squad planner
              </IntentLink>
            </>
          }
        >
          Once a deadline passes, this page shows who these managers own and captain beside everyone else, the transfers they made, and
          how your own squad compares.
        </EmptyCard>
      </>
    );
  }

  const captaincy = buildCaptaincyPage(getSnapshot(), getManagerTeams());
  const saidDidSeason = buildSaidDidSeason(getSnapshot(), getManagerTeams(), getCreatorCalls());
  const of = `of ${teams.managers}`;
  const trends = buildEliteTrends(getSnapshot(), getManagerTeams());
  const { template } = teams;
  const captain = teams.captains[0];
  const saidDid = teams.saidDid.length > 0 || saidDidSeason !== null;
  // In page order. A section that isn't shown has no link. The template team is the band itself.
  const sections: [id: string, label: string, shown: boolean][] = [
    ["this-week", "This week", true],
    ["your-squad", "Your squad", true],
    ["backed", "Against the crowd", true],
    ["trends", "Trends", Boolean(trends?.ownership)],
    ["shifts", "First movers", teams.shifts !== null],
    ["chips", "Chips", Boolean(trends?.chips.length)],
    ["managers", "Managers", true],
    ["said-did", "Said and did", saidDid],
    ["ranks", "Ranks", Boolean(trends?.ranks)],
    ["season", "Season", teams.season.length > 0],
    ["captaincy", "Captaincy", captaincy !== null],
    ["ownership", "Who they own", true],
  ];
  return (
    <>
      <Band
        long
        title={`Elite teams: Gameweek ${teams.gameweek}`}
        lead={
          <>
            The real teams of {teams.managers} well-known top FPL managers in Gameweek {teams.gameweek}, from the FPL game itself: who
            they own and captain beside everyone else, and the transfers they made. Updated{" "}
            <time dateTime={teams.updated}>{UPDATED.format(new Date(teams.updated))} UK time</time>.
          </>
        }
        aside={
          template && (
            <Pitch
              id="template"
              title="Their template team"
              lines={template.lines}
              bench={template.bench}
              formation={template.formation}
              of={teams.managers}
              mark="most captained"
              note={`The valid squad (2 goalkeepers, 5 defenders, 5 midfielders, 3 forwards, at most 3 from a club) these managers own most between them, with how many of the ${teams.managers} have each player. C is their most-captained player.`}
            />
          )
        }
      >
        <div className="actions">
          <a href="#your-squad" className="btn btn-brand">
            Compare my squad
          </a>
          {getTopManagersPage() && (
            <Link href={PATHS.topManagers} prefetch={false} className="btn">
              The top 1,000 as a group
            </Link>
          )}
        </div>
        {captain && (
          <p className={`panel cr-call ${posClass(captain) ?? ""}`}>
            <Tile player={captain} />
            <span>
              <b>{`${captain.count} ${of} captained ${captain.name}`}</b>
              <span className="bar">
                <span style={{ width: `${captain.percent}%` }} />
              </span>
            </span>
          </p>
        )}
        <dl className="cr-facts">
          <div>
            <dt>Managers tracked</dt>
            <dd>{teams.managers}</dd>
            <dd>their real teams, from the FPL game</dd>
          </div>
          {template && (
            <div>
              <dt>Template squad</dt>
              <dd>{template.cost}</dd>
              <dd>{template.formation}, at today&apos;s prices</dd>
            </div>
          )}
        </dl>
      </Band>

      <div className="cr">
        <JumpList links={sections.flatMap(([id, label, shown]) => (shown ? [{ id, label }] : []))} />

        <Sec id="this-week" title="What they did this week" note={`Captains and transfers for Gameweek ${teams.gameweek}, by the ${teams.managers} managers.`}>
          <div className="cr-three">
            <CountList id="captains" title="Captains" players={teams.captains} of={of} empty="No captains yet." />
            <CountList id="most-bought" title="Most bought" sign={1} players={teams.bought} of={`of ${teams.movers}`} empty="Nobody made a transfer." />
            <CountList id="most-sold" title="Most sold" sign={-1} players={teams.sold} of={`of ${teams.movers}`} empty="Nobody made a transfer." />
          </div>
        </Sec>

        <SquadVsElite
          season={seasonOf(getSnapshot())}
          version={getSnapshot().generatedAt}
          deadlines={nearDeadlines(getSnapshot().bootstrap.events)}
          title={`Your squad against these ${teams.managers}`}
          groups={[{ id: "elite", name: "These managers", whose: "these teams", ownership: teams.ownership }]}
        />

        <Sec id="backed" title="Where they differ from the crowd" note="Share of these managers who own a player, beside everyone in the game.">
          <div className="cr-two">
            <GapList id="backed-more" title="They back, the crowd doesn’t" players={teams.backed} managers={teams.managers} />
            <GapList id="avoided" title="Popular, but not here" players={teams.avoided} managers={teams.managers} />
          </div>
        </Sec>

        {trends?.ownership && <TrendsPanel trends={trends.ownership} />}

        {teams.shifts && (
          <Sec
            id="shifts"
            title={`Moving in and out, GW${teams.shifts.from} to GW${teams.shifts.to}`}
            note={`How many of these managers own a player now against Gameweek ${teams.shifts.from}. "First" is who has held them longest without selling. A Free Hit team is handed back after a week, so it counts as the squad they held before it.`}
          >
            <OwnershipShiftsPanel shifts={teams.shifts} />
          </Sec>
        )}

        {trends && trends.chips.length > 0 && <ChipsPanel sections={trends.chips} />}

        <Sec id="managers" title="Each manager’s week" note="Best overall rank first. Follow a name for their team and season.">
          <ManagerCards lines={teams.lines} />
        </Sec>

        {saidDid && (
          <Sec
            id="said-did"
            title={`Said and did, Gameweek ${teams.gameweek}`}
            note="What creators said on their podcasts beside the team they fielded. Early thoughts often change before the deadline: that is what they are for."
          >
            {teams.saidDid.length > 0 && <SaidDidCards lines={teams.saidDid} />}
            {saidDidSeason && <SaidDidSeasonPanel season={saidDidSeason} />}
          </Sec>
        )}

        {trends?.ranks && <RankChartPanel chart={trends.ranks} />}

        {teams.season.length > 0 && (
          <Sec id="season" title="The season so far" note="Best overall rank first.">
            <SeasonTable lines={teams.season} trendWeeks={teams.trendWeeks} />
          </Sec>
        )}

        {captaincy && <CaptaincyPanel captaincy={captaincy} />}

        <Sec id="ownership" title="Who they own" note={`Every player at least two of the ${teams.managers} have, beside everyone in the game.`}>
          <OwnershipTable players={teams.owned} managers={teams.managers} />
        </Sec>

        <p className="cr-note">
          Teams are public in the FPL game once a deadline passes; follow a manager&apos;s name to see theirs there.
          &quot;In&quot; and &quot;out&quot; compare this week&apos;s squad with last week&apos;s, so a Wildcard shows
          every change. {teams.managers} managers is a small group: read the shares as a guide. FPL Stats isn&apos;t
          affiliated with any of them.
        </p>
      </div>
    </>
  );
}
