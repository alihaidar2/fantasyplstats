"use client";

// The league outlook: a manager's chance of winning their mini-league and of
// finishing above each rival, and their likely final points. It takes plain
// data (OutlookInput in src/lib/stats/league-sim/view.ts) and simulates in a
// worker, so any page with a league's teams can show it.
//
// NOT ON ANY PAGE YET. The test of 24 December 2026 (docs/league-simulator.md)
// found the chances calibrated but not reliably better than a random walk from
// the points gap, and the points range too wide, so the ship rule failed. Put
// it on a page only after a new test passes that rule, and then change METHOD
// and the note under the figures to what that test found.

import * as React from "react";
import { PROSE_LINK_CLASS } from "@/components/common/styles";
import { DEFAULT_RUNS, RANGE_SHARE } from "@/lib/stats/league-sim/engine";
import { buildOutlook, chancePercent, chanceText, outlookFromRivals, outlookState, simInput, type FromRivalsOptions, type Outlook, type OutlookInput } from "@/lib/stats/league-sim/view";
import type { RivalsAnswer } from "@/lib/stats/rivals";
import styles from "./league-outlook.module.css";
import { useLeagueSim } from "./use-league-sim";

const METHOD_URL = "https://github.com/alihaidar2/fantasyplstats/blob/master/docs/league-simulator.md";
/** The test (docs/league-simulator.md): copy it from there when it is run again. */
const METHOD = { teams: "1,300", from: 6, to: 16, season: "2026/27" } as const;

const number = (n: number) => n.toLocaleString("en-GB");
const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
const ordinal = (n: number) => {
  const tens = n % 100;
  const suffix = tens >= 11 && tens <= 13 ? "th" : (["th", "st", "nd", "rd"][n % 10] ?? "th");
  return `${number(n)}${suffix}`;
};
const leadWords = (lead: number) => (lead === 0 ? "Level" : `${number(Math.abs(lead))} ${lead > 0 ? "ahead" : "behind"}`);

/** A range of points is eleven characters: on a phone both figures step down so it fits its half of the card. */
const FIGURE = "max-sm:text-[23px]";

const Line = ({ children, status }: Readonly<{ children: React.ReactNode; status?: boolean }>) => (
  <p role={status ? "status" : undefined} className="panel px-[18px] py-6 text-[15px] leading-normal text-fg2 md:px-6">
    {children}
  </p>
);

function Heading({ children }: Readonly<{ children?: React.ReactNode }>) {
  return (
    <div>
      <h2 id="league-outlook" className="sec-title">
        Season outlook
      </h2>
      {children && <p className="mt-1.5 max-w-prose text-[15px] leading-normal text-subtle">{children}</p>}
    </div>
  );
}

function Figures({ outlook, input }: Readonly<{ outlook: Outlook; input: OutlookInput }>) {
  const teams = input.teams.length;
  const share = Math.round(RANGE_SHARE * 5);
  return (
    <dl className="strip strip-2">
      {outlook.win !== null ? (
        <div>
          <dt>Chance you win the league</dt>
          <dd className={FIGURE}>{capital(chanceText(outlook.win))}</dd>
          <dd>
            {ordinal(outlook.place)} of {teams} now, {outlook.remaining === 1 ? "1 gameweek" : `${outlook.remaining} gameweeks`} left
          </dd>
        </div>
      ) : (
        <div>
          <dt>Teams compared</dt>
          <dd className={FIGURE}>
            {teams}
            {input.leagueSize !== null && input.leagueSize > teams && ` of ${number(input.leagueSize)}`}
          </dd>
          <dd>Not the whole league, so no chance of winning it is given</dd>
        </div>
      )}
      <div>
        <dt>Your likely final points</dt>
        <dd className={FIGURE}>
          <span aria-hidden>
            {number(outlook.low)}–{number(outlook.high)}
          </span>
          <span className="sr-only">
            {number(outlook.low)} to {number(outlook.high)}
          </span>
        </dd>
        <dd>
          About {share} in 5 made-up seasons end in this range
        </dd>
      </div>
    </dl>
  );
}

function Rivals({ outlook }: Readonly<{ outlook: Outlook }>) {
  const withWins = outlook.rivals.some((r) => r.win !== null);
  return (
    <section aria-labelledby="outlook-rivals" className="panel min-w-0 p-[18px] md:p-6">
      <h3 id="outlook-rivals" className="kicker">
        Finishing above each rival
      </h3>
      <p className="mt-1.5 max-w-prose text-sm leading-normal text-subtle">
        In table order. A rival with a squad like yours is harder to catch and harder to lose a lead to: you gain and lose the same points.
      </p>
      <table aria-label="Your chance of finishing above each rival" className={`tbl mt-3.5 ${styles.table}`}>
        <thead>
          <tr>
            <th scope="col">Team</th>
            <th scope="col" className="num">
              You are
            </th>
            {withWins && (
              <th scope="col" className={`num ${styles.wide}`}>
                They win the league
              </th>
            )}
            <th scope="col" className="num">
              <span className="max-sm:hidden">You finish above</span>
              <span className="sm:hidden">Finish above</span>
            </th>
            <td className={styles.bars} />
          </tr>
        </thead>
        <tbody>
          {outlook.rivals.map((r) => (
            <tr key={r.id}>
              <td>
                {/* A long name takes two lines on a phone rather than losing its end. */}
                <span className="block font-[650] max-sm:line-clamp-2 max-sm:leading-tight max-sm:whitespace-normal sm:truncate">{r.name}</span>
              </td>
              <td className="num whitespace-nowrap">{leadWords(r.lead)}</td>
              {withWins && <td className={`num whitespace-nowrap ${styles.wide}`}>{r.win === null ? "" : capital(chanceText(r.win))}</td>}
              <td className="num font-[650] whitespace-nowrap">{capital(chanceText(r.above))}</td>
              <td className={styles.bars} aria-hidden>
                <span className="bar h-2">
                  <span style={{ width: `${chancePercent(r.above)}%` }} />
                </span>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

/** What the figures leave out, said once under them. */
function Notes({ outlook, input }: Readonly<{ outlook: Outlook; input: OutlookInput }>) {
  const unknown = input.teams.filter((t) => t.squad === null).length;
  return (
    <p className="max-w-prose text-sm leading-normal text-subtle">
      These are chances, not promises: {number(DEFAULT_RUNS)} made-up rests of the season, each a mix of luck, a little skill and the players
      you and your rivals share. Tested on about {METHOD.teams} teams over Gameweeks {METHOD.from} to {METHOD.to} of {METHOD.season}, where the
      chances it gave came true about as often as it said; nothing longer than ten gameweeks ahead could be tested, so the end of the season
      is an estimate.{" "}
      {!outlook.chipsCounted && "Chips aren't counted: everyone is treated as having the same ones left. "}
      {unknown > 0 && `${unknown === 1 ? "One team's squad isn't" : `${unknown} teams' squads aren't`} known (a Free Hit lasts one gameweek), so ${unknown === 1 ? "it is" : "they are"} treated as an average squad. `}
      <a href={METHOD_URL} className={PROSE_LINK_CLASS}>
        How it is worked out and how it tested
      </a>
      .
    </p>
  );
}

/** The panel. `input` should be the same object between renders (useMemo), or the league is simulated again. */
export function LeagueOutlook({ input }: Readonly<{ input: OutlookInput }>) {
  const state = outlookState(input);
  const sim = React.useMemo(() => (state === "ready" ? simInput(input) : null), [input, state]);
  const simulation = useLeagueSim(sim);
  const outlook = React.useMemo(() => (simulation.status === "done" ? buildOutlook(input, simulation.result) : null), [input, simulation]);

  let body: React.ReactNode;
  if (state === "alone") body = <Line>Nobody else in this league has a team to finish above yet.</Line>;
  else if (state === "finished") {
    const you = input.teams.find((t) => t.id === input.you)!;
    const place = 1 + input.teams.filter((t) => t.total > you.total).length;
    body = (
      <Line>
        The season is over, so there is nothing left to work out: you finished {ordinal(place)} of the {input.teams.length} teams compared, on{" "}
        {number(you.total)} points.
      </Line>
    );
  } else if (simulation.status === "running") body = <Line status>Working out the chances…</Line>;
  else if (!outlook) body = <Line>The chances couldn&apos;t be worked out in this browser. Everything else on the page still works.</Line>;
  else
    body = (
      <>
        <Figures outlook={outlook} input={input} />
        <Rivals outlook={outlook} />
        <Notes outlook={outlook} input={input} />
      </>
    );

  return (
    <section aria-labelledby="league-outlook" className="flex min-w-0 flex-col gap-3 md:gap-[18px]">
      <Heading>{state === "ready" && "Where the league could end up, from everyone's points so far and how alike the squads are."}</Heading>
      {body}
    </section>
  );
}

/** The panel for the rival analysis answer. */
export function RivalsOutlook({ answer, ...options }: Readonly<{ answer: RivalsAnswer } & FromRivalsOptions>) {
  const { settled, lastGameweek, season, from, histories } = options;
  const input = React.useMemo(
    () => outlookFromRivals(answer, { settled, lastGameweek, season, from, histories }),
    [answer, settled, lastGameweek, season, from, histories],
  );
  return <LeagueOutlook input={input} />;
}
