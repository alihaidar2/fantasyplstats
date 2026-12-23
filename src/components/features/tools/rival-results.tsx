"use client";

import * as React from "react";
import Link from "next/link";
import { playerPath } from "@/lib/site";
import {
  compareRivals,
  DIFFERENTIAL_SHARE,
  eliteGaps,
  MAX_TEAMS,
  type RivalComparison,
  type RivalPlayer,
  type RivalsAnswer,
} from "@/lib/stats/rivals";
import type { ToolsData } from "@/lib/stats/tools";
import { ToolsDataStatus, useToolsData } from "./use-tools-data";

const LIST_LENGTH = 12;

const CHIPS: Record<string, string> = { wildcard: "Wildcard", freehit: "Free Hit", bboost: "Bench Boost", "3xc": "Triple Captain" };

const number = (n: number) => n.toLocaleString("en-GB");
const teams = (n: number) => `${n} ${n === 1 ? "rival" : "rivals"}`;

const nameOf = (data: ToolsData, id: number) => data.byId.get(id)?.name ?? `Player ${id}`;

function Player({ id, data }: Readonly<{ id: number; data: ToolsData }>) {
  const player = data.byId.get(id);
  // Signed since the site was last built: no name and no page yet.
  if (!player) return <span className="text-fg2">Player {id}</span>;
  return (
    <>
      <Link href={playerPath(id)} prefetch={false} className="text-fg hover:underline">
        {player.name}
      </Link>{" "}
      <span className="font-mono text-[11px] text-subtle">{player.team}</span>
    </>
  );
}

const You = () => (
  <>
    {" "}
    <span className="chip chip-brand px-1.5 py-0">You</span>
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
    <section aria-labelledby={id} className={`panel min-w-0 p-4 md:p-5 ${className}`}>
      <h2 id={id} className="kicker">
        {title}
      </h2>
      <p className="mt-1.5 max-w-prose text-xs leading-normal text-subtle">{note}</p>
      <div className="mt-3">{children}</div>
    </section>
  );
}

function Differentials({ players, empty, of, data }: Readonly<{ players: RivalPlayer[]; empty: string; of: number; data: ToolsData }>) {
  if (players.length === 0) return <p className="text-sm text-subtle">{empty}</p>;
  return (
    <dl className="stats">
      {players.slice(0, LIST_LENGTH).map((p) => (
        <div key={p.id}>
          <dt className="min-w-0 truncate">
            <Player id={p.id} data={data} />
          </dt>
          <dd className="flex-none">
            {p.owned} of {of}
          </dd>
        </div>
      ))}
    </dl>
  );
}

function Captains({ comparison, data }: Readonly<{ comparison: RivalComparison; data: ToolsData }>) {
  return (
    <ul className="flex flex-col gap-3">
      {comparison.captains.map((c) => (
        <li key={c.id} className="text-[13px]">
          <div className="flex items-baseline justify-between gap-3">
            <span className="min-w-0 truncate">
              <Player id={c.id} data={data} />
              {c.yours && <You />}
            </span>
            <span className="flex-none font-mono tabular-nums">
              {c.rivals} of {comparison.rivals}
            </span>
          </div>
          <span className="bar mt-1.5" aria-hidden>
            <span style={{ width: `${(c.rivals / comparison.rivals) * 100}%` }} />
          </span>
        </li>
      ))}
    </ul>
  );
}

function Ownership({ comparison, data }: Readonly<{ comparison: RivalComparison; data: ToolsData }>) {
  const [all, setAll] = React.useState(false);
  const rows = all ? comparison.ownership : comparison.ownership.slice(0, LIST_LENGTH);
  return (
    <>
      <div className="overflow-x-auto">
        <table aria-label="Ownership among your rivals" className="tbl">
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
                  <Player id={p.id} data={data} />
                  {p.yours && <You />}
                </td>
                <td className="num">{p.share}%</td>
                <td className="num">{p.started}</td>
                <td className="num">{p.effective}%</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {comparison.ownership.length > LIST_LENGTH && (
        <button type="button" aria-expanded={all} onClick={() => setAll((on) => !on)} className="btn mt-3">
          {all ? "Show fewer" : `Show all ${comparison.ownership.length} players`}
        </button>
      )}
    </>
  );
}

function Rivals({ comparison, answer, data }: Readonly<{ comparison: RivalComparison; answer: RivalsAnswer; data: ToolsData }>) {
  return (
    <div className="flex flex-col">
      {comparison.lines.map((line) => (
        <details key={line.entry} className="group border-t border-row-line first:border-t-0">
          <summary className="flex min-h-11 cursor-pointer flex-wrap items-center gap-x-3 gap-y-0.5 py-2 text-[13px]">
            <span className="w-9 flex-none font-mono text-subtle tabular-nums">{number(line.rank)}</span>
            <span className="min-w-0 flex-[1_1_80px] truncate font-medium text-fg">{line.team}</span>
            <span className="font-mono text-fg2 tabular-nums">
              {line.gap === 0 ? "level" : `${number(Math.abs(line.gap))} ${line.gap > 0 ? "ahead" : "behind"}`}
            </span>
            <span className="chip chip-plain">
              {line.theirs.length} diff<span className="hidden sm:inline">erent</span>
              <span aria-hidden className="ml-1.5 inline-block group-open:rotate-90">
                ›
              </span>
            </span>
          </summary>
          <dl className="stats pb-3 pl-0 sm:pl-12">
            <div>
              <dt className="flex-none">Captain</dt>
              <dd className="font-sans">{line.captain === null ? "None played" : nameOf(data, line.captain)}</dd>
            </div>
            {line.chip && (
              <div>
                <dt className="flex-none">Chip</dt>
                <dd className="font-sans">{CHIPS[line.chip] ?? line.chip}</dd>
              </div>
            )}
            <div>
              <dt className="flex-none">They have</dt>
              <dd className="font-sans">{line.theirs.map((id) => nameOf(data, id)).join(", ") || "Nobody you don't"}</dd>
            </div>
            <div>
              <dt className="flex-none">You have</dt>
              <dd className="font-sans">{line.yours.map((id) => nameOf(data, id)).join(", ") || "Nobody they don't"}</dd>
            </div>
          </dl>
        </details>
      ))}
      <p className="mt-2 text-xs text-subtle">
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
        <p className="text-sm text-subtle">No big differences.</p>
      ) : (
        <div className="overflow-x-auto">
          <table aria-label="Your rivals against the elite teams" className="tbl">
            <thead>
              <tr>
                <th scope="col">Player</th>
                <th scope="col" className="num">
                  Elite
                </th>
                <th scope="col" className="num">
                  Rivals
                </th>
              </tr>
            </thead>
            <tbody>
              {gaps.map((g) => (
                <tr key={g.id}>
                  <td>
                    <Player id={g.id} data={data} />
                    {g.yours && <You />}
                  </td>
                  <td className="num">{g.elite}%</td>
                  <td className="num">{g.rivals}%</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Section>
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

  return (
    <div className="flex flex-col gap-3 md:gap-4">
      <div role="status">
        <h2 className="text-[17px] font-bold tracking-[-0.01em]">
          {answer.league.name}: Gameweek {answer.gameweek}
        </h2>
        <p className="mt-1 max-w-prose text-sm leading-normal text-subtle">
          {scope(answer)}
          {freeHits > 0 && ` ${freeHits === 1 ? "One team is" : `${freeHits} teams are`} on a Free Hit, which lasts this gameweek only.`}
        </p>
      </div>

      <dl className="grid grid-cols-2 gap-3 md:gap-4 lg:grid-cols-4">
        <div className="kpi">
          <dt>Your place</dt>
          <dd>{number(answer.you.rank)}</dd>
          <dd>{number(answer.you.total)} points</dd>
        </div>
        <div className="kpi">
          <dt>Your differentials</dt>
          <dd>{comparison.youHave.length}</dd>
          <dd>Owned by few rivals</dd>
        </div>
        <div className="kpi">
          <dt>Biggest threat</dt>
          <dd className="truncate">{comparison.theyHave[0] ? nameOf(data, comparison.theyHave[0].id) : "None"}</dd>
          <dd>{comparison.theyHave[0] ? `${comparison.theyHave[0].share}% of rivals own` : "You own them all"}</dd>
        </div>
        <div className="kpi">
          <dt>Your captain</dt>
          <dd className="truncate">{captain ? nameOf(data, captain.id) : "None"}</dd>
          <dd>{captain ? `Same as ${teams(captain.rivals)}` : "Neither armband played"}</dd>
        </div>
      </dl>

      <div className="grid items-start gap-3 md:gap-4 lg:grid-cols-3">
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

      <div className="grid items-start gap-3 md:gap-4 lg:grid-cols-2">
        <div className="flex min-w-0 flex-col gap-3 md:gap-4">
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
