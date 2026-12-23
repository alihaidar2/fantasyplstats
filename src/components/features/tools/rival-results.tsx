"use client";

import * as React from "react";
import Link from "next/link";
import { LiveLine } from "@/components/features/live/live-age";
import { useLive } from "@/components/features/live/use-live";
import { playerPath } from "@/lib/site";
import { projectedPoints } from "@/lib/stats/live";
import {
  compareRivals,
  DIFFERENTIAL_SHARE,
  eliteGaps,
  liveTeams,
  MAX_TEAMS,
  type RivalComparison,
  type RivalPlayer,
  type RivalsAnswer,
} from "@/lib/stats/rivals";
import { EXAMPLE_RIVALS, type RivalExample } from "@/lib/rival-example";
import type { ToolPlayer, ToolsData } from "@/lib/stats/tools";
import { PlannerShirt, POSITION_CLASS } from "./planner-shirt";
import styles from "./rivals.module.css";
import { ToolsDataStatus, useToolsData } from "./use-tools-data";

const LIST_LENGTH = 12;

/** What a row needs to know about its player: the tools' data has it, and so does the example. */
type PlayerNames = { byId: ReadonlyMap<number, Pick<ToolPlayer, "name" | "team" | "position" | "code">> };

const CHIPS: Record<string, string> = { wildcard: "Wildcard", freehit: "Free Hit", bboost: "Bench Boost", "3xc": "Triple Captain" };

const number = (n: number) => n.toLocaleString("en-GB");
const teams = (n: number) => `${n} ${n === 1 ? "rival" : "rivals"}`;

const nameOf = (data: ToolsData, id: number) => data.byId.get(id)?.name ?? `Player ${id}`;

/** A player in a row: a small shirt on the position's tint, the name (linked) and the club's code. */
function Player({ id, data, children }: Readonly<{ id: number; data: PlayerNames; children?: React.ReactNode }>) {
  const player = data.byId.get(id);
  return (
    <span className="flex min-w-0 items-center gap-2.5">
      {player ? <PlannerShirt team={player.team} position={player.position} tile="sm" /> : <span className="shirt-tile size-[34px] rounded-[11px]" />}
      {/* One line on wide screens; on a phone the club and "You" go under the name, so neither is cut off. */}
      <span className="min-w-0 max-sm:flex max-sm:flex-col sm:truncate">
        {player ? (
          <Link href={playerPath(player)} prefetch={false} className="truncate font-[650] underline-offset-[3px] hover:underline">
            {player.name}
          </Link>
        ) : (
          // Signed since the site was last built: no name and no page yet.
          <span className="text-fg2">Player {id}</span>
        )}
        {(player || children) && (
          <span className="text-sm text-subtle sm:ml-1.5">
            {player?.team}
            {children}
          </span>
        )}
      </span>
    </span>
  );
}

const positionOf = (data: PlayerNames, id: number) => {
  const player = data.byId.get(id);
  return player ? POSITION_CLASS[player.position] : undefined;
};

const You = () => (
  <>
    {" "}
    <span className="chip chip-plain">You</span>
  </>
);

function Section({
  id,
  title,
  note,
  children,
  className = "",
}: Readonly<{ id: string; title: string; note: string; children: React.ReactNode; className?: string }>) {
  return (
    <section aria-labelledby={id} className={`panel min-w-0 p-[18px] md:p-6 ${className}`}>
      <h2 id={id} className="kicker">
        {title}
      </h2>
      <p className="mt-1.5 max-w-prose text-sm leading-normal text-subtle">{note}</p>
      <div className="mt-3.5">{children}</div>
    </section>
  );
}

const EMPTY = "text-[15px] text-subtle";
const ROW = "border-t border-row-line py-2.5 first:border-t-0 first:pt-0 last:pb-0";

/** A player with a count of rivals out of all of them, and that share as a bar in the position's colour. */
function ShareRow({ id, count, of, data, yours }: Readonly<{ id: number; count: number; of: number; data: PlayerNames; yours?: boolean }>) {
  return (
    <li className={`${ROW} ${positionOf(data, id) ?? ""}`}>
      <div className="flex items-center justify-between gap-3">
        <Player id={id} data={data}>
          {yours && <You />}
        </Player>
        <span className="flex-none text-[15px] font-[750] whitespace-nowrap">
          {count} of {of}
        </span>
      </div>
      <span className="bar mt-2 ml-11 h-2" aria-hidden>
        <span style={{ width: `${(count / of) * 100}%` }} />
      </span>
    </li>
  );
}

function Differentials({ players, empty, of, data }: Readonly<{ players: readonly Pick<RivalPlayer, "id" | "owned">[]; empty: string; of: number; data: PlayerNames }>) {
  if (players.length === 0) return <p className={EMPTY}>{empty}</p>;
  return (
    <ul>
      {players.slice(0, LIST_LENGTH).map((p) => (
        <ShareRow key={p.id} id={p.id} count={p.owned} of={of} data={data} />
      ))}
    </ul>
  );
}

function Captains({ comparison, data }: Readonly<{ comparison: RivalComparison; data: ToolsData }>) {
  return (
    <ul>
      {comparison.captains.map((c) => (
        <ShareRow key={c.id} id={c.id} count={c.rivals} of={comparison.rivals} data={data} yours={c.yours} />
      ))}
    </ul>
  );
}

function Ownership({ comparison, data }: Readonly<{ comparison: RivalComparison; data: ToolsData }>) {
  const [all, setAll] = React.useState(false);
  const rows = all ? comparison.ownership : comparison.ownership.slice(0, LIST_LENGTH);
  return (
    <>
      <table aria-label="Ownership among your rivals" className={`tbl ${styles.table}`}>
        <thead>
          <tr>
            <th scope="col">Player</th>
            <th scope="col" className="num">
              Owned
            </th>
            <th scope="col" className="num">
              Started
            </th>
            <th scope="col" className="num">
              <abbr title="Effective ownership: a starter counts once, a captain twice, a triple captain three times" className="no-underline">
                Eff.
              </abbr>
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((p) => (
            <tr key={p.id}>
              <td>
                <Player id={p.id} data={data}>
                  {p.yours && <You />}
                </Player>
              </td>
              <td className="num">{p.share}%</td>
              <td className="num">{p.started}</td>
              <td className="num">{p.effective}%</td>
            </tr>
          ))}
        </tbody>
      </table>
      {comparison.ownership.length > LIST_LENGTH && (
        <button type="button" aria-expanded={all} onClick={() => setAll((on) => !on)} className="btn mt-4">
          {all ? "Show fewer" : `Show all ${comparison.ownership.length} players`}
        </button>
      )}
    </>
  );
}

/** Players as small shirts with their names, for a rival's row. */
function Squad({ ids, data, empty }: Readonly<{ ids: number[]; data: ToolsData; empty: string }>) {
  if (ids.length === 0) return <>{empty}</>;
  return (
    <span className="flex flex-wrap justify-end gap-1.5">
      {ids.map((id) => {
        const player = data.byId.get(id);
        return (
          <span key={id} className="inline-flex items-center gap-1.5 rounded-full bg-sunk py-1 pr-2.5 pl-1.5 text-sm font-[650]">
            {player && <PlannerShirt team={player.team} size={18} className="drop-shadow-none" />}
            {nameOf(data, id)}
          </span>
        );
      })}
    </span>
  );
}

function Rivals({ comparison, answer, data }: Readonly<{ comparison: RivalComparison; answer: RivalsAnswer; data: ToolsData }>) {
  return (
    <div className="flex flex-col">
      {comparison.lines.map((line) => (
        <details key={line.entry} className="group border-t border-row-line first:border-t-0">
          <summary className={`flex min-h-14 cursor-pointer flex-wrap items-center gap-x-3 gap-y-0.5 py-2 text-[15px] ${styles.summary}`}>
            <span className="w-8 flex-none text-subtle">{number(line.rank)}</span>
            <span className="min-w-0 flex-[1_1_80px] truncate font-[650]">{line.team}</span>
            <span className="text-fg2">
              {line.gap === 0 ? "level" : `${number(Math.abs(line.gap))} ${line.gap > 0 ? "ahead" : "behind"}`}
            </span>
            <span className="chip chip-plain leading-6">
              {line.theirs.length} diff<span className="hidden sm:inline">erent</span>
              <span aria-hidden className="ml-1.5 inline-block transition-transform group-open:rotate-90">
                ›
              </span>
            </span>
          </summary>
          <dl className="stats pb-3 pl-0 sm:pl-11">
            <div>
              <dt className="flex-none">Captain</dt>
              <dd>{line.captain === null ? "None played" : nameOf(data, line.captain)}</dd>
            </div>
            {line.chip && (
              <div>
                <dt className="flex-none">Chip</dt>
                <dd>{CHIPS[line.chip] ?? line.chip}</dd>
              </div>
            )}
            <div>
              <dt className="flex-none">They have</dt>
              <dd>
                <Squad ids={line.theirs} data={data} empty="Nobody you don't" />
              </dd>
            </div>
            <div>
              <dt className="flex-none">You have</dt>
              <dd>
                <Squad ids={line.yours} data={data} empty="Nobody they don't" />
              </dd>
            </div>
          </dl>
        </details>
      ))}
      <p className="mt-3 text-sm text-subtle">
        Points gaps are against your {number(answer.you.total)}. Open a rival to see where your squads differ.
      </p>
    </div>
  );
}

function Elite({ comparison, elite, data, gameweek }: Readonly<{ comparison: RivalComparison; elite: NonNullable<ToolsData["elite"]>; data: ToolsData; gameweek: number }>) {
  const gaps = eliteGaps(comparison, elite);
  return (
    <Section
      id="rivals-elite"
      title={`Against ${elite.managers} elite teams`}
      note={`Where your rivals and the elite managers this site tracks differ most, by share of teams owning each player.${
        elite.gameweek === gameweek ? "" : ` The elite teams are from Gameweek ${elite.gameweek}.`
      }`}
    >
      {gaps.length === 0 ? (
        <p className={EMPTY}>No big differences.</p>
      ) : (
        <table aria-label="Your rivals against the elite teams" className={`tbl ${styles.table}`}>
          <thead>
            <tr>
              <th scope="col">Player</th>
              <th scope="col" className="num">
                Elite
              </th>
              <th scope="col" className="num">
                Rivals
              </th>
              <td className={styles.bars} />
            </tr>
          </thead>
          <tbody>
            {gaps.map((g) => (
              <tr key={g.id} className={positionOf(data, g.id)}>
                <td>
                  <Player id={g.id} data={data}>
                    {g.yours && <You />}
                  </Player>
                </td>
                <td className="num">{g.elite}%</td>
                <td className="num">{g.rivals}%</td>
                {/* The two shares again as bars, the elite's above the rivals'. */}
                <td className={styles.bars} aria-hidden>
                  <span className="bar h-2">
                    <span style={{ width: `${Math.min(100, g.elite)}%` }} />
                  </span>
                  <span className="bar mt-1 h-2">
                    <span className="opacity-50" style={{ width: `${Math.min(100, g.rivals)}%` }} />
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {gaps.length > 0 && <p className="mt-3 hidden text-sm text-subtle min-[30rem]:block">Bars: the elite teams above, your rivals below.</p>}
    </Section>
  );
}

/**
 * The gameweek's points so far, you among the rivals compared. The table is
 * its full height from the start: only the figures arrive.
 */
function GameweekPoints({ answer, data }: Readonly<{ answer: RivalsAnswer; data: ToolsData }>) {
  // The page has no points of its own, so it asks once even with nothing on.
  const live = useLive(FOLLOW, data.season);
  const points = React.useMemo(
    () => (live.data?.live.gameweek === answer.gameweek ? projectedPoints(live.data) : null),
    [live.data, answer.gameweek],
  );
  const rows = React.useMemo(() => liveTeams(answer, points ?? new Map()), [answer, points]);
  const missed = !points && (live.status === "failing" || live.data !== null);
  return (
    <section aria-labelledby="gameweek-points" className="panel min-w-0 p-[18px] md:p-6">
      <h2 id="gameweek-points" className="kicker">
        Gameweek {answer.gameweek} points
      </h2>
      <p className="mt-1.5 text-sm leading-normal text-subtle">
        {points && live.feed ? (
          <LiveLine state={live} builtAt={new Date(live.feed.fetchedAt).toISOString()} />
        ) : missed ? (
          "The gameweek's points can't be read right now. Everything below still works."
        ) : (
          "Loading the points…"
        )}
      </p>
      {!missed && (
        <ol className="mt-3.5 gap-x-10 md:columns-2">
          {rows.map((r) => (
            <li key={r.entry} className="flex min-h-13 break-inside-avoid items-center gap-3 border-b border-row-line py-1.5 text-[15px]">
              <span className="w-6 flex-none text-right text-subtle">{points ? r.place : ""}</span>
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-2">
                  <span className="truncate font-[650]">{r.team}</span>
                  {r.yours && <span className="chip chip-plain flex-none">You</span>}
                </span>
                <span className="block truncate text-sm text-subtle">
                  {r.captain ? `${nameOf(data, r.captain.id)} (C)${points ? ` ${r.captain.points}` : ""}` : "No captain played"}
                  {r.cost > 0 && `, ${r.cost}-point hit taken off`}
                </span>
              </span>
              <span className="flex-none text-lg font-[800]">
                {points ? r.points : <span className="text-subtle">–</span>}
                <span className="sr-only"> points</span>
              </span>
            </li>
          ))}
        </ol>
      )}
      <p className="mt-3 max-w-prose text-sm leading-normal text-subtle">
        FPL&apos;s points with provisional bonus, less transfer costs. Automatic substitutions, and an armband passing to the
        vice-captain, count only once FPL has made them after the gameweek, so a team can still gain from those.
      </p>
    </section>
  );
}

const FOLLOW = { kickoffs: [], always: true };

/**
 * Before a team id is entered: what the visitor will get, shown with the
 * results' own cards and a made-up mini-league, which it says plainly. The
 * players are real, so the shirts and names are the ones people own now.
 */
export function RivalExamplePanel({ example }: Readonly<{ example: RivalExample }>) {
  const { theyHave, youHave, captains } = example;
  const data: PlayerNames = { byId: new Map([...theyHave, ...youHave, ...captains].map((p) => [p.id, p])) };
  const owned = (players: RivalExample["theyHave"]) => players.map((p) => ({ id: p.id, owned: p.count }));
  return (
    <section aria-labelledby="example" className="flex flex-col gap-3 md:gap-[18px]">
      <div>
        <h2 id="example" className="sec-title">
          What you&apos;ll get
        </h2>
        <p className="mt-1.5 max-w-prose text-[15.5px] leading-normal text-fg2">
          <span className="pill mr-2">Example</span>
          Real players, but a made-up league of {EXAMPLE_RIVALS} rivals. Enter your id above to see your own: up to {MAX_TEAMS} teams
          from any of your mini-leagues.
        </p>
      </div>
      <div className="grid items-start gap-3 md:gap-[18px] lg:grid-cols-3">
        <Section id="example-they-have" title="They have, you don't" note="The players who hurt you when they score.">
          <Differentials players={owned(theyHave)} empty="" of={EXAMPLE_RIVALS} data={data} />
        </Section>
        <Section id="example-you-have" title="You have, they don't" note="Where you gain on them.">
          <Differentials players={owned(youHave)} empty="" of={EXAMPLE_RIVALS} data={data} />
        </Section>
        <Section id="example-captains" title="Captain split" note="Who really had the armband.">
          <ul>
            {captains.map((p, i) => (
              <ShareRow key={p.id} id={p.id} count={p.count} of={EXAMPLE_RIVALS} data={data} yours={i === 0} />
            ))}
          </ul>
        </Section>
      </div>
      <p className="max-w-prose text-[15px] leading-normal text-fg2">
        You&apos;ll also see your place in the league and your biggest threat, every player&apos;s ownership among these rivals, and each
        rival in turn: the points between you and the players you don&apos;t share.
      </p>
    </section>
  );
}

/** What was compared, and what was left out. */
function scope({ league, rivals, missing }: RivalsAnswer): string {
  const compared = rivals.length + missing;
  const trimmed = league.size !== null ? league.size > compared + 1 : compared + 1 >= MAX_TEAMS;
  return [
    trimmed
      ? `The ${compared} teams nearest you in the table${league.size ? `, of ${number(league.size)} in the league` : ""}: at most ${MAX_TEAMS} are compared, you included.`
      : `You and ${rivals.length === 1 ? "the only other team" : `all ${teams(compared)}`} in the league.`,
    missing > 0 ? `${missing === 1 ? "One rival's team" : `${missing} rivals' teams`} couldn't be read, so ${missing === 1 ? "it isn't" : "they aren't"} counted.` : "",
  ]
    .filter(Boolean)
    .join(" ");
}

export function RivalResults({ answer, version }: Readonly<{ answer: RivalsAnswer; version: string }>) {
  const state = useToolsData(version);
  const comparison = React.useMemo(() => compareRivals(answer), [answer]);
  if (state.status !== "ready") return <ToolsDataStatus state={state} />;
  const { data } = state;
  const captain = comparison.captains.find((c) => c.yours);
  const freeHits = [answer.you, ...answer.rivals].filter((t) => t.chip === "freehit").length;

  const threat = comparison.theyHave[0];
  const figures = [
    { label: "Your place", value: number(answer.you.rank), note: `${number(answer.you.total)} points` },
    { label: "Your differentials", value: String(comparison.youHave.length), note: "Owned by few rivals" },
    { label: "Biggest threat", value: threat ? nameOf(data, threat.id) : "None", note: threat ? `${threat.share}% of rivals own` : "You own them all" },
    { label: "Your captain", value: captain ? nameOf(data, captain.id) : "None", note: captain ? `Same as ${teams(captain.rivals)}` : "Neither armband played" },
  ];

  return (
    <div className="flex flex-col gap-3 md:gap-[18px]">
      <div role="status">
        <h2 className="sec-title">
          {answer.league.name}: Gameweek {answer.gameweek}
        </h2>
        <p className="mt-1.5 max-w-prose text-[15px] leading-normal text-subtle">
          {scope(answer)}
          {freeHits > 0 && ` ${freeHits === 1 ? "One team is" : `${freeHits} teams are`} on a Free Hit, which lasts this gameweek only.`}
        </p>
      </div>

      <dl className="strip">
        {figures.map((f) => (
          <div key={f.label}>
            <dt>{f.label}</dt>
            <dd>{f.value}</dd>
            <dd className="truncate">{f.note}</dd>
          </div>
        ))}
      </dl>

      <GameweekPoints answer={answer} data={data} />

      <div className="grid items-start gap-3 md:gap-[18px] lg:grid-cols-3">
        <Section id="they-have" title="They have, you don't" note="Most owned among these rivals first.">
          <Differentials players={comparison.theyHave} empty="Nobody: you own everyone they do." of={comparison.rivals} data={data} />
        </Section>
        <Section id="you-have" title="You have, they don't" note={`Your players that at most ${DIFFERENTIAL_SHARE}% of these rivals own.`}>
          <Differentials players={comparison.youHave} empty="None: your squad looks a lot like theirs." of={comparison.rivals} data={data} />
        </Section>
        <Section id="captain-split" title="Captain split" note="Who really had the armband: the vice-captain, when the captain didn't play.">
          <Captains comparison={comparison} data={data} />
        </Section>
      </div>

      <div className="grid items-start gap-3 md:gap-[18px] lg:grid-cols-2">
        <div className="flex min-w-0 flex-col gap-3 md:gap-[18px]">
          <Section id="league-ownership" title="Ownership in the league" note="Share of these rivals who own each player. Your own team isn't counted.">
            <Ownership comparison={comparison} data={data} />
          </Section>
          {data.elite && <Elite comparison={comparison} elite={data.elite} data={data} gameweek={answer.gameweek} />}
        </div>
        <Section id="rival-by-rival" title="Rival by rival" note="In table order, with the gap to you and how many of their 15 players you don't own.">
          <Rivals comparison={comparison} answer={answer} data={data} />
        </Section>
      </div>
    </div>
  );
}
