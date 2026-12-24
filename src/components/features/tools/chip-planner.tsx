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
import { Shirt } from "@/components/common/shirt";
import { Strip } from "@/components/common/strip";
import { PROSE_LINK_CLASS } from "@/components/common/styles";
import { planInput, DEFAULT_PLAN_OPTIONS } from "@/lib/stats/best-plan";
import { CAPTAIN_RESULTS, CHIP_VALUE_TEST, type ValueTest } from "@/lib/stats/chip-benchmarks";
import {
  CHIP_LABELS,
  CHIP_ORDER,
  CHIP_SETS,
  chipOpen,
  chipOutlook,
  chipStatus,
  playedFromHistory,
  quickValues,
  rulesKnown,
  setPlayed,
  type ChipCalendar,
  type ChipName,
  type ChipsPlayed,
  type OutlookWeek,
  type QuickValue,
} from "@/lib/stats/chip-planner";
import type { FreeHitValue, WildcardValue } from "@/lib/stats/chip-search";
import { PATHS } from "@/lib/site";
import type { TeamAnswer } from "@/lib/stats/team-import";
import {
  decodePlannerState,
  encodePlannerState,
  formatTenths,
  isOtherSeason,
  MAX_FREE_TRANSFERS,
  resultingSquad,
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
import { useChipSearch, type ChipSearchState } from "./use-chip-search";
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

const signed = (n: number) => `${n > 0 ? "+" : n < 0 ? "−" : ""}${Math.abs(n).toFixed(1)}`;
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const list = (names: readonly string[]) =>
  names.length <= 1 ? (names[0] ?? "") : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;

const isWhole = (plan: PlannerState) => resultingSquad(plan).length === SQUAD_SIZE && plan.transfers.every((t) => t.in !== null);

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

// ─── Small pieces ───────────────────────────────────────────────────────────

function PlayerRow({ player, figure, note }: Readonly<{ player: ToolPlayer | undefined; figure?: React.ReactNode; note?: React.ReactNode }>) {
  if (!player) return null;
  return (
    <li className={`${POS_CLASS[player.position]} ${styles.player}`}>
      <span className="shirt-tile shirt-tile-sm">
        <Shirt club={player.team} />
      </span>
      <span className="min-w-0 truncate">
        <span className="font-[650]">{player.name}</span> <small className="text-subtle">{player.team}</small>
        {note && <small className="block truncate text-subtle">{note}</small>}
      </span>
      {figure !== undefined && <span className="text-right font-[750] tabular-nums">{figure}</span>}
    </li>
  );
}

/** One gameweek's figure in a chip's card. */
function Tile({ gameweek, value, note, state }: Readonly<{ gameweek: number; value?: string; note?: React.ReactNode; state?: "played" | "waiting" | "none" }>) {
  return (
    <li className={styles.tile} data-state={state}>
      <span className="text-sm font-[650] text-subtle">
        <abbr title={`Gameweek ${gameweek}`} className="no-underline">
          GW{gameweek}
        </abbr>
      </span>
      <span className={styles.figure}>{value ?? (state === "played" ? "Played" : "—")}</span>
      {note && <span className="text-sm leading-snug text-fg2">{note}</span>}
    </li>
  );
}

function TestLine({ test, unit, captain }: Readonly<{ test: ValueTest; unit: string; captain?: boolean }>) {
  if (test.n === 0) return null;
  const { from, to, season, managers } = CHIP_VALUE_TEST;
  const searched = test.belowZero !== null;
  const notShown = test.happened.low <= 0;
  return (
    <p className={searched ? styles.tested : undefined}>
      <b className="font-[650] text-fg">How it has done.</b> Tested on the real squads of {managers} good managers before {test.gameweeks} deadlines (Gameweeks{" "}
      {from} to {to}, {season}; {test.n} squad-weeks): {unit} averaged {signed(test.expected.value)}, and what happened averaged{" "}
      {signed(test.happened.value)} ({signed(test.happened.low)} to {signed(test.happened.high)}).{" "}
      {searched && (
        <>
          {notShown ? "So the gain it promised didn't show up: the range includes nothing at all. " : ""}
          The squad the search found scored less than the one it was set against {Math.round(test.belowZero! * 100)}% of the time. These managers are
          among the best in the game, and their own squads are hard to beat; a squad further from theirs hasn&apos;t been tested.{" "}
        </>
      )}
      {captain ? (
        <>
          Nearly every squad had the same best starter, so that is {CAPTAIN_RESULTS.gameweeks} results, not {test.n}: he scored from{" "}
          {CAPTAIN_RESULTS.lowest} to {CAPTAIN_RESULTS.highest}.
        </>
      ) : (
        <>
          One gameweek is far less sure than the average: half of the results were within {test.typicalMiss.toFixed(1)} points of the figure, and eight in
          ten between {signed(test.low)} and {signed(test.high)} of it.
        </>
      )}
    </p>
  );
}

// ─── The four chips ─────────────────────────────────────────────────────────

interface CardProps {
  data: ToolsData;
  gameweeks: readonly number[];
  played: ChipsPlayed;
  known: boolean;
}

function ChipCard({
  chip,
  what,
  children,
  detail,
  notes,
  status,
}: Readonly<{ chip: ChipName; what: string; children: React.ReactNode; detail?: React.ReactNode; notes: React.ReactNode; status: string | null }>) {
  const id = React.useId();
  return (
    <section aria-labelledby={id} className={`panel ${styles.card}`}>
      <header className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <h3 id={id} className="kicker">
          {CHIP_LABELS[chip]}
        </h3>
        {status && <span className="pill">{status}</span>}
      </header>
      <p className="text-[15px] leading-normal text-fg2">{what}</p>
      {children}
      {detail}
      <div className={styles.notes}>{notes}</div>
    </section>
  );
}

/** "Left · play by GW19" for a chip of the set in use, null when the rules aren't this season's. */
function statusOf(chip: ChipName, gameweeks: readonly number[], played: ChipsPlayed, known: boolean): string | null {
  if (!known || gameweeks.length === 0) return null;
  const status = chipStatus(gameweeks[0], played).find((s) => s.chip === chip);
  if (!status) return null;
  return status.played ? "Played" : `Left · last chance Gameweek ${status.lastGameweek}`;
}

const tileState = (chip: ChipName, gameweek: number, played: ChipsPlayed, known: boolean) => (known && !chipOpen(chip, gameweek, played) ? ("played" as const) : undefined);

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

/** The button, the wait and the failure the two searched chips share. */
function SearchControl({ search, stale, onSolve, onCancel, blocked }: Readonly<{ search: ChipSearchState; stale: boolean; onSolve: () => void; onCancel: () => void; blocked: string | null }>) {
  if (blocked) return <p className="rounded-[14px] bg-sunk px-3.5 py-3 text-[15px] text-fg2">{blocked}</p>;
  if (search.status === "searching") {
    return (
      <div className="flex flex-wrap items-center gap-3">
        <p role="status" className="text-[15px] text-fg2">
          Searching every squad you could afford…
        </p>
        <button type="button" className="btn" onClick={onCancel}>
          Cancel
        </button>
      </div>
    );
  }
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
      <button type="button" className="btn btn-brand" onClick={onSolve}>
        {search.status === "idle" ? "Work out Free Hit and Wildcard" : "Work them out again"}
      </button>
      {search.status === "failed" && (
        <p role="alert" className="text-[15px] font-[650] text-danger">
          The search didn&apos;t finish. Try again.
        </p>
      )}
      {search.status === "done" && stale && (
        <p role="status" className="text-[15px] text-fg2">
          Your squad or settings have changed since these were worked out.
        </p>
      )}
      {search.status === "idle" && <p className="text-sm text-subtle">An exact search, run in your browser: about a second, sometimes several on a phone.</p>}
    </div>
  );
}

interface SearchedProps extends CardProps {
  search: ChipSearchState;
  stale: boolean;
  onSolve: () => void;
  onCancel: () => void;
  blocked: string | null;
}

function Changes({ data, out, incoming }: Readonly<{ data: ToolsData; out: readonly number[]; incoming: readonly number[] }>) {
  if (incoming.length === 0) return <p className="text-[15px] text-fg2">No change: the search found nothing better than the squad you have.</p>;
  return (
    <ul>
      {incoming.map((id, i) => (
        <PlayerRow key={id} player={data.byId.get(id)} note={`for ${data.byId.get(out[i])?.name ?? "a player"}`} figure={formatTenths(data.byId.get(id)?.price ?? 0)} />
      ))}
    </ul>
  );
}

function FreeHit({ data, gameweeks, played, known, search, stale, onSolve, onCancel, blocked }: SearchedProps) {
  const found = (week: number): FreeHitValue | undefined => search.freeHit.find((f) => f.week === week);
  return (
    <ChipCard
      chip="freehit"
      status={statusOf("freehit", gameweeks, played, known)}
      what="Any squad you can afford for one gameweek, then yours comes back. The figure is the best such squad's expected points minus your own squad's, for that gameweek alone."
      detail={
        search.freeHit.length > 0 ? (
          <details className={styles.more}>
            <summary>The squads the search found</summary>
            <div className={styles.weeks}>
              {search.freeHit.map((f) => (
                <div key={f.week}>
                  <h4>
                    Gameweek {gameweeks[f.week]}: {plural(f.squad.in.length, "change")}
                  </h4>
                  <Changes data={data} out={f.squad.out} incoming={f.squad.in} />
                </div>
              ))}
            </div>
          </details>
        ) : undefined
      }
      notes={
        <>
          <p>
            <b className="font-[650] text-fg">What it leaves out.</b> The search picks the players whose figures are highest, and those are the figures most
            likely to be too high, so expect less than this (the test below says how much less). Prices are today&apos;s list prices, not your selling prices. Nobody FPL has flagged is bought.
            The squad&apos;s worth is its XI, the captain again and a tenth of each outfield substitute.
          </p>
          <p>
            <b className="font-[650] text-fg">What would change it.</b> Blanks in your own squad raise it most: a Free Hit replaces players with no match.
            Transfers you make before then lower it, because your own squad gets closer to the best one.
          </p>
          <TestLine test={CHIP_VALUE_TEST.chips.freehit} unit="the figure" />
        </>
      }
    >
      <ul className={styles.tiles}>
        {gameweeks.map((gw, week) => {
          const state = tileState("freehit", gw, played, known);
          const value = found(week);
          return (
            <Tile
              key={gw}
              gameweek={gw}
              state={state ?? (value ? undefined : search.status === "searching" ? "waiting" : "none")}
              value={state ? undefined : value ? signed(value.value) : search.status === "searching" ? "…" : undefined}
              note={state ? "This set's is gone" : value ? plural(value.squad.in.length, "change") : "not worked out yet"}
            />
          );
        })}
      </ul>
      <SearchControl search={search} stale={stale} onSolve={onSolve} onCancel={onCancel} blocked={blocked} />
    </ChipCard>
  );
}

function Wildcard({ data, gameweeks, played, known, search, stale, onSolve, onCancel, blocked, freeTransfers }: SearchedProps & { freeTransfers: number }) {
  const found: WildcardValue | null = search.wildcard;
  const first = gameweeks[0];
  const state = tileState("wildcard", first, played, known);
  const span = gameweeks.length > 1 ? `Gameweeks ${first} to ${gameweeks[gameweeks.length - 1]}` : `Gameweek ${first}`;
  const without = found?.without.transfers ?? 0;
  return (
    <ChipCard
      chip="wildcard"
      status={statusOf("wildcard", gameweeks, played, known)}
      what={`Unlimited free transfers at one deadline, and the squad stays. The figure is for playing it at the next deadline: the best squad you can afford, held for ${span}, minus the best plan with your ${plural(freeTransfers, "free transfer")} and no chip.`}
      detail={
        found ? (
          <details className={styles.more}>
            <summary>The squad the search found</summary>
            <div className={styles.weeks}>
              <div>
                <h4>
                  With the Wildcard: {plural(found.with.weeks[0].in.length, "change")}
                </h4>
                <Changes data={data} out={found.with.weeks[0].out} incoming={found.with.weeks[0].in} />
              </div>
              <div>
                <h4>Without it: {plural(without, "transfer")}</h4>
                {found.without.weeks.map((week, w) =>
                  week.in.length > 0 ? (
                    <div key={w}>
                      <p className="mt-1 text-sm text-subtle">Gameweek {gameweeks[w]}</p>
                      <Changes data={data} out={week.out} incoming={week.in} />
                    </div>
                  ) : null,
                )}
                {without === 0 && <p className="text-[15px] text-fg2">The best plan without the chip keeps your squad as it is.</p>}
              </div>
            </div>
          </details>
        ) : undefined
      }
      notes={
        <>
          <p>
            <b className="font-[650] text-fg">What it leaves out.</b> Most of a Wildcard&apos;s worth: the squad lasts for months, and only {span.toLowerCase()}{" "}
            can be counted, the later ones for less (×0.85, then ×0.8, as in the planner&apos;s Best plan). That is why only the next deadline has a figure: a
            Wildcard played later would be judged on fewer gameweeks and look worse for no real reason. Transfers after the Wildcard aren&apos;t planned, the
            search favours figures that are too high, and prices are list prices.
          </p>
          <p>
            <b className="font-[650] text-fg">What would change it.</b> More free transfers saved up lower it (the plan without the chip can do more), and so
            does a squad already close to the best one.
          </p>
          <TestLine test={CHIP_VALUE_TEST.chips.wildcard} unit="the figure" />
        </>
      }
    >
      <ul className={styles.tiles}>
        <Tile
          gameweek={first}
          state={state ?? (found ? undefined : search.status === "searching" ? "waiting" : "none")}
          value={state ? undefined : found ? signed(found.value) : search.status === "searching" ? "…" : undefined}
          note={state ? "This set's is gone" : found ? `${plural(found.with.weeks[0].in.length, "change")}, held to GW${gameweeks[gameweeks.length - 1]}` : "not worked out yet"}
        />
        {gameweeks.slice(1).map((gw) => (
          <Tile key={gw} gameweek={gw} state={tileState("wildcard", gw, played, known) ?? "none"} note={tileState("wildcard", gw, played, known) ? "This set's is gone" : "no figure"} />
        ))}
      </ul>
      <SearchControl search={search} stale={stale} onSolve={onSolve} onCancel={onCancel} blocked={blocked} />
    </ChipCard>
  );
}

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
          <table className={`tbl ${styles.outlook}`}>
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
  const { search, solve, cancel } = useChipSearch();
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
  const problem = input ? inputProblem(input) : null;
  const gameweeks = input ? (data.projections?.gameweeks ?? []).slice(0, input.weights.length) : [];
  const quick = React.useMemo(() => (input && !problem ? quickValues(input) : []), [input, problem]);
  const key = input ? JSON.stringify([data.generatedAt, input.squad, input.bank, input.freeTransfers]) : "";
  const stale = search.status !== "idle" && search.key !== key;
  const shown: ChipSearchState = stale && search.status !== "done" ? { ...search, freeHit: [], wildcard: null } : search;

  const changePlayed = (next: ChipsPlayed) => {
    setPlayedState(next);
    setFromFpl(null);
    saveChips(next);
  };
  const onImport = (next: PlannerState, team: string, answer: TeamAnswer) => {
    cancel();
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

  const squad = plan ? resultingSquad(plan).flatMap((id) => data.byId.get(id) ?? []) : [];
  const next = calendar.gameweeks[0]?.[0] ?? null;
  const otherSeason = !own ? savedPlanFromOtherSeason(data.season) : null;
  const noFigures = !data.projections
    ? "The site has no expected points right now (they start at Gameweek 4 and stop when the season ends), so no chip can be valued. The gameweeks ahead are still below."
    : !data.projections.weights
      ? "This copy of the data has no expected points by gameweek. Reload the page to get the newest."
      : null;
  const cards: CardProps = { data, gameweeks, played, known };
  const searched = { search: shown, stale: stale && search.status === "done", onSolve: () => input && solve(input, key), onCancel: cancel, blocked: null };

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
              <ul className={styles.squad}>
                {squad.map((p) => (
                  <li key={p.id} className={POS_CLASS[p.position]}>
                    <span className="pos">{p.team}</span> {p.name}
                  </li>
                ))}
              </ul>
              <div className="flex flex-wrap items-end gap-3">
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
                    ? `The squad saved in this browser has ${plural(resultingSquad(loaded.plan).length, "player")}: a chip can only be valued for a full 15. `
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
              {gameweeks.length > 1 ? `Gameweeks ${gameweeks[0]} to ${gameweeks[gameweeks.length - 1]}, in expected points` : gameweeks.length === 1 ? `Gameweek ${gameweeks[0]}, in expected points` : "What each chip is worth"}
              {source === "example" && <span className={styles.tag}>Example squad</span>}
            </h2>
            <p className="max-w-prose text-base leading-normal text-fg2">
              What each chip would add for {source === "example" ? "the example squad" : "your squad as it stands"}, from the site&apos;s{" "}
              <Link href={PATHS.projections} className={PROSE_LINK_CLASS}>
                expected points
              </Link>
              . They are estimates, often wrong for one player in one gameweek, and they reach three gameweeks ahead and no further. The figures show how
              the gameweeks compare; they don&apos;t say what to do.
            </p>
          </header>
          {noFigures || problem ? (
            <p className="panel max-w-prose px-4 py-3.5 text-[15px] leading-normal text-fg2 md:px-5">{noFigures ?? problem}</p>
          ) : (
            <>
              <Strip
                label="Your line-up's expected points without a chip"
                figures={quick.map((q) => ({
                  label: `GW${gameweeks[q.week]}, no chip`,
                  value: q.lineupPoints.toFixed(1),
                  note: deadlines[String(gameweeks[q.week])]?.replace(" UK time", "") ?? "expected points",
                }))}
              />
              <div className="grid gap-3 md:gap-[18px] lg:grid-cols-2">
                <BenchBoost {...cards} quick={quick} />
                <TripleCaptain {...cards} quick={quick} />
                <FreeHit {...cards} {...searched} />
                <Wildcard {...cards} {...searched} freeTransfers={freeTransfers} />
              </div>
            </>
          )}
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
