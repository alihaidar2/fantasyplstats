import type { Metadata } from "next";
import {
  ChipsPanel,
  EliteMovesPanel,
  ExpectedAndPrices,
  FixturesPanel,
  HOME_LIST,
  HomeHeader,
  KpiTiles,
  LiveHeader,
  RecapPanel,
  SECTION,
  SectionHead,
  ToolsPanel,
  TransfersPanel,
} from "@/components/features/home/home-dashboard";
import { ZoneScript } from "@/components/common/local-time";
import { AboutSite } from "@/components/features/home/about-site";
import { HomeOrder } from "@/components/features/home/home-order";
import { LiveTop, TopFigures, TopSquad } from "@/components/features/home/live-top";
import { ScoresPanel } from "@/components/features/home/scores-panel";
import { HomeSquad } from "@/components/features/squad/home-squad";
import { SquadLine } from "@/components/features/squad/squad-line";
import { squadScript } from "@/components/features/tools/planner-storage";
import { JsonLd } from "@/components/common/json-ld";
import { getCreatorCalls, getManagerTeams, getRecaps, getSnapshot } from "@/lib/data";
import { availabilityOf } from "@/lib/fpl/transforms";
import { buildHomePage, playerKits } from "@/lib/home";
import { buildHomeLive } from "@/lib/home-live";
import { buildTeamsPage, eliteMoves } from "@/lib/manager-pages";
import { homeMetadata } from "@/lib/metadata";
import { nextProjections, projectionRows } from "@/lib/projection-pages";
import { websiteJsonLd } from "@/lib/structured-data";
import { seasonOf } from "@/lib/recap/context";
import { openKickoffs } from "@/lib/stats/live-feed";
import { builtMatchIds } from "@/lib/stats/matches";
import { nearDeadlines } from "@/lib/stats/saved-squad";
import { scoresGameweek, scoreTiles } from "@/lib/stats/score-tiles";
import { cn } from "@/lib/utils";

export const metadata: Metadata = homeMetadata;

// The gameweek at a glance. The band says where the gameweek is, with its top
// scorers and the countdown to the next deadline; the figure strip overlaps
// it. While a gameweek is on (or close), its scores follow, live during the
// matches. Then the latest AI recap as "The story of the week", the most
// transferred-in players, the easiest fixtures, the highest expected points
// beside the price moves, the chips
// played beside the elite managers' moves, and the tools. A visitor with no
// saved squad gets the tools before the recap (HomeOrder). With no recap
// published yet the story is left out and the rest stays; the elite moves
// need the tracked managers' teams; before the season starts the page opens
// on the next deadline.
export default function Home() {
  const snapshot = getSnapshot();
  const { latest, gameweek, thisWeek } = buildHomePage(snapshot, getRecaps());
  const elite = eliteMoves(buildTeamsPage(snapshot, getManagerTeams(), getCreatorCalls()));
  const { deadline } = thisWeek;
  const { bootstrap, fixtures, generatedAt } = snapshot;
  const scores = scoresGameweek(bootstrap.events, fixtures, Date.parse(generatedAt));
  const clubs = Object.fromEntries(bootstrap.teams.map((t) => [t.id, t.short_name]));
  const projections = nextProjections(snapshot);
  const players = new Map(bootstrap.elements.map((e) => [e.id, e]));
  const expected = (projections ? projectionRows(snapshot, projections, HOME_LIST) : []).map((p) => ({ ...p, availability: availabilityOf(players.get(p.id)!) }));
  const season = seasonOf(snapshot);
  const built = { season, at: generatedAt };

  // While a gameweek is on, or close, the top follows it; otherwise it is the settled gameweek's.
  const live = buildHomeLive(snapshot, gameweek);
  const settled = live?.built ? null : gameweek;
  const deadlines = live ? live.deadlines.map((d) => d.time) : deadline ? [deadline.time] : [];
  // The next gameweek too: its first match can kick off before the site is built again.
  const aboutNow = scores === null ? [] : [scores, scores + 1];
  const scorePanel = scores !== null && (
    <ScoresPanel
      season={season}
      className={SECTION}
      gameweek={scores}
      tiles={scoreTiles(fixtures, scores, clubs, builtMatchIds(snapshot, [scores]), season)}
      clubs={clubs}
      builtAt={generatedAt}
      matchPages={builtMatchIds(snapshot, aboutNow)}
    />
  );
  // About the next gameweek, so there is none after the last.
  const squad = deadline && (
    <>
      <HomeSquad title={live?.built ? `Your squad for Gameweek ${deadline.gameweek}` : undefined} season={season} version={generatedAt} deadlines={nearDeadlines(bootstrap.events)} className={live?.built ? "mt-3 md:mt-[18px]" : "mt-6 md:mt-8"} />
      <SquadLine gives={live?.built ? "your squad's points as they come in" : "how your players are placed for the next deadline"} className="mt-5 md:mt-6" />
    </>
  );

  const tools = <ToolsPanel deadline={deadline} />;
  const story = (
    <>
      {latest && <RecapPanel latest={latest} during={Boolean(live?.built)} />}
      <TransfersPanel players={thisWeek.mostTransferredIn} data={thisWeek} built={built} />
      <section aria-labelledby="plan" className={SECTION}>
        <SectionHead
          id="plan"
          title={deadline ? `Plan for Gameweek ${deadline.gameweek}` : "Fixtures and prices"}
          note={expected.length > 0 ? "Kind runs, expected points and price moves" : deadline ? "Who has a kind run, and whose price just moved" : "Whose price just moved"}
        />
        <div className="grid gap-3 md:gap-[18px]">
          <FixturesPanel data={thisWeek} />
          <ExpectedAndPrices rows={expected} gameweek={projections?.gameweek ?? null} data={thisWeek} built={built} />
        </div>
      </section>
      {(gameweek || elite) && (
        <section aria-labelledby="managers" className={SECTION}>
          <SectionHead id="managers" title="How managers played it" note={gameweek ? `Gameweek ${gameweek.gameweek}` : undefined} />
          <div className={cn("grid gap-3 md:gap-[18px]", gameweek && elite && "lg:grid-cols-2")}>
            {gameweek && <ChipsPanel gameweek={gameweek} wide={!elite} />}
            {elite && <EliteMovesPanel moves={elite} kits={playerKits(snapshot.bootstrap)} />}
          </div>
        </section>
      )}
    </>
  );

  return (
    <>
      <JsonLd data={websiteJsonLd()} />
      {deadlines.length > 0 && <ZoneScript deadlines={deadlines} />}
      {/* A saved squad's cards hold their room before the first paint. */}
      {(deadline || live?.built) && <script dangerouslySetInnerHTML={{ __html: squadScript(season) }} />}
      <LiveTop live={live} season={season} builtAt={generatedAt} kickoffs={openKickoffs(fixtures, aboutNow)} clubs={clubs}>
        {live ? (
          <>
            <LiveHeader settled={settled} />
            <TopFigures settled={settled && <KpiTiles gameweek={settled} />} />
          </>
        ) : (
          <>
            <HomeHeader gameweek={gameweek} deadline={deadline} />
            {gameweek && <KpiTiles gameweek={gameweek} />}
          </>
        )}
        {/* While a gameweek is on its scores come first, then what they are worth to a saved squad. */}
        {!live?.built && squad}
        {scorePanel}
        {live?.built && (
          <>
            <TopSquad season={season} version={generatedAt} deadlines={nearDeadlines(bootstrap.events)} className="mt-6 md:mt-8" />
            {squad}
          </>
        )}
      </LiveTop>
      {deadline ? (
        <HomeOrder season={season} tools={tools} end={<AboutSite />}>
          {story}
        </HomeOrder>
      ) : (
        // No more teams to get ready this season.
        <>
          {story}
          {tools}
          <AboutSite />
        </>
      )}
    </>
  );
}
