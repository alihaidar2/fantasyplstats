"use client";

// The Free Hit's and the Wildcard's cards with a figure in expected points,
// found by the exact searches in a Web Worker (use-chip-search.ts). NOT ON THE
// PAGE: the figures didn't hold up when tested, so `CHIP_SEARCH_SHOWN`
// (src/lib/stats/chip-benchmarks.ts) is off and chip-planner.tsx shows what is
// known for these two chips instead. This file is only loaded when that
// constant is on; docs/chip-planner.md says what has to be true first.

import * as React from "react";
import { CHIP_VALUE_TEST } from "@/lib/stats/chip-benchmarks";
import type { FreeHitValue, WildcardValue } from "@/lib/stats/chip-search";
import { formatTenths, type ToolsData } from "@/lib/stats/tools";
import type { SolveInput } from "@/lib/stats/transfer-plan";
import { ChipCard, PlayerRow, TestLine, Tile, plural, signed, statusOf, tileState, type CardProps } from "./chip-cards";
import { useChipSearch, type ChipSearchState } from "./use-chip-search";
import styles from "./chip-planner.module.css";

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

/** Both cards, with the search they share. `searchKey` names the squad and settings, so an answer to an older question can be told apart. */
export default function SearchedCards({ input, searchKey, freeTransfers, ...cards }: CardProps & { input: SolveInput; searchKey: string; freeTransfers: number }) {
  const { search, solve, cancel } = useChipSearch();
  const stale = search.status !== "idle" && search.key !== searchKey;
  const shown: ChipSearchState = stale && search.status !== "done" ? { ...search, freeHit: [], wildcard: null } : search;
  const searched = { search: shown, stale: stale && search.status === "done", onSolve: () => solve(input, searchKey), onCancel: cancel, blocked: null };
  return (
    <>
      <FreeHit {...cards} {...searched} />
      <Wildcard {...cards} {...searched} freeTransfers={freeTransfers} />
    </>
  );
}
