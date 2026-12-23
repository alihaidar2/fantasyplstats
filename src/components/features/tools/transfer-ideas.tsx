"use client";

// The planner's "Transfer ideas" panel: single transfers found by the rules in
// src/lib/stats/transfer-ideas.ts, each with its reasons and a button that
// makes it in the plan. Everything runs in the browser on the planner's data.

import * as React from "react";
import Link from "next/link";
import { playerPath } from "@/lib/site";
import {
  formatTenths,
  SQUAD_SIZE,
  TRANSFER_HIT,
  transferHitCost,
  transferSummary,
  type PlannerState,
  type ToolPlayer,
  type ToolsData,
} from "@/lib/stats/tools";
import {
  applyIdea,
  canSuggest,
  fixtureRecordLine,
  IDEAS_FIXTURE_WEEKS,
  planIdeas,
  type IdeaReason,
  type TransferIdea,
  type TransferSuggestion,
} from "@/lib/stats/transfer-ideas";
import { PositionBadge } from "./player-picker";

const costLabel = (tenths: number) =>
  tenths === 0 ? "Same price" : tenths > 0 ? `Costs ${formatTenths(tenths)} more` : `Saves ${formatTenths(-tenths)}`;

function PlayerName({ player }: Readonly<{ player: ToolPlayer }>) {
  return (
    <span className="inline-flex min-w-0 max-w-full items-baseline gap-1.5">
      <Link
        href={playerPath(player.id)}
        prefetch={false}
        className="truncate text-sm font-semibold text-fg hover:underline"
        title={player.fullName}
      >
        {player.name}
      </Link>
      <span className="shrink-0 font-mono text-[11px] text-subtle">
        {player.team} {formatTenths(player.price)}
      </span>
    </span>
  );
}

function Reasons({ title, about, reasons }: Readonly<{ title: string; about: IdeaReason["about"]; reasons: IdeaReason[] }>) {
  return (
    <div className="min-w-0">
      <h4 className="font-mono text-[11px] text-subtle uppercase">{title}</h4>
      <ul className="mt-1 flex flex-col gap-0.5 text-[13px] leading-snug text-fg2">
        {reasons
          .filter((r) => r.about === about)
          .map((r) => (
            <li key={r.text}>{r.text}</li>
          ))}
      </ul>
    </div>
  );
}

function Money({ suggestion }: Readonly<{ suggestion: TransferSuggestion }>) {
  return (
    <p className="font-mono text-[11px] text-subtle tabular-nums">
      {costLabel(suggestion.costChange)} · Bank after{" "}
      <span className="font-semibold text-fg">{formatTenths(suggestion.bankAfter)}</span>
    </p>
  );
}

function ApplyButton({ suggestion, onApply }: Readonly<{ suggestion: TransferSuggestion; onApply: Apply }>) {
  return (
    <button
      type="button"
      className="btn btn-brand shrink-0"
      aria-label={`Apply: ${suggestion.out.name} out, ${suggestion.in.name} in`}
      onClick={() => onApply(suggestion)}
    >
      Apply
    </button>
  );
}

type Apply = (suggestion: TransferSuggestion) => void;

function Idea({ idea, onApply }: Readonly<{ idea: TransferIdea; onApply: Apply }>) {
  const { alternatives } = idea;
  return (
    <li className="px-3.5 py-3.5 md:px-4">
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <h3 className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <PositionBadge position={idea.out.position} />
            <span className="sr-only">Out:</span>
            <PlayerName player={idea.out} />
            {/* The arrow stays with the player coming in when the names wrap. */}
            <span className="inline-flex max-w-full min-w-0 items-baseline gap-2">
              <span aria-hidden className="text-subtle">
                →
              </span>
              <span className="sr-only">In:</span>
              <PlayerName player={idea.in} />
            </span>
          </h3>
          <div className="mt-1.5">
            <Money suggestion={idea} />
          </div>
        </div>
        <ApplyButton suggestion={idea} onApply={onApply} />
      </div>
      <div className="mt-2.5 grid gap-x-6 gap-y-2.5 sm:grid-cols-2">
        <Reasons title={`Why ${idea.out.name} out`} about="out" reasons={idea.reasons} />
        <Reasons title={`Why ${idea.in.name} in`} about="in" reasons={idea.reasons} />
      </div>
      {alternatives.length > 0 && (
        <details className="mt-2.5">
          <summary className="w-fit cursor-pointer rounded text-xs font-medium text-brand hover:underline focus-visible:ring-2 focus-visible:ring-brand focus-visible:outline-none">
            {alternatives.length === 1 ? "1 other replacement" : `${alternatives.length} other replacements`}
            <span className="sr-only"> for {idea.out.name}</span>
          </summary>
          <ul className="mt-2 grid gap-3 sm:grid-cols-2">
            {alternatives.map((a) => (
              <li key={a.in.id} className="flex min-w-0 flex-col gap-2 rounded-lg border border-row-line p-3">
                <div className="flex items-start gap-3">
                  <div className="flex min-w-0 flex-1 flex-col gap-1">
                    <PlayerName player={a.in} />
                    <Money suggestion={a} />
                  </div>
                  <ApplyButton suggestion={a} onApply={onApply} />
                </div>
                <Reasons title={`Why ${a.in.name} in`} about="in" reasons={a.reasons} />
              </li>
            ))}
          </ul>
        </details>
      )}
    </li>
  );
}

const names = (players: readonly ToolPlayer[]) => players.map((p) => p.name).join(", ");

export function TransferIdeas({
  id,
  plan,
  data,
  onChange,
}: Readonly<{ id: string; plan: PlannerState; data: ToolsData; onChange: (next: PlannerState) => void }>) {
  const result = React.useMemo(() => planIdeas(plan, data), [plan, data]);
  const [applied, setApplied] = React.useState<{ text: string; plan: PlannerState } | null>(null);
  const statusRef = React.useRef<HTMLParagraphElement>(null);

  // The button just pressed goes away with its idea, so focus moves to the note saying what it did.
  React.useEffect(() => {
    if (!applied) return;
    statusRef.current?.focus({ preventScroll: true });
    statusRef.current?.scrollIntoView({ block: "nearest" });
  }, [applied]);

  const apply: Apply = (s) => {
    const next = applyIdea(plan, s.out.id, s.in.id, data.byId);
    if (next === plan) return;
    const { hitCost, bankAfter } = transferSummary(next, data.byId);
    onChange(next);
    setApplied({
      text: `${s.out.name} out, ${s.in.name} in. Bank after: ${formatTenths(bankAfter)}. Points cost: ${hitCost}.`,
      plan: next,
    });
  };

  const summary = transferSummary(plan, data.byId);
  const nextCosts =
    plan.mode === "transfers" &&
    transferHitCost(summary.made + 1, plan.freeTransfers, plan.chip) > summary.hitCost;
  const weeks = data.gameweeks.slice(0, IDEAS_FIXTURE_WEEKS);
  const window = weeks.length === 1 ? `Gameweek ${weeks[0]}` : `Gameweeks ${weeks[0]} to ${weeks.at(-1)}`;
  const record = fixtureRecordLine(data.fixtureRecord);

  return (
    <section id={id} aria-labelledby={`${id}-heading`} className="panel min-w-0">
      <div className="px-3.5 pt-3.5 pb-3 md:px-4 md:pt-4">
        <h2 id={`${id}-heading`} className="kicker">
          Transfer ideas
        </h2>
        {applied && applied.plan === plan && (
          <p ref={statusRef} tabIndex={-1} role="status" className="mt-2 scroll-mt-4 text-sm font-medium text-brand outline-none">
            ✓ {applied.text}
          </p>
        )}
        {canSuggest(plan) ? (
          <p className="mt-2 max-w-prose text-sm leading-normal text-fg2">
            Single transfers for your squad as it stands, found by fixed rules, not predictions. Prices are list prices:
            a player whose price rose since you bought him sells for less.
            {nextCosts && ` Your free transfers are used, so another one costs ${TRANSFER_HIT} points.`}
          </p>
        ) : (
          <p className="mt-2 text-sm text-fg2">
            Ideas need a full squad: {SQUAD_SIZE} players, and a replacement picked for everyone you&apos;ve sold.
          </p>
        )}
      </div>

      {canSuggest(plan) && (
        <>
          {result.ideas.length > 0 && (
            <ul className="divide-y divide-row-line border-t border-row-line">
              {result.ideas.map((idea) => (
                <Idea key={idea.out.id} idea={idea} onApply={apply} />
              ))}
            </ul>
          )}
          {result.ideas.length === 0 && result.stuck.length === 0 && (
            <p className="border-t border-row-line px-3.5 py-3.5 text-sm text-fg md:px-4">
              Nothing in your squad stands out as a problem, so there is no transfer to suggest.
            </p>
          )}
          {result.stuck.length > 0 && (
            <p className="border-t border-row-line px-3.5 py-3 text-sm text-subtle md:px-4">
              No better replacement within your money and the club limit for {names(result.stuck)}.
            </p>
          )}
          {result.hardRuns.length > 0 && (
            <div className="border-t border-row-line px-3.5 py-3 md:px-4">
              <h3 className="font-mono text-[11px] text-subtle uppercase">Hard fixtures ahead</h3>
              <ul className="mt-1 flex max-w-prose flex-col gap-0.5 text-[13px] leading-snug text-fg2">
                {result.hardRuns.map((h) => (
                  <li key={h.player.id}>
                    <span className="font-semibold text-fg">{h.player.name}</span>: {h.text}
                  </li>
                ))}
              </ul>
              <p className="mt-1.5 max-w-prose text-[13px] leading-snug text-subtle">
                Not a reason to sell on its own. {record}
              </p>
            </div>
          )}
          <details className="border-t border-row-line px-3.5 py-3 text-sm md:px-4">
            <summary className="w-fit cursor-pointer rounded text-xs font-medium text-brand hover:underline focus-visible:ring-2 focus-visible:ring-brand focus-visible:outline-none">
              How these are chosen
            </summary>
            <div className="mt-2 flex max-w-prose flex-col gap-2 text-[13px] leading-normal text-fg2">
              <p>
                Out, most important first: injured, suspended or doubtful; a hard run of fixtures ({window}, with a
                blank counting as worse than any fixture); poor form for his price and position; few starts. Problems on
                your bench count half, and a reserve goalkeeper only counts when he is unavailable.
              </p>
              <p>
                A hard run only counts next to another problem. Checked on Gameweeks 5 to 15 of 2026/27, players with
                nothing but a hard run against them went on to score about as much as others at their price, so they
                are listed, not suggested.
              </p>
              <p>
                In: only available players who start regularly and have none of those problems, ranked by form, then
                fixtures, {data.elite ? "elite ownership, " : ""}starts and points per million, with a little extra for
                a double gameweek.
                {data.elite &&
                  ` Elite teams are the ${data.elite.managers} managers tracked on this site, as of Gameweek ${data.elite.gameweek}: the more of them own a player, the higher he ranks, because in the same check that made the ideas better.`}{" "}
                How many managers have bought a player and his minutes in recent matches are shown, but don&apos;t
                change his rank: in the check they didn&apos;t reliably help.
              </p>
            </div>
          </details>
        </>
      )}
    </section>
  );
}
