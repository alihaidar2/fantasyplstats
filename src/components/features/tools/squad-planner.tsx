"use client";

import * as React from "react";
import Link from "next/link";
import { AvailabilityBadge } from "@/components/features/players/availability-badge";
import { playerPath } from "@/lib/site";
import {
  addBlockReason,
  addPlayer,
  benchPlayer,
  cancelTransfer,
  checkSquad,
  clearReplacement,
  DEFAULT_FILTER,
  applyAddLink,
  decodePlannerState,
  EMPTY_STATE,
  encodePlannerState,
  formatTenths,
  formationLabel,
  isOtherSeason,
  keepTransfers,
  MAX_FREE_TRANSFERS,
  parseBank,
  pitchLayout,
  POSITION_RULES,
  positionRule,
  removePlayer,
  replacementBudget,
  setCaptain,
  setVice,
  SQUAD_SIZE,
  startBlockReason,
  startPlayer,
  startSquadMode,
  startTransfers,
  swapBlockReason,
  swapPlayers,
  transferOut,
  transferSummary,
  XI_SIZE,
  type Chip,
  type PitchSlot,
  type PlannerState,
  type PlayerFilter,
  type PositionId,
  type SquadIssue,
  type ToolPlayer,
  type ToolsData,
} from "@/lib/stats/tools";
import { cn } from "@/lib/utils";
import { keepFocus, scrollBehavior } from "./keep-focus";
import { PickerSheet, useNarrowScreen } from "./picker-sheet";
import { PlannerPitch, slotKey, type PitchHandle, type SlotMark } from "./planner-pitch";
import { PlannerShirt } from "./planner-shirt";
import { PlayerPicker } from "./player-picker";
import { SquadFixtures } from "./squad-fixtures";
import { TransferIdeas } from "./transfer-ideas";
import { PLANNER_STORAGE_KEY, readSavedPlan as readSaved, type SavedPlan } from "./planner-storage";
import { ToolsDataStatus, useToolsData } from "./use-tools-data";

function writeSaved(saved: SavedPlan) {
  try {
    window.localStorage.setItem(PLANNER_STORAGE_KEY, JSON.stringify(saved));
  } catch {
    // Private mode or full storage: the URL still holds the squad.
  }
}

const quiet = "btn disabled:cursor-not-allowed disabled:opacity-40";
const primary = "btn btn-brand disabled:cursor-not-allowed disabled:opacity-40";
const playerKey = (id: number) => `player-${id}`;
const openKey = (id: number) => `open-${id}`;
const one = (position: PositionId) => positionRule(position).plural.toLowerCase().replace(/s$/, "");

/** What the line under the action bar says, and the lineup it can go back to. */
interface Note {
  text: string;
  tone?: "bad";
  undo?: PlannerState;
}

export default function SquadPlanner({ version }: Readonly<{ version: string }>) {
  const state = useToolsData(version);
  if (state.status !== "ready") return <ToolsDataStatus state={state} />;
  return <Planner data={state.data} />;
}

function Planner({ data }: Readonly<{ data: ToolsData }>) {
  // Mounted only in the browser, once the data has loaded, so reading the URL
  // and storage while initialising can't cause a hydration mismatch.
  const [initial] = React.useState(() => {
    const params = new URLSearchParams(window.location.search);
    const fromLink = params.has("squad");
    // An ?add= link (a player page's "Add to planner") adds to the saved squad.
    const addLink = !fromLink && params.has("add");
    // A link from another season names other players' ids: don't load it.
    const otherSeason = (fromLink || addLink) && isOtherSeason(window.location.search, data.season);
    const fromUrl = fromLink && !otherSeason;
    const saved = readSaved(data.season);
    const search = fromUrl ? window.location.search : saved;
    // Opening a link must not replace the visitor's own saved squad until they edit it.
    const decoded = decodePlannerState(search, data.byId);
    const add = addLink && !otherSeason ? applyAddLink(window.location.search, decoded.state, data.byId) : null;
    return { ...decoded, state: add?.state ?? decoded.state, add, fromUrl, otherSeason, saved: fromUrl ? saved : "" };
  });
  const [plan, setPlan] = React.useState<PlannerState>(initial.state);
  const [filter, setFilter] = React.useState<PlayerFilter>(DEFAULT_FILTER);
  /** The selected slot on the pitch (see slotKey). */
  const [selected, setSelected] = React.useState<string | null>(null);
  const [note, setNote] = React.useState<Note | null>(null);
  const [copied, setCopied] = React.useState<"idle" | "copied" | "failed">("idle");
  const [sheetOpen, setSheetOpen] = React.useState(false);
  const [fitOnly, setFitOnly] = React.useState(true);
  const narrow = useNarrowScreen();
  const searchRef = React.useRef<HTMLInputElement>(null);
  const pickerRef = React.useRef<HTMLDivElement>(null);
  const pitch = React.useRef<PitchHandle>(null);
  /** The slot the keyboard should be on once the next lineup is drawn. */
  const focusNext = React.useRef<string | null>(null);

  const check = React.useMemo(() => checkSquad(plan, data.byId), [plan, data.byId]);
  const summary = React.useMemo(() => transferSummary(plan, data.byId), [plan, data.byId]);
  const layout = React.useMemo(() => pitchLayout(plan, data.byId), [plan, data.byId]);
  const transfers = plan.mode === "transfers";

  // Keep the URL (a shareable link) in step with the plan, and storage too
  // once the plan is the visitor's own: a plan loaded from a link is only
  // saved after they edit it.
  React.useEffect(() => {
    const search = encodePlannerState(plan, data.season);
    const { pathname, hash } = window.location;
    window.history.replaceState(window.history.state, "", `${pathname}${search ? `?${search}` : ""}${hash}`);
    if (!initial.fromUrl || plan !== initial.state) writeSaved({ season: data.season, search });
  }, [plan, data.season, initial]);

  // A player who changes line is a new button, so the keyboard is put back on
  // him here. While the sheet is open it waits: the sheet hands focus back.
  React.useEffect(() => {
    if (focusNext.current === null || sheetOpen) return;
    pitch.current?.focus(focusNext.current);
    focusNext.current = null;
  });

  const change = (next: PlannerState, say: Note | null = null) => {
    setPlan(next);
    setNote(say);
    setCopied("idle");
  };

  const slots = [...layout.lines.flat(), ...layout.bench];
  const selectedSlot = slots.find((slot) => slot.kind !== "empty" && slotKey(slot) === selected) as
    | Exclude<PitchSlot, { kind: "empty" }>
    | undefined;
  const selectedPlayer = selectedSlot ? data.byId.get(selectedSlot.id) : undefined;
  const starts = (id: number) => plan.starters.includes(id);

  // While a player is selected, every player on the other side of the touchline
  // either can change places with him or can't, for a reason.
  const marks = new Map<number, SlotMark>();
  if (selectedSlot?.kind === "player") {
    const from = selectedSlot.id;
    for (const slot of slots) {
      if (slot.kind !== "player" || starts(slot.id) === starts(from)) continue;
      const reason = starts(from)
        ? swapBlockReason(plan, from, slot.id, data.byId)
        : swapBlockReason(plan, slot.id, from, data.byId);
      marks.set(slot.id, reason === null ? { swap: true } : { swap: false, reason });
    }
  }

  const openTransfers = plan.transfers.filter((t) => t.in === null);
  const fullSquad = check.squad.length === SQUAD_SIZE && openTransfers.length === 0;
  /** The sale the player list is finding a replacement for. */
  const replacing =
    openTransfers.find((t) => data.byId.get(t.out)?.position === filter.position) ?? openTransfers[0];
  const replacingPlayer = replacing ? data.byId.get(replacing.out) : undefined;
  const budget = replacementBudget(plan, data.byId);
  const pool = React.useMemo(
    () =>
      transfers && openTransfers.length > 0 && fitOnly
        ? data.players.filter((p) => p.price <= budget && addBlockReason(plan, p.id, data.byId) === null)
        : undefined,
    // eslint-disable-next-line react-hooks/exhaustive-deps -- openTransfers and budget follow from plan
    [plan, data, fitOnly],
  );

  const openPicker = (position: PositionId | null) => {
    setFilter((f) => ({ ...f, position, query: "" }));
    if (narrow) {
      setSheetOpen(true);
      return;
    }
    pickerRef.current?.scrollIntoView({ behavior: scrollBehavior(), block: transfers ? "start" : "nearest" });
    searchRef.current?.focus({ preventScroll: true });
  };

  const backToSquad = () => {
    const heading = document.getElementById("squad-heading");
    heading?.scrollIntoView({ behavior: scrollBehavior() });
    heading?.focus({ preventScroll: true });
  };

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopied("copied");
    } catch {
      setCopied("failed");
    }
  };

  const clearAll = () => {
    if (plan.squad.length === 0 || window.confirm("Clear your squad and start again?")) {
      change({ ...EMPTY_STATE });
      setSelected(null);
    }
  };

  const select = (key: string | null) => {
    setSelected(key);
    setNote(null);
  };

  // Tapping a slot: an empty one opens the player list, the selected one lets
  // go, a player across the touchline from the selected one changes places
  // with him, and anyone else becomes the selected one.
  const onPress = (slot: PitchSlot) => {
    if (slot.kind === "empty") {
      select(null);
      openPicker(slot.position);
      return;
    }
    const key = slotKey(slot);
    if (key === selected) {
      select(null);
      return;
    }
    const mark = slot.kind === "player" ? marks.get(slot.id) : undefined;
    const other = data.byId.get(slot.id);
    if (!mark || !selectedPlayer || !other) {
      select(key);
      return;
    }
    if (!mark.swap) {
      setNote({
        tone: "bad",
        text: `${selectedPlayer.name} and ${other.name} can't swap: ${mark.reason}. Tap ${selectedPlayer.name} again to let go of him.`,
      });
      return;
    }
    const [on, off] = starts(other.id) ? [selectedPlayer, other] : [other, selectedPlayer];
    focusNext.current = key;
    setSelected(null);
    change(swapPlayers(plan, off.id, on.id, data.byId), {
      text: `${on.name} starts, ${off.name} goes to the bench.`,
      undo: plan,
    });
  };

  const onStart = (p: ToolPlayer) => {
    const reason = startBlockReason(plan, p.id, data.byId);
    if (reason === null) {
      change(startPlayer(plan, p.id, data.byId), { text: `${p.name} starts.`, undo: plan });
    } else if (plan.starters.length >= XI_SIZE) {
      setNote({ text: `Your XI is full: tap a starter marked Swap to make way for ${p.name}.` });
    } else {
      setNote({ tone: "bad", text: `${p.name} can't start: ${reason}.` });
    }
  };

  const onSell = (p: ToolPlayer) => {
    change(transferOut(plan, p.id));
    setSelected(openKey(p.id));
    setFitOnly(true);
    openPicker(p.position);
  };

  const onRemove = (p: ToolPlayer) => {
    const next = removePlayer(plan, p.id);
    const after = pitchLayout(next, data.byId);
    const gap = [...after.lines.flat(), ...after.bench].find(
      (slot) => slot.kind === "empty" && slot.position === p.position,
    );
    focusNext.current = gap ? slotKey(gap) : null;
    setSelected(null);
    change(next, { text: `${p.name} is out of your squad.`, undo: plan });
  };

  const onAdd = (p: ToolPlayer) => {
    const next = addPlayer(plan, p.id, data.byId);
    if (next === plan) return;
    if (transfers) {
      const out = plan.transfers.find((t) => t.in === null && data.byId.get(t.out)?.position === p.position);
      const outName = (out && data.byId.get(out.out)?.name) ?? "the player sold";
      const stillOpen = next.transfers.find((t) => t.in === null);
      change(next, { text: `${p.name} is in for ${outName}.` });
      if (stillOpen) {
        // Another sale is waiting: stay in the list, on his position.
        setFilter((f) => ({ ...f, position: data.byId.get(stillOpen.out)?.position ?? null, query: "" }));
        setSelected(openKey(stillOpen.out));
      } else {
        // Done: back to the pitch, on the new player.
        setSelected(playerKey(p.id));
        focusNext.current = playerKey(p.id);
        setSheetOpen(false);
      }
      return;
    }
    change(next, { text: `${p.name} is in your squad.` });
    const picked = checkSquad(next, data.byId);
    if (picked.squad.length === SQUAD_SIZE) {
      if (sheetOpen) {
        focusNext.current = playerKey(p.id);
        setSheetOpen(false);
      }
    } else if (filter.position === p.position && picked.counts[p.position] >= positionRule(p.position).squad) {
      // That position is full: move the list on to the next one with a place to fill.
      const nextRule = POSITION_RULES.find((r) => picked.counts[r.id] < r.squad);
      setFilter((f) => ({ ...f, position: nextRule?.id ?? null, query: "" }));
    }
  };

  const undoNote = () => {
    if (!note?.undo) return;
    focusNext.current = selected ?? "";
    change(note.undo);
  };

  const pickerHeading = transfers
    ? replacingPlayer
      ? `Replace ${replacingPlayer.name}`
      : "Bring a player in"
    : "Add players";
  const openNames = openTransfers.map((t) => data.byId.get(t.out)?.name ?? "").filter(Boolean);
  const picker = (
    <PlayerPicker
      data={data}
      pool={pool}
      filter={filter}
      onFilterChange={setFilter}
      heading={pickerHeading}
      headingId="picker-heading"
      headless={narrow}
      searchRef={searchRef}
      note={
        <>
          {!narrow && (
            <button type="button" className="more self-start font-medium" onClick={backToSquad}>
              ↑ Back to your squad
            </button>
          )}
          {transfers ? (
            openTransfers.length > 0 ? (
              <>
                <p className="text-sm text-fg2" aria-live="polite">
                  You have <b className="font-semibold text-fg">{formatTenths(budget)}</b> to spend: the{" "}
                  {formatTenths(budget - summary.bankAfter)} from selling {openNames.join(" and ")} and the{" "}
                  {formatTenths(summary.bankAfter)} in your bank.
                </p>
                <label className="flex min-h-8 w-fit items-center gap-2 text-sm text-fg">
                  <input
                    type="checkbox"
                    className="size-4 accent-brand"
                    checked={fitOnly}
                    onChange={(e) => setFitOnly(e.target.checked)}
                  />
                  Only players I can buy
                </label>
              </>
            ) : (
              <p className="text-sm text-fg2" aria-live="polite">
                Tap a player on the pitch and choose Sell, then pick his replacement here.
              </p>
            )
          ) : (
            <p className="text-sm text-fg2" aria-live="polite">
              {fullSquad
                ? "Your squad is full: remove a player to make room."
                : `${check.squad.length} of ${SQUAD_SIZE} picked, ${formatTenths(check.remaining)} left to spend.`}
            </p>
          )}
        </>
      }
      action={(p) => {
        const reason = addBlockReason(plan, p.id, data.byId);
        return reason ? (
          <span className="block max-w-[7rem] text-right text-xs leading-tight text-subtle">{reason}</span>
        ) : (
          <button type="button" className={quiet} onClick={() => onAdd(p)} aria-label={`Add ${p.name}`}>
            Add
          </button>
        );
      }}
    />
  );

  return (
    <div className="flex flex-col gap-3 md:gap-4" onClick={keepFocus}>
      {initial.otherSeason && (
        <p role="status" className="panel border-gold/50 bg-gold/10 px-3.5 py-3 text-sm text-fg">
          That link is from another season, so its players aren&apos;t loaded: player ids change every season.
        </p>
      )}

      {initial.add && (
        <p role="status" className="panel px-3.5 py-3 text-sm text-fg2">
          {initial.add.blocked === null
            ? `Added ${data.byId.get(initial.add.id!)?.name ?? "the player"} to your squad.`
            : `${(initial.add.id !== null && data.byId.get(initial.add.id)?.name) || "That player"} wasn't added: ${initial.add.blocked.charAt(0).toLowerCase()}${initial.add.blocked.slice(1)}.`}
        </p>
      )}

      {initial.fromUrl && initial.saved !== "" && plan === initial.state && (
        <p role="status" className="panel flex flex-wrap items-center gap-2 px-3.5 py-3 text-sm text-fg2">
          This squad is from a link. Your own saved squad is untouched until you change this one.
          <button
            type="button"
            className={quiet}
            onClick={() => {
              setPlan(decodePlannerState(initial.saved, data.byId).state);
              select(null);
            }}
          >
            Load my saved squad
          </button>
        </p>
      )}

      {initial.dropped > 0 && (
        <p role="status" className="panel border-gold/50 bg-gold/10 px-3.5 py-3 text-sm text-fg">
          {initial.dropped} player{initial.dropped === 1 ? "" : "s"} from{" "}
          {initial.fromUrl ? "this link" : "your saved squad"} couldn&apos;t be used (no longer in FPL&apos;s data, or
          breaking a squad rule) and {initial.dropped === 1 ? "was" : "were"} left out.
        </p>
      )}

      {data.gameweeks.length === 0 && (
        <p className="panel px-3.5 py-3 text-sm text-fg2">
          The season is over, so there are no fixtures left to plan for. The planner still checks squads against
          FPL&apos;s rules at this season&apos;s final prices.
        </p>
      )}

      <div className="grid items-start gap-3 md:gap-4 lg:grid-cols-[minmax(0,5fr)_minmax(0,8fr)] lg:grid-rows-[auto_1fr]">
        <div className="flex flex-col gap-2 lg:col-start-1 lg:row-start-1">
          <div
            role="group"
            aria-label="Planner mode"
            className="grid w-full grid-cols-2 rounded-full border border-line bg-panel p-1 sm:inline-grid sm:w-fit"
          >
            {(
              [
                ["squad", "Build squad"],
                ["transfers", "Plan transfers"],
              ] as const
            ).map(([mode, label]) => {
              const active = plan.mode === mode;
              const disabled =
                !active && (mode === "transfers" ? check.squad.length < SQUAD_SIZE : plan.transfers.length > 0);
              return (
                <button
                  key={mode}
                  type="button"
                  aria-pressed={active}
                  disabled={disabled}
                  onClick={() => {
                    select(null);
                    change(mode === "transfers" ? startTransfers(plan, data.byId) : startSquadMode(plan));
                  }}
                  className={cn(
                    "min-h-11 rounded-full px-4 text-[15px] font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-50",
                    active ? "bg-brand text-on-brand" : "text-fg2 hover:bg-nav-active",
                  )}
                >
                  {label}
                </button>
              );
            })}
          </div>
          {plan.mode === "squad" && check.squad.length < SQUAD_SIZE && (
            <p className="text-sm text-subtle">
              Pick all {SQUAD_SIZE} players to plan transfers and see transfer ideas.
            </p>
          )}
          {transfers && plan.transfers.length > 0 && (
            <p className="text-sm text-subtle">Keep or undo your transfers to go back to building.</p>
          )}
        </div>

        <section
          aria-labelledby="squad-heading"
          className="flex min-w-0 scroll-mt-4 flex-col gap-2 max-sm:-mx-2 lg:sticky lg:top-4 lg:col-start-2 lg:row-span-2 lg:row-start-1"
          onKeyDown={(event) => {
            if (event.key !== "Escape" || selected === null) return;
            focusNext.current = selected;
            select(null);
          }}
        >
          <div className="flex flex-wrap items-baseline justify-between gap-x-3 max-sm:px-2">
            <h2 id="squad-heading" tabIndex={-1} className="text-base font-bold text-fg">
              {transfers ? "Your squad after transfers" : "Your squad"}
            </h2>
            <p className="text-sm text-subtle">
              {check.starters.length === XI_SIZE
                ? `Formation ${formationLabel(check.starterCounts)}`
                : `${check.starters.length} of ${XI_SIZE} starting`}
            </p>
          </div>
          <PlannerPitch
            ref={pitch}
            layout={layout}
            data={data}
            plan={plan}
            selected={selectedSlot ? selected : null}
            marks={marks}
            swapWith={selectedPlayer?.name}
            onPress={onPress}
          />

          <div
            role="group"
            aria-label={selectedPlayer ? `Actions for ${selectedPlayer.name}` : "Actions for the selected player"}
            className="panel flex min-h-[4.25rem] flex-wrap items-center gap-x-3 gap-y-2 p-2.5 max-sm:mx-2"
          >
            {selectedSlot && selectedPlayer ? (
              <>
                <div className="flex min-w-0 flex-1 basis-44 items-center gap-2.5">
                  <PlannerShirt teamId={selectedPlayer.teamId} team={selectedPlayer.team} className="size-11" />
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <Link
                        href={playerPath(selectedPlayer.id)}
                        prefetch={false}
                        className="truncate text-[17px] leading-snug font-bold tracking-tight text-fg hover:underline"
                        title={`${selectedPlayer.fullName}: player page`}
                      >
                        {selectedPlayer.name}
                      </Link>
                      <AvailabilityBadge availability={selectedPlayer.availability} className="shrink-0" />
                    </div>
                    <p className="truncate text-sm text-subtle">
                      {selectedSlot.kind === "open"
                        ? `Sold for ${formatTenths(selectedPlayer.price)}: pick a ${one(selectedPlayer.position)} to replace him`
                        : `${data.teams.get(selectedPlayer.teamId)?.name ?? selectedPlayer.team}, ${formatTenths(selectedPlayer.price)}, form ${selectedPlayer.form.toFixed(1)}`}
                    </p>
                  </div>
                </div>
                <div className="flex flex-wrap gap-1.5 max-sm:w-full max-sm:*:flex-1 max-sm:*:px-2">
                  {selectedSlot.kind === "open" ? (
                    <>
                      <button type="button" className={primary} onClick={() => openPicker(selectedPlayer.position)}>
                        Choose replacement
                      </button>
                      <button
                        type="button"
                        className={quiet}
                        aria-label={`Undo selling ${selectedPlayer.name}`}
                        onClick={() => {
                          focusNext.current = playerKey(selectedPlayer.id);
                          setSelected(playerKey(selectedPlayer.id));
                          change(cancelTransfer(plan, selectedPlayer.id));
                        }}
                      >
                        Undo sale
                      </button>
                    </>
                  ) : (
                    <>
                      {starts(selectedPlayer.id) && (
                        <>
                          <button
                            type="button"
                            className={cn(quiet, plan.captain === selectedPlayer.id && "border-fg bg-fg font-bold text-panel hover:bg-fg")}
                            aria-pressed={plan.captain === selectedPlayer.id}
                            onClick={() => change(setCaptain(plan, selectedPlayer.id))}
                          >
                            Captain
                          </button>
                          <button
                            type="button"
                            className={cn(quiet, plan.vice === selectedPlayer.id && "border-fg font-bold")}
                            aria-pressed={plan.vice === selectedPlayer.id}
                            aria-label="Vice-captain"
                            onClick={() => change(setVice(plan, selectedPlayer.id))}
                          >
                            Vice
                          </button>
                        </>
                      )}
                      {/* One button with a changing label, so the keyboard stays on it when he changes line. */}
                      <button
                        type="button"
                        className={quiet}
                        onClick={() =>
                          starts(selectedPlayer.id)
                            ? change(benchPlayer(plan, selectedPlayer.id), {
                                text: `${selectedPlayer.name} goes to the bench.`,
                                undo: plan,
                              })
                            : onStart(selectedPlayer)
                        }
                      >
                        {starts(selectedPlayer.id) ? "Bench" : "Start"}
                      </button>
                      {!transfers ? (
                        <button type="button" className={cn(quiet, "text-danger")} onClick={() => onRemove(selectedPlayer)}>
                          Remove
                        </button>
                      ) : selectedSlot.replaces !== null ? (
                        <button
                          type="button"
                          className={quiet}
                          aria-label={`Undo buying ${selectedPlayer.name}`}
                          onClick={() => {
                            const out = selectedSlot.replaces!;
                            focusNext.current = openKey(out);
                            setSelected(openKey(out));
                            change(clearReplacement(plan, out));
                          }}
                        >
                          Undo buy
                        </button>
                      ) : (
                        <button type="button" className={cn(quiet, "text-danger")} onClick={() => onSell(selectedPlayer)}>
                          Sell
                        </button>
                      )}
                    </>
                  )}
                </div>
              </>
            ) : (
              <p className="px-1.5 text-sm text-fg2">
                {slots.some((slot) => slot.kind !== "empty")
                  ? `Tap a player to captain, bench or ${transfers ? "sell" : "remove"} him. Tap a starter and then a bench player to swap them.`
                  : "Tap an empty place to pick a player for it."}
              </p>
            )}
          </div>

          <div className="flex min-h-6 flex-wrap items-center gap-x-3 gap-y-1 px-1.5 max-sm:px-3.5">
            <p role="status" className={cn("text-sm", note?.tone === "bad" ? "font-medium text-danger" : "text-fg2")}>
              {note
                ? note.text
                : selectedPlayer && selectedSlot?.kind === "player"
                  ? `${selectedPlayer.name} is selected${marks.size > 0 && [...marks.values()].some((m) => m.swap) ? `: tap a player marked Swap to change places with him.` : "."}`
                  : selectedPlayer
                    ? `${selectedPlayer.name}'s place is selected.`
                    : ""}
            </p>
            {note?.undo && (
              <button type="button" className="more font-medium" onClick={undoNote}>
                Undo
              </button>
            )}
          </div>
        </section>

        <div className="flex min-w-0 flex-col gap-3 md:gap-4 lg:col-start-1 lg:row-start-2">
          {transfers && (
            <section aria-labelledby="transfers-heading" className="panel px-3.5 py-3 md:px-4 md:py-3.5">
              <h2 id="transfers-heading" tabIndex={-1} className="text-base font-bold text-fg">
                {plan.transfers.length > 1 ? "Your transfers" : "Your transfer"}
              </h2>
              {plan.transfers.length === 0 ? (
                <p className="mt-1 text-sm text-fg2">
                  None yet. Tap a player on the pitch and choose Sell to plan one.
                </p>
              ) : (
                <ul className="divide-y divide-row-line">
                  {plan.transfers.map((t) => {
                    const out = data.byId.get(t.out);
                    const incoming = t.in === null ? undefined : data.byId.get(t.in);
                    if (!out) return null;
                    return (
                      <li key={t.out} className="flex items-center gap-2 py-2.5">
                        <div className="grid min-w-0 flex-1 grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2">
                          <TransferSide label="Out" player={out} />
                          <span aria-hidden className="text-subtle">
                            →
                          </span>
                          {incoming ? (
                            <TransferSide label="In" player={incoming} />
                          ) : (
                            <button
                              type="button"
                              className={primary}
                              aria-label={`Choose a replacement for ${out.name}`}
                              onClick={() => {
                                setSelected(openKey(out.id));
                                openPicker(out.position);
                              }}
                            >
                              Choose
                            </button>
                          )}
                        </div>
                        <button
                          type="button"
                          className={quiet}
                          aria-label={`Undo the transfer of ${out.name}`}
                          onClick={() => {
                            select(null);
                            change(cancelTransfer(plan, t.out));
                          }}
                        >
                          Undo
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>
          )}

          <Issues issues={check.issues} complete={check.complete} />

          <div className="flex flex-wrap items-center gap-2">
            {transfers && (
              <button
                type="button"
                className={primary}
                disabled={summary.made === 0}
                onClick={() => {
                  select(null);
                  change(keepTransfers(plan, data.byId));
                }}
                title="Make the squad after transfers your squad, as confirming them in FPL would"
              >
                {summary.made > 1 ? "Keep these transfers" : "Keep this transfer"}
              </button>
            )}
            {!transfers && check.squad.length < SQUAD_SIZE && (
              <button
                type="button"
                className={primary}
                onClick={() => openPicker(POSITION_RULES.find((r) => check.counts[r.id] < r.squad)?.id ?? null)}
              >
                Add players
              </button>
            )}
            <button type="button" className={quiet} onClick={copyLink} disabled={plan.squad.length === 0}>
              Copy share link
            </button>
            <button type="button" className={quiet} onClick={clearAll} disabled={plan.squad.length === 0}>
              Start again
            </button>
            <span aria-live="polite" className="text-sm text-subtle">
              {copied === "copied" ? "Link copied" : copied === "failed" ? "Copy the address bar to share" : ""}
            </span>
          </div>

          {/* While building, the money and the list sit beside the pitch: fifteen picks without scrolling between them. */}
          {!narrow && !transfers && (
            <>
              <Summary plan={plan} check={check} summary={summary} onChange={change} compact />
              <div ref={pickerRef} className="scroll-mt-4">
                {picker}
              </div>
            </>
          )}
        </div>
      </div>

      {(narrow || transfers) && <Summary plan={plan} check={check} summary={summary} onChange={change} />}

      {fullSquad && data.gameweeks.length > 0 && (
        <TransferIdeas
          id="transfer-ideas"
          plan={plan}
          data={data}
          onChange={(next) => {
            setSelected(null);
            change(next);
          }}
        />
      )}

      <div className={cn("grid items-start gap-3 md:gap-4", transfers && "lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]")}>
        <SquadFixtures layout={layout} plan={plan} data={data} />
        {!narrow && transfers && (
          <div ref={pickerRef} className="scroll-mt-4">
            {picker}
          </div>
        )}
      </div>

      {narrow && (
        <PickerSheet
          open={sheetOpen}
          title={pickerHeading}
          onClose={() => setSheetOpen(false)}
          onClosed={() => {
            pitch.current?.focus(focusNext.current ?? selected ?? "");
            focusNext.current = null;
          }}
        >
          {picker}
        </PickerSheet>
      )}
    </div>
  );
}

/** One side of a planned transfer: the shirt, "Out" or "In", the name and the price. */
function TransferSide({ label, player }: Readonly<{ label: "Out" | "In"; player: ToolPlayer }>) {
  return (
    <div className="flex min-w-0 items-center gap-2">
      <PlannerShirt teamId={player.teamId} team={player.team} className="size-9" />
      <div className="min-w-0">
        <div className="text-[13px] leading-tight text-subtle">{label}</div>
        <Link
          href={playerPath(player.id)}
          prefetch={false}
          className="block truncate text-[15px] leading-tight font-semibold text-fg hover:underline"
          title={player.fullName}
        >
          {player.name}
        </Link>
        <div className="text-[13px] leading-tight text-subtle tabular-nums">{formatTenths(player.price)}</div>
      </div>
    </div>
  );
}

function Stat({
  label,
  value,
  tone,
  children,
}: Readonly<{ label: string; value?: React.ReactNode; tone?: "bad" | "good"; children?: React.ReactNode }>) {
  return (
    <div className="kpi">
      <dt>{label}</dt>
      <dd className={cn(tone === "bad" && "text-danger", tone === "good" && "text-brand")}>
        {value}
        {children}
      </dd>
    </div>
  );
}

function Summary({
  plan,
  check,
  summary,
  onChange,
  compact = false,
}: Readonly<{
  plan: PlannerState;
  check: ReturnType<typeof checkSquad>;
  summary: ReturnType<typeof transferSummary>;
  onChange: (next: PlannerState) => void;
  /** Two tiles a row at every width, for a narrow column. */
  compact?: boolean;
}>) {
  const [bankText, setBankText] = React.useState((plan.bank / 10).toFixed(1));
  const [bankFor, setBankFor] = React.useState(plan.bank);
  // Follow the bank when it changes elsewhere (keeping transfers, entering the mode).
  if (bankFor !== plan.bank) {
    setBankFor(plan.bank);
    setBankText((plan.bank / 10).toFixed(1));
  }
  const bankValid = parseBank(bankText) !== null;

  if (plan.mode === "squad") {
    return (
      <dl className={cn("grid grid-cols-2 gap-3 md:gap-4", !compact && "sm:grid-cols-4")}>
        <Stat label="Squad cost" value={formatTenths(check.cost)} />
        <Stat
          label="Left to spend"
          value={formatTenths(check.remaining)}
          tone={check.remaining < 0 ? "bad" : undefined}
        />
        <Stat label="Players" value={`${check.squad.length} / ${SQUAD_SIZE}`} />
        <Stat
          label="Formation"
          value={
            check.starters.length === XI_SIZE
              ? formationLabel(check.starterCounts)
              : `${check.starters.length} of ${XI_SIZE}`
          }
        />
      </dl>
    );
  }

  const fieldClass =
    "block h-9 w-full rounded-md border border-line bg-panel px-2 font-mono text-base font-bold text-fg tabular-nums focus-visible:border-brand focus-visible:ring-2 focus-visible:ring-brand focus-visible:outline-none";
  return (
    <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:gap-4 xl:grid-cols-6">
      <Stat label="In the bank now (£m)">
        <input
          inputMode="decimal"
          aria-label="Money in the bank now, in millions"
          aria-invalid={!bankValid}
          className={cn(fieldClass, !bankValid && "border-danger")}
          value={bankText}
          onChange={(e) => {
            setBankText(e.target.value);
            const tenths = parseBank(e.target.value);
            if (tenths !== null) {
              setBankFor(tenths);
              onChange({ ...plan, bank: tenths });
            }
          }}
        />
      </Stat>
      <Stat label="Free transfers">
        <select
          aria-label="Free transfers"
          className={fieldClass}
          value={plan.freeTransfers}
          onChange={(e) => onChange({ ...plan, freeTransfers: Number(e.target.value) })}
        >
          {Array.from({ length: MAX_FREE_TRANSFERS + 1 }, (_, n) => (
            <option key={n} value={n}>
              {n}
            </option>
          ))}
        </select>
      </Stat>
      <Stat label="Chip">
        <select
          aria-label="Chip"
          className={fieldClass}
          value={plan.chip}
          onChange={(e) => onChange({ ...plan, chip: e.target.value as Chip })}
        >
          <option value="none">None</option>
          <option value="wildcard">Wildcard</option>
          <option value="freehit">Free Hit</option>
        </select>
      </Stat>
      <Stat label="Transfers made" value={summary.made}>
        <span className="font-sans text-xs font-normal text-subtle">
          {" "}
          {plan.chip === "none" ? `of ${plan.freeTransfers} free` : "all free"}
          {summary.open > 0 && `, ${summary.open} open`}
        </span>
      </Stat>
      <Stat
        label="Points cost"
        value={summary.hitCost > 0 ? `-${summary.hitCost} pts` : "0 pts"}
        tone={summary.hitCost > 0 ? "bad" : undefined}
      />
      <Stat
        label="Bank after"
        value={formatTenths(summary.bankAfter)}
        tone={summary.bankAfter < 0 ? "bad" : undefined}
      />
      <div className="col-span-full max-w-prose text-xs leading-normal text-subtle">
        Sold {formatTenths(summary.sold)}, bought {formatTenths(summary.bought)}.{" "}
        {summary.extra > 0 &&
          `${summary.extra} transfer${summary.extra === 1 ? "" : "s"} over your free ones at -4 each. `}
        Players are sold at today&apos;s price: FPL only pays half of any rise since you bought a player (rounded down
        to £0.1m), so check your selling prices in FPL and adjust the bank if needed.
      </div>
    </dl>
  );
}

function Issues({ issues, complete }: Readonly<{ issues: SquadIssue[]; complete: boolean }>) {
  if (issues.length === 0 && !complete) return null;
  const tone: Record<SquadIssue["severity"], string> = {
    error: "text-danger",
    todo: "text-subtle",
    warning: "text-gold",
  };
  const icon: Record<SquadIssue["severity"], string> = { error: "✕", todo: "•", warning: "!" };
  const label: Record<SquadIssue["severity"], string> = { error: "Rule broken", todo: "To do", warning: "Check" };
  return (
    <section
      aria-labelledby="issues-heading"
      className="panel px-3.5 py-3 md:px-4 md:py-3.5"
    >
      <h2 id="issues-heading" className="kicker mb-1.5">
        Squad rules
      </h2>
      {complete && (
        <p className="text-sm font-medium text-brand">✓ Your squad meets every FPL rule.</p>
      )}
      {issues.length > 0 && (
        <ul className="flex flex-col gap-1 text-sm" aria-live="polite">
          {issues.map((issue, i) => (
            <li key={`${issue.code}-${i}`} className={cn("flex gap-2", tone[issue.severity])}>
              <span aria-hidden className="w-3 shrink-0 text-center font-mono font-bold">
                {icon[issue.severity]}
              </span>
              <span>
                <span className="sr-only">{label[issue.severity]}: </span>
                {issue.message}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
