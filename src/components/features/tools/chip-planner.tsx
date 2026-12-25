"use client";

// The chip planner (/tools/chips/): what each chip is worth to the visitor's
// squad in the gameweeks the site has expected points for, and what FPL's
// fixture list says about the gameweeks after that. The squad is the squad
// planner's (its link or the one saved in this browser) or a team imported by
// id; with neither, a labelled example. The sums are src/lib/stats/chip-planner.ts;
// the two searches run in a Web Worker loaded only when asked for
// (use-chip-search.ts). Values and what they rest on, never what to do.

import * as React from "react";
import Link from "next/link";
import { POS_CLASS } from "@/components/common/pos";
import { Strip } from "@/components/common/strip";
import { PROSE_LINK_CLASS } from "@/components/common/styles";
import { planInput, DEFAULT_PLAN_OPTIONS } from "@/lib/stats/best-plan";
import { CHIP_BENCHMARKS, CHIP_SEARCH_SHOWN, CHIP_VALUE_TEST } from "@/lib/stats/chip-benchmarks";
import {
  CHIP_LABELS,
  CHIP_ORDER,
  CHIP_SETS,
  chipOutlook,
  chipStatus,
  playedFromHistory,
  quickValues,
  rulesKnown,
  runDifficulty,
  setPlayed,
  squadConcerns,
  type ChipCalendar,
  type ChipName,
  type ChipsPlayed,
  type OutlookWeek,
  type QuickValue,
} from "@/lib/stats/chip-planner";
import { PATHS } from "@/lib/site";
import type { TeamAnswer } from "@/lib/stats/team-import";
import {
  decodePlannerState,
  encodePlannerState,
  formatTenths,
  isOtherSeason,
  MAX_FREE_TRANSFERS,
  overLimitFor,
  lastingSquad,
  SQUAD_SIZE,
  TOOLS_PATHS,
  type PlannerState,
  type ToolPlayer,
  type ToolsData,
} from "@/lib/stats/tools";
import { inputProblem, type SolveInput } from "@/lib/stats/transfer-plan";
import { readSavedChips, saveChips } from "./chips-storage";
import { PLANNER_STORAGE_KEY, readSavedPlan, savedPlanFromOtherSeason } from "./planner-storage";
import { TeamImport } from "./team-import";
import { ChipCard, PlayerRow, TestLine, Tile, list, plural, signed, statusOf, tileState, type CardProps } from "./chip-cards";
import { ToolsDataStatus, useToolsData } from "./use-tools-data";
import styles from "./chip-planner.module.css";

interface Props {
  /** The build's snapshot time: which /tools/data.json to ask for. */
  version: string;
  calendar: ChipCalendar;
  /** "Sat 26 Dec, 11:00 UK time" by gameweek, worked out at build time. */
  deadlines: Readonly<Record<string, string>>;
  /** The most-owned legal squad, shown (and labelled) when the visitor has none. */
  example: readonly number[] | null;
}

type Source = "link" | "saved" | "import" | "example" | "none";

interface Loaded {
  plan: PlannerState;
  source: Source;
  /** The imported team's name. */
  team?: string;
}


const isWhole = (plan: PlannerState) => lastingSquad(plan).length === SQUAD_SIZE && (plan.chip === "freehit" || plan.transfers.every((t) => t.in !== null));

/** The planner's link if the address has one for this season, else the squad saved in this browser. */
function initialSquad(data: ToolsData): Loaded {
  const search = window.location.search;
  if (new URLSearchParams(search).has("squad") && !isOtherSeason(search, data.season)) {
    return { plan: decodePlannerState(search, data.byId).state, source: "link" };
  }
  const saved = readSavedPlan(data.season);
  return saved ? { plan: decodePlannerState(saved, data.byId).state, source: "saved" } : { plan: decodePlannerState("", data.byId).state, source: "none" };
}

/** The example as a planner state: the XI first, as the page was given it. */
function examplePlan(example: readonly number[], data: ToolsData): PlannerState | null {
  const squad = example.filter((id) => data.byId.has(id));
  if (squad.length !== SQUAD_SIZE) return null;
  const plan: PlannerState = { mode: "transfers", squad, transfers: [], starters: squad.slice(0, 11), captain: null, vice: null, bank: 0, freeTransfers: 1, chip: "none" };
  return plan;
}

// ─── The four chips ─────────────────────────────────────────────────────────

function BenchBoost({ data, gameweeks, played, known, quick }: CardProps & { quick: readonly QuickValue[] }) {
  return (
    <ChipCard
      chip="bboost"
      status={statusOf("bboost", gameweeks, played, known)}
      what="Your four substitutes' points count too. The figure is their expected points, with the line-up that expects the most."
      detail={
        <details className={styles.more}>
          <summary>Who is on the bench each gameweek</summary>
          <div className={styles.weeks}>
            {quick.map((q) => (
              <div key={q.week}>
                <h4>Gameweek {gameweeks[q.week]}</h4>
                <ul>
                  {q.lineup.bench.map((id) => {
                    const p = data.byId.get(id);
                    return <PlayerRow key={id} player={p} figure={(p?.xpWeeks?.[q.week] ?? 0).toFixed(1)} />;
                  })}
                </ul>
              </div>
            ))}
          </div>
        </details>
      }
      notes={
        <>
          <p>
            <b className="font-[650] text-fg">What it leaves out.</b> Without the chip a substitute still comes on when a starter doesn&apos;t play: in the
            solver&apos;s test that brought in about a tenth of the bench&apos;s points, so the chip adds a little less than the figure. A cheap bench
            player who rarely starts has a low figure for that reason, not a missing one.
          </p>
          <p>
            <b className="font-[650] text-fg">What would change it.</b> Who you bench, a transfer for a substitute, a start chance moving, and a double or
            blank for a substitute&apos;s club.
          </p>
          <TestLine test={CHIP_VALUE_TEST.chips.bboost} unit="the bench's figure" />
        </>
      }
    >
      <ul className={styles.tiles}>
        {quick.map((q) => {
          const state = tileState("bboost", gameweeks[q.week], played, known);
          return <Tile key={q.week} gameweek={gameweeks[q.week]} state={state} value={state ? undefined : signed(q.bench)} note={state ? "This set's is gone" : "bench of 4"} />;
        })}
      </ul>
    </ChipCard>
  );
}

function TripleCaptain({ data, gameweeks, played, known, quick }: CardProps & { quick: readonly QuickValue[] }) {
  const name = (id: number) => data.byId.get(id)?.name ?? "A player";
  return (
    <ChipCard
      chip="3xc"
      status={statusOf("3xc", gameweeks, played, known)}
      what="Your captain's points count three times, not twice. The figure is the expected points of the starter who expects the most."
      detail={
        <details className={styles.more}>
          <summary>The next best starter each gameweek</summary>
          <div className={styles.weeks}>
            {quick.map((q) => (
              <div key={q.week}>
                <h4>Gameweek {gameweeks[q.week]}</h4>
                <ul>
                  <PlayerRow player={data.byId.get(q.lineup.captain)} figure={q.captain.toFixed(1)} />
                  {q.runnerUp && <PlayerRow player={data.byId.get(q.runnerUp.id)} figure={q.runnerUp.points.toFixed(1)} />}
                </ul>
              </div>
            ))}
          </div>
        </details>
      }
      notes={
        <>
          <p>
            <b className="font-[650] text-fg">What it leaves out.</b> It rests on one player in one gameweek. The site&apos;s test found no evidence that its
            highest figure picks a better captain than the most-captained player does, so this says how much is at stake, not who to pick.
          </p>
          <p>
            <b className="font-[650] text-fg">What would change it.</b> A double gameweek for a player you own (two matches, about twice the figure), an
            injury or a rest, and a transfer for someone who expects more.
          </p>
          <TestLine test={CHIP_VALUE_TEST.chips["3xc"]} unit="the figure" captain />
        </>
      }
    >
      <ul className={styles.tiles}>
        {quick.map((q) => {
          const state = tileState("3xc", gameweeks[q.week], played, known);
          return <Tile key={q.week} gameweek={gameweeks[q.week]} state={state} value={state ? undefined : signed(q.captain)} note={state ? "This set's is gone" : name(q.lineup.captain)} />;
        })}
      </ul>
    </ChipCard>
  );
}

/** Why these two chips have no figure, in two sentences, with the way to the method. */
function NoFigure({ chip }: Readonly<{ chip: "freehit" | "wildcard" }>) {
  const test = CHIP_VALUE_TEST.chips[chip];
  return (
    <p className={styles.tested}>
      <b className="font-[650] text-fg">No figure in points.</b> The site tested working out one (the best squad its estimates can find): on{" "}
      {test.gameweeks} past gameweeks it promised {signed(test.expected.value)} and what happened was {signed(test.happened.value)}, so it isn&apos;t
      shown.{" "}
      <a href="#chips-method" className={PROSE_LINK_CLASS}>
        How it was tested
      </a>
      .
    </p>
  );
}

/** What the chip brought the managers in the recorded histories, with its interval. */
function Yardstick({ chip }: Readonly<{ chip: ChipName }>) {
  const row = CHIP_BENCHMARKS.rows.find((r) => r.chip === chip);
  if (!row) return null;
  return (
    <p>
      <b className="font-[650] text-fg">How it has done for others.</b> {row.group}, {row.n.toLocaleString("en-GB")} plays in Gameweeks {CHIP_BENCHMARKS.from}{" "}
      to {CHIP_BENCHMARKS.to}: {signed(row.result.value)} on average ({signed(row.result.low)} to {signed(row.result.high)}) by a rough measure, {" "}
      <a href="#chips-usual" className={PROSE_LINK_CLASS}>
        explained below
      </a>
      . The range includes nothing at all.
    </p>
  );
}

interface KnownProps extends CardProps {
  squad: readonly ToolPlayer[];
  /** The outlook's gameweeks, the next one first. */
  weeks: readonly OutlookWeek[];
}

const names = (ids: readonly number[], data: ToolsData) => list(ids.map((id) => data.byId.get(id)?.name ?? "a player"));

/** The squad's players who may not play the next gameweek, each with why. */
function Concerns({ data, squad }: Readonly<{ data: ToolsData; squad: readonly ToolPlayer[] }>) {
  const { flagged, unlikely } = squadConcerns(squad);
  if (flagged.length + unlikely.length === 0) return <p className="text-[15px] text-fg2">Nobody is flagged by FPL, and nobody&apos;s start chance is under 60%.</p>;
  return (
    <ul>
      {flagged.map((id) => {
        const p = data.byId.get(id);
        return <PlayerRow key={id} player={p} note={p?.availability?.news || "Flagged by FPL"} figure={p?.availability?.chance != null ? `${p.availability.chance}%` : undefined} />;
      })}
      {unlikely.map((id) => {
        const p = data.byId.get(id);
        return <PlayerRow key={id} player={p} note="start chance, the site's estimate" figure={`${Math.round((p?.startChance ?? 0) * 100)}%`} />;
      })}
    </ul>
  );
}

function FreeHitKnown({ data, gameweeks, played, known, squad, weeks }: KnownProps) {
  const { flagged, unlikely } = squadConcerns(squad);
  const shown = weeks.filter((w) => gameweeks.includes(w.gameweek));
  return (
    <ChipCard
      chip="freehit"
      status={statusOf("freehit", gameweeks, played, known)}
      what="Any squad you can afford for one gameweek, then yours comes back. What it can replace is players of yours who won't play, so each gameweek shows how many of your 15 have no match."
      detail={
        <details className={styles.more}>
          <summary>Who may not play</summary>
          <div className={styles.weeks}>
            {shown.map((w) => (
              <div key={w.gameweek}>
                <h4>Gameweek {w.gameweek}</h4>
                <p className="text-[15px] text-fg2">
                  {w.blanks.length > 0 ? `No match: ${names(w.blanks, data)}.` : "Everyone has a match."}
                  {w.doubles.length > 0 ? ` Two matches: ${names(w.doubles, data)}.` : ""}
                </p>
              </div>
            ))}
            <div>
              <h4>Flagged or unlikely to start, as things stand</h4>
              <Concerns data={data} squad={squad} />
            </div>
          </div>
        </details>
      }
      notes={
        <>
          <NoFigure chip="freehit" />
          <p>
            <b className="font-[650] text-fg">What is and isn&apos;t known.</b> Matches are FPL&apos;s fixture list today. Flags and start chances are about
            the next gameweek only; nothing is known yet about who will be fit for the ones after.
          </p>
          <p>
            <b className="font-[650] text-fg">What would change it.</b> A blank or double announced for a club you own, an injury, and your own transfers
            before then.
          </p>
          <Yardstick chip="freehit" />
        </>
      }
    >
      <ul className={styles.tiles}>
        {shown.map((w, i) => {
          const state = tileState("freehit", w.gameweek, played, known);
          const doubts = flagged.length + unlikely.length;
          return (
            <Tile
              key={w.gameweek}
              gameweek={w.gameweek}
              state={state}
              value={state ? undefined : String(w.blanks.length)}
              note={
                state
                  ? "This set's is gone"
                  : `with no match${w.doubles.length > 0 ? `, ${w.doubles.length} with two` : ""}${w.difficulty === null ? "" : `; difficulty ${w.difficulty.toFixed(1)}`}${i === 0 && w.gameweek === gameweeks[0] ? `; ${doubts} flagged or unlikely to start` : ""}`
              }
            />
          );
        })}
      </ul>
    </ChipCard>
  );
}

function WildcardKnown({ data, gameweeks, played, known, squad, weeks }: KnownProps) {
  const { flagged, unlikely } = squadConcerns(squad);
  const state = tileState("wildcard", gameweeks[0], played, known);
  const near = runDifficulty(weeks, 3);
  const far = runDifficulty(weeks, 6);
  const span = Math.min(6, weeks.length);
  const set = known ? weeks.filter((w) => w.set === weeks[0]?.set) : weeks;
  const doubles = set.filter((w) => w.doubles.length > 0).map((w) => w.gameweek);
  const blanks = set.filter((w) => w.blanks.length > 0).map((w) => w.gameweek);
  const gws = (ids: readonly number[]) => list(ids.map((gw) => `Gameweek ${gw}`));
  return (
    <ChipCard
      chip="wildcard"
      status={statusOf("wildcard", gameweeks, played, known)}
      what="Unlimited free transfers at one deadline, and the squad stays. What it can fix is a squad with players missing or a hard run ahead, so this shows both for your 15 as they stand."
      detail={
        <details className={styles.more}>
          <summary>Who is flagged or unlikely to start</summary>
          <div className={styles.weeks}>
            <div>
              <Concerns data={data} squad={squad} />
            </div>
          </div>
        </details>
      }
      notes={
        <>
          <NoFigure chip="wildcard" />
          <p>
            <b className="font-[650] text-fg">What is and isn&apos;t known.</b> Difficulty is FPL&apos;s own rating of each match (1 easiest, 5 hardest), averaged
            over your 15 players&apos; matches; 3.0 is the middle. For your players, FPL&apos;s list has{" "}
            {doubles.length > 0 ? `a double in ${gws(doubles)}` : "no double"} and {blanks.length > 0 ? `a blank in ${gws(blanks)}` : "no blank"}
            {known ? " before this set of chips runs out" : ""}; more can be announced.
          </p>
          <p>
            <b className="font-[650] text-fg">What would change it.</b> Injuries and returns, your own transfers (each one does part of a Wildcard&apos;s
            job), and fixtures being moved.
          </p>
          <Yardstick chip="wildcard" />
        </>
      }
    >
      <ul className={styles.tiles}>
        {state ? (
          <Tile gameweek={gameweeks[0]} state={state} note="This set's is gone" />
        ) : (
          <>
            <Tile label="Flagged now" value={String(flagged.length)} note={`of your 15, by FPL${unlikely.length > 0 ? `; ${unlikely.length} more unlikely to start` : ""}`} />
            <Tile label="Difficulty, next 3" value={near === null ? undefined : near.toFixed(1)} state={near === null ? "none" : undefined} note={`Gameweeks ${gameweeks[0]} to ${weeks[Math.min(2, weeks.length - 1)]?.gameweek}`} />
            <Tile label={`Difficulty, next ${span}`} value={far === null ? undefined : far.toFixed(1)} state={far === null ? "none" : undefined} note={`to Gameweek ${weeks[span - 1]?.gameweek}`} />
          </>
        )}
      </ul>
    </ChipCard>
  );
}

/**
 * The two cards with a searched figure, and with them the search's worker: only in the build when
 * CHIP_SEARCH_SHOWN is on. next.config.ts hands the constant to the bundler as `process.env.CHIP_SEARCH_SHOWN`
 * (keep that literal form), which is what lets it drop this import, and the files behind it, while it is off.
 */
const SearchedCards = process.env.CHIP_SEARCH_SHOWN === "true" ? React.lazy(() => import("./chip-search-cards")) : null;


// ─── Which chips are left ───────────────────────────────────────────────────

function ChipsLeft({
  next,
  played,
  fromFpl,
  deadlines,
  onChange,
}: Readonly<{ next: number; played: ChipsPlayed; fromFpl: string | null; deadlines: Props["deadlines"]; onChange: (next: ChipsPlayed) => void }>) {
  const status = chipStatus(next, played);
  if (status.length === 0) return null;
  const { set, lastGameweek, deadlinesLeft } = status[0];
  const range = CHIP_SETS[set];
  const later = CHIP_SETS[set + 1];
  const last = deadlines[String(lastGameweek)];
  return (
    <section aria-labelledby="chips-left" className="panel flex flex-col gap-3 px-4 py-3.5 md:px-5 md:py-4">
      <h2 id="chips-left" className="kicker">
        Chips you have left
      </h2>
      <p className="max-w-prose text-[15px] leading-normal text-fg2">
        This season has two sets of the four chips. The {set === 0 ? "first" : "second"} is for Gameweeks {range.from} to {range.to}: a chip of it not played by
        the Gameweek {lastGameweek} deadline{last ? ` (${last})` : ""} is lost. That is {plural(deadlinesLeft, "deadline")} away, and only one chip can be
        played in a gameweek.
        {later ? ` A new set of all four comes for Gameweeks ${later.from} to ${later.to}, whatever you do with this one.` : ""}
      </p>
      <fieldset className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
        <legend className="mb-2 text-[15px] font-[650]">Tick the ones you have already played from this set</legend>
        {status.map((s) => (
          <label key={s.chip} className={styles.check}>
            <input type="checkbox" checked={s.played} onChange={(event) => onChange(setPlayed(played, set, s.chip, event.target.checked))} />
            <span>
              <span className="font-[650]">{CHIP_LABELS[s.chip]}</span>
              <small className="block text-subtle">{s.played ? "Played" : "Left"}</small>
            </span>
          </label>
        ))}
      </fieldset>
      <p className="text-sm leading-normal text-subtle">
        {fromFpl ? `Ticked from ${fromFpl}'s history on FPL. ` : "FPL only shows a team's chips to the site when you import it by id. "}
        Your ticks are kept in this browser for this season.
      </p>
    </section>
  );
}

// ─── The gameweeks after ────────────────────────────────────────────────────

function OutlookRow({ week, data, deadline, valued }: Readonly<{ week: OutlookWeek; data: ToolsData; deadline: string | undefined; valued: boolean }>) {
  const names = (ids: readonly number[]) => list(ids.map((id) => data.byId.get(id)?.name ?? "a player"));
  return (
    <tr>
      <th scope="row" className="py-[10px] pr-4 text-left align-top font-[650] whitespace-nowrap">
        Gameweek {week.gameweek}
        {deadline && <small className="block font-normal text-subtle">{deadline.replace(" UK time", "")}</small>}
        {valued && <small className="block font-normal text-subtle">valued above</small>}
      </th>
      <td className="whitespace-normal!">
        {week.doubles.length + week.blanks.length > 0 ? (
          <>
            {week.doubles.length > 0 && (
              <span className="block">
                <b className="font-[750]">{week.doubles.length} with two matches</b>: {names(week.doubles)}
              </span>
            )}
            {week.blanks.length > 0 && (
              <span className="block">
                <b className="font-[750]">{week.blanks.length} with no match</b>: {names(week.blanks)}
              </span>
            )}
            <small className="block text-subtle">Known: in FPL&apos;s fixture list</small>
          </>
        ) : week.announced ? (
          <>
            None of yours
            <small className="block text-subtle">
              Known: {week.clubDoubles > 0 ? `${plural(week.clubDoubles, "club")} with two matches` : ""}
              {week.clubDoubles > 0 && week.clubBlanks > 0 ? ", " : ""}
              {week.clubBlanks > 0 ? `${plural(week.clubBlanks, "club")} with none` : ""}
            </small>
          </>
        ) : (
          <span className={styles.unknown}>None announced. Not yet known</span>
        )}
      </td>
      <td className="num align-top">
        {week.difficulty === null ? (
          "—"
        ) : (
          <>
            {week.difficulty.toFixed(1)}
            <span className="bar mt-1.5 ml-auto h-2 w-16">
              <span className="bg-fg2!" style={{ width: `${(week.difficulty / 5) * 100}%` }} />
            </span>
          </>
        )}
      </td>
    </tr>
  );
}

function Outlook({
  data,
  calendar,
  deadlines,
  squad,
  played,
  valued,
}: Readonly<{ data: ToolsData; calendar: ChipCalendar; deadlines: Props["deadlines"]; squad: readonly ToolPlayer[]; played: ChipsPlayed; valued: readonly number[] }>) {
  const outlook = chipOutlook(squad, calendar, played);
  const known = rulesKnown(calendar.season);
  if (outlook.weeks.length === 0) return null;
  const groups = known
    ? CHIP_SETS.map((set, index) => ({ set, index, weeks: outlook.weeks.filter((w) => w.set === index) })).filter((g) => g.weeks.length > 0)
    : [{ set: null, index: -1, weeks: outlook.weeks }];
  const club = (id: number) => data.teams.get(id)?.short ?? "?";
  return (
    <section aria-labelledby="chips-ahead" className="flex flex-col gap-4">
      <header className="flex flex-col gap-2">
        <h2 id="chips-ahead" className="sec-title">
          Every gameweek still to come
        </h2>
        <p className="max-w-prose text-base leading-normal text-fg2">
          Expected points stop after {valued.length > 0 ? `Gameweek ${valued[valued.length - 1]}` : "the gameweeks above"}, so later gameweeks have no value
          here. What can be compared is what FPL&apos;s fixture list says today for your 15 players: who plays twice, who doesn&apos;t play, and how hard
          the matches are rated (1 easiest, 5 hardest). A double or blank appears only when FPL moves a match, usually for a cup tie, so a gameweek
          with none announced may still get one. Nothing here guesses which.
        </p>
      </header>
      <div className="panel px-4 py-2 md:px-5">
        <div className="scroll-x" role="group" tabIndex={0} aria-label="Every gameweek still to come for your squad">
          <table aria-labelledby="chips-ahead" className={`tbl ${styles.outlook}`}>
            <thead>
              <tr>
                <th scope="col">Gameweek</th>
                <th scope="col">Doubles and blanks for your players</th>
                <th scope="col" className="num">
                  Difficulty
                </th>
              </tr>
            </thead>
            {groups.map((group) => {
              const left = group.set ? CHIP_ORDER.filter((chip) => !played.sets[group.index]?.includes(chip)) : [];
              return (
                <tbody key={group.index}>
                  {group.set && (
                    <tr>
                      <th colSpan={3} scope="rowgroup" className={styles.group}>
                        {group.index === 0 ? "First" : "Second"} set of chips, Gameweeks {group.set.from} to {group.set.to}.{" "}
                        <span className="font-normal">
                          {left.length === 0 ? "You have played all four." : `You have ${list(left.map((c) => CHIP_LABELS[c]))} left.`} Last deadline: Gameweek{" "}
                          {group.set.to}
                          {deadlines[String(group.set.to)] ? `, ${deadlines[String(group.set.to)]}` : ""}.
                        </span>
                      </th>
                    </tr>
                  )}
                  {group.weeks.map((week) => (
                    <OutlookRow key={week.gameweek} week={week} data={data} deadline={deadlines[String(week.gameweek)]} valued={valued.includes(week.gameweek)} />
                  ))}
                </tbody>
              );
            })}
          </table>
        </div>
      </div>
      {outlook.unscheduledTotal > 0 && (
        <p className="max-w-prose text-[15px] leading-normal text-fg2">
          <b className="font-[650] text-fg">Known to be coming, date unknown.</b> {plural(outlook.unscheduledTotal, "match", "matches")} in FPL&apos;s list{" "}
          {outlook.unscheduledTotal === 1 ? "has" : "have"} no gameweek yet. Each will give both clubs a second match in whichever gameweek it lands in.
          {outlook.unscheduled.length > 0
            ? ` For your squad: ${list(outlook.unscheduled.map(([home, away, players]) => `${club(home)} v ${club(away)} (${plural(players, "player")} of yours)`))}.`
            : " None involves a club you have players from."}
        </p>
      )}
      <p className="text-[15px] text-fg2">
        Every club&apos;s doubles and blanks are on the{" "}
        <Link href={PATHS.schedule} className={PROSE_LINK_CLASS}>
          double and blank planner
        </Link>
        .
      </p>
    </section>
  );
}

// ─── The page ───────────────────────────────────────────────────────────────

function Planner({ data, calendar, deadlines, example }: Readonly<Omit<Props, "version"> & { data: ToolsData }>) {
  // Mounted only in the browser, once the data has loaded, so reading the address and storage here can't cause a hydration mismatch.
  const [loaded, setLoaded] = React.useState<Loaded>(() => initialSquad(data));
  const [free, setFree] = React.useState<number | null>(null);
  const [played, setPlayedState] = React.useState<ChipsPlayed>(() => readSavedChips(data.season));
  const [fromFpl, setFromFpl] = React.useState<string | null>(null);
  const values = React.useRef<HTMLHeadingElement>(null);

  const own = isWhole(loaded.plan);
  const sample = React.useMemo(() => (own || !example ? null : examplePlan(example, data)), [own, example, data]);
  const plan = own ? loaded.plan : sample;
  const source: Source = own ? loaded.source : sample ? "example" : "none";
  const known = rulesKnown(data.season) && rulesKnown(calendar.season);
  const freeTransfers = free ?? plan?.freeTransfers ?? 1;

  const input: SolveInput | null = React.useMemo(
    () => (plan ? planInput({ ...plan, chip: "none", freeTransfers }, data, DEFAULT_PLAN_OPTIONS) : null),
    [plan, freeTransfers, data],
  );
  // The chips are for the squad as it will stand, whichever transfers led to it.
  const problem = input ? inputProblem({ ...input, justBought: [] }) : null;
  const overLimit = own && plan ? overLimitFor(plan, data) : null;
  const gameweeks = input ? (data.projections?.gameweeks ?? []).slice(0, input.weights.length) : [];
  const quick = React.useMemo(() => (input && !problem ? quickValues(input) : []), [input, problem]);
  const key = input ? JSON.stringify([data.generatedAt, input.squad, input.bank, input.freeTransfers]) : "";

  const changePlayed = (next: ChipsPlayed) => {
    setPlayedState(next);
    setFromFpl(null);
    saveChips(next);
  };
  const onImport = (next: PlannerState, team: string, answer: TeamAnswer) => {
    setLoaded({ plan: next, source: "import", team });
    setFree(null);
    // The planner's own squad is only filled in when it has none: an import here never replaces one.
    try {
      if (!readSavedPlan(data.season)) {
        window.localStorage.setItem(PLANNER_STORAGE_KEY, JSON.stringify({ season: data.season, search: encodePlannerState(next, data.season) }));
      }
    } catch {
      // Storage is blocked: the team is still used on this page.
    }
    if (answer.chips) {
      const fromHistory = playedFromHistory(data.season, answer.chips);
      setPlayedState(fromHistory);
      setFromFpl(team);
      saveChips(fromHistory);
    }
    values.current?.focus();
  };

  const squad = React.useMemo(() => (plan ? lastingSquad(plan).flatMap((id) => data.byId.get(id) ?? []) : []), [plan, data]);
  const next = calendar.gameweeks[0]?.[0] ?? null;
  const otherSeason = !own ? savedPlanFromOtherSeason(data.season) : null;
  const noFigures = !data.projections
    ? "The site has no expected points right now (they start at Gameweek 4 and stop when the season ends), so no chip can be valued. The gameweeks ahead are still below."
    : !data.projections.weights
      ? "This copy of the data has no expected points by gameweek. Reload the page to get the newest."
      : null;
  const cards: CardProps = { data, gameweeks, played, known };
  const weeks = React.useMemo(() => chipOutlook(squad, calendar, played).weeks, [squad, calendar, played]);
  // Without expected points the two chips that are shown from the fixture list still have their gameweeks.
  const factWeeks = gameweeks.length > 0 ? gameweeks : weeks.slice(0, 3).map((w) => w.gameweek);
  const facts = { ...cards, gameweeks: factWeeks, squad, weeks };

  return (
    <div className={styles.page}>
      <div className="grid gap-3 md:gap-[18px] lg:grid-cols-2">
        <section aria-labelledby="chips-squad" className="panel flex flex-col gap-3 px-4 py-3.5 md:px-5 md:py-4">
          <h2 id="chips-squad" className="kicker">
            {own ? "Your squad" : "No squad yet."}
          </h2>
          {own && plan ? (
            <>
              <p className="max-w-prose text-[15px] leading-normal text-fg2">
                {loaded.source === "import"
                  ? `${loaded.team ?? "Your team"}, as it was at the last deadline: transfers made since aren't public.`
                  : loaded.source === "link"
                    ? "The squad in this page's link."
                    : "The squad saved in this browser by the squad planner, with the transfers planned there."}{" "}
                {formatTenths(input?.bank ?? plan.bank)} in the bank. Prices are today&apos;s, not your selling prices.
              </p>
              {overLimit && <p className="max-w-prose text-[15px] leading-normal text-fg2">{overLimit} A Wildcard or Free Hit squad has to meet that limit too.</p>}
              <ul className={styles.squad}>
                {squad.map((p) => (
                  <li key={p.id} className={POS_CLASS[p.position]}>
                    <span className="pos">{p.team}</span> {p.name}
                  </li>
                ))}
              </ul>
              <div className="flex flex-wrap items-end gap-3">
{CHIP_SEARCH_SHOWN && (
                                  <label className="flex flex-col gap-1.5 text-[15px] font-[650]">
                  Free transfers
                  <select className="field w-28" value={freeTransfers} onChange={(event) => setFree(Number(event.target.value))}>
                    {Array.from({ length: MAX_FREE_TRANSFERS + 1 }, (_, n) => (
                      <option key={n} value={n}>
                        {n}
                      </option>
                    ))}
                  </select>
                </label>
                )}
                <Link href={`${TOOLS_PATHS.planner}?${encodePlannerState(plan, data.season)}`} className="btn min-h-12" prefetch={false}>
                  Open it in the squad planner
                </Link>
              </div>
            </>
          ) : (
            <>
              <p className="max-w-prose text-[15px] leading-normal text-fg2">
                {otherSeason
                  ? "The squad saved in this browser is from another season, when its player ids meant other players. "
                  : loaded.plan.squad.length > 0
                    ? `The squad saved in this browser has ${plural(lastingSquad(loaded.plan).length, "player")}: a chip can only be valued for a full 15. `
                    : ""}
                Import your team by its FPL id, or build your 15 in the squad planner and come back: it is saved in this browser.
              </p>
              <Link href={TOOLS_PATHS.planner} className="btn self-start">
                Open the squad planner
              </Link>
              {sample && (
                <p className={styles.example}>
                  <b>Example.</b> Everything below is worked out for the 15 most-owned players in the game, not for your squad, to show what the page does.
                </p>
              )}
            </>
          )}
        </section>
        <TeamImport season={data.season} players={data.byId} plan={own ? loaded.plan : { ...loaded.plan, squad: [] }} onImport={onImport} />
      </div>

      {known && next !== null && plan && <ChipsLeft next={next} played={played} fromFpl={fromFpl} deadlines={deadlines} onChange={changePlayed} />}
      {!known && (
        <p className="panel max-w-prose px-4 py-3.5 text-[15px] leading-normal text-fg2 md:px-5">
          This season&apos;s chip rules haven&apos;t been checked yet, so which chips are left and when they run out aren&apos;t shown.
        </p>
      )}

      {plan && (
        <section aria-labelledby="chips-values" className="flex flex-col gap-4">
          <header className="flex flex-col gap-2">
            <h2 id="chips-values" ref={values} tabIndex={-1} className="sec-title">
              {factWeeks.length > 1 ? `Gameweeks ${factWeeks[0]} to ${factWeeks[factWeeks.length - 1]}, chip by chip` : factWeeks.length === 1 ? `Gameweek ${factWeeks[0]}, chip by chip` : "Chip by chip"}
              {source === "example" && <span className={styles.tag}>Example squad</span>}
            </h2>
            <p className="max-w-prose text-base leading-normal text-fg2">
              For {source === "example" ? "the example squad" : "your squad as it stands"}. Bench Boost and Triple Captain have a figure in the site&apos;s{" "}
              <Link href={PATHS.projections} className={PROSE_LINK_CLASS}>
                expected points
              </Link>
              : estimates, often wrong for one player in one gameweek, that reach three gameweeks ahead and no further. Free Hit and Wildcard have no
              figure, only what is known. Everything here shows how the gameweeks compare; none of it says what to do.
            </p>
          </header>
          {(noFigures || problem) && <p className="panel max-w-prose px-4 py-3.5 text-[15px] leading-normal text-fg2 md:px-5">{noFigures ?? problem}</p>}
          {!noFigures && !problem && (
            <Strip
              label="Your line-up's expected points without a chip"
              figures={quick.map((q) => ({
                label: `GW${gameweeks[q.week]}, no chip`,
                value: q.lineupPoints.toFixed(1),
                note: deadlines[String(gameweeks[q.week])]?.replace(" UK time", "") ?? "expected points",
              }))}
            />
          )}
          <div className="grid gap-3 md:gap-[18px] lg:grid-cols-2">
            {!noFigures && !problem && (
              <>
                <BenchBoost {...cards} quick={quick} />
                <TripleCaptain {...cards} quick={quick} />
              </>
            )}
            {SearchedCards && input && !noFigures && !problem ? (
              <React.Suspense fallback={null}>
                <SearchedCards {...cards} input={input} searchKey={key} freeTransfers={freeTransfers} />
              </React.Suspense>
            ) : (
              weeks.length > 0 && (
                <>
                  <FreeHitKnown {...facts} />
                  <WildcardKnown {...facts} />
                </>
              )
            )}
          </div>
        </section>
      )}

      {plan && <Outlook data={data} calendar={calendar} deadlines={deadlines} squad={squad} played={played} valued={gameweeks} />}
    </div>
  );
}

export default function ChipPlanner({ version, calendar, deadlines, example }: Readonly<Props>) {
  const state = useToolsData(version);
  if (state.status !== "ready") return <ToolsDataStatus state={state} />;
  return <Planner data={state.data} calendar={calendar} deadlines={deadlines} example={example} />;
}
