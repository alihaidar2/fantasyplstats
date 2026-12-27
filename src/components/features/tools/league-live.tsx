"use client";

// The Mini-league hub from a deadline to the gameweek's last match: the league
// re-ranked as points come in, who to cheer for among the players still to
// play, and a picture of both for the group chat. The rules are in
// src/lib/stats/league-live.ts and auto-subs.ts; this follows the page's one
// live feed (useLive) and makes no request of its own.

import * as React from "react";
import { LiveLine } from "@/components/features/live/live-age";
import { useLive } from "@/components/features/live/use-live";
import { gameweekFacts, type GameweekFacts } from "@/lib/stats/auto-subs";
import { cheerFor, cheerSubject, liveLeague, placeWords, swingWords, type Cheer, type CheerLine, type CheerRole, type LeagueSeasons, type LiveLeague, type LiveRow } from "@/lib/stats/league-live";
import { projectedPoints } from "@/lib/stats/live";
import { unpackLiveFeed, type LiveFeed } from "@/lib/stats/live-feed";
import type { LiveState } from "@/lib/stats/live-poller";
import type { RivalsAnswer } from "@/lib/stats/rivals";
import { drawnName } from "@/lib/stats/season-card";
import type { PositionId } from "@/lib/stats/tools";
import { CheerPicture } from "./cheer-picture";
import { CHIP_LABELS, nameOf, number, Player, plural, STACK, type LeagueData } from "./league-ui";
import { PlannerShirt } from "./planner-shirt";

// The example has its own made-up gameweek and asks for nothing.
const QUIET = { kickoffs: [] };

export type SeasonStatus = "loading" | "error" | "ready";

export interface HubLive {
  /**
   * - loading: no answer yet.
   * - missed: the feed can't be read.
   * - behind: the feed is still on an earlier gameweek than the teams, as it can be for a while after a deadline.
   * - moved: the feed is on a later gameweek than the teams.
   * - ready: `league`, `cheer` and `facts` are there.
   */
  status: "loading" | "missed" | "behind" | "moved" | "ready";
  league: LiveLeague | null;
  cheer: Cheer | null;
  facts: GameweekFacts | null;
  state: LiveState;
  /** From the deadline until every match is at full time and confirmed: the table and who to cheer for go above everything else. */
  top: boolean;
  /** A player's position and club (FPL's id), as the rules take them. */
  position: (id: number) => PositionId | undefined;
  club: (id: number) => number | undefined;
}

/**
 * The hub's one follower of the live feed. `example` is a made-up feed that takes its place. The page has no
 * points of its own, so it asks even with nothing on, until the feed is about the teams' gameweek; `kickoffs`
 * (openKickoffs) are why a tab left open over a deadline asks again and finds the next one.
 */
export function useHubLive(answer: RivalsAnswer, data: LeagueData, seasons: LeagueSeasons | null, kickoffs: readonly number[], example: LiveFeed | null | undefined): HubLive {
  const state = useLive(example ? QUIET : { kickoffs, always: true, gameweek: answer.gameweek }, data.season);
  const made = React.useMemo(() => (example ? unpackLiveFeed(example) : null), [example]);
  const feed = made ?? state.data;
  const current = feed?.live.gameweek === answer.gameweek ? feed : null;
  const { position, club } = React.useMemo(() => ({ position: (id: number) => data.byId.get(id)?.position, club: (id: number) => data.byId.get(id)?.teamId }), [data]);
  const worked = React.useMemo(() => {
    if (!current) return null;
    const facts = gameweekFacts(current, club);
    const league = liveLeague(answer, projectedPoints(current), facts, position, seasons);
    return { facts, league, cheer: cheerFor(answer, facts, position, club, { league }) };
  }, [current, answer, position, club, seasons]);
  // Before the first kick-off too: the teams are known, and who to cheer for with them.
  if (worked) return { status: "ready", ...worked, state, top: worked.facts.inPlay || !worked.facts.over, position, club };
  const status = feed && feed.live.gameweek > answer.gameweek ? "moved" : state.status === "failing" ? "missed" : feed ? "behind" : "loading";
  return { status, league: null, cheer: null, facts: null, state, top: false, position, club };
}

const GRID = "grid grid-cols-[30px_minmax(0,1fr)_34px_40px_58px] items-center gap-x-2.5 tabular-nums max-[359px]:grid-cols-[20px_minmax(0,1fr)_26px_28px_44px] max-[359px]:gap-x-2";

function Moved({ moved }: Readonly<{ moved: number | null }>) {
  if (moved === null || moved === 0) return null;
  const up = moved > 0;
  return (
    <span className={`block text-xs leading-none font-[650] ${up ? "text-brand" : "text-danger"}`}>
      <span aria-hidden>
        {up ? "▲" : "▼"}
        {Math.abs(moved)}
      </span>
      <span className="sr-only">
        , {up ? "up" : "down"} {plural(Math.abs(moved), "place")} this gameweek.
      </span>
    </span>
  );
}

const Projected = () => <span className="mr-0.5 rounded-full bg-sunk px-2 py-0.5 text-xs font-[650] text-fg2">Projected</span>;

function Row({ row, data, started }: Readonly<{ row: LiveRow; data: LeagueData; started: boolean }>) {
  const { captain, armband } = row;
  const letter = captain ? (captain.vice ? "V" : captain.times >= 3 ? "TC" : "C") : "";
  const changes = [
    ...row.subs.map((s) => `${nameOf(data, s.in)} on for ${nameOf(data, s.out)}${s.waiting ? ", if he plays" : ""}`),
    ...(armband ? [armband.to === null ? "neither captain played, so nobody's points are doubled" : `armband to ${nameOf(data, armband.to)}${armband.waiting ? ", if he plays" : ""}`] : []),
  ];
  return (
    <li className={`${GRID} min-h-[62px] border-b border-row-line py-2 text-[15px] ${row.yours ? "-mx-2.5 rounded-2xl border-transparent bg-nav-active px-2.5" : ""}`}>
      <span className="text-center">
        <span className="sr-only">Place </span>
        <span className={`block leading-tight ${row.place === null ? "text-subtle" : "font-[650]"}`}>{row.place ?? "–"}</span>
        <Moved moved={row.moved} />
      </span>
      <span className="min-w-0">
        <span className="flex items-center gap-2 max-[359px]:flex-wrap max-[359px]:gap-y-0.5">
          <span className="line-clamp-2 min-w-0 font-[650] wrap-anywhere">{row.team}</span>
          {row.yours && <span className="chip chip-plain flex-none bg-panel">You</span>}
        </span>
        <span className="block text-sm leading-snug text-subtle">
          {captain ? `${nameOf(data, captain.id)} (${letter})${started ? ` ${captain.points}` : ""}` : "No captain played"}
          {row.chip && `, ${CHIP_LABELS[row.chip] ?? row.chip}`}
          {row.cost > 0 && `, ${row.cost}-point hit`}
        </span>
      </span>
      <span className="text-right text-subtle">
        {row.left}
        <span className="sr-only"> still to play.</span>
      </span>
      <span className="text-right">
        {started ? row.points : <span className="text-subtle">–</span>}
        <span className="sr-only"> points this gameweek.</span>
      </span>
      <span className="text-right text-[17px] font-[800]">
        {row.total !== null ? number(row.total) : <span className="font-normal text-subtle">–</span>}
        <span className="sr-only">{row.total !== null ? " in total." : " No season total."}</span>
      </span>
      {/* Under the whole row, not in the team's column: that is about 50 px wide on the smallest phones. */}
      {changes.length > 0 && (
        <span className="col-start-2 -col-end-1 mt-1 text-sm leading-snug text-fg2">
          <Projected />
          <span className="sr-only">: </span> {changes.join("; ")}
        </span>
      )}
    </li>
  );
}

/** The rows while the first answer is on its way: the same teams at the same height, without figures. */
function Waiting({ answer }: Readonly<{ answer: RivalsAnswer }>) {
  return (
    <>
      {[answer.you, ...answer.rivals]
        .sort((a, b) => a.rank - b.rank)
        .map((t) => (
          <li key={t.entry} className={`${GRID} min-h-[62px] border-b border-row-line py-2 text-[15px]`}>
            <span />
            <span className="truncate font-[650]">{t.team}</span>
            <span className="col-span-3 text-right text-subtle">–</span>
          </li>
        ))}
    </>
  );
}

function LiveTable({
  live,
  answer,
  data,
  seasonStatus,
  example,
  rereads,
}: Readonly<{ live: HubLive; answer: RivalsAnswer; data: LeagueData; seasonStatus: SeasonStatus; example: boolean; rereads: boolean }>) {
  const { league, facts, state } = live;
  const started = facts ? facts.inPlay || facts.over : false;
  const compared = answer.rivals.length + 1;
  return (
    <section aria-labelledby="live-table" className="panel min-w-0 p-[18px] md:p-6">
      <h3 id="live-table" className="kicker">
        {started && live.top ? "Live table" : `Gameweek ${answer.gameweek} table`}
      </h3>
      <p className="mt-1.5 text-sm leading-normal text-subtle">
        {example ? (
          <>
            <span className="pill mr-2">Example</span>A gameweek half played, with made-up points.
          </>
        ) : live.status === "ready" && state.feed ? (
          <LiveLine state={state} builtAt={new Date(state.feed.fetchedAt).toISOString()} />
        ) : live.status === "moved" ? (
          `Gameweek ${answer.gameweek + 1}'s deadline has passed, and these are still Gameweek ${answer.gameweek}'s teams. FPL shows everyone's new team a while after a deadline: ${
            rereads ? "this page reads them again every couple of minutes" : "reload the page in a while to see them"
          }.`
        ) : live.status === "behind" ? (
          `The points for Gameweek ${answer.gameweek} aren't in yet. This page keeps checking.`
        ) : live.status === "missed" ? (
          "The gameweek's points can't be read right now. The rest of the page still works."
        ) : (
          "Loading the points…"
        )}
      </p>
      {(live.status === "ready" || live.status === "loading") && (
        <>
          <div aria-hidden className={`${GRID} mt-3.5 border-b border-row-line pb-1.5 text-xs font-[650] text-subtle`}>
            <span className="text-center">#</span>
            <span>Team and captain</span>
            <span className="text-right">Left</span>
            <span className="text-right">GW</span>
            <span className="text-right">Total</span>
          </div>
          <ol>{league ? league.rows.map((r) => <Row key={r.entry} row={r} data={data} started={started} />) : <Waiting answer={answer} />}</ol>
        </>
      )}
      {league && facts && (
        <div className="mt-3 flex max-w-prose flex-col gap-2 text-sm leading-normal text-subtle">
          {!league.totals && (
            <p>
              {seasonStatus === "loading"
                ? "Season totals are still being read, so for now the order is this gameweek's points."
                : "The teams' season totals couldn't be read, so the order is this gameweek's points."}
            </p>
          )}
          {league.totals && league.unread > 0 && <p>{`${plural(league.unread, "team's season", "teams' seasons")} couldn't be read: listed last, without a total or a place.`}</p>}
          {!started && <p>{`Gameweek ${answer.gameweek} hasn't kicked off. These are the teams FPL locked at its deadline.`}</p>}
          {facts.over && !example && (
            <p>
              {`Gameweek ${answer.gameweek}'s matches are over. FPL keeps everyone's next team hidden until the next deadline has passed, so this stays on Gameweek ${answer.gameweek} until then.`}
            </p>
          )}
          <p>
            Each team&apos;s total before the gameweek, plus FPL&apos;s points so far with provisional bonus, less transfer costs. Left is players still to
            play or playing. Places are among the {compared} teams compared; level teams share one. Automatic substitutions and a passed armband marked
            Projected follow FPL&apos;s rules and count here before FPL makes them, after the gameweek&apos;s last match.
          </p>
        </div>
      )}
    </section>
  );
}

/** A name inside a sentence, on one line and kept to itself: a name written from the right can't reorder the words around it, and its control characters and direction marks are dropped. */
const alone = (name: string) => `\u2068${drawnName(name) || "a team"}\u2069`;

const ROLE_WORDS: Record<CheerRole, string> = { none: "", yours: "yours", captain: "your captain", vice: "your vice-captain, with the armband", triple: "your Triple Captain" };

/** The club's short name for a line: its players all play for it. */
const clubOf = (line: CheerLine, data: LeagueData) => data.byId.get(line.players[0])?.team ?? "the club";

function CheerRow({ line, data, league }: Readonly<{ line: CheerLine; data: LeagueData; league: boolean }>) {
  const sheet = line.kind === "cleanSheet";
  const club = clubOf(line, data);
  const mine = line.players.slice(0, line.yours);
  const subject = cheerSubject(line.kind, sheet ? club : nameOf(data, line.players[0]));
  const place = placeWords(line.place);
  return (
    <li className="border-b border-row-line py-2.5 last:border-b-0">
      <div className="flex items-center justify-between gap-3 text-[15px]">
        {sheet ? (
          <span className="flex min-w-0 items-center gap-2.5">
            <PlannerShirt team={club} position={2} tile="sm" />
            <span className="min-w-0 max-sm:flex max-sm:flex-col sm:truncate">
              <span className="font-[650]">{club} clean sheet</span>
              <span className="text-sm text-subtle sm:ml-1.5">
                {line.yours === 0 ? "none of yours" : `yours: ${mine.map((id) => nameOf(data, id)).join(", ")}`}
                {line.playing ? ", playing now" : ""}
              </span>
            </span>
          </span>
        ) : (
          <Player id={line.players[0]} data={data}>
            {line.role !== "none" ? `, ${ROLE_WORDS[line.role]}` : ""}
            {line.playing ? ", playing now" : ""}
          </Player>
        )}
        <span className={`flex-none text-right font-[750] tabular-nums ${line.total > 0 ? "text-brand" : "text-danger"}`}>
          {line.total > 0 ? "+" : "−"}
          {Math.abs(line.total)}
          {league && <span className="ml-1 text-sm font-normal text-subtle">in all</span>}
        </span>
      </div>
      <p className="mt-1.5 text-sm leading-normal text-fg2">
        {swingWords(subject, line.swings.map((s) => ({ ...s, team: alone(s.team) })))}
        {place && <span className="font-[650] text-fg"> {place}</span>}
      </p>
    </li>
  );
}

function CheerList({ id, title, empty, lines, data, league }: Readonly<{ id: string; title: string; empty: string; lines: readonly CheerLine[]; data: LeagueData; league: boolean }>) {
  return (
    <div className="min-w-0">
      <h4 id={id} className="text-[15px] font-[750]">
        {title}
      </h4>
      {lines.length === 0 ? (
        <p className="mt-2 text-[15px] text-subtle">{empty}</p>
      ) : (
        <ul aria-labelledby={id} className="mt-1">
          {lines.map((line) => (
            <CheerRow key={line.key} line={line} data={data} league={league} />
          ))}
        </ul>
      )}
    </div>
  );
}

const EVERYONE = "league";

function CheerCard({ cheer, league, answer, data, started, onAgainst }: Readonly<{ cheer: Cheer; league: LiveLeague; answer: RivalsAnswer; data: LeagueData; started: boolean; onAgainst: (entry: number | null) => void }>) {
  const one = cheer.against;
  const mine = league.rows.find((r) => r.yours);
  const theirs = one && league.rows.find((r) => !r.yours && r.entry === one.entry);
  const gap = mine && theirs && mine.total !== null && theirs.total !== null ? mine.total - theirs.total : null;
  const whom = one ? "them" : "the league";
  return (
    <section aria-labelledby="cheer" className="panel min-w-0 p-[18px] md:p-6">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <h3 id="cheer" className="kicker">
          Who to cheer for
        </h3>
        {answer.rivals.length > 1 && (
          <div className="flex min-w-0 items-center gap-2 text-sm font-[650]">
            <label htmlFor="cheer-rival">Against</label>
            <select id="cheer-rival" className="field min-w-0 max-w-[13rem] truncate" value={one ? String(one.entry) : EVERYONE} onChange={(event) => onAgainst(event.target.value === EVERYONE ? null : Number(event.target.value))}>
              <option value={EVERYONE}>The whole league</option>
              {league.rows
                .filter((r) => !r.yours)
                .map((r) => (
                  <option key={r.entry} value={r.entry}>
                    {r.team}
                  </option>
                ))}
            </select>
          </div>
        )}
      </div>
      <p className="mt-1.5 max-w-prose text-sm leading-normal text-subtle">
        {started ? "Of what can still happen this gameweek" : "Before kick-off, from the teams locked at the deadline"}: what a goal from a midfielder or forward, or a
        clean sheet for a club, does to your gap to {one ? <bdi>{one.team}</bdi> : "each rival"}.{!one && " “In all” adds every rival up."}
        {one && gap !== null && (
          <>
            {" "}
            You are <span className="font-[650] text-fg">{gap === 0 ? "level with them" : `${number(Math.abs(gap))} ${gap > 0 ? "ahead of" : "behind"} them`}</span> in this table.
          </>
        )}
      </p>
      <div className="mt-4 grid gap-x-8 gap-y-5 sm:grid-cols-2 lg:grid-cols-1">
        <CheerList id="cheer-for" title="Cheer for" empty={`Nothing left to play for helps you against ${whom}.`} lines={cheer.cheer} data={data} league={!one} />
        <CheerList id="cheer-against" title="Hope against" empty={`Nothing left to play for can hurt you against ${whom}.`} lines={cheer.fear} data={data} league={!one} />
      </div>
      <details className="mt-3.5 max-w-prose text-sm leading-normal text-subtle">
        <summary className="cursor-pointer font-[650] text-fg2">How this is worked out</summary>
        <p className="mt-2">
          A gap moves by the event&apos;s points, times how often they count for you less how often for the rival: a captain counts twice, a Triple Captain three
          times, a benched player not at all unless the table marks him Projected or the team is on a Bench Boost. A goal is 5 points for a midfielder and 4 for a
          forward.
        </p>
        <p className="mt-2">
          A clean sheet belongs to a whole club: 4 points for its goalkeeper and each defender and 1 for each midfielder, for everyone who plays 60 minutes. It
          is listed until FPL adds those points, around the 60th minute. From then they are in the table, and a goal against would take them back off the
          players still on the pitch.
        </p>
        <p className="mt-2">
          Each line is one event on its own. A goal also ends the other club&apos;s clean sheet, and brings assists and bonus, none of which is added in. Places
          are this table&apos;s as it stands. Nothing here says how likely anything is.
        </p>
      </details>
    </section>
  );
}

/** The live table, who to cheer for while anyone is left to play, and the picture of both. On top of the hub they sit side by side on a wide screen. */
export function LeagueLive({
  live,
  answer,
  data,
  seasonStatus,
  example = false,
  rereads = false,
}: Readonly<{ live: HubLive; answer: RivalsAnswer; data: LeagueData; seasonStatus: SeasonStatus; example?: boolean; /** The page reads the teams again by itself after a deadline. */ rereads?: boolean }>) {
  const [wanted, setAgainst] = React.useState<number | null>(null);
  const { league, facts } = live;
  const started = facts ? facts.inPlay || facts.over : false;
  // The same lines the hook made, or the one rival's.
  const cheer = React.useMemo(
    () => (live.cheer && facts && wanted !== null ? cheerFor(answer, facts, live.position, live.club, { league, against: wanted }) : live.cheer),
    [live.cheer, live.position, live.club, facts, league, answer, wanted],
  );
  const table = <LiveTable live={live} answer={answer} data={data} seasonStatus={seasonStatus} example={example} rereads={rereads} />;
  const open = cheer !== null && cheer.left > 0;
  const side =
    cheer && league && facts ? (
      <div className={`${STACK} ${started ? "" : "max-lg:order-first"}`}>
        {open && <CheerCard cheer={cheer} league={league} answer={answer} data={data} started={started} onAgainst={setAgainst} />}
        <CheerPicture cheer={cheer} league={league} answer={answer} data={data} facts={facts} at={live.state.feed?.fetchedAt ?? null} example={example} />
      </div>
    ) : null;
  if (!live.top) {
    return (
      <div className={STACK}>
        {table}
        {side}
      </div>
    );
  }
  return (
    <div className={side ? "grid min-w-0 items-start gap-3 md:gap-[18px] lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]" : STACK}>
      {table}
      {side}
    </div>
  );
}
