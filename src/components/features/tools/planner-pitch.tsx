"use client";

import * as React from "react";
import { availabilityDescription, isDoubt } from "@/components/common/availability-flag";
import type { MatrixFixture } from "@/lib/fpl/transforms";
import {
  LOW_START_CHANCE,
  pitchMove,
  positionRule,
  POSITION_RULES,
  type PitchLayout,
  type PitchMove,
  type PitchSlot,
  type PlannerState,
  type ToolPlayer,
  type ToolsData,
} from "@/lib/stats/tools";
import { cn } from "@/lib/utils";
import { fdr } from "@/components/common/fx";
import { PlannerShirt } from "./planner-shirt";

/** A slot's name in the DOM (`data-slot`) and in the planner's selection. */
export const slotKey = (slot: PitchSlot): string =>
  slot.kind === "empty" ? slot.key : `${slot.kind === "open" ? "open" : "player"}-${slot.id}`;

/** What tapping a slot would do while another player is selected. */
export type SlotMark = { swap: true } | { swap: false; reason: string };

export interface PitchHandle {
  /** Moves the keyboard to a slot, or to the pitch's Tab stop when that slot is not there. */
  focus: (key: string) => boolean;
}

const KEYS: Record<string, PitchMove> = {
  ArrowLeft: "left",
  ArrowRight: "right",
  ArrowUp: "up",
  ArrowDown: "down",
  Home: "home",
  End: "end",
};

/** What a shirt shows under the name: the club's next fixtures, or the player's expected points for the next gameweek. */
export type ShirtsShow = "fixtures" | "expected";

/** How many gameweeks a shirt shows under the name: three, two where three opponents don't fit side by side, one on a phone. */
const WEEKS_SHOWN = 3;

const describeWeek = (week: readonly MatrixFixture[]) =>
  week.length === 0 ? "no fixture" : week.map((f) => `${f.opponent} ${f.home ? "home" : "away"}`).join(" and ");

/**
 * The next fixtures under a shirt, in the difficulty colours: one cell a gameweek. What fits goes by the
 * shirt's own width (the container), not the screen's: the pitch is narrowest beside the planner's text on a
 * small laptop. Nothing is lost to a screen reader, because the button's name has all three in full.
 */
function Fixtures({ weeks }: Readonly<{ weeks: readonly MatrixFixture[][] }>) {
  if (weeks.length === 0) return null;
  return (
    <span aria-hidden className="@container block">
      <span className="grid auto-cols-fr grid-flow-col gap-px overflow-hidden rounded-b-[10px] bg-(--plate-ink)/25">
        {weeks.map((week, i) => (
          <span key={i} className={cn("flex min-w-0 flex-col", i > 0 && "max-sm:hidden", i > 1 && "@max-[100px]:hidden")}>
            {week.length === 0 ? (
              <span className="fdr-3 flex-1 px-0.5 py-1 text-[13px] leading-tight">—</span>
            ) : (
              week.map((f, j) => (
                <span
                  key={j}
                  className={cn(
                    "flex-1 overflow-hidden px-px leading-[1.15] whitespace-nowrap",
                    week.length > 1 ? "py-px text-xs" : "py-1 text-[13px] sm:pt-[3px] sm:pb-1",
                    fdr(f.difficulty),
                  )}
                >
                  <b className="font-[650]">{f.opponent}</b>{" "}
                  {/* H or A where "home" wouldn't fit: beside the opponent on a small phone, and in a double gameweek, whose two matches share the cell. There a narrow cell has room for the opponent only. */}
                  {week.length > 1 ? (
                    <span className="text-xs sm:@max-[130px]:hidden">{f.home ? "H" : "A"}</span>
                  ) : (
                    <>
                      <span className="text-xs @max-[68px]:hidden sm:block">{f.home ? "home" : "away"}</span>
                      <span className="hidden text-xs @max-[68px]:inline">{f.home ? "H" : "A"}</span>
                    </>
                  )}
                </span>
              ))
            )}
          </span>
        ))}
      </span>
    </span>
  );
}

/** The player's expected points under his shirt, on the name plate's own colours; his start chance beside it where there is room. */
function Expected({ player }: Readonly<{ player: ToolPlayer }>) {
  const chance = player.startChance;
  return (
    <span aria-hidden className="block overflow-hidden rounded-b-[10px] bg-(--plate)/85 px-0.5 py-1 text-[13px] leading-[1.15] whitespace-nowrap text-(--plate-ink) sm:pt-[3px] sm:pb-1">
      <b className="font-[750] tabular-nums">{(player.xp ?? 0).toFixed(1)}</b>{" "}
      <span className="text-xs max-sm:hidden sm:block">
        {chance === null || chance === undefined ? "no match" : `${Math.round(chance * 100)}% start`}
      </span>
    </span>
  );
}

const tile =
  "group relative block min-w-0 flex-[0_1_9.5rem] rounded-[14px] px-0.5 pt-1 pb-1 text-center hover:bg-[#000]/15 focus-visible:outline-[3px] focus-visible:outline-offset-2 focus-visible:outline-[color:var(--plate)] sm:px-[3px]";

function PlayerTile({
  slot,
  player,
  data,
  plan,
  starter,
  selected,
  mark,
  swapWith,
  show,
  tabIndex,
  onPress,
}: Readonly<{
  show: ShirtsShow;
  slot: Extract<PitchSlot, { kind: "player" | "open" }>;
  player: ToolPlayer;
  data: ToolsData;
  plan: PlannerState;
  starter: boolean;
  selected: boolean;
  mark: SlotMark | undefined;
  swapWith: string | undefined;
  tabIndex: number;
  onPress: () => void;
}>) {
  const open = slot.kind === "open";
  const captain = plan.captain === player.id;
  const vice = plan.vice === player.id;
  const isNew = slot.kind === "player" && slot.replaces !== null;
  const rule = positionRule(player.position);
  const weeks = (data.teams.get(player.teamId)?.fixtures ?? []).slice(0, WEEKS_SHOWN);
  // A starter the model gives less than three chances in five of starting (a blank has no chance: the fixtures show that).
  const chance = player.startChance;
  const lowChance =
    !open && starter && chance !== null && chance !== undefined && chance < LOW_START_CHANCE ? Math.round(chance * 100) : null;
  const next = data.gameweeks.slice(0, WEEKS_SHOWN).map((gw, i) => `Gameweek ${gw} ${describeWeek(weeks[i] ?? [])}`);

  const label = [
    open ? `${player.name}, sold: pick a ${rule.short} to replace him` : player.name,
    `${data.teams.get(player.teamId)?.name ?? player.team} ${rule.plural.toLowerCase().replace(/s$/, "")}`,
    starter ? "starting" : "on the bench",
    captain && "captain",
    vice && "vice-captain",
    isNew && "new",
    !open && player.availability && availabilityDescription(player.availability),
    !open && next.length > 0 && `Next: ${next.join("; ")}`,
    !open && player.xp !== undefined && `expected points ${player.xp.toFixed(1)}${player.own ? ` in your view, ${player.own.site.xp.toFixed(1)} the site's` : ""}`,
    !open && chance !== null && chance !== undefined && `start chance ${Math.round(chance * 100)}%${player.own?.start ? ` in your view, ${Math.round(player.own.site.startChance * 100)}% the site's` : ""}`,
    mark && swapWith && (mark.swap ? `Press to swap with ${swapWith}` : `Can't swap with ${swapWith}: ${mark.reason}`),
  ]
    .filter(Boolean)
    .join(", ");

  return (
    <button
      type="button"
      data-slot={slotKey(slot)}
      tabIndex={tabIndex}
      aria-pressed={selected}
      aria-label={label}
      title={player.fullName}
      onClick={onPress}
      className={cn(
        tile,
        selected && "bg-[#000]/30 shadow-[0_0_0_3px_var(--plate)] hover:bg-[#000]/30",
        mark?.swap && "shadow-[0_0_0_2px_var(--chalk)]",
        mark && !mark.swap && "opacity-75",
      )}
    >
      {/* The button's name says all of this in words: read aloud, only the player's name is left of what it shows. */}
      <span aria-hidden className="relative mx-auto -mb-[5px] block w-fit">
        <PlannerShirt
          team={player.team}
          size={62}
          className={cn("max-sm:[&>svg]:h-[46px] max-sm:[&>svg]:w-12", open && "opacity-45 grayscale")}
        />
        {captain && (
          <span className="absolute top-0 -right-3 grid size-[26px] place-items-center rounded-full bg-(--plate-ink) text-sm font-[850] text-(--plate) shadow-[0_0_0_2px_var(--plate)] max-sm:-right-2 max-sm:size-6">
            C
          </span>
        )}
        {vice && (
          <span className="absolute top-0 -right-3 grid size-[26px] place-items-center rounded-full bg-(--plate) text-sm font-[850] text-(--plate-ink) shadow-[0_0_0_2px_var(--plate-ink)] max-sm:-right-2 max-sm:size-6">
            V
          </span>
        )}
        <span className="absolute top-0.5 right-full -mr-3 flex flex-col items-end gap-0.5 sm:-mr-1.5">
          {isNew && (
            <span className="rounded-lg bg-(--plate) px-[7px] py-px text-xs font-extrabold text-[#0c5a33]">New</span>
          )}
          {!open && player.availability && (
            <span className="grid size-5 place-items-center rounded-full bg-(--plate) text-xs font-extrabold text-(--plate-ink) shadow-[0_0_0_1.5px_var(--plate-ink)]">
              {isDoubt(player.availability) ? "?" : "!"}
            </span>
          )}
          {!open && player.own && (
            <span className="rounded-lg bg-(--plate-ink) px-[7px] max-sm:translate-x-3 max-sm:px-[5px] py-px text-xs font-extrabold text-(--plate) shadow-[0_0_0_1.5px_var(--plate)]">Yours</span>
          )}
          {lowChance !== null && (
            <span className="rounded-lg bg-(--plate) px-[5px] py-px text-xs font-extrabold text-(--plate-ink) tabular-nums shadow-[0_0_0_1.5px_var(--plate-ink)]">
              {lowChance}%
            </span>
          )}
        </span>
      </span>
      <span
        className={cn(
          "relative block truncate bg-(--plate) px-1 text-[12.5px] leading-[26px] font-[750] tracking-[-0.02em] text-(--plate-ink) sm:px-1.5 sm:text-[15px]",
          open ? "rounded-[10px] line-through opacity-80" : "rounded-t-[10px]",
          weeks.length === 0 && show === "fixtures" && "rounded-[10px]",
        )}
      >
        {player.name}
      </span>
      {open ? (
        <span aria-hidden className="mt-px block truncate text-xs leading-[1.6rem] font-semibold">Pick a {rule.short}</span>
      ) : show === "expected" ? (
        <Expected player={player} />
      ) : (
        <Fixtures weeks={weeks} />
      )}
      {mark?.swap && (
        <span aria-hidden className="absolute top-0 left-1/2 -translate-x-1/2 rounded-full bg-(--plate) px-1.5 text-xs leading-5 font-bold text-(--plate-ink)">
          Swap
        </span>
      )}
    </button>
  );
}

function EmptyTile({
  slot,
  starter,
  tabIndex,
  onPress,
}: Readonly<{ slot: Extract<PitchSlot, { kind: "empty" }>; starter: boolean; tabIndex: number; onPress: () => void }>) {
  const rule = positionRule(slot.position);
  const one = rule.plural.toLowerCase().replace(/s$/, "");
  return (
    <button
      type="button"
      data-slot={slot.key}
      tabIndex={tabIndex}
      aria-label={`Add a ${one}${starter ? "" : " to the bench"} (${rule.short})`}
      onClick={onPress}
      className={tile}
    >
      <span aria-hidden className="mx-auto -mb-[5px] grid h-[46px] w-12 place-items-center rounded-2xl border-2 border-dashed border-(--chalk) text-2xl leading-none font-light sm:h-[59px] sm:w-[62px]">
        +
      </span>
      <span className="relative block truncate rounded-[10px] border border-dashed border-(--chalk) bg-[#000]/15 px-1 text-[12.5px] leading-[1.6rem] font-semibold sm:text-[15px]">
        {rule.short}
      </span>
    </button>
  );
}

/**
 * The squad on a pitch: the XI in its formation and the bench under it. Each
 * player is a button that selects him; what can be done with the selected
 * player is in the planner's action bar, not here. The whole pitch is one
 * stop for the Tab key, and the arrow keys (and Home and End) move across it.
 */
export function PlannerPitch({
  ref,
  layout,
  data,
  plan,
  selected,
  marks,
  swapWith,
  show = "fixtures",
  onPress,
}: Readonly<{
  /** What the shirts show under the name. */
  show?: ShirtsShow;
  ref: React.Ref<PitchHandle>;
  layout: PitchLayout;
  data: ToolsData;
  plan: PlannerState;
  /** The selected slot's key. */
  selected: string | null;
  /** While a player is selected: what tapping each player on the other side of the touchline would do. */
  marks: ReadonlyMap<number, SlotMark>;
  /** The selected player's name, for the marks. */
  swapWith: string | undefined;
  onPress: (slot: PitchSlot) => void;
}>) {
  const root = React.useRef<HTMLDivElement>(null);
  const rows = React.useMemo(() => [...layout.lines, layout.bench], [layout]);
  const keys = React.useMemo(() => rows.map((row) => row.map(slotKey)), [rows]);
  // The slot the Tab key lands on: the last one focused, else the selected one, else the first.
  const [last, setLast] = React.useState<string | null>(null);
  const all = keys.flat();
  const stop = (last !== null && all.includes(last) ? last : null) ?? (selected !== null && all.includes(selected) ? selected : all[0]);

  const focus = React.useCallback((key: string) => {
    // The slot asked for, or else the pitch's Tab stop: focus is never dropped.
    const el =
      root.current?.querySelector<HTMLElement>(`[data-slot="${CSS.escape(key)}"]`) ??
      root.current?.querySelector<HTMLElement>('[data-slot][tabindex="0"]');
    el?.focus();
    return el !== null && el !== undefined;
  }, []);
  React.useImperativeHandle(ref, () => ({ focus }), [focus]);

  const onKeyDown = (event: React.KeyboardEvent) => {
    const move = KEYS[event.key];
    if (!move || event.altKey || event.ctrlKey || event.metaKey) return;
    const key = event.target instanceof HTMLElement ? event.target.dataset.slot : undefined;
    const row = keys.findIndex((r) => key !== undefined && r.includes(key));
    if (row < 0) return;
    event.preventDefault();
    const to = pitchMove(
      keys.map((r) => r.length),
      { row, col: keys[row].indexOf(key!) },
      move,
    );
    focus(keys[to.row][to.col]);
  };

  const renderSlot = (slot: PitchSlot, starter: boolean) => {
    const key = slotKey(slot);
    const tabIndex = key === stop ? 0 : -1;
    if (slot.kind === "empty") {
      return <EmptyTile key={key} slot={slot} starter={starter} tabIndex={tabIndex} onPress={() => onPress(slot)} />;
    }
    const player = data.byId.get(slot.id);
    if (!player) return null;
    return (
      <PlayerTile
        key={key}
        slot={slot}
        player={player}
        data={data}
        plan={plan}
        starter={starter}
        selected={selected === key}
        mark={slot.kind === "player" ? marks.get(slot.id) : undefined}
        swapWith={swapWith}
        show={show}
        tabIndex={tabIndex}
        onPress={() => onPress(slot)}
      />
    );
  };

  return (
    <div
      ref={root}
      onKeyDown={onKeyDown}
      onFocus={(event) => {
        const key = (event.target as HTMLElement).dataset?.slot;
        if (key) setLast(key);
      }}
      className="text-[#fff] [--chalk:#ffffff8c] [--plate-ink:#12261b] [--plate:#fff]"
    >
      <div className="relative px-1 pt-3.5 pb-5 sm:px-3">
        {/* The chalk: the touchlines, the penalty area and the six-yard box. */}
        <div aria-hidden className="pointer-events-none absolute inset-0 border-[3px] border-(--chalk)">
          <div className="absolute -top-[3px] left-1/4 h-[4.5rem] w-1/2 border-[3px] border-(--chalk) sm:h-24" />
          <div className="absolute -top-[3px] left-[38%] h-7 w-[24%] border-[3px] border-(--chalk) sm:h-9" />
        </div>
        <div className="relative grid grid-cols-1 gap-2 sm:gap-2.5">
          {layout.lines.map((line, i) => (
            <div
              key={i}
              role="group"
              aria-label={POSITION_RULES[i].plural}
              className={cn("flex justify-center gap-0.5", line.length > 4 ? "sm:gap-1.5" : "sm:gap-3", line.length === 0 && "hidden")}
            >
              {line.map((slot) => renderSlot(slot, true))}
            </div>
          ))}
        </div>
      </div>
      <div className="mt-3 flex flex-col gap-1 rounded-[22px] bg-[#000]/20 px-1 pt-2 pb-2.5 sm:px-3 lg:flex-row lg:items-center lg:gap-2.5">
        <h3 id="bench-heading" className="text-center text-base font-bold lg:pl-1">
          Bench
        </h3>
        {layout.bench.length > 0 ? (
          <div role="group" aria-labelledby="bench-heading" className="flex min-w-0 flex-1 justify-center gap-0.5 sm:gap-3">
            {layout.bench.map((slot) => renderSlot(slot, false))}
          </div>
        ) : (
          <p className="flex-1 py-3 text-center text-sm">No one on the bench.</p>
        )}
      </div>
    </div>
  );
}
