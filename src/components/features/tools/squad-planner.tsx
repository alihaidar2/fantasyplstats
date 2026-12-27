"use client";

import * as React from "react";
import Link from "next/link";
import { AvailabilityFlag } from "@/components/common/availability-flag";
import { Band } from "@/components/layout/band";
import { IntentLink } from "@/components/common/intent-link";
import { PROSE_LINK_CLASS } from "@/components/common/styles";
import { NewsAgo } from "@/components/features/news/news-bits";
import { useNews, useNewsAsked } from "@/components/features/news/use-news";
import { PATHS, playerPath } from "@/lib/site";
import { deadlineSince, planAfterDeadline, type GameweekDeadline } from "@/lib/stats/saved-squad";
import { fieldedTeam } from "@/lib/stats/team-import";
import type { NewsState } from "@/lib/stats/news-store";
import { applyNews, freshWords, squadNews } from "@/lib/stats/planner-news";
import { TeamImport } from "./team-import";
import {
  addBlockReason,
  addPlayer,
  benchPlayer,
  cancelTransfer,
  checkSquad,
  chipFreesTransfers,
  clearReplacement,
  DEFAULT_FILTER,
  applyAddLink,
  decodePlannerState,
  EMPTY_STATE,
  encodePlannerState,
  expectedTotal,
  nothingToPlanNote,
  formatTenths,
  formationLabel,
  isOtherSeason,
  keepBlockReason,
  keepTransfers,
  LOW_START_CHANCE,
  MAX_FREE_TRANSFERS,
  parseBank,
  pitchLayout,
  POSITION_RULES,
  positionRule,
  removePlayer,
  replacementBudget,
  resultingSquad,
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
  type ExpectedTotal,
  type PitchSlot,
  type PlannerState,
  type PlayerFilter,
  type PositionId,
  type SquadIssue,
  type ToolPlayer,
  type ToolsData,
} from "@/lib/stats/tools";
import { applyViews, canHaveView, NO_VIEWS, withView, type PlayerView, type Views } from "@/lib/stats/your-view";
import { cn } from "@/lib/utils";
import { keepFocus, scrollBehavior } from "./keep-focus";
import { PickerSheet, useNarrowScreen } from "./picker-sheet";
import { BestPlan } from "./best-plan";
import { PlannerPitch, slotKey, type PitchHandle, type ShirtsShow, type SlotMark } from "./planner-pitch";
import { PlannerShirt } from "./planner-shirt";
import { PlayerPicker } from "./player-picker";
import { SquadFixtures } from "./squad-fixtures";
import { TransferIdeas } from "./transfer-ideas";
import { readViews, saveViews } from "./view-storage";
import { YourViewDialog, YourViews } from "./your-view";
import { readPlan, readSavedPlan as readSaved, savedPlanFromOtherSeason, savePlan, type SavedTeam } from "./planner-storage";
import { ToolsDataStatus, useToolsData } from "./use-tools-data";

const quiet = "btn disabled:cursor-not-allowed disabled:opacity-50";
const primary = "btn btn-brand disabled:cursor-not-allowed disabled:opacity-50";
/** An action that is on (captain, vice): ink, like a chosen filter chip. */
const pressed = "bg-fg! text-panel!";
/** Sell and Remove: the one red label, on a neutral button. */
const sell = "bg-sunk! text-danger!";

const TITLE = "Squad and transfer planner";
const LEAD =
  "Plan transfers on your own squad: the money left, the points they cost and the fixtures ahead, within FPL's rules. Tap a player to captain, bench, swap or sell him.";
/** The longest the planner waits for FPL's news before it opens without it. */
const NEWS_PATIENCE_MS = 800;
const playerKey = (id: number) => `player-${id}`;
const openKey = (id: number) => `open-${id}`;
const one = (position: PositionId) => positionRule(position).plural.toLowerCase().replace(/s$/, "");

/** What the line under the action bar says, and the lineup it can go back to. */
interface Note {
  text: string;
  tone?: "bad";
  undo?: PlannerState;
}

export default function SquadPlanner({ version, deadlines }: Readonly<{ version: string; deadlines: readonly GameweekDeadline[] }>) {
  const state = useToolsData(version);
  // Asked for beside the data and waited for a moment, so the squad isn't drawn twice.
  const asked = useNewsAsked(version, NEWS_PATIENCE_MS);
  if (state.status !== "ready" || !asked) {
    return (
      <>
        <Band title={TITLE} long lead={LEAD} />
        <ToolsDataStatus state={state.status === "ready" ? { ...state, status: "loading" } : state} />
      </>
    );
  }
  return <FreshPlanner data={state.data} deadlines={deadlines} />;
}

/** The planner on FPL's flags and prices as they are now, when they are newer than the build's (docs/news.md). */
function FreshPlanner({ data, deadlines }: Readonly<{ data: ToolsData; deadlines: readonly GameweekDeadline[] }>) {
  const news = useNews(data.season, data.generatedAt);
  return <Planner data={React.useMemo(() => applyNews(data, news?.data ?? null), [data, news])} news={news} deadlines={deadlines} />;
}

/** `site` is the data as published; everything below reads `data`, which has the visitor's own figures in it. */
function Planner({ data: site, news, deadlines }: Readonly<{ data: ToolsData; news: NewsState | null; deadlines: readonly GameweekDeadline[] }>) {
  const viewsFor = site.projections?.gameweek;
  const [views, setViews] = React.useState<Views>(() => readViews(site.season, viewsFor));
  const [viewsKept, setViewsKept] = React.useState(true);
  const data = React.useMemo(() => applyViews(site, views), [site, views]);
  /** The player whose figures are being changed, and the button that asked. */
  const [viewing, setViewing] = React.useState<ToolPlayer | null>(null);
  const viewOpener = React.useRef<HTMLElement | null>(null);
  // Mounted only in the browser, once the data has loaded, so reading the URL
  // and storage while initialising can't cause a hydration mismatch.
  const [initial] = React.useState(() => {
    const params = new URLSearchParams(window.location.search);
    const fromLink = params.has("squad");
    // An ?add= link (a player page's "Add to planner") adds to the saved squad.
    const addLink = !fromLink && params.has("add");
    // A link from another season names other players' ids: don't load it.
    const otherSeason = (fromLink || addLink) && isOtherSeason(window.location.search, data.season);
    const saved = readSaved(data.season);
    // The planner keeps the squad in the address, so a reload or Back brings the visitor's own: that isn't somebody's link.
    const read = (query: string) => encodePlannerState(decodePlannerState(query, data.byId).state, data.season);
    const ownLink = fromLink && !otherSeason && saved !== "" && read(window.location.search) === read(saved);
    const fromUrl = fromLink && !otherSeason && !ownLink;
    const search = fromUrl ? window.location.search : saved;
    // Opening a link must not replace the visitor's own saved squad until they edit it.
    const decoded = decodePlannerState(search, data.byId);
    const add = addLink && !otherSeason ? applyAddLink(window.location.search, decoded.state, data.byId) : null;
    // Transfers and a chip planned for a gameweek whose deadline has gone: the chip was for that one only.
    const planned = decoded.state.transfers.length > 0 || decoded.state.chip !== "none";
    const passed = planned && !fromUrl && !add ? deadlineSince(readPlan()?.at, deadlines, Date.now()) : null;
    const state = add?.state ?? planAfterDeadline(decoded.state, passed);
    return { ...decoded, state, asSaved: decoded.state, passed, add, fromUrl, otherSeason, saved: fromUrl ? saved : "", savedSeason: savedPlanFromOtherSeason(data.season) };
  });
  const [plan, setPlan] = React.useState<PlannerState>(initial.state);
  const [filter, setFilter] = React.useState<PlayerFilter>(DEFAULT_FILTER);
  /** The selected slot on the pitch (see slotKey). */
  const [selected, setSelected] = React.useState<string | null>(null);
  const [note, setNote] = React.useState<Note | null>(null);
  const [copied, setCopied] = React.useState<"idle" | "copied" | "failed">("idle");
  const [sheetOpen, setSheetOpen] = React.useState(false);
  const [fitOnly, setFitOnly] = React.useState(true);
  /** What the shirts on the pitch show under the name. */
  const [shirts, setShirts] = React.useState<ShirtsShow>("fixtures");
  const narrow = useNarrowScreen();
  const searchRef = React.useRef<HTMLInputElement>(null);
  const pickerRef = React.useRef<HTMLDivElement>(null);
  const pitch = React.useRef<PitchHandle>(null);
  /** An imported team as FPL showed it, to be saved with the squad it became. */
  const imported = React.useRef<SavedTeam | undefined>(undefined);
  /** The slot the keyboard should be on once the next lineup is drawn. */
  const focusNext = React.useRef<string | null>(null);

  const check = React.useMemo(() => checkSquad(plan, data.byId), [plan, data.byId]);
  const summary = React.useMemo(() => transferSummary(plan, data.byId), [plan, data.byId]);
  const layout = React.useMemo(() => pitchLayout(plan, data.byId), [plan, data.byId]);
  const transfers = plan.mode === "transfers";
  const keepBlocked = transfers && summary.made > 0 ? keepBlockReason(plan, data.byId) : null;
  const freshLine = squadNews(check.squad.flatMap((id) => data.byId.get(id) ?? []));
  const nothingToPlan = nothingToPlanNote(data);
  // The lineup's expected points (docs/projections.md); null when the data has none.
  const expected = React.useMemo(() => (data.projections ? expectedTotal(plan, data.byId) : null), [plan, data]);

  // Keep the URL (a shareable link) in step with the plan, and storage too
  // once the plan is the visitor's own: a plan loaded from a link is only
  // saved after they edit it.
  React.useEffect(() => {
    const untouched = plan === initial.state;
    // What a passed deadline ended (planAfterDeadline) stays in the address until the plan is changed, so a reload is still the visitor's own.
    const search = encodePlannerState(untouched && initial.passed ? initial.asSaved : plan, data.season);
    const { pathname, hash } = window.location;
    window.history.replaceState(window.history.state, "", `${pathname}${search ? `?${search}` : ""}${hash}`);
    // Nor must opening the page wipe a squad saved last season, until there is a new one.
    // A plan from before a deadline is kept as it was saved, with its date, until it is changed.
    if ((!initial.fromUrl && initial.passed === null && (initial.savedSeason === null || initial.add?.blocked === null)) || !untouched) {
      // Without storage (private mode), the URL still holds the squad.
      savePlan({ season: data.season, search, players: resultingSquad(plan).map((id) => [id, data.byId.get(id)?.price ?? 0]), team: imported.current });
      imported.current = undefined;
    }
  }, [plan, data.season, data.byId, initial]);

  // A player who changes line is a new button, so the keyboard is put back on
  // him here. While the sheet is open it waits: the sheet hands focus back.
  React.useEffect(() => {
    if (focusNext.current === null || sheetOpen) return;
    pitch.current?.focus(focusNext.current);
    focusNext.current = null;
  });

  // His actions rise over the foot of the window: if they would cover the shirt just picked, the page moves up by as much.
  React.useEffect(() => {
    if (selected === null) return;
    document.querySelector(`[data-slot="${CSS.escape(selected)}"]`)?.scrollIntoView({ behavior: scrollBehavior(), block: "nearest" });
  }, [selected]);

  const change = (next: PlannerState, say: Note | null = null) => {
    setPlan(next);
    setNote(say);
    setCopied("idle");
  };

  const changeViews = (next: Views, say: string) => {
    if (viewsFor === undefined) return;
    setViews(next);
    setViewsKept(saveViews(next, site.season, viewsFor));
    setNote({ text: say });
    setCopied("idle");
  };
  const openView = (p: ToolPlayer) => {
    viewOpener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setViewing(site.byId.get(p.id) ?? null);
  };
  const saveView = (p: ToolPlayer, view: PlayerView | null) => {
    setViewing(null);
    if (p.code === undefined || (view === null && !views.has(p.code))) return;
    changeViews(withView(views, p.code, view), view === null ? `${p.name} is back to the site's figures.` : `Your figures for ${p.name} are in use.`);
  };
  const canView = (p: ToolPlayer) => canHaveView(site.byId.get(p.id) ?? p, site);
  const owned = data === site ? [] : data.players.filter((p) => p.own);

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
    const picked = checkSquad(next, data.byId);
    change(next, { text: `${p.name} is in your squad${picked.remaining < 0 ? "" : `, ${formatTenths(picked.remaining)} left to spend`}.` });
    if (picked.squad.length === SQUAD_SIZE) {
      // The last pick: back to the pitch, on him.
      focusNext.current = playerKey(p.id);
      setSheetOpen(false);
    } else if (filter.position === p.position && picked.counts[p.position] >= positionRule(p.position).squad) {
      // That position is full: move the list on to the next one with a place to fill.
      const nextRule = POSITION_RULES.find((r) => picked.counts[r.id] < r.squad);
      setFilter((f) => ({ ...f, position: nextRule?.id ?? null, query: "" }));
    }
  };

  const undoNote = () => {
    if (!note?.undo) return;
    focusNext.current = selected ?? "";
    change(note.undo, { text: "Undone." });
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
      expected
      onView={openView}
      canView={canView}
      searchRef={searchRef}
      note={
        <>
          {!narrow && (
            <button type="button" className="more self-start" onClick={backToSquad}>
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
              <p className="text-sm text-fg2">
                Tap a player on the pitch and choose Sell, then pick his replacement here.
              </p>
            )
          ) : (
            // Not a live region: the line under the pitch says the same after each pick, and once is enough.
            <p className="text-sm text-fg2">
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

  const notice = "panel px-4 py-3 text-[15px]";
  const squadSection = (
    <section
      aria-labelledby="squad-heading"
      // With a player picked, his actions stand over the foot of the pitch: a shirt that takes the keyboard stops above them.
      className={cn("flex min-w-0 scroll-mt-4 flex-col max-sm:-mx-2.5", selectedSlot && "[&_[data-slot]]:scroll-mb-42 max-[359px]:[&_[data-slot]]:scroll-mb-50")}
      onKeyDown={(event) => {
        if (event.key !== "Escape" || selected === null) return;
        focusNext.current = selected;
        select(null);
      }}
    >
      <div className="mb-2 flex flex-wrap items-baseline justify-between gap-x-3 px-1 text-[15px] max-sm:px-3.5">
        <h2 id="squad-heading" tabIndex={-1} className="font-bold">
          {transfers ? "Your squad after transfers" : "Your squad"}
        </h2>
        <p className="opacity-85">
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
        show={data.projections ? shirts : "fixtures"}
        onPress={onPress}
      />
      {data.projections && slots.some((slot) => slot.kind === "player") && (
        <div className="mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-1.5 px-1 text-sm max-sm:px-3.5">
          <div role="group" aria-label="Shirts show" className="inline-grid grid-cols-2 gap-1 rounded-full bg-[#000]/20 p-1">
            {(
              [
                ["fixtures", "Fixtures"],
                ["expected", "Expected points"],
              ] as const
            ).map(([value, label]) => (
              <button
                key={value}
                type="button"
                aria-pressed={shirts === value}
                onClick={() => setShirts(value)}
                className={cn(
                  "btn h-9! min-h-0! px-3.5! text-sm!",
                  shirts === value ? "btn-brand shadow-none! active:translate-y-0!" : "bg-transparent!",
                )}
              >
                {label}
              </button>
            ))}
          </div>
          {expected && expected.doubts.length > 0 && (
            <p className="opacity-85">
              A percentage beside a starter is a start chance under {Math.round(LOW_START_CHANCE * 100)}%.
            </p>
          )}
        </div>
      )}

      <div
        role="group"
        aria-label={selectedPlayer ? `Actions for ${selectedPlayer.name}` : "Actions for the selected player"}
        className={cn(
          "panel mt-3 flex min-h-[4.5rem] flex-wrap items-center gap-x-3 gap-y-2.5 rounded-[20px]! px-3 py-2.5 max-sm:mx-2.5",
          // Its place is under the bench, often below the window. While a player is picked it stays in sight, over the phone's tab bar.
          selectedSlot && "sticky bottom-[calc(5.5rem+env(safe-area-inset-bottom))] z-20 nav:bottom-4",
        )}
      >
        {selectedSlot && selectedPlayer ? (
          <>
            <div className="flex min-w-0 flex-1 basis-full items-center gap-3">
              {/* On the smallest phones its room goes to the words, so the bar stays low. */}
              <span className="contents max-[359px]:hidden">
                <PlannerShirt team={selectedPlayer.team} position={selectedPlayer.position} tile="lg" />
              </span>
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <Link
                    href={playerPath(selectedPlayer)}
                    prefetch={false}
                    className="truncate text-[17px] leading-snug font-bold tracking-[-0.02em] text-fg hover:underline"
                    title={`${selectedPlayer.fullName}: player page`}
                  >
                    {selectedPlayer.name}
                  </Link>
                  <AvailabilityFlag availability={selectedPlayer.availability} />
                </div>
                <p className="text-sm leading-snug text-subtle">
                  {selectedSlot.kind === "open"
                    ? `Sold for ${formatTenths(selectedPlayer.price)}: pick a ${one(selectedPlayer.position)} to replace him`
                    : `${selectedPlayer.team}, ${formatTenths(selectedPlayer.price)}, form ${selectedPlayer.form.toFixed(1)}${
                        data.projections && selectedPlayer.xp !== undefined
                          ? `, expected points ${selectedPlayer.xp.toFixed(1)}${
                              selectedPlayer.startChance === null || selectedPlayer.startChance === undefined
                                ? ""
                                : `, start chance ${Math.round(selectedPlayer.startChance * 100)}%`
                            }`
                          : ""
                      }`}
                </p>
                {selectedSlot.kind === "player" && selectedPlayer.own && (
                  <p className="text-sm font-[650] text-brand">
                    Your figures. Site: {selectedPlayer.own.site.xp.toFixed(1)} points, start chance{" "}
                    {Math.round(selectedPlayer.own.site.startChance * 100)}%
                  </p>
                )}
              </div>
              {selectedSlot.kind === "player" && canView(selectedPlayer) && (
                <button
                  type="button"
                  className={cn(quiet, "ml-auto shrink-0 max-sm:px-3.5!")}
                  aria-haspopup="dialog"
                  aria-label={`Your view of ${selectedPlayer.name}`}
                  onClick={() => openView(selectedPlayer)}
                >
                  Your view
                </button>
              )}
            </div>
            {news && selectedPlayer.fresh && (
              <p className="basis-full text-sm leading-snug text-fg">
                <b className="font-[650]">{freshWords(selectedPlayer)}.</b> Updated <NewsAgo state={news} />.
                {selectedPlayer.fresh.flag && data.projections && " His expected points are from before this news."}
              </p>
            )}
            <div className="flex flex-wrap gap-1.5 max-sm:w-full max-sm:*:flex-1 max-sm:*:px-2!">
              {selectedSlot.kind === "open" ? (
                <>
                  <button type="button" className={primary} onClick={() => openPicker(selectedPlayer.position)}>
                    Choose replacement
                  </button>
                  <button
                    type="button"
                    className={quiet}
                    aria-label={`Undo sale of ${selectedPlayer.name}`}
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
                        className={cn(quiet, plan.captain === selectedPlayer.id && pressed)}
                        aria-pressed={plan.captain === selectedPlayer.id}
                        onClick={() => change(setCaptain(plan, selectedPlayer.id))}
                      >
                        Captain
                      </button>
                      <button
                        type="button"
                        className={cn(quiet, plan.vice === selectedPlayer.id && pressed)}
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
                    <button type="button" className={cn(quiet, sell)} onClick={() => onRemove(selectedPlayer)}>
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
                    <button type="button" className={cn(quiet, sell)} onClick={() => onSell(selectedPlayer)}>
                      Sell
                    </button>
                  )}
                </>
              )}
            </div>
          </>
        ) : (
          <p className="px-1.5 text-[15px] text-fg2">
            {slots.some((slot) => slot.kind !== "empty")
              ? `Tap a player to captain, bench or ${transfers ? "sell" : "remove"} him. Tap a starter and then a bench player to swap them.`
              : "Tap an empty place to pick a player for it."}
          </p>
        )}
      </div>

      <div className="mt-2 flex min-h-6 flex-wrap items-center gap-x-3 gap-y-1 px-2 text-[15px] max-sm:px-4">
        <p role="status" className={cn(note?.tone === "bad" && "font-bold")}>
          {note?.tone === "bad" && <span aria-hidden>✕ </span>}
          {note
            ? note.text
            : selectedPlayer && selectedSlot?.kind === "player"
              ? `${selectedPlayer.name} is selected${[...marks.values()].some((m) => m.swap) ? `: tap a player marked Swap to change places with him.` : "."}`
              : selectedPlayer
                ? `${selectedPlayer.name}'s place is selected.`
                : freshLine}
        </p>
        {note?.undo && (
          <button type="button" className="more" onClick={undoNote}>
            Undo
          </button>
        )}
      </div>
    </section>
  );

  return (
    <div className="flex flex-col" onClick={keepFocus}>
      <Band
        overlap
        title={TITLE}
        long
        lead={LEAD}
        aside={squadSection}
        after={
          <div className="flex min-w-0 flex-col gap-4">
            {transfers && (
              <section aria-labelledby="transfers-heading" className="panel px-4 pt-3.5 pb-2 md:px-5 md:pt-4">
                <h2 id="transfers-heading" tabIndex={-1} className="kicker">
                  {plan.transfers.length > 1 ? "Your transfers" : "Your transfer"}
                </h2>
                {plan.transfers.length === 0 ? (
                  <p className="mt-1 pb-2 text-[15px] text-fg2">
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
                            <span aria-hidden className="text-lg text-fg">
                              →
                            </span>
                            {incoming ? (
                              <TransferSide label="In" player={incoming} />
                            ) : (
                              <button
                                type="button"
                                className={cn(primary, "justify-self-start")}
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
                {plan.transfers.length > 0 && (
                  <p className="border-t border-row-line py-2.5 text-sm text-subtle">
                    This is only a plan. To make it real, make the same transfer in FPL before the deadline.
                  </p>
                )}
              </section>
            )}

            <Issues issues={check.issues} complete={check.complete} />

            <div className="flex flex-wrap items-center gap-2.5">
              {transfers && (
                <button
                  type="button"
                  className={primary}
                  disabled={summary.made === 0 || keepBlocked !== null}
                  aria-describedby={keepBlocked ? "keep-blocked" : undefined}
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
              <span aria-live="polite" className="text-[15px] font-[650]">
                {copied === "copied" ? (owned.length > 0 ? "Link copied, without your own figures" : "Link copied") : copied === "failed" ? "Copy the address bar to share" : ""}
              </span>
              {keepBlocked && (
                <p id="keep-blocked" className="w-full text-[14px] leading-[1.45] text-fg2">
                  {keepBlocked}
                </p>
              )}
            </div>
                    </div>
        }
      >
          <div className="mt-5 flex flex-col gap-3 md:mt-6">
            {initial.otherSeason && (
              <p role="status" className={notice}>
                That link is from another season, so its players aren&apos;t loaded: player ids change every season.
              </p>
            )}

            {initial.savedSeason !== null && plan === initial.state && (
              <p role="status" className={notice}>
                The squad saved in this browser is from the {initial.savedSeason.replace("-", "/")} season, so it isn&apos;t
                loaded: FPL has since given its player ids to other players. Build this season&apos;s squad here.
              </p>
            )}

            {initial.passed && plan === initial.state && (
              <p role="status" className={notice}>
                You planned this before the Gameweek {initial.passed.gameweek} deadline.
                {plan.transfers.length > 0 && " If you made these transfers, keep them; if not, undo them."}
                {initial.asSaved.chip === "freehit"
                  ? " A Free Hit lasts one gameweek, so this is your squad from before it."
                  : initial.asSaved.chip !== "none" && " The chip was for that gameweek, so it is off now."}{" "}
                Check your free transfers and bank, or
                import your team again.
              </p>
            )}

            {initial.add && (
              <p role="status" className={notice}>
                {initial.add.blocked === null
                  ? `Added ${data.byId.get(initial.add.id!)?.name ?? "the player"} to your squad.`
                  : `${(initial.add.id !== null && data.byId.get(initial.add.id)?.name) || "That player"} wasn't added: ${initial.add.blocked.charAt(0).toLowerCase()}${initial.add.blocked.slice(1)}.`}
              </p>
            )}

            {initial.fromUrl && initial.saved !== "" && plan === initial.state && (
              <p role="status" className={cn(notice, "flex flex-wrap items-center gap-2")}>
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
              <p role="status" className={notice}>
                {initial.dropped} player{initial.dropped === 1 ? "" : "s"} from{" "}
                {initial.fromUrl ? "this link" : "your saved squad"} couldn&apos;t be used (no longer in FPL&apos;s data,
                or breaking a squad rule) and {initial.dropped === 1 ? "was" : "were"} left out.
              </p>
            )}

            {nothingToPlan && <p className={notice}>{nothingToPlan}</p>}

            <TeamImport
              season={data.season}
              players={data.byId}
              plan={plan}
              onImport={(next, team, answer) => {
                imported.current = fieldedTeam(answer);
                change(next, { text: `${team} is loaded.`, undo: plan.squad.length > 0 ? plan : undefined });
                setSelected(null);
              }}
            />

            <div
              role="group"
              aria-label="Planner mode"
              className="grid w-full grid-cols-2 gap-1 rounded-full bg-[#000]/20 p-1 sm:inline-grid sm:w-fit"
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
                      "btn px-5! disabled:cursor-not-allowed disabled:opacity-60",
                      active ? "btn-brand shadow-none! active:translate-y-0!" : "bg-transparent!",
                    )}
                  >
                    {label}
                  </button>
                );
              })}
            </div>
            {plan.mode === "squad" && check.squad.length < SQUAD_SIZE && !nothingToPlan && (
              <p className="text-[15px] opacity-85">
                Pick all {SQUAD_SIZE} players to plan transfers and see transfer ideas.
              </p>
            )}
            {transfers && plan.transfers.length > 0 && (
              <p className="text-[15px] opacity-85">Keep or undo your transfers to go back to building.</p>
            )}
          </div>

      </Band>

      <Summary plan={plan} check={check} summary={summary} expected={expected} site={owned.length > 0 ? expectedTotal(plan, site.byId) : null} beforeNews={check.starters.some((id) => data.byId.get(id)?.fresh?.flag)} gameweek={data.projections?.gameweek} onChange={change} />
      <YourViews
        data={data}
        kept={viewsKept}
        onEdit={openView}
        onReset={(p) => (p ? saveView(p, null) : changeViews(NO_VIEWS, "Every player is back to the site's figures."))}
      />

      <div className="mt-10 flex flex-col gap-10 md:mt-[52px] md:gap-[52px]">
        {fullSquad && data.gameweeks.length > 0 && (
          <BestPlan
            id="best-plan"
            plan={plan}
            data={data}
            onChange={(next) => {
              setSelected(null);
              change(next);
            }}
          />
        )}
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

        <div className="flex flex-col gap-4 md:gap-[18px]">
          <h2 className="sec-title">{transfers ? "Find a better run" : "Pick your squad"}</h2>
          <div
            className={cn(
              "grid items-start gap-3 md:gap-[18px]",
              !narrow && slots.some((slot) => slot.kind === "player") && "lg:grid-cols-[minmax(0,1fr)_minmax(0,0.8fr)]",
            )}
          >
            <SquadFixtures layout={layout} plan={plan} data={data} />
            {!narrow && (
              <div ref={pickerRef} className="scroll-mt-4">
                {picker}
              </div>
            )}
            {narrow && !slots.some((slot) => slot.kind === "player") && (
              <p className="text-[15px] text-fg2">Tap an empty place on the pitch to pick a player for it.</p>
            )}
          </div>
        </div>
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
      <YourViewDialog
        player={viewing}
        data={site}
        view={viewing?.code === undefined ? undefined : views.get(viewing.code)}
        onSave={saveView}
        onClose={() => setViewing(null)}
        onClosed={() => {
          const opener = viewOpener.current;
          const to = opener?.isConnected ? opener : document.getElementById(owned.length > 0 ? "your-view-heading" : "squad-heading");
          to?.focus();
        }}
      />
    </div>
  );
}

/** One side of a planned transfer: the shirt, "Out" or "In", the name and the price. */
function TransferSide({ label, player }: Readonly<{ label: "Out" | "In"; player: ToolPlayer }>) {
  return (
    <div className="flex min-w-0 items-center gap-2.5">
      <PlannerShirt team={player.team} position={player.position} tile="md" />
      <div className="min-w-0">
        <div className="text-sm leading-tight text-subtle">{label}</div>
        <Link
          href={playerPath(player)}
          prefetch={false}
          className="block truncate text-base leading-snug font-[650] text-fg hover:underline"
          title={player.fullName}
        >
          {player.name}
        </Link>
        <div className="text-sm leading-tight text-subtle tabular-nums">{formatTenths(player.price)}</div>
      </div>
    </div>
  );
}

function Stat({
  label,
  value,
  tone,
  wide = false,
  children,
}: Readonly<{ label: string; value?: React.ReactNode; tone?: "bad"; wide?: boolean; children?: React.ReactNode }>) {
  return (
    // `wide`: the odd figure out takes the whole row until the strip is one line.
    <div className={wide ? "max-lg:col-span-full" : undefined}>
      <dt>{label}</dt>
      <dd className={cn("flex h-12 items-center gap-1.5 overflow-visible", tone === "bad" && "text-danger")}>
        {value}
        {children}
      </dd>
    </div>
  );
}

/** The money strip: the shared figure strip, straddling the band's lower edge (`<Band overlap>`). The figures that can be set are fields in the same place. */
function Summary({
  plan,
  check,
  summary,
  expected,
  site,
  beforeNews,
  gameweek,
  onChange,
}: Readonly<{
  plan: PlannerState;
  check: ReturnType<typeof checkSquad>;
  summary: ReturnType<typeof transferSummary>;
  /** The lineup's expected points and the gameweek they are for; none when the data has no projections. */
  expected: ExpectedTotal | null;
  /** The same sum with the site's figures alone, when the visitor has some of their own; else null. */
  site: ExpectedTotal | null;
  /** FPL has news on a starter that his expected points don't have. */
  beforeNews: boolean;
  gameweek: number | undefined;
  onChange: (next: PlannerState) => void;
}>) {
  const [bankText, setBankText] = React.useState((plan.bank / 10).toFixed(1));
  const [bankFor, setBankFor] = React.useState(plan.bank);
  // Follow the bank when it changes elsewhere (keeping transfers, entering the mode).
  if (bankFor !== plan.bank) {
    setBankFor(plan.bank);
    setBankText((plan.bank / 10).toFixed(1));
  }
  const bankValid = parseBank(bankText) !== null;
  const small = "text-[15px] font-medium tracking-normal text-subtle";
  // The lineup's expected points: the one figure here that is an estimate, so its label and the note under the strip say so.
  const expectedStat = expected && gameweek !== undefined && (
    <Stat label="Expected points" value={expected.points.toFixed(1)} wide={plan.mode === "transfers"}>
      <span className={small}>GW{gameweek}{site && site.points.toFixed(2) !== expected.points.toFixed(2) && ", your view"}{beforeNews && ", before the news"}</span>
    </Stat>
  );
  const expectedNote = expectedStat && (
    <p className="mx-2 mt-3.5 max-w-[100ch] text-sm leading-normal text-subtle">
      Expected points are this site&apos;s estimates for Gameweek {gameweek}, added up for{" "}
      {plan.chip === "bench"
        ? `all ${expected.players} players`
        : expected.players === XI_SIZE
          ? "your XI"
          : `the ${expected.players} starting`}{" "}
      as picked
      {expected.captain !== null && `, the captain's counted ${expected.captainTimes === 3 ? "three times" : "twice"}`}, with
      no substitutions.{" "}
      {site && site.points.toFixed(2) !== expected.points.toFixed(2) && (
        <b className="font-semibold text-fg">
          Your own figures are in the sum: with the site&apos;s alone it is {site.points.toFixed(1)}.{" "}
        </b>
      )}
      <IntentLink href={PATHS.projections} className={PROSE_LINK_CLASS}>
        How these are made and how they have done
      </IntentLink>
      .
    </p>
  );

  if (plan.mode === "squad") {
    return (
      <>
      <dl className="strip">
        <Stat label="Squad cost" value={formatTenths(check.cost)} />
        <Stat
          label="Left to spend"
          value={formatTenths(check.remaining)}
          tone={check.remaining < 0 ? "bad" : undefined}
        />
        <Stat label="Players" value={`${check.squad.length} of ${SQUAD_SIZE}`} />
        <Stat
          label="Formation"
          value={
            check.starters.length === XI_SIZE
              ? formationLabel(check.starterCounts)
              : `${check.starters.length} of ${XI_SIZE}`
          }
        />
        {expectedStat}
      </dl>
      {expectedNote}
      </>
    );
  }

  return (
    <>
      <dl className="strip strip-2 sm:max-lg:grid-cols-3">
        <Stat label="In the bank now">
          <span aria-hidden className="text-lg font-[750] tracking-normal">
            £
          </span>
          <input
            inputMode="decimal"
            aria-label="Money in the bank now, in millions"
            aria-invalid={!bankValid}
            className={cn("field px-2.5! text-lg! font-[750]! tracking-normal", !bankValid && "border-danger!")}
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
          <span aria-hidden className="text-lg font-[750] tracking-normal">
            m
          </span>
        </Stat>
        <Stat label="Free transfers">
          <select
            aria-label="Free transfers"
            className="field px-2.5! text-lg! font-[750]! tracking-normal"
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
            className="field px-2.5! text-lg! font-[750]! tracking-normal"
            value={plan.chip}
            onChange={(e) => onChange({ ...plan, chip: e.target.value as Chip })}
          >
            <option value="none">None</option>
            <option value="wildcard">Wildcard</option>
            <option value="freehit">Free Hit</option>
            <option value="triple">Triple Captain</option>
            <option value="bench">Bench Boost</option>
          </select>
        </Stat>
        <Stat label="Transfers made" value={summary.made}>
          <span className={small}>
            {chipFreesTransfers(plan.chip) ? "all free" : `of ${plan.freeTransfers} free`}
            {summary.open > 0 && `, ${summary.open} open`}
          </span>
        </Stat>
        <Stat label="Points cost" value={summary.hitCost > 0 ? `-${summary.hitCost}` : "0"} tone={summary.hitCost > 0 ? "bad" : undefined}>
          <span className={small}>pts</span>
        </Stat>
        <Stat
          label="Bank after"
          value={formatTenths(summary.bankAfter)}
          tone={summary.bankAfter < 0 ? "bad" : undefined}
        />
        {expectedStat}
      </dl>
      {expectedNote}
      <p className="mx-2 mt-3.5 max-w-[100ch] text-sm leading-normal text-subtle">
        Sold {formatTenths(summary.sold)}, bought {formatTenths(summary.bought)}.{" "}
        {summary.extra > 0 &&
          `${summary.extra} transfer${summary.extra === 1 ? "" : "s"} over your free ones at -4 each. `}
        Players are sold at today&apos;s price: FPL only pays half of any rise since you bought a player (rounded down
        to £0.1m), so check your selling prices in FPL and adjust the bank if needed.
      </p>
    </>
  );
}

/** The squad's rules. On the grass a squad that meets them all is one line; anything to fix is a card. */
function Issues({ issues, complete }: Readonly<{ issues: SquadIssue[]; complete: boolean }>) {
  if (issues.length === 0 && !complete) return null;
  const tone: Record<SquadIssue["severity"], string> = {
    error: "text-danger",
    todo: "text-fg2",
    warning: "text-gold",
  };
  const icon: Record<SquadIssue["severity"], string> = { error: "✕", todo: "•", warning: "!" };
  const label: Record<SquadIssue["severity"], string> = { error: "Rule broken", todo: "To do", warning: "Check" };
  const done = complete && (
    <p className="flex items-center gap-2 text-base font-[650]">
      <span aria-hidden>✓</span> {issues.some((i) => i.code === "club-limit") ? "Your squad is complete" : "Your squad meets every FPL rule"}
    </p>
  );
  if (issues.length === 0) {
    return (
      <section aria-labelledby="issues-heading">
        <h2 id="issues-heading" className="sr-only">
          Squad rules
        </h2>
        {done}
      </section>
    );
  }
  return (
    <section aria-labelledby="issues-heading" className="panel px-4 py-3.5 md:px-5 md:py-4">
      <h2 id="issues-heading" className="kicker mb-1.5">
        Squad rules
      </h2>
      {done}
      <ul className="flex flex-col gap-1 text-[15px]" aria-live="polite">
        {issues.map((issue, i) => (
          <li key={`${issue.code}-${i}`} className={cn("flex gap-2", tone[issue.severity])}>
            <span aria-hidden className="w-3 shrink-0 text-center font-bold">
              {icon[issue.severity]}
            </span>
            <span>
              <span className="sr-only">{label[issue.severity]}: </span>
              {issue.message}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
