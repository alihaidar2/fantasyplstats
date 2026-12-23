import SiteNav, { type NavDeadline } from "@/components/layout/site-nav";
import { getCreatorCalls, getManagerTeams, getOpinions, getRecaps, getSnapshot, getTopManagersPage } from "@/lib/data";
import { teamsOfTheWeek } from "@/lib/fpl";
import { nextDeadline } from "@/lib/home";
import { buildTeamsPage } from "@/lib/manager-pages";
import type { NavGameweeks } from "@/lib/nav";
import { seasonOf } from "@/lib/recap/context";
import { startedGameweeks } from "@/lib/stats/matches";

/** The two gameweek pages the menu links to, and whether there are recaps and creator calls; only these go to the client. */
function navGameweeks(): NavGameweeks {
  const snapshot = getSnapshot();
  return {
    season: seasonOf(snapshot),
    latest: startedGameweeks(snapshot.bootstrap.events, snapshot.fixtures).at(-1) ?? null,
    teamOfTheWeek: teamsOfTheWeek(snapshot).at(-1)?.gameweek ?? null,
    recaps: getRecaps().length > 0,
    creators: getCreatorCalls().length > 0,
    teams: buildTeamsPage(snapshot, getManagerTeams()) !== null,
    topManagers: getTopManagersPage() !== null,
    opinions: getOpinions() !== null,
  };
}

/** The top bar and the phone's tab bar, with the data they need from the snapshot. */
export default function Header() {
  const deadline: NavDeadline | null = nextDeadline(getSnapshot().bootstrap.events);
  return <SiteNav gameweeks={navGameweeks()} deadline={deadline} />;
}
