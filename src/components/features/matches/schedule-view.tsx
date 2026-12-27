// The double and blank gameweek planner's sections. Server-rendered: no client JavaScript.

import type { CSSProperties } from "react";
import Link from "next/link";
import { DEADLINES_ID, PATHS, REMINDERS_ID } from "@/lib/site";
import type { PlannerFixture, PlannerWeek, SchedulePlanner, TeamRef } from "@/lib/stats/matches";
import { Card, Club, Group, md } from "./md";

const fixtureText = (f: PlannerFixture) => `${f.opponent} (${f.home ? "H" : "A"})`;
const fixtureWords = (f: PlannerFixture) => `${f.opponent} ${f.home ? "home" : "away"}`;

const club = (team: TeamRef, short = false) => (
  <Club code={team.short} name={team.name} short={short ? team.short : undefined} href={team.path || undefined} size={24} />
);

/** The band's "one main thing": the next double and the next blank, with the clubs in each. */
export function NextUp({ planner }: Readonly<{ planner: SchedulePlanner }>) {
  const double = planner.weeks.find((w) => w.doubles.length > 0);
  const blank = planner.weeks.find((w) => w.blanks.length > 0);
  if (!double && !blank) return null;
  const well = (title: string, week: PlannerWeek, teams: TeamRef[]) => (
    <div className={md.turf}>
      <h2>
        {title}: Gameweek {week.gameweek}
      </h2>
      {week.deadline && <p>Deadline {week.deadline}</p>}
      <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-2 text-base">
        {teams.map((t) => (
          <li key={t.id}>
            <Club code={t.short} name={t.short} href={t.path || undefined} size={24} />
          </li>
        ))}
      </ul>
    </div>
  );
  return (
    <div className="grid gap-2.5">
      {double && well("Next double", double, double.doubles.map((d) => d.team))}
      {blank && well("Next blank", blank, blank.blanks)}
    </div>
  );
}

function WeekCard({ week }: Readonly<{ week: PlannerWeek }>) {
  const quiet = week.doubles.length === 0 && week.blanks.length === 0;
  return (
    <li className={`panel ${md.card}`}>
      <header>
        <h3 className="kicker">Gameweek {week.gameweek}</h3>
        <span className={md.note}>
          {week.matches} match{week.matches === 1 ? "" : "es"}
          {week.deadline ? ` · Deadline ${week.deadline}` : ""}
        </span>
      </header>
      {quiet ? (
        <p className={md.note}>Every club plays once.</p>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 [&_li]:min-w-0 [&>div]:min-w-0">
          <div>
            <h4 className="kicker mb-1.5">Plays twice ({week.doubles.length})</h4>
            {week.doubles.length === 0 ? (
              <p className={md.note}>None</p>
            ) : (
              <ul className="grid gap-2">
                {week.doubles.map((d) => (
                  <li key={d.team.id}>
                    {club(d.team)}
                    <span className={`block pl-8 ${md.note}`}>{d.fixtures.map(fixtureWords).join(", ")}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
          <div>
            <h4 className="kicker mb-1.5">No match ({week.blanks.length})</h4>
            {week.blanks.length === 0 ? (
              <p className={md.note}>None</p>
            ) : (
              <ul className="grid gap-2">
                {week.blanks.map((t) => (
                  <li key={t.id}>{club(t)}</li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}
    </li>
  );
}

export function PlannerWeeks({ planner }: Readonly<{ planner: SchedulePlanner }>) {
  const flagged = planner.weeks.filter((w) => w.doubles.length > 0 || w.blanks.length > 0);
  return (
    <Group
      id="by-gameweek"
      title="Doubles and blanks by gameweek"
      note={`${flagged.length} of the ${planner.weeks.length} gameweeks still to come have a double or a blank. Gameweeks where every club plays once are left out.`}
    >
      <ul className="grid gap-3.5 md:gap-[18px] lg:grid-cols-2">
        {flagged.map((w) => (
          <WeekCard key={w.gameweek} week={w} />
        ))}
      </ul>
    </Group>
  );
}

export function PlannerGrid({ planner }: Readonly<{ planner: SchedulePlanner }>) {
  return (
    <Card
      id="grid"
      title="Matches per gameweek"
      note={
        <>
          <span className={md.swatch2}>2</span> a double, <span className={md.swatch0}>0</span> a blank, 1 a normal week.
          Hover over a number for the opponents.
        </>
      }
    >
      <div className="scroll-x" role="group" tabIndex={0} aria-label="Matches per club and gameweek">
        <table className={`${md.grid} ${md.count}`} style={{ "--weeks": planner.gameweeks.length + 1 } as CSSProperties}>
          <caption className="sr-only">Number of matches each club plays in each gameweek still to come</caption>
          <thead>
            <tr>
              <th scope="col">Club</th>
              {planner.gameweeks.map((gw) => (
                <th key={gw} scope="col">
                  <span className="sr-only">Gameweek </span>
                  {gw}
                </th>
              ))}
              <th scope="col">Total</th>
            </tr>
          </thead>
          <tbody>
            {planner.rows.map((row) => (
              <tr key={row.team.id}>
                <th scope="row">{club(row.team, true)}</th>
                {row.weeks.map((week, i) => (
                  <td
                    key={planner.gameweeks[i]}
                    data-n={week.length}
                    title={week.length ? week.map(fixtureText).join(", ") : "No match"}
                  >
                    {week.length}
                  </td>
                ))}
                <td>{row.total}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

/** Every deadline still to come: the list the calendar feed holds, for people who only want to look. */
export function Deadlines({ planner }: Readonly<{ planner: SchedulePlanner }>) {
  return (
    <Card
      id={DEADLINES_ID}
      title="Every FPL deadline still to come"
      note={
        <>
          In UK time. FPL moves later ones when matches are moved.{" "}
          <Link href={`${PATHS.briefing}#${REMINDERS_ID}`} prefetch={false} className="font-[650] text-brand hover:underline">
            Get them in your calendar
          </Link>
          , or see{" "}
          <Link href={PATHS.briefing} prefetch={false} className="font-[650] text-brand hover:underline">
            what to check before the next one
          </Link>
          .
        </>
      }
    >
      <table className="tbl max-w-[560px]">
        <caption className="sr-only">Fantasy Premier League deadlines still to come, in UK time</caption>
        <thead>
          <tr>
            <th scope="col">
              {/* The whole word doesn't fit beside a date at 320 px. */}
              <span aria-hidden className="sm:hidden">
                GW
              </span>
              <span className="max-sm:sr-only">Gameweek</span>
            </th>
            <th scope="col">Deadline</th>
            <th scope="col" className="num">
              Matches
            </th>
          </tr>
        </thead>
        <tbody>
          {planner.weeks.map((w) => (
            <tr key={w.gameweek}>
              <th scope="row" className="border-t border-row-line text-fg">
                {w.gameweek}
              </th>
              <td>{w.deadline && w.deadlineTime ? <time dateTime={w.deadlineTime}>{w.deadline.replace(" UK time", "")}</time> : "Not set"}</td>
              <td className="num">{w.matches}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </Card>
  );
}
