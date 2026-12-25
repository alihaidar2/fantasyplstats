"use client";

// The planner's "Transfer ideas" panel: single transfers found by the rules in
// src/lib/stats/transfer-ideas.ts, each with its reasons and a button that
// makes it in the plan. Everything runs in the browser on the planner's data.

import * as React from "react";
import Link from "next/link";
import { playerPath } from "@/lib/site";
import {
  formatTenths,
  horizonLabel,
  overLimitNote,
  resultingSquad,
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
  formatGain,
  IDEAS_FIXTURE_WEEKS,
  planIdeas,
  type IdeaReason,
  type TransferIdea,
  type TransferSuggestion,
} from "@/lib/stats/transfer-ideas";
import { PlannerShirt } from "./planner-shirt";

const costLabel = (tenths: number) =>
  tenths === 0 ? "Same price" : tenths > 0 ? `Costs ${formatTenths(tenths)} more` : `Saves ${formatTenths(-tenths)}`;

function PlayerName({ player }: Readonly<{ player: ToolPlayer }>) {
  return (
    <span className="inline-flex min-w-0 max-w-full items-baseline gap-1.5">
      <Link
        href={playerPath(player)}
        prefetch={false}
        className="truncate text-[15px] font-semibold text-fg hover:underline"
        title={player.fullName}
      >
        {player.name}
      </Link>
      <span className="shrink-0 text-[13px] text-subtle tabular-nums">
        {player.team}, {formatTenths(player.price)}
      </span>
    </span>
  );
}

/** The player going out or coming in at the top of an idea: shirt, direction, name, club and price. */
function Who({ direction, player }: Readonly<{ direction: "out" | "in"; player: ToolPlayer }>) {
  return (
    <div className="flex min-w-0 items-center gap-2.5">
      <PlannerShirt team={player.team} position={player.position} tile="lg" />
      <div className="min-w-0">
        <div className={direction === "out" ? "text-[15px] font-[650] text-danger" : "text-[15px] font-[650] text-brand"}>
          <span aria-hidden>{direction === "out" ? "▼" : "▲"}</span> {direction === "out" ? "Out" : "In"}
          <span className="sr-only">:</span>
        </div>
        <Link
          href={playerPath(player)}
          prefetch={false}
          className="block truncate text-[19px] leading-tight font-[750] tracking-[-0.02em] text-fg hover:underline"
          title={player.fullName}
        >
          {player.name}
        </Link>
        <div className="text-sm text-subtle tabular-nums">
          {player.team}, {formatTenths(player.price)}
        </div>
      </div>
    </div>
  );
}

function Reasons({ title, about, reasons }: Readonly<{ title: string; about: IdeaReason["about"]; reasons: IdeaReason[] }>) {
  return (
    <div className="min-w-0">
      <h4 className="text-sm font-[650] text-subtle">{title}</h4>
      <ul className="mt-1 flex list-disc flex-col gap-1.5 pl-4 text-[15px] leading-snug text-fg2 marker:text-subtle">
        {reasons
          .filter((r) => r.about === about)
          .map((r) => (
            <li key={r.text}>{r.text}</li>
          ))}
      </ul>
    </div>
  );
}

/** What an idea's expected points are measured over, and whether another transfer would cost points. */
interface Expected {
  /** "the next 3 gameweeks", and "3 gameweeks" for the cost line. */
  over: string;
  short: string;
  /** The points another transfer costs now; 0 while one is free. */
  hit: number;
  /** Players planned in: replacing one changes that transfer, so it costs nothing more. */
  planned: ReadonlySet<number>;
}

/** The cost line: the expected points gained or lost first, when the data has them, then the money. */
function Money({ suggestion, expected }: Readonly<{ suggestion: TransferSuggestion; expected: Expected | null }>) {
  const gain = expected ? suggestion.expectedGain : null;
  const cost = costLabel(suggestion.costChange);
  const own = [suggestion.out, suggestion.in].filter((p) => p.own).map((p) => p.name);
  return (
    <p className="text-[15px] text-fg2 tabular-nums">
      {gain !== null && (
        <>
          <span className={gain < 0 ? "font-semibold text-danger" : "font-semibold text-fg"}>
            {formatGain(gain)} expected points
          </span>{" "}
          over {expected!.short}
          {own.length > 0 && ` (with your figures for ${own.join(" and ")})`},{" "}
        </>
      )}
      {gain === null ? cost : cost.charAt(0).toLowerCase() + cost.slice(1)}, leaves{" "}
      <span className="font-semibold text-fg">{formatTenths(suggestion.bankAfter)}</span>
    </p>
  );
}

function ApplyButton({
  suggestion,
  onApply,
  main = false,
}: Readonly<{ suggestion: TransferSuggestion; onApply: Apply; main?: boolean }>) {
  return (
    <button
      type="button"
      className={main ? "btn btn-brand shrink-0" : "btn shrink-0"}
      aria-label={`Apply: ${suggestion.out.name} out, ${suggestion.in.name} in`}
      onClick={() => onApply(suggestion)}
    >
      Apply
    </button>
  );
}

type Apply = (suggestion: TransferSuggestion) => void;

/** One idea as a card: who goes out and who comes in, why, what it costs, and the button that makes it. */
function Idea({
  idea,
  record,
  expected,
  onApply,
}: Readonly<{ idea: TransferIdea; record: string | null; expected: Expected | null; onApply: Apply }>) {
  const { alternatives } = idea;
  const gain = expected ? idea.expectedGain : null;
  const hit = expected && !expected.planned.has(idea.out.id) ? expected.hit : 0;
  return (
    <li className="panel flex min-w-0 flex-col gap-3.5 p-4 md:p-6">
      <h3 className="sr-only">
        {idea.out.name} out, {idea.in.name} in
      </h3>
      <div className="grid gap-x-5 gap-y-3 sm:grid-cols-2">
        <div className="flex min-w-0 flex-col gap-2.5">
          <Who direction="out" player={idea.out} />
          <Reasons title="Why out" about="out" reasons={idea.reasons} />
        </div>
        <div className="flex min-w-0 flex-col gap-2.5">
          <Who direction="in" player={idea.in} />
          <Reasons title="Why in" about="in" reasons={idea.reasons} />
        </div>
      </div>
      <div className="well mt-auto flex items-center justify-between gap-3 py-2.5 pr-2.5 pl-4">
        <Money suggestion={idea} expected={expected} />
        <ApplyButton suggestion={idea} onApply={onApply} main />
      </div>
      {/* Never colour alone: an idea the expected points count against says so in words. */}
      {gain !== null && gain < 0 && (
        <p className="max-w-prose text-[13px] leading-snug text-fg2">
          <b className="font-semibold text-danger">Expected points say keep {idea.out.name}.</b> Over {expected!.over}{" "}
          they put him {(-gain).toFixed(1)} ahead of {idea.in.name}. The idea is here for the reasons above: the rules
          don&apos;t use expected points.
        </p>
      )}
      {gain !== null && gain >= 0 && gain < hit && (
        <p className="max-w-prose text-[13px] leading-snug text-fg2">
          <b className="font-semibold text-fg">Less than the {hit} points it would cost.</b> Your free
          transfers are used, and the expected gain over {expected!.over} is {gain.toFixed(1)}.
        </p>
      )}
      {idea.fixturesOnly && (
        <p className="max-w-prose text-[13px] leading-snug text-subtle">
          A hard run alone hasn&apos;t been a reason to sell this season: this idea rests on what {idea.in.name} offers,
          so it comes after the others. {record}
        </p>
      )}
      {alternatives.length > 0 && (
        <details>
          <summary className="more w-fit cursor-pointer rounded font-medium">
            {alternatives.length === 1 ? "1 other replacement" : `${alternatives.length} other replacements`}
            <span className="sr-only"> for {idea.out.name}</span>
          </summary>
          <ul className="mt-2 flex flex-col gap-2">
            {alternatives.map((a) => (
              <li key={a.in.id} className="flex min-w-0 flex-col gap-2 border-t border-row-line pt-3">
                <div className="flex items-start gap-3">
                  <div className="flex min-w-0 flex-1 flex-col gap-1">
                    <PlayerName player={a.in} />
                    <Money suggestion={a} expected={expected} />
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

/** Ideas shown before "Show all": a pair side by side. */
const FIRST_IDEAS = 2;

const names = (players: readonly ToolPlayer[]) => players.map((p) => p.name).join(", ");

export function TransferIdeas({
  id,
  plan,
  data,
  onChange,
}: Readonly<{ id: string; plan: PlannerState; data: ToolsData; onChange: (next: PlannerState) => void }>) {
  const result = React.useMemo(() => planIdeas(plan, data), [plan, data]);
  const [applied, setApplied] = React.useState<{ text: string; plan: PlannerState } | null>(null);
  const [all, setAll] = React.useState(false);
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
  const expected: Expected | null = data.projections
    ? {
        over: horizonLabel(data.projections.gameweeks),
        short: data.projections.gameweeks.length > 1 ? `${data.projections.gameweeks.length} gameweeks` : "the next gameweek",
        hit: nextCosts ? TRANSFER_HIT : 0,
        // Replacing a player planned in changes that transfer: it isn't another one.
        planned: new Set(plan.transfers.flatMap((t) => (t.in === null ? [] : [t.in]))),
      }
    : null;

  /** For a squad a real-life transfer has left with more than three from a club. */
  const overLimit = overLimitNote(resultingSquad(plan), data.byId, true);
  const shown = all ? result.ideas : result.ideas.slice(0, FIRST_IDEAS);

  return (
    <section id={id} aria-labelledby={`${id}-heading`} className="flex min-w-0 flex-col gap-4 md:gap-[18px]">
      <div>
        <h2 id={`${id}-heading`} tabIndex={-1} className="sec-title">
          Transfer ideas
        </h2>
        {applied && applied.plan === plan && (
          <p ref={statusRef} tabIndex={-1} role="status" className="mt-2 scroll-mt-4 text-sm font-medium text-brand outline-none">
            ✓ {applied.text}
          </p>
        )}
        {canSuggest(plan) ? (
          <p className="mt-1.5 max-w-prose text-base leading-normal text-subtle">
            Single transfers for your squad as it stands, found by fixed rules, not predictions.
            {expected && " Each one shows what this site's expected points make of it; they don't choose or order the ideas."}{" "}
            Prices are list prices: a player whose price rose since you bought him sells for less.
            {nextCosts && ` Your free transfers are used, so another one costs ${TRANSFER_HIT} points.`}
          </p>
        ) : (
          <p className="mt-1 text-sm text-fg2">
            Ideas need a full squad: {SQUAD_SIZE} players, and a replacement picked for everyone you&apos;ve sold.
          </p>
        )}
      </div>

      {canSuggest(plan) && (
        <>
          {overLimit && (
            <p className="panel max-w-prose px-4 py-3.5 text-[15px] leading-normal text-fg2 md:px-6">
              {overLimit} So nobody from another club is suggested out.
              {result.waiting && result.waiting.length > 0 && ` Others with a problem can go in the same transfers or after them: ${names(result.waiting)}.`}
            </p>
          )}
          {result.ideas.length > 0 && (
            <ul className="grid gap-3 md:gap-[18px] lg:grid-cols-2">
              {shown.map((idea) => (
                <Idea
                  key={idea.out.id}
                  idea={idea}
                  // Once is enough: under the first idea that is for a hard run alone.
                  record={idea === result.ideas.find((i) => i.fixturesOnly) ? record : null}
                  expected={expected}
                  onApply={apply}
                />
              ))}
            </ul>
          )}
          {result.ideas.length > FIRST_IDEAS && !all && (
            <button type="button" className="btn self-start" onClick={() => setAll(true)}>
              Show all {result.ideas.length} ideas
            </button>
          )}
          {result.ideas.length === 0 && (overLimit || result.stuck.length === 0) && (
            <p className="panel px-4 py-4 text-[15px] text-fg md:px-6">
              {overLimit
                ? "Nobody within your money ranks higher than the players you could sell, so there is no transfer to suggest."
                : "Nothing in your squad stands out as a problem, so there is no transfer to suggest."}
            </p>
          )}
          {!overLimit && result.stuck.length > 0 && (
            <p className="text-sm text-subtle">
              No better replacement within your money and the club limit for {names(result.stuck)}.
            </p>
          )}
          <details className="text-sm">
            <summary className="more w-fit cursor-pointer rounded font-medium">How these are chosen</summary>
            <div className="mt-2 flex max-w-prose flex-col gap-2 text-[15px] leading-normal text-fg2">
              <p>
                Out, most important first: injured, suspended or doubtful; a hard run of fixtures ({window}, with a
                blank counting as worse than any fixture); poor form for his price and position; few starts. Problems on
                your bench count half, and a reserve goalkeeper only counts when he is unavailable.
              </p>
              <p>
                A hard run alone comes last, after every idea with another problem. Checked on Gameweeks 5 to 15 of
                2026/27, players with nothing but a hard run against them went on to score about as much as others at
                their price, so it hasn&apos;t been a reason to sell. Their suggested replacements did well, though, so
                those ideas stay, on the replacement&apos;s merits.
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
              {expected && (
                <p>
                  Expected points are this site&apos;s estimates over {expected.over}, later gameweeks counting less:
                  the player coming in minus the player going out. They are shown, and an idea they count against is
                  marked, but they don&apos;t choose or order the ideas: tried in the ranking on the same gameweeks,
                  they weren&apos;t shown to make the ideas better. The ideas they counted against did go on to do
                  worse, which is why those are marked.
                </p>
              )}
            </div>
          </details>
        </>
      )}
    </section>
  );
}
