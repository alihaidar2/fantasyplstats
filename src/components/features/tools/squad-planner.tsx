"use client";

import * as React from "react";
import Link from "next/link";
import { AvailabilityBadge } from "@/components/features/players/availability-badge";
import { playerPath } from "@/lib/site";
import {
  addBlockReason,
  addPlayer,
  benchPlayer,
  canAddStarter,
  canSwap,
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
  POSITION_RULES,
  positionCounts,
  removePlayer,
  setCaptain,
  setVice,
  SQUAD_SIZE,
  startPlayer,
  startSquadMode,
  startTransfers,
  swapPlayers,
  transferOut,
  transferSummary,
  XI_SIZE,
  type Chip,
  type PlannerState,
  type PlayerFilter,
  type PositionId,
  type SquadIssue,
  type ToolPlayer,
  type ToolsData,
} from "@/lib/stats/tools";
import { cn } from "@/lib/utils";
import { FixtureRun, FixtureRunHeader } from "./fixture-run";
import { keepFocus, scrollBehavior } from "./keep-focus";
import { PlayerPicker, PositionBadge } from "./player-picker";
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

const smallButton =
  "inline-flex h-8 min-w-8 items-center justify-center rounded-md border px-2 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand disabled:cursor-not-allowed disabled:opacity-40";
const neutralButton = `${smallButton} border-line bg-panel text-fg hover:bg-nav-active`;
const primaryButton = `${smallButton} border-brand bg-brand font-semibold text-on-brand hover:opacity-90`;
/** A small mono figure line: price, points, form. */
const figures = "font-mono text-[11px] tabular-nums text-subtle";
const subHeading = "kicker border-t border-row-line px-3.5 pt-3 pb-2 md:px-4";
const rowList = "divide-y divide-row-line border-t border-row-line";
const emptyNote = "border-t border-row-line px-3.5 py-3 text-sm text-subtle md:px-4";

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
  const [swapFrom, setSwapFrom] = React.useState<number | null>(null);
  const [copied, setCopied] = React.useState<"idle" | "copied" | "failed">("idle");
  const [ideasOpen, setIdeasOpen] = React.useState(false);
  const searchRef = React.useRef<HTMLInputElement>(null);
  const pickerRef = React.useRef<HTMLDivElement>(null);

  const check = React.useMemo(() => checkSquad(plan, data.byId), [plan, data.byId]);
  const summary = React.useMemo(() => transferSummary(plan, data.byId), [plan, data.byId]);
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

  const update = (next: PlannerState) => {
    setPlan(next);
    setCopied("idle");
  };

  const focusPicker = (position: PositionId | null) => {
    setFilter((f) => ({ ...f, position, query: "" }));
    pickerRef.current?.scrollIntoView({ behavior: scrollBehavior(), block: "start" });
    searchRef.current?.focus({ preventScroll: true });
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
      update({ ...EMPTY_STATE });
      setSwapFrom(null);
    }
  };

  // Swapping: the bench player who wants in, then a starter to make way.
  const swapping = swapFrom !== null ? data.byId.get(swapFrom) : undefined;
  const onStart = (id: number) => {
    if (plan.starters.length < XI_SIZE) {
      update(startPlayer(plan, id, data.byId));
    } else {
      setSwapFrom(id);
    }
  };
  const onSwapWith = (starterId: number) => {
    if (swapFrom === null) return;
    update(swapPlayers(plan, starterId, swapFrom, data.byId));
    setSwapFrom(null);
  };

  const starterCounts = positionCounts(plan.starters, data.byId);
  const openTransfers = plan.transfers.filter((t) => t.in === null);
  const transferByOut = new Map(plan.transfers.map((t) => [t.out, t]));
  const transferByIn = new Map(plan.transfers.flatMap((t) => (t.in === null ? [] : [[t.in, t] as const])));

  // Rows: every squad slot, in the squad's order. A player out with no
  // replacement yet keeps his row, as an open transfer.
  type Row = { kind: "player"; player: ToolPlayer } | { kind: "open"; player: ToolPlayer };
  const rows: Row[] = plan.squad.flatMap((id): Row[] => {
    const t = transferByOut.get(id);
    const out = data.byId.get(id);
    if (!out) return [];
    if (!t) return [{ kind: "player", player: out }];
    if (t.in === null) return [{ kind: "open", player: out }];
    const incoming = data.byId.get(t.in);
    return incoming ? [{ kind: "player", player: incoming }] : [];
  });
  const slotId = (r: Row) => r.player.id;
  const isStarter = (r: Row) => plan.starters.includes(slotId(r));
  const byPosition = (a: Row, b: Row) => a.player.position - b.player.position;
  const startingRows = rows.filter(isStarter).sort(byPosition);
  const benchRows = rows.filter((r) => !isStarter(r)).sort(byPosition);
  const missing = transfers
    ? []
    : POSITION_RULES.flatMap((r) =>
        Array.from({ length: Math.max(0, r.squad - check.counts[r.id]) }, (_, i) => ({
          position: r.id,
          key: `${r.id}-${i}`,
        })),
      );

  const renderRow = (row: Row) => {
    const p = row.player;
    if (row.kind === "open") {
      return (
        <li
          key={`open-${p.id}`}
          className="flex flex-wrap items-center gap-2 bg-gold/10 px-3.5 py-2.5 md:px-4"
        >
          <PositionBadge position={p.position} />
          <span className="min-w-0 flex-1 text-sm">
            <span className="font-medium text-subtle line-through">{p.name}</span>{" "}
            <span className="text-xs text-subtle">
              out ({formatTenths(p.price)}): pick a {POSITION_RULES[p.position - 1].short} to bring in
            </span>
          </span>
          <button type="button" className={primaryButton} onClick={() => focusPicker(p.position)}>
            Choose
          </button>
          <button type="button" className={neutralButton} onClick={() => update(cancelTransfer(plan, p.id))}>
            Undo
          </button>
        </li>
      );
    }

    const starter = plan.starters.includes(p.id);
    const incoming = transferByIn.get(p.id);
    const captain = plan.captain === p.id;
    const vice = plan.vice === p.id;
    const swapTarget = swapping !== undefined && starter;
    const swapAllowed = swapping !== undefined && canSwap(starterCounts, p.position, swapping.position);
    const canStart = plan.starters.length < XI_SIZE ? canAddStarter(starterCounts, p.position) : true;

    return (
      <li
        key={p.id}
        className={cn(
          "flex flex-col gap-1.5 px-3.5 py-2.5 md:px-4",
          swapFrom === p.id && "ring-2 ring-brand ring-inset",
        )}
      >
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <div className="flex min-w-0 flex-1 basis-28 items-center gap-1.5">
            <PositionBadge position={p.position} />
            <Link
              href={playerPath(p.id)}
              prefetch={false}
              className="truncate text-sm font-medium text-fg hover:underline"
              title={p.fullName}
            >
              {p.name}
            </Link>
            {captain && (
              <span
                className="shrink-0 rounded-full bg-fg px-1.5 font-mono text-[10px] font-bold text-panel"
                title="Captain"
              >
                C
              </span>
            )}
            {vice && (
              <span
                className="shrink-0 rounded-full border border-subtle px-1 font-mono text-[10px] font-bold text-fg2"
                title="Vice-captain"
              >
                V
              </span>
            )}
            {incoming && (
              <span className="shrink-0 rounded bg-badge-bg px-1 font-mono text-[10px] font-semibold text-brand">
                IN
              </span>
            )}
            <span className="shrink-0 font-mono text-[11px] text-subtle">{p.team}</span>
            <AvailabilityBadge availability={p.availability} className="shrink-0" />
          </div>
          <div className="flex shrink-0 items-center gap-1">
            {swapTarget ? (
              <button
                type="button"
                className={primaryButton}
                disabled={!swapAllowed}
                onClick={() => onSwapWith(p.id)}
                aria-label={`Swap ${p.name} for ${swapping.name}`}
                title={swapAllowed ? undefined : "This swap would break the formation rules"}
              >
                Swap
              </button>
            ) : (
              <>
                {starter && (
                  <>
                    <button
                      type="button"
                      className={cn(
                        neutralButton,
                        captain && "border-fg bg-fg font-bold text-panel hover:bg-fg",
                      )}
                      aria-pressed={captain}
                      aria-label={`Captain: ${p.name}`}
                      title="Captain"
                      onClick={() => update(setCaptain(plan, p.id))}
                    >
                      C
                    </button>
                    <button
                      type="button"
                      className={cn(neutralButton, vice && "border-subtle bg-nav-active font-bold")}
                      aria-pressed={vice}
                      aria-label={`Vice-captain: ${p.name}`}
                      title="Vice-captain"
                      onClick={() => update(setVice(plan, p.id))}
                    >
                      V
                    </button>
                  </>
                )}
                {starter ? (
                  <button
                    type="button"
                    className={neutralButton}
                    onClick={() => update(benchPlayer(plan, p.id))}
                    aria-label={`Bench ${p.name}`}
                  >
                    Bench
                  </button>
                ) : (
                  <button
                    type="button"
                    className={neutralButton}
                    disabled={!canStart}
                    onClick={() => onStart(p.id)}
                    aria-label={`Start ${p.name}`}
                    title={canStart ? undefined : "Starting him would break the formation rules"}
                  >
                    Start
                  </button>
                )}
                {transfers ? (
                  incoming ? (
                    <button
                      type="button"
                      className={neutralButton}
                      onClick={() => update(clearReplacement(plan, incoming.out))}
                      aria-label={`Undo bringing in ${p.name}`}
                    >
                      Undo
                    </button>
                  ) : (
                    <button
                      type="button"
                      className={neutralButton}
                      onClick={() => {
                        update(transferOut(plan, p.id));
                        focusPicker(p.position);
                      }}
                      aria-label={`Transfer out ${p.name}`}
                    >
                      Sell
                    </button>
                  )
                ) : (
                  <button
                    type="button"
                    className={neutralButton}
                    onClick={() => update(removePlayer(plan, p.id))}
                    aria-label={`Remove ${p.name}`}
                    title="Remove"
                  >
                    ✕
                  </button>
                )}
              </>
            )}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <div className={cn("flex gap-3", figures)}>
            <span className="font-semibold text-fg">{formatTenths(p.price)}</span>
            <span>{p.points} pts</span>
            <span>Form {p.form.toFixed(1)}</span>
          </div>
          <FixtureRun
            className="sm:ml-auto"
            gameweeks={data.gameweeks}
            fixtures={data.teams.get(p.teamId)?.fixtures ?? []}
          />
        </div>
      </li>
    );
  };

  const fullSquad = check.squad.length === SQUAD_SIZE && openTransfers.length === 0;

  return (
    <div className="flex flex-col gap-3 md:gap-4" onClick={keepFocus}>
      {initial.otherSeason && (
        <p
          role="status"
          className="panel border-gold/50 bg-gold/10 px-3.5 py-3 text-sm text-fg"
        >
          That link is from another season, so its players aren&apos;t loaded: player ids change every season.
        </p>
      )}

      {initial.add && (
        <p
          role="status"
          className="panel px-3.5 py-3 text-sm text-fg2"
        >
          {initial.add.blocked === null
            ? `Added ${data.byId.get(initial.add.id!)?.name ?? "the player"} to your squad.`
            : `${(initial.add.id !== null && data.byId.get(initial.add.id)?.name) || "That player"} wasn't added: ${initial.add.blocked.charAt(0).toLowerCase()}${initial.add.blocked.slice(1)}.`}
        </p>
      )}

      {initial.fromUrl && initial.saved !== "" && plan === initial.state && (
        <p
          role="status"
          className="panel flex flex-wrap items-center gap-2 px-3.5 py-3 text-sm text-fg2"
        >
          This squad is from a link. Your own saved squad is untouched until you change this one.
          <button
            type="button"
            className={neutralButton}
            onClick={() => {
              setPlan(decodePlannerState(initial.saved, data.byId).state);
              setSwapFrom(null);
            }}
          >
            Load my saved squad
          </button>
        </p>
      )}

      {initial.dropped > 0 && (
        <p
          role="status"
          className="panel border-gold/50 bg-gold/10 px-3.5 py-3 text-sm text-fg"
        >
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

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          role="group"
          aria-label="Planner mode"
          className="inline-flex rounded-lg border border-line bg-panel p-0.5"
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
                  setSwapFrom(null);
                  update(mode === "transfers" ? startTransfers(plan, data.byId) : startSquadMode(plan));
                }}
                className={cn(
                  "min-h-9 rounded-md px-3 py-1.5 text-sm font-medium transition-colors focus-visible:ring-2 focus-visible:ring-brand focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-50",
                  active ? "bg-brand font-semibold text-on-brand" : "text-fg2 hover:bg-nav-active",
                )}
              >
                {label}
              </button>
            );
          })}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span aria-live="polite" className="text-xs text-subtle">
            {copied === "copied" ? "Link copied" : copied === "failed" ? "Copy the address bar to share" : ""}
          </span>
          {/* Always here, so nothing moves when the squad fills up. No fixtures left, no ideas. */}
          {data.gameweeks.length > 0 && (
            <button
              type="button"
              className={ideasOpen ? neutralButton : primaryButton}
              aria-expanded={ideasOpen}
              aria-controls={ideasOpen ? "transfer-ideas" : undefined}
              disabled={!ideasOpen && !fullSquad}
              onClick={() => setIdeasOpen((open) => !open)}
            >
              {ideasOpen ? "Hide transfer ideas" : "Transfer ideas"}
            </button>
          )}
          <button type="button" className={neutralButton} onClick={copyLink} disabled={plan.squad.length === 0}>
            Copy share link
          </button>
          <button type="button" className={neutralButton} onClick={clearAll} disabled={plan.squad.length === 0}>
            Start again
          </button>
        </div>
      </div>
      {plan.mode === "squad" && check.squad.length < SQUAD_SIZE && (
        <p className="-mt-1.5 text-xs text-subtle md:-mt-2">
          Pick all {SQUAD_SIZE} players to plan transfers and see transfer ideas.
        </p>
      )}
      {transfers && plan.transfers.length > 0 && (
        <p className="-mt-1.5 text-xs text-subtle md:-mt-2">
          Keep or reset your transfers to go back to building.
        </p>
      )}

      <Summary plan={plan} check={check} summary={summary} onChange={update} />

      <Issues issues={check.issues} complete={check.complete} />

      {ideasOpen && (
        <TransferIdeas
          id="transfer-ideas"
          plan={plan}
          data={data}
          onChange={(next) => {
            setSwapFrom(null);
            update(next);
          }}
        />
      )}

      <div className="grid items-start gap-3 md:gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <section aria-labelledby="squad-heading" className="panel flex min-w-0 scroll-mt-4 flex-col">
          <div className="flex flex-wrap items-end justify-between gap-2 px-3.5 pt-3.5 pb-3 md:px-4 md:pt-4">
            <h2 id="squad-heading" tabIndex={-1} className="kicker">
              {transfers ? "Your squad after transfers" : "Your squad"}
            </h2>
            <FixtureRunHeader gameweeks={data.gameweeks} className="hidden sm:flex" />
          </div>

          {swapping && (
            <div
              role="status"
              className="mx-3.5 mb-3 flex flex-wrap items-center gap-2 rounded-lg border border-badge-line bg-badge-bg p-2 pl-3 text-sm text-fg md:mx-4"
            >
              <span className="flex-1">Pick a starter to swap with {swapping.name}.</span>
              <button type="button" className={neutralButton} onClick={() => setSwapFrom(null)}>
                Cancel
              </button>
            </div>
          )}

          {rows.length === 0 && missing.length === SQUAD_SIZE ? (
            <div className="mx-3.5 mb-3.5 rounded-lg border border-dashed border-line p-6 text-center text-sm text-subtle md:mx-4 md:mb-4">
              <p className="font-medium text-fg">Your squad is empty.</p>
              <p className="mt-1">
                Add 2 goalkeepers, 5 defenders, 5 midfielders and 3 forwards from the player list, within £100.0m and
                with no more than 3 from one club.
              </p>
            </div>
          ) : (
            <>
              <h3 className={subHeading}>
                Starting XI{" "}
                <span className="text-fg">
                  {check.starters.length === XI_SIZE
                    ? formationLabel(check.starterCounts)
                    : `${check.starters.length} of ${XI_SIZE}`}
                </span>
              </h3>
              {startingRows.length > 0 ? (
                <ul className={rowList}>
                  {startingRows.map(renderRow)}
                </ul>
              ) : (
                <p className={emptyNote}>No starters yet.</p>
              )}
              <h3 className={subHeading}>Bench</h3>
              {benchRows.length > 0 ? (
                <ul className={rowList}>
                  {benchRows.map(renderRow)}
                </ul>
              ) : (
                <p className={emptyNote}>No one on the bench.</p>
              )}
            </>
          )}

          {missing.length > 0 && missing.length < SQUAD_SIZE && (
            <>
              <h3 className={subHeading}>Still to pick</h3>
              <ul className="flex flex-wrap gap-2 px-3.5 pb-3.5 md:px-4 md:pb-4">
                {missing.map((m) => (
                  <li key={m.key}>
                    <button
                      type="button"
                      onClick={() => focusPicker(m.position)}
                      className="flex min-h-8 items-center gap-1.5 rounded-md border border-dashed border-subtle px-2 py-1 text-xs text-fg2 hover:border-brand hover:bg-badge-bg focus-visible:ring-2 focus-visible:ring-brand focus-visible:outline-none"
                    >
                      <PositionBadge position={m.position} />
                      Add
                    </button>
                  </li>
                ))}
              </ul>
            </>
          )}

          {transfers && (
            <div className="flex flex-wrap gap-2 border-t border-row-line px-3.5 py-3 md:px-4">
              <button
                type="button"
                className={primaryButton}
                disabled={summary.made === 0}
                onClick={() => update(keepTransfers(plan, data.byId))}
                title="Make the squad after transfers your squad, as confirming them in FPL would"
              >
                Keep these transfers
              </button>
              <button
                type="button"
                className={neutralButton}
                disabled={plan.transfers.length === 0}
                onClick={() => update(plan.transfers.reduce((s, t) => cancelTransfer(s, t.out), plan))}
              >
                Reset transfers
              </button>
            </div>
          )}
        </section>

        <div ref={pickerRef} className="scroll-mt-4">
          <PlayerPicker
            data={data}
            filter={filter}
            onFilterChange={setFilter}
            heading={transfers ? "Bring a player in" : "Add players"}
            headingId="picker-heading"
            searchRef={searchRef}
            note={
              <>
                <button
                  type="button"
                  className="self-start text-xs font-medium text-brand hover:underline lg:hidden"
                  onClick={() => {
                    const heading = document.getElementById("squad-heading");
                    heading?.scrollIntoView({ behavior: scrollBehavior() });
                    heading?.focus({ preventScroll: true });
                  }}
                >
                  ↑ Back to your squad
                </button>
                {transfers ? (
                  <p className="text-xs text-subtle" aria-live="polite">
                    {openTransfers.length > 0
                      ? `Picking a replacement for ${openTransfers.map((t) => data.byId.get(t.out)?.name).join(", ")}. You have ${formatTenths(summary.bankAfter + openTransfers.reduce((n, t) => n + (data.byId.get(t.out)?.price ?? 0), 0))} to spend.`
                      : "Sell a player from your squad first, then pick his replacement here."}
                  </p>
                ) : (
                  <p className="text-xs text-subtle" aria-live="polite">
                    {fullSquad
                      ? "Your squad is full: remove a player to make room."
                      : `${formatTenths(check.remaining)} left to spend.`}
                  </p>
                )}
              </>
            }
            action={(p) => {
              const reason = addBlockReason(plan, p.id, data.byId);
              return reason ? (
                <span className="block max-w-[7rem] text-right text-[11px] leading-tight text-subtle">
                  {reason}
                </span>
              ) : (
                <button
                  type="button"
                  className={primaryButton}
                  onClick={() => update(addPlayer(plan, p.id, data.byId))}
                  aria-label={`Add ${p.name}`}
                >
                  Add
                </button>
              );
            }}
          />
        </div>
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
}: Readonly<{
  plan: PlannerState;
  check: ReturnType<typeof checkSquad>;
  summary: ReturnType<typeof transferSummary>;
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

  if (plan.mode === "squad") {
    return (
      <dl className="grid grid-cols-2 gap-3 md:gap-4 sm:grid-cols-4">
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
      <Stat label="Transfers" value={summary.made}>
        {summary.open > 0 && <span className="text-xs font-normal text-subtle"> (+{summary.open} open)</span>}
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
