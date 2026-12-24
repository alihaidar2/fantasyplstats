"use client";

// The hub's head to head: the visitor against one rival.

import * as React from "react";
import type { ApiErrorCode, RivalsAnswer, RivalTeam } from "@/lib/stats/rivals";
import { API_ERRORS } from "@/lib/stats/rivals";
import { captainOf, elevenFromTeam, elevenOf, elevenPoints, isSquadBefore, playedFreeHit, splitSquads, type Eleven } from "@/lib/stats/head-to-head";
import { duel, titleRace, type Duel } from "@/lib/stats/league-history";
import { scrollBehavior } from "./keep-focus";
import { CATCH_UP_ID, LeagueCatchUp } from "./league-catch-up";
import { LeagueChart, WeeksTable, type LeagueLine } from "./league-chart";
import type { SeasonTeam } from "./league-season";
import { CHIP_LABELS, EMPTY, nameOf, number, ordinal, Player, plural, Section, Squad, STACK, type LeagueData } from "./league-ui";
import { fetchTeam } from "./rivals-api";

export interface DuelSeason {
  teams: readonly SeasonTeam[];
  from: number;
  gameweek: number;
  settled: number;
}

// ─── The edge ───────────────────────────────────────────────────────────────

type Before = { status: "loading" } | { status: "error"; error: ApiErrorCode } | { status: "ready"; eleven: Eleven };

/** The eleven each team takes into the next gameweek: as last seen, or the one before a Free Hit, which has to be asked for. */
function useElevens(teams: readonly RivalTeam[], gameweek: number, season: string): { elevens: (Eleven | null)[]; waiting: boolean; error: ApiErrorCode | null; retry: () => void } {
  const [before, setBefore] = React.useState<ReadonlyMap<number, Before>>(new Map());
  const [attempt, setAttempt] = React.useState(0);
  const needed = teams.filter(playedFreeHit).map((t) => t.entry);
  const key = needed.join(",");
  React.useEffect(() => {
    let here = true;
    for (const id of key.split(",").filter(Boolean).map(Number)) {
      void fetchTeam(id).then((result) => {
        if (!here) return;
        const ready = result.ok && isSquadBefore(result.data, gameweek, season);
        const next: Before = ready ? { status: "ready", eleven: elevenFromTeam(result.data) } : { status: "error", error: result.ok ? "fpl_unavailable" : result.error };
        setBefore((map) => new Map(map).set(id, next));
      });
    }
    return () => {
      here = false;
    };
  }, [key, gameweek, season, attempt]);
  const states = needed.map((id) => before.get(id));
  const failed = states.find((s) => s?.status === "error");
  return {
    elevens: teams.map((t) => {
      if (!playedFreeHit(t)) return elevenOf(t);
      const state = before.get(t.entry);
      return state?.status === "ready" ? state.eleven : null;
    }),
    waiting: states.some((s) => s === undefined || s.status === "loading"),
    error: failed?.status === "error" ? failed.error : null,
    retry: () => {
      setBefore(new Map());
      setAttempt((n) => n + 1);
    },
  };
}

const one = (n: number) => n.toFixed(1);

function Edge({ you, them, answer, data }: Readonly<{ you: RivalTeam; them: RivalTeam; answer: RivalsAnswer; data: LeagueData }>) {
  const { elevens, waiting, error, retry } = useElevens([you, them], answer.gameweek, data.season);
  // Figures for a gameweek that has started are out of date: the site hasn't been rebuilt since its deadline.
  if (data.next === null || data.next <= answer.gameweek) {
    return (
      <Section id="edge" title="Who has the edge next">
        <p className={EMPTY}>There are no expected points for the next gameweek yet.</p>
      </Section>
    );
  }
  const totals = elevens.map((e) => e && elevenPoints(e, (id) => data.byId.get(id)?.xp));
  const [mine, theirs] = totals;
  const gap = mine && theirs ? Number(one(mine.points)) - Number(one(theirs.points)) : 0;
  const most = Math.max(1, mine?.points ?? 0, theirs?.points ?? 0);
  const unknown = (mine?.unknown ?? 0) + (theirs?.unknown ?? 0);
  const freeHits = [you, them].filter(playedFreeHit).map((t) => (t === you ? "You" : t.team));
  return (
    <Section id="edge" title={`Who has the edge in Gameweek ${data.next}`}>
      {error ? (
        <div>
          <p className={EMPTY}>The squad before a Free Hit couldn&apos;t be read. {API_ERRORS[error]}</p>
          <button type="button" className="btn mt-3" onClick={retry}>
            Try again
          </button>
        </div>
      ) : waiting ? (
        <p role="status" className={EMPTY}>
          Reading the squad before the Free Hit…
        </p>
      ) : mine && theirs ? (
        <>
          <p className="text-[22px] leading-tight font-[800] tracking-[-0.03em]">
            {Math.abs(gap) < 0.05 ? "Nothing in it" : `${gap > 0 ? "You" : them.team}, by ${one(Math.abs(gap))} expected points`}
          </p>
          <dl className="mt-4 flex flex-col gap-3">
            {[
              { name: "You", total: mine },
              { name: them.team, total: theirs },
            ].map((row) => (
              <div key={row.name}>
                <div className="flex justify-between gap-3 text-[15px]">
                  <dt className="min-w-0 truncate font-[650]">{row.name}</dt>
                  <dd className="font-[750]">{one(row.total.points)}</dd>
                </div>
                <span aria-hidden className="bar mt-1.5 h-2.5">
                  <span className={row.name === "You" ? undefined : "bg-fg2!"} style={{ width: `${(row.total.points / most) * 100}%` }} />
                </span>
              </div>
            ))}
          </dl>
          <p className="mt-4 max-w-prose text-sm leading-normal text-subtle">
            This site&apos;s expected points for the two elevens as they stood at the Gameweek {answer.gameweek} deadline, with that captain counted twice. Either of you may since have made
            transfers, moved the armband or picked a chip, which FPL keeps private until the next deadline. A few points either way is well within luck.
            {freeHits.length > 0 && ` ${freeHits.join(" and ")} played a Free Hit, so that squad is the one from before it.`}
            {unknown > 0 && ` ${plural(unknown, "starter")} without a figure ${unknown === 1 ? "counts" : "count"} as 0.`}
          </p>
        </>
      ) : (
        <p className={EMPTY}>There are no expected points for these players yet.</p>
      )}
    </Section>
  );
}

// ─── The two seasons ────────────────────────────────────────────────────────

/** One line of the comparison: the visitor's figure, what it is, the rival's. */
function Row({ label, you, them, better }: Readonly<{ label: string; you: React.ReactNode; them: React.ReactNode; better?: "you" | "them" | null }>) {
  return (
    <tr>
      <td className={`w-[34%] text-left! whitespace-normal ${better === "you" ? "font-[800]" : ""}`}>{you}</td>
      <th scope="row" className="border-t border-row-line pr-4 text-center text-sm font-normal whitespace-normal text-subtle">
        {label}
      </th>
      <td className={`w-[34%] text-right! whitespace-normal ${better === "them" ? "font-[800]" : ""}`}>{them}</td>
    </tr>
  );
}

const NO_WEEKS: Duel["weeks"] = [];
const higher = (a: number, b: number) => (a > b ? "you" : a < b ? "them" : null);

function Sides({ you, them, answer, data, season }: Readonly<{ you: RivalTeam; them: RivalTeam; answer: RivalsAnswer; data: LeagueData; season: DuelSeason | null }>) {
  const lead = you.total - them.total;
  const pair = React.useMemo(() => {
    const [a, b] = [you, them].map((t) => season?.teams.find((s) => s.entry === t.entry)?.history);
    if (!season || !a || !b) return null;
    const race = titleRace([a, b], season.from, season.gameweek);
    return { a, b, result: duel(a, b, race, season.settled) };
  }, [you, them, season]);
  const armband = (t: RivalTeam) => {
    const captain = captainOf(t);
    return captain === null ? "None played" : nameOf(data, captain);
  };
  const weeks = pair?.result.weeks ?? NO_WEEKS;
  const lines = React.useMemo((): LeagueLine[] => [{ id: you.entry, name: "Your lead", role: "you", values: weeks.map((w) => w.lead) }], [weeks, you.entry]);
  const signed = (n: number) => (n > 0 ? `+${number(n)}` : n < 0 ? `−${number(-n)}` : "0");
  const { result } = pair ?? {};
  const played = result ? result.won + result.lost + result.level : 0;
  return (
    <Section id="duel" title={`You against ${them.team}`}>
      <p className="text-[26px] leading-tight font-[850] tracking-[-0.035em]">{lead === 0 ? "Level on points" : `You're ${plural(Math.abs(lead), "point")} ${lead > 0 ? "ahead" : "behind"}`}</p>
      {result?.recent && (
        <p className="mt-1 text-[15px] text-fg2">
          {result.recent.change === 0
            ? `Even over the last ${result.recent.weeks} final gameweeks.`
            : `You ${result.recent.change > 0 ? "gained" : "lost"} ${plural(Math.abs(result.recent.change), "point")} over the last ${result.recent.weeks} final gameweeks.`}
        </p>
      )}
      <table className="tbl mt-4">
        <caption className="sr-only">You against {them.team}</caption>
        <thead>
          <tr>
            <th scope="col">You</th>
            <td className="border-0!" />
            <th scope="col" className="text-right whitespace-normal!">
              {them.team}
            </th>
          </tr>
        </thead>
        <tbody>
          <Row label="Place" you={ordinal(you.rank)} them={ordinal(them.rank)} better={higher(them.rank, you.rank)} />
          <Row label="Points" you={number(you.total)} them={number(them.total)} better={higher(you.total, them.total)} />
          {played > 0 && result && <Row label={result.level > 0 ? `Gameweeks won (${result.level} level)` : "Gameweeks won"} you={result.won} them={result.lost} better={higher(result.won, result.lost)} />}
          <Row label={`Captain, GW${answer.gameweek}`} you={armband(you)} them={armband(them)} />
          {(you.chip || them.chip) && <Row label={`Chip, GW${answer.gameweek}`} you={you.chip ? (CHIP_LABELS[you.chip] ?? you.chip) : "None"} them={them.chip ? (CHIP_LABELS[them.chip] ?? them.chip) : "None"} />}
        </tbody>
      </table>
      {weeks.length > 0 && season && (
        <div className="mt-6">
          <h4 className="mb-1 text-[17px] font-[750]">Your lead by gameweek</h4>
          <p className="mb-3 text-sm text-subtle">Above the line you were ahead, below it behind.{season.gameweek > season.settled && ` Gameweek ${season.gameweek} isn't final yet.`}</p>
          <LeagueChart label="Your lead" lines={lines} gameweeks={weeks.map((w) => w.gameweek)} kind="lead" height={200} names={false} tick={signed} value={signed} />
          <WeeksTable
            label="Points after hits, and your lead"
            gameweeks={weeks.map((w) => w.gameweek)}
            rows={[
              { id: 1, name: "You", cells: weeks.map((w) => String(w.yours)) },
              { id: 2, name: them.team, cells: weeks.map((w) => String(w.theirs)) },
              { id: 3, name: "Your lead", cells: weeks.map((w) => signed(w.lead)) },
            ]}
          />
        </div>
      )}
    </Section>
  );
}

// ─── The squads ─────────────────────────────────────────────────────────────

function Players({ ids, data, team, showPoints, empty }: Readonly<{ ids: readonly number[]; data: LeagueData; team: RivalTeam; showPoints: boolean; empty: string }>) {
  if (ids.length === 0) return <p className={EMPTY}>{empty}</p>;
  const captain = captainOf(team);
  const starting = new Set(elevenOf(team).starters);
  return (
    <ul>
      {ids.map((id) => {
        const xp = data.byId.get(id)?.xp;
        return (
          <li key={id} className="flex items-center justify-between gap-3 border-t border-row-line py-2.5 first:border-t-0 first:pt-0 last:pb-0">
            <Player id={id} data={data}>
              {id === captain && ", captain"}
              {!starting.has(id) && ", bench"}
            </Player>
            {showPoints && xp !== undefined && <span className="flex-none text-[15px] font-[750]">{one(xp)}</span>}
          </li>
        );
      })}
    </ul>
  );
}

export function LeagueDuel({
  answer,
  data,
  rival,
  onRival,
  season,
}: Readonly<{ answer: RivalsAnswer; data: LeagueData; rival: number | null; onRival: (entry: number) => void; season: DuelSeason | null }>) {
  const { you, rivals } = answer;
  const them = rivals.find((r) => r.entry === rival);
  const id = React.useId();
  if (!them) return null;
  const split = splitSquads(you, them);
  const showPoints = data.next !== null && data.next > answer.gameweek && !playedFreeHit(you) && !playedFreeHit(them);
  const figure = showPoints ? ` Figures are expected points in Gameweek ${data.next}.` : "";
  return (
    <div className={STACK}>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <label htmlFor={id} className="text-[15px] font-[650]">
          Choose a rival
        </label>
        <select id={id} className="field max-w-[26rem] flex-[1_1_220px]" value={them.entry} onChange={(e) => onRival(Number(e.target.value))}>
          {rivals.map((r) => (
            <option key={r.entry} value={r.entry}>
              {r.rank}. {r.team}
            </option>
          ))}
        </select>
        <button
          type="button"
          className="more"
          onClick={() => {
            const heading = document.getElementById(CATCH_UP_ID);
            if (!heading) return;
            heading.tabIndex = -1;
            heading.focus({ preventScroll: true });
            heading.scrollIntoView({ block: "center", behavior: scrollBehavior() });
          }}
        >
          What to do next ↓
        </button>
      </div>
      <div className="grid items-start gap-3 md:gap-[18px] lg:grid-cols-2">
        <Sides you={you} them={them} answer={answer} data={data} season={season} />
        <div className={STACK}>
          <Edge you={you} them={them} answer={answer} data={data} />
          <Section id="shared" title={`You share ${plural(split.shared.length, "player")}`} note="They cancel out, unless one of you captains or benches them.">
            <Squad ids={split.shared} data={data} empty="None." />
          </Section>
        </div>
      </div>
      <div className="grid items-start gap-3 md:gap-[18px] md:grid-cols-2">
        <Section id="only-you" title="Only you have" note={`From the Gameweek ${answer.gameweek} squads.${figure}`}>
          <Players ids={split.yours} data={data} team={you} showPoints={showPoints} empty="Nobody: they own everyone you do." />
        </Section>
        <Section id="only-them" title={`Only ${them.team} has`} note={`From the Gameweek ${answer.gameweek} squads.${figure}`}>
          <Players ids={split.theirs} data={data} team={them} showPoints={showPoints} empty="Nobody: you own everyone they do." />
        </Section>
      </div>
      <LeagueCatchUp answer={answer} them={them} data={data} season={season} />
    </div>
  );
}
