"use client";

// The hub's Players part: who the rivals own, against the visitor and against
// the tracked elite teams.

import * as React from "react";
import { DIFFERENTIAL_SHARE, eliteGaps, type RivalComparison, type RivalPlayer } from "@/lib/stats/rivals";
import type { ToolsData } from "@/lib/stats/tools";
import { EMPTY, LIST_LENGTH, Player, positionOf, ROW, Section, STACK, You, type LeagueData } from "./league-ui";
import styles from "./rivals.module.css";

/** A player with a count of rivals out of all of them, and that share as a bar in the position's colour. */
function ShareRow({ id, count, of, data, yours }: Readonly<{ id: number; count: number; of: number; data: LeagueData; yours?: boolean }>) {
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

function Differentials({ players, empty, of, data }: Readonly<{ players: readonly Pick<RivalPlayer, "id" | "owned">[]; empty: string; of: number; data: LeagueData }>) {
  if (players.length === 0) return <p className={EMPTY}>{empty}</p>;
  return (
    <ul>
      {players.slice(0, LIST_LENGTH).map((p) => (
        <ShareRow key={p.id} id={p.id} count={p.owned} of={of} data={data} />
      ))}
    </ul>
  );
}

function Captains({ comparison, data }: Readonly<{ comparison: RivalComparison; data: LeagueData }>) {
  return (
    <ul>
      {comparison.captains.map((c) => (
        <ShareRow key={c.id} id={c.id} count={c.rivals} of={comparison.rivals} data={data} yours={c.yours} />
      ))}
    </ul>
  );
}

function Ownership({ comparison, data }: Readonly<{ comparison: RivalComparison; data: LeagueData }>) {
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

function Elite({ comparison, elite, data, gameweek }: Readonly<{ comparison: RivalComparison; elite: NonNullable<ToolsData["elite"]>; data: LeagueData; gameweek: number }>) {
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

export function LeaguePlayers({ comparison, data, gameweek, inPlay }: Readonly<{ comparison: RivalComparison; data: LeagueData; gameweek: number; /** FPL hasn't passed any armband on yet. */ inPlay: boolean }>) {
  return (
    <div className={STACK}>
      <div className="grid items-start gap-3 md:gap-[18px] lg:grid-cols-3">
        <Section id="they-have" title="They have, you don't" note="Most owned among these rivals first: the players who hurt you when they score.">
          <Differentials players={comparison.theyHave} empty="Nobody: you own everyone they do." of={comparison.rivals} data={data} />
        </Section>
        <Section id="you-have" title="You have, they don't" note={`Your players that at most ${DIFFERENTIAL_SHARE}% of these rivals own: where you gain on them.`}>
          <Differentials players={comparison.youHave} empty="None: your squad looks a lot like theirs." of={comparison.rivals} data={data} />
        </Section>
        <Section id="captain-split" title="Captain split" note={
            inPlay
              ? "As named at the deadline. FPL gives a vice-captain the armband only after the gameweek's last match."
              : "Who really had the armband: the vice-captain, when the captain didn't play."
          }>
          <Captains comparison={comparison} data={data} />
        </Section>
      </div>
      <div className="grid items-start gap-3 md:gap-[18px] lg:grid-cols-2">
        <Section id="league-ownership" title="Ownership in the league" note="Share of these rivals who own each player. Your own team isn't counted.">
          <Ownership comparison={comparison} data={data} />
        </Section>
        {data.elite && <Elite comparison={comparison} elite={data.elite} data={data} gameweek={gameweek} />}
      </div>
    </div>
  );
}
