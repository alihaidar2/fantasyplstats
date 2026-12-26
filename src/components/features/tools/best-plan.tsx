"use client";

// The planner's "Best plan" panel: the transfers over the next one to six
// gameweeks with the highest expected points, searched for in the browser when
// the visitor asks (in a Web Worker: src/lib/stats/transfer-solver.ts exactly
// for one to three gameweeks, transfer-long.ts beyond that or with a Wildcard).
// The panel sets the options, shows the plan and its close rivals, and can make
// the first gameweek's transfers in the planner. What it may say about whether
// a plan helps is decided by the tests in docs/transfer-solver.md.

import * as React from "react";
import Link from "next/link";
import { IntentLink } from "@/components/common/intent-link";
import { PROSE_LINK_CLASS } from "@/components/common/styles";
import { PATHS, playerPath } from "@/lib/site";
import {
  applyFirstMove,
  DEFAULT_PLAN_OPTIONS,
  EXACT_GAMEWEEKS,
  HORIZON_EVIDENCE,
  lineupChange,
  LONG_EVIDENCE,
  planBlock,
  wildcardIn,
  planGameweeks,
  planInput,
  WILDCARD_PLAN_SHOWN,
  type BestPlanOptions,
} from "@/lib/stats/best-plan";
import { clubsOver, formatTenths, MAX_PER_CLUB, overLimitNote, resultingSquad, startTransfers, TRANSFER_HIT, transferSummary, type PlannerState, type ToolPlayer, type ToolsData } from "@/lib/stats/tools";
import { CLOSE_TO_EVEN, type PlanWeek, type SolvedPlans, type TransferPlan } from "@/lib/stats/transfer-plan";
import { cn } from "@/lib/utils";
import { PlannerShirt } from "./planner-shirt";
import { useBestPlan } from "./use-best-plan";

/** The test of following the plans (docs/transfer-solver.md): copy it from there when it is run again. */
const EVIDENCE = { managers: 28, from: 5, to: 15, season: "2026/27", next: "+1.4", nextThree: "-0.2", expected: "+2.6 and +7.2" } as const;

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;
/** "2.2 fewer", "0.6 more". */
const moreOrFewer = (points: number) => `${Math.abs(points).toFixed(1)} ${points < 0 ? "fewer" : "more"}`;
const LONG_TEST = `${LONG_EVIDENCE.managers} good managers' squads, followed for six gameweeks from each of Gameweeks ${LONG_EVIDENCE.from} to ${LONG_EVIDENCE.to} of ${LONG_EVIDENCE.season}, planning again every week`;
/** "+7.9", "0.0", "-1.2". */
const signed = (points: number) => {
  const text = points.toFixed(1);
  return text === "-0.0" ? "0.0" : points >= 0.05 ? `+${text}` : text;
};

/** What a plan does in its first gameweek, in a line. */
const firstMove = (plan: TransferPlan, name: (id: number) => string) => {
  const { out, in: incoming } = plan.weeks[0];
  return out.length === 0 ? "No transfer yet" : out.map((id, i) => `${name(id)} → ${name(incoming[i])}`).join(", ");
};

function Side({ player, coming, onList }: Readonly<{ player: ToolPlayer; coming: boolean; onList: () => void }>) {
  return (
    <div className="flex min-w-0 items-center gap-2.5">
      <PlannerShirt team={player.team} position={player.position} tile="md" />
      <div className="min-w-0">
        <div className={cn("text-sm leading-tight font-[650]", coming ? "text-brand" : "text-danger")}>
          <span aria-hidden>{coming ? "▲" : "▼"}</span> {coming ? "In" : "Out"}
          <span className="sr-only">:</span>
        </div>
        <Link
          href={playerPath(player)}
          prefetch={false}
          className="block truncate text-base leading-snug font-[650] text-fg hover:underline"
          title={player.fullName}
        >
          {player.name}
        </Link>
        <div className="flex flex-wrap items-center gap-x-2.5 text-sm leading-tight text-subtle tabular-nums">
          {player.team}, {formatTenths(player.price)}
          <button
            type="button"
            className="min-h-6 rounded underline underline-offset-2 hover:text-fg"
            onClick={onList}
            aria-label={coming ? `Avoid ${player.name} and search again` : `Keep ${player.name} and search again`}
          >
            {coming ? "Avoid" : "Keep"}
          </button>
        </div>
      </div>
    </div>
  );
}

function Week({
  week,
  gameweek,
  before,
  captainTimes,
  wildcard,
  data,
  onKeep,
  onAvoid,
}: Readonly<{
  week: PlanWeek;
  gameweek: number;
  /** The plan plays its Wildcard in this gameweek. */
  wildcard: boolean;
  /** The line-up going into the gameweek. */
  before: readonly number[];
  captainTimes: 2 | 3;
  data: ToolsData;
  onKeep: (id: number) => void;
  onAvoid: (id: number) => void;
}>) {
  const player = (id: number) => data.byId.get(id)!;
  const names = (ids: readonly number[]) => ids.map((id) => player(id).name).join(", ");
  const { starts, benched } = lineupChange(before, week);
  const captain = player(week.captain);
  return (
    <li className="panel flex min-w-0 flex-col gap-3.5 p-4 md:p-5">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
        <h4 className="kicker">
          Gameweek {gameweek}
          {wildcard && <span className="chip ml-2 align-middle">Wildcard</span>}
        </h4>
        <p className="text-[15px] text-subtle">
          {wildcard
            ? week.in.length === 0
              ? "No change"
              : `${plural(week.in.length, "change")}, all free`
            : week.in.length === 0
              ? "No transfer"
              : plural(week.in.length, "transfer")}
          {week.paid > 0 && <b className="font-semibold text-danger">, costs {week.paid * TRANSFER_HIT} points</b>}
        </p>
      </div>
      {week.in.length > 0 && (
        <ul className="divide-y divide-row-line">
          {week.out.map((id, i) => (
            <li key={id} className="grid grid-cols-2 items-center gap-3 py-2.5 first:pt-0 last:pb-0">
              <Side player={player(id)} coming={false} onList={() => onKeep(id)} />
              <Side player={player(week.in[i])} coming onList={() => onAvoid(week.in[i])} />
            </li>
          ))}
        </ul>
      )}
      <dl className="mt-auto grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1.5 text-[15px] leading-snug">
        <dt className="text-subtle">Line-up</dt>
        <dd className="text-fg2">
          {starts.length === 0 ? "No change" : `Start ${names(starts)}; bench ${names(benched)}`}
        </dd>
        <dt className="text-subtle">Counted {captainTimes === 3 ? "three times" : "twice"}</dt>
        <dd className="text-fg2">
          {captain.name}, the highest expected points in the XI
        </dd>
        <dt className="text-subtle">XI expected</dt>
        <dd className="font-semibold text-fg tabular-nums">{week.points.toFixed(1)} points</dd>
        <dt className="text-subtle">After it</dt>
        <dd className="text-fg2 tabular-nums">
          {formatTenths(week.bank)} in the bank, {plural(week.freeAfter, "free transfer")} for the next
        </dd>
      </dl>
    </li>
  );
}

/** What the comparison with rolling the transfer comes to, in one or two sentences. */
function Verdict({
  plans,
  over,
  exact,
  overLimit,
  wildcard,
}: Readonly<{ plans: SolvedPlans; over: string; exact: boolean; /** The squad has more than three from a club. */ overLimit: boolean; /** The gameweek the plan plays a Wildcard in, and how many players it changes then. */ wildcard: { gameweek: number; changes: number } | null }>) {
  const { best, stay, roll, alternatives } = plans;
  const gain = best.value - stay.value;
  const strong = "font-semibold text-fg";
  let text: React.ReactNode;
  if (wildcard !== null) {
    const w = LONG_EVIDENCE.wildcardMinusSix;
    return (
      <p className="max-w-prose text-base leading-normal text-fg2">
        <b className={strong}>
          A Wildcard in Gameweek {wildcard.gameweek} would change {plural(wildcard.changes, "player")} here.
        </b>{" "}
        This is the squad these estimates favour over {over}, set beside the plan without the chip. It is not what the Wildcard is worth:
        in our test, squads picked this way scored about the same over six gameweeks as plans without one ({moreOrFewer(w.value)} points on
        average, anywhere from {moreOrFewer(w.low)} to {moreOrFewer(w.high)}).
      </p>
    );
  }
  if (best.transfers === 0) {
    text = (
      <>
        <b className={strong}>Make no transfer.</b> Nothing within your options adds expected points over {over}{overLimit && ` and takes your squad back to ${MAX_PER_CLUB} from a club`}.
      </>
    );
  } else {
    const wait = roll ? best.value - roll.value : null;
    text = (
      <>
        <b className={strong}>{signed(gain)} expected points</b> over {over} against making no transfers
        {best.paid > 0 && `, after the ${best.paid * TRANSFER_HIT} points the paid transfers cost`}.{" "}
        {roll === best
          ? "It starts by rolling this gameweek's transfer: waiting comes out best."
          : wait !== null && wait < CLOSE_TO_EVEN
            ? `Rolling this gameweek's transfer is as good: the best plan that waits is only ${wait.toFixed(1)} behind, which is close to even.`
            : ""}
      </>
    );
  }
  const near = alternatives.filter((plan) => plan !== roll && best.value - plan.value < CLOSE_TO_EVEN).length;
  return (
    <p className="max-w-prose text-base leading-normal text-fg2">
      {text} {near > 0 && best.transfers > 0 && "Other first moves come within a point of it, less than these estimates can tell apart."}
      {!exact && " Beyond three gameweeks the search isn't proven best: a slightly better plan can exist."}
    </p>
  );
}

/** What changes when the plan looks further than three gameweeks: the two first moves side by side, and what the test found. */
function LongerLook({
  shorter,
  longer,
  gameweeks,
  name,
}: Readonly<{ shorter: TransferPlan; longer: TransferPlan; gameweeks: readonly number[]; name: (id: number) => string }>) {
  const same = firstMove(shorter, name) === firstMove(longer, name);
  const later = longer.weeks.slice(EXACT_GAMEWEEKS).reduce((sum, week) => sum + week.in.length, 0);
  const t = LONG_EVIDENCE.sixMinusThree;
  return (
    <div className="panel flex flex-col gap-3 p-4 md:p-5">
      <h3 className="kicker">What looking further changes</h3>
      <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1.5 text-[15px] leading-snug">
        <dt className="text-subtle">{EXACT_GAMEWEEKS} gameweeks ahead</dt>
        <dd className="font-[650] text-fg">{firstMove(shorter, name)}</dd>
        <dt className="text-subtle">{gameweeks.length} gameweeks ahead</dt>
        <dd className="font-[650] text-fg">{firstMove(longer, name)}</dd>
      </dl>
      <p className="max-w-prose text-[15px] leading-normal text-fg2">
        {same ? "The first move is the same either way." : "The first move is different."}{" "}
        {later > 0
          ? `The longer look goes on to make ${plural(later, "transfer")} in Gameweeks ${gameweeks[EXACT_GAMEWEEKS]} to ${gameweeks.at(-1)}, which three gameweeks can't see.`
          : `It makes no transfer in Gameweeks ${gameweeks[EXACT_GAMEWEEKS]} to ${gameweeks.at(-1)}.`}{" "}
        Further isn&apos;t better: in our test, plans that looked six gameweeks ahead scored {moreOrFewer(t.value)} points over six gameweeks than
        plans that looked three (anywhere from {moreOrFewer(t.low)} to {moreOrFewer(t.high)}). Use it to see what is coming, and plan
        again each week.
      </p>
    </div>
  );
}

function Seconds({ since }: Readonly<{ since: number }>) {
  const [now, setNow] = React.useState(since);
  React.useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);
  const seconds = Math.max(0, Math.round((now - since) / 1000));
  return <span className="tabular-nums">{seconds > 0 && ` ${seconds} s`}</span>;
}

/** Players set to keep or avoid, each with a button that takes him off the list. */
function Listed({ label, ids, data, onRemove }: Readonly<{ label: string; ids: readonly number[]; data: ToolsData; onRemove: (id: number) => void }>) {
  if (ids.length === 0) return null;
  return (
    <div className="flex flex-wrap items-center gap-2 text-[15px]">
      <span className="text-subtle">{label}</span>
      {ids.map((id) => (
        <button key={id} type="button" className="btn min-h-9! px-3! text-sm!" onClick={() => onRemove(id)} aria-label={`${label}: remove ${data.byId.get(id)?.name}`}>
          {data.byId.get(id)?.name} <span aria-hidden>✕</span>
        </button>
      ))}
    </div>
  );
}

export function BestPlan({
  id,
  plan,
  data,
  onChange,
}: Readonly<{ id: string; plan: PlannerState; data: ToolsData; onChange: (next: PlannerState) => void }>) {
  const [options, setOptions] = React.useState<BestPlanOptions>(DEFAULT_PLAN_OPTIONS);
  const { search, solve, reset } = useBestPlan();
  /** Which plan is open: 0 the best, then the alternatives. */
  const [open, setOpen] = React.useState(0);
  const [applied, setApplied] = React.useState<{ text: string; before: PlannerState; after: PlannerState } | null>(null);
  const status = React.useRef<HTMLParagraphElement>(null);

  const block = planBlock(plan, data);
  /** Every gameweek a plan can cover: three, and up to three more as a longer look. */
  const weeks = planGameweeks(data);
  const horizon = Math.max(1, Math.min(options.horizon, weeks.length));
  const wildcard = WILDCARD_PLAN_SHOWN ? wildcardIn(options, plan, horizon) : null;
  /** For a squad a real-life transfer has left with more than three from a club. */
  const overLimit = block ? null : overLimitNote(resultingSquad(plan), data.byId, true);
  /** A Wildcard can't keep them all: the clubs with too many on the "Keeping" list. */
  const keptOverIn = (keep: readonly number[]) => clubsOver(resultingSquad(plan).filter((p) => keep.includes(p)), data.byId);
  const keptOver = overLimit && wildcard !== null ? keptOverIn(options.keep) : [];
  /** What the plan starts from, as the planner has it: said under the options, because a plan is only as good as these. */
  const holding = block ? null : transferSummary(startTransfers(plan, data.byId), data.byId);
  /** Players whose expected points are the visitor's own (your-view.ts). */
  const own = data.players.filter((p) => p.own);
  // Only what the answer depends on: moving a player to the bench doesn't make a plan out of date.
  const asked = (next: BestPlanOptions) => JSON.stringify([plan.squad, plan.transfers, plan.mode === "transfers" && [plan.bank, plan.freeTransfers, plan.chip], next, data.generatedAt, own.map((p) => [p.id, p.xpWeeks, p.xpFurther])]);
  const key = asked(options);

  const start = (chosen: BestPlanOptions) => {
    const next = { ...chosen, wildcard: wildcardIn(chosen, plan, chosen.horizon) };
    const input = planInput(plan, data, next);
    if (!input) return;
    setOptions(next);
    setOpen(0);
    setApplied(null);
    // Said under the options: there is no such plan to look for.
    if (next.wildcard !== null && keptOverIn(next.keep).length > 0) return reset();
    solve(input, asked(next));
  };
  const change = (next: Partial<BestPlanOptions>) => {
    if (search.status === "searching") reset();
    const merged = { ...options, ...next };
    // A Wildcard in a gameweek the plan no longer reaches is no Wildcard.
    setOptions(merged.wildcard != null && merged.wildcard >= merged.horizon ? { ...merged, wildcard: null } : merged);
  };

  // When the answer is in, or the transfers are made, the keyboard and screen readers go to what it says.
  const said = applied ? applied.text : search.status;
  React.useEffect(() => {
    if (said === "idle" || said === "searching") return;
    status.current?.focus({ preventScroll: true });
    status.current?.scrollIntoView({ block: "nearest" });
  }, [said]);

  const name = (playerId: number) => data.byId.get(playerId)?.name ?? "?";
  const result = search.status === "done" && search.key === key && !block ? search : null;
  const stale = search.status === "done" && search.key !== key;
  /** The gameweek of the answer's plan with a Wildcard in it, as an index, or null. */
  const wild = result?.input.wildcard ?? null;
  // With a Wildcard, the plan is set beside the plan without it and nothing else.
  const plans = !result ? [] : wild !== null && result.without ? [result.plans.best, result.without.best] : [result.plans.best, ...result.plans.alternatives];
  const shown = plans[Math.min(open, plans.length - 1)];
  const planned = result ? weeks.slice(0, result.input.weights.length) : [];
  const over = planned.length === 1 ? `Gameweek ${planned[0]}` : `Gameweeks ${planned[0]} to ${planned.at(-1)}`;

  const apply = () => {
    const next = applyFirstMove(plan, shown, data.byId);
    if (next === plan) return;
    onChange(next);
    setApplied({ text: `Made in your squad: ${firstMove(shown, name)}.`, before: plan, after: next });
  };

  return (
    <section id={id} aria-labelledby={`${id}-heading`} className="flex min-w-0 flex-col gap-4 md:gap-[18px]">
      <div>
        <h2 id={`${id}-heading`} tabIndex={-1} className="sec-title">
          Best plan
        </h2>
        <p className="mt-1.5 max-w-prose text-base leading-normal text-subtle">
          Finds the transfers, line-ups and captains with the most expected points over the next{" "}
          {weeks.length > 1 ? `one to ${Math.min(weeks.length, EXACT_GAMEWEEKS)} gameweeks` : "gameweek"}, checking every legal plan
          {weeks.length > EXACT_GAMEWEEKS && `, or up to ${weeks.length} as a longer look, where the search is no longer proven best`}. The{" "}
          <IntentLink href={PATHS.projections} className={PROSE_LINK_CLASS}>
            expected points
          </IntentLink>{" "}
          are estimates, and often wrong, so this is not a tip. Tested on past gameweeks, one move from it wasn&apos;t shown to beat making
          no transfer; planning again every week beat never making one, and didn&apos;t beat good managers&apos; own transfers.
        </p>
      </div>

      {block ? (
        <p className="panel px-4 py-4 text-[15px] text-fg2 md:px-6">{block}</p>
      ) : (
        <>
          <div className="panel flex flex-col gap-4 p-4 md:p-6">
            <div className={cn("grid grid-cols-2 items-end gap-3", WILDCARD_PLAN_SHOWN ? "lg:grid-cols-[repeat(4,minmax(0,1fr))_auto]" : "lg:grid-cols-[repeat(3,minmax(0,1fr))_auto]")}>
              <label className="flex min-w-0 flex-col gap-1.5 text-sm text-subtle">
                Look ahead
                <select className="field" value={horizon} onChange={(e) => change({ horizon: Number(e.target.value) })}>
                  {weeks.slice(0, EXACT_GAMEWEEKS).map((gw, i) => (
                    <option key={gw} value={i + 1}>
                      {i === 0 ? "1 gameweek" : `${i + 1} gameweeks`}
                    </option>
                  ))}
                  {weeks.length > EXACT_GAMEWEEKS && (
                    <optgroup label="A longer look, not proven best">
                      {weeks.slice(EXACT_GAMEWEEKS).map((gw, i) => (
                        <option key={gw} value={EXACT_GAMEWEEKS + i + 1}>
                          {EXACT_GAMEWEEKS + i + 1} gameweeks
                        </option>
                      ))}
                    </optgroup>
                  )}
                </select>
              </label>
              {WILDCARD_PLAN_SHOWN && (
                <label className="flex min-w-0 flex-col gap-1.5 text-sm text-subtle">
                  Wildcard
                  <select
                    className="field"
                    value={wildcard ?? ""}
                    onChange={(e) => change({ wildcard: e.target.value === "" ? null : Number(e.target.value) })}
                  >
                    <option value="">Not in the plan</option>
                    {weeks.slice(0, horizon).map((gw, i) => (
                      <option key={gw} value={i} disabled={i === 0 && plan.mode === "transfers" && plan.chip !== "none"}>
                        In Gameweek {gw}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <label className="flex min-w-0 flex-col gap-1.5 text-sm text-subtle">
                Paid transfers
                <select className="field" value={options.maxHits} onChange={(e) => change({ maxHits: Number(e.target.value) })}>
                  <option value={0}>None</option>
                  {[1, 2, 3].map((n) => (
                    <option key={n} value={n}>
                      Up to {n} (-{n * TRANSFER_HIT})
                    </option>
                  ))}
                </select>
              </label>
              <label className="flex min-w-0 flex-col gap-1.5 text-sm text-subtle">
                Transfers in all
                <select
                  className="field"
                  value={options.maxTransfers ?? ""}
                  onChange={(e) => change({ maxTransfers: e.target.value === "" ? null : Number(e.target.value) })}
                >
                  <option value="">Any number</option>
                  {[1, 2, 3, 4].map((n) => (
                    <option key={n} value={n}>
                      {n} at most
                    </option>
                  ))}
                </select>
              </label>
              {search.status === "searching" ? (
                <button type="button" className={cn("btn min-h-12!", WILDCARD_PLAN_SHOWN && "col-span-2 lg:col-span-1")} onClick={reset}>
                  Cancel
                </button>
              ) : (
                <button
                  type="button"
                  className={cn("btn btn-brand min-h-12! disabled:cursor-not-allowed disabled:opacity-50", WILDCARD_PLAN_SHOWN && "col-span-2 lg:col-span-1")}
                  disabled={keptOver.length > 0}
                  onClick={() => start({ ...options, horizon, wildcard })}
                >
                  Find the best plan
                </button>
              )}
            </div>
            {holding && (
              <p className="max-w-prose text-[15px] leading-normal text-fg2">
                Plans from your squad as it stands, with{" "}
                <b className="font-semibold text-fg">{plural(Math.max(0, startTransfers(plan, data.byId).freeTransfers - holding.made), "free transfer")}</b> now and{" "}
                <b className="font-semibold text-fg tabular-nums">{formatTenths(holding.bankAfter)}</b> in the bank, buying and selling at today&apos;s
                prices. Change &ldquo;In the bank now&rdquo; and &ldquo;Free transfers&rdquo; in the planner&apos;s figures if they aren&apos;t yours.
                {wildcard !== null &&
                  ` A Wildcard makes every change in Gameweek ${weeks[wildcard]} free and leaves your free transfers as they were. There is one for each half of the season; the planner can't know whether you still have yours.`}
              </p>
            )}
            {overLimit && (
              <p className="max-w-prose text-[15px] leading-normal text-fg2">
                {overLimit} Plans keep to that{wildcard !== null && `, and a Wildcard's squad has ${MAX_PER_CLUB} from a club at most`}.
                {keptOver.length > 0 && (
                  <b className="font-semibold text-fg">
                    {" "}
                    You are keeping {keptOver.map((c) => `${c.count} from ${c.team}`).join(" and ")}: take someone off &ldquo;Keeping&rdquo; for a plan with a Wildcard.
                  </b>
                )}
              </p>
            )}
            <Listed label="Keeping" ids={options.keep} data={data} onRemove={(p) => change({ keep: options.keep.filter((x) => x !== p) })} />
            <Listed label="Avoiding" ids={options.avoid} data={data} onRemove={(p) => change({ avoid: options.avoid.filter((x) => x !== p) })} />
            {own.length > 0 && (
              <p className="text-[15px] text-fg2">
                Plans with your own figures for {own.slice(0, 3).map((p) => p.name).join(", ")}
                {own.length > 3 && ` and ${own.length - 3} more`}, and the site&apos;s for everyone else.
              </p>
            )}
            {search.status === "searching" && (
              <p role="status" className="text-[15px] text-fg2">
                Searching…
                <Seconds since={search.since} />
              </p>
            )}
          </div>

          {applied && applied.after === plan && (
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <p ref={status} tabIndex={-1} role="status" className="scroll-mt-4 text-[15px] font-medium text-brand outline-none">
                ✓ {applied.text} Set your line-up and captain on the pitch.
              </p>
              <button
                type="button"
                className="more"
                onClick={() => {
                  onChange(applied.before);
                  setApplied(null);
                }}
              >
                Undo
              </button>
            </div>
          )}
          {search.status === "failed" && (
            <p ref={status} tabIndex={-1} role="alert" className="text-[15px] text-danger outline-none">
              {search.message}
            </p>
          )}
          {stale && !(applied && applied.after === plan) && (
            <p role="status" className="text-[15px] text-fg2">
              Your squad, your own figures or the options have changed since the last plan. Find the best plan again to see it.
            </p>
          )}

          {result && shown && (
            <>
              <div ref={status} tabIndex={-1} role="group" aria-label="The best plan" className="scroll-mt-4 outline-none">
                <Verdict plans={result.plans} over={over} exact={result.exact} overLimit={overLimit !== null} wildcard={wild === null ? null : { gameweek: planned[wild], changes: result.plans.best.weeks[wild].in.length }} />
              </div>
              {wild === null && result.shorter && <LongerLook shorter={result.shorter} longer={result.plans.best} gameweeks={planned} name={name} />}
              {plans.length > 1 && (
                <div role="group" aria-label="Plans" className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
                  {plans.map((p, i) => {
                    const behind = result.plans.best.value - p.value;
                    return (
                      <button
                        key={i}
                        type="button"
                        aria-pressed={p === shown}
                        onClick={() => setOpen(i)}
                        className={cn(
                          "panel flex min-w-0 flex-col gap-1 px-4 py-3 text-left",
                          p === shown ? "outline-2 -outline-offset-2 outline-fg" : "hover:bg-sunk",
                        )}
                      >
                        <span className="text-sm text-subtle">
                          {wild !== null
                            ? i === 0
                              ? `With a Wildcard in Gameweek ${planned[wild]}`
                              : "Without a Wildcard"
                            : i === 0
                            ? "Best plan"
                            : behind < 0.05
                              ? "Level with it"
                              : `${behind.toFixed(1)} behind${behind < CLOSE_TO_EVEN ? ": close to even" : ""}`}
                        </span>
                        <span className="text-[15px] leading-snug font-[650] text-fg">{firstMove(p, name)}</span>
                        {/* No totals beside a Wildcard: the difference would read as what the chip is worth, which the test didn't bear out. */}
                        {wild === null && (
                          <span className="mt-auto text-sm text-fg2 tabular-nums">
                            {signed(p.value - result.plans.stay.value)} expected points
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              )}
              <h3 className="sr-only">{open === 0 ? "The best plan, gameweek by gameweek" : "This plan, gameweek by gameweek"}</h3>
              <ol className={cn("grid gap-3 md:gap-[18px]", planned.length > 1 && "lg:grid-cols-2", planned.length > 2 && "xl:grid-cols-3")}>
                {shown.weeks.map((week, w) => (
                  <Week
                    key={planned[w]}
                    week={week}
                    gameweek={planned[w]}
                    before={w === 0 ? plan.starters : shown.weeks[w - 1].starters}
                    captainTimes={w === 0 && result.input.chip === "triple" ? 3 : 2}
                    wildcard={wild === w && shown === result.plans.best}
                    data={data}
                    onKeep={(p) => start({ ...options, keep: [...new Set([...options.keep, p])] })}
                    onAvoid={(p) => start({ ...options, avoid: [...new Set([...options.avoid, p])] })}
                  />
                ))}
              </ol>
              {wild === 0 && shown === result.plans.best ? (
                <p className="max-w-prose text-[15px] leading-normal text-fg2">
                  To try this squad, set the planner&apos;s chip to Wildcard and make the changes on the pitch.
                </p>
              ) : (
                shown.weeks[0].in.length > 0 && (
                  <button type="button" className="btn btn-brand self-start" onClick={apply}>
                    Apply Gameweek {planned[0]}&apos;s {shown.weeks[0].in.length === 1 ? "transfer" : "transfers"}
                  </button>
                )
              )}
            </>
          )}

          <details className="text-sm">
            <summary className="more w-fit cursor-pointer rounded font-medium">How this works, and whether it helps</summary>
            <div className="mt-2 flex max-w-prose flex-col gap-2 text-[15px] leading-normal text-fg2">
              <p>
                One move from it hasn&apos;t been shown to help. We tried its first gameweek&apos;s transfers on the real
                squads of {EVIDENCE.managers} good managers before Gameweeks {EVIDENCE.from} to {EVIDENCE.to} of{" "}
                {EVIDENCE.season}: against making no transfer they came to {EVIDENCE.next} points in the next gameweek
                and {EVIDENCE.nextThree} over three, where the plans had expected {EVIDENCE.expected}. Luck alone could
                make those differences, and they did no better than the managers&apos; own transfers or this site&apos;s
                first transfer idea.
              </p>
              <p>
                A second test followed the plans for longer: {LONG_TEST}. Against never making a transfer in those six
                gameweeks, which is a low bar, the three-gameweek plans scored {LONG_EVIDENCE.threeMinusNone.value.toFixed(1)} points more
                ({LONG_EVIDENCE.threeMinusNone.low.toFixed(1)} to {LONG_EVIDENCE.threeMinusNone.high.toFixed(1)}) and the six-gameweek plans{" "}
                {LONG_EVIDENCE.sixMinusNone.value.toFixed(1)} more ({LONG_EVIDENCE.sixMinusNone.low.toFixed(1)} to{" "}
                {LONG_EVIDENCE.sixMinusNone.high.toFixed(1)}). Looking further ahead did not do better: six gameweeks scored{" "}
                {moreOrFewer(LONG_EVIDENCE.sixMinusThree.value)} than three, and plans for the next gameweek alone scored{" "}
                {moreOrFewer(LONG_EVIDENCE.oneMinusThree.value)} than three. The managers&apos; own transfers beat the six-gameweek plans
                by {Math.abs(LONG_EVIDENCE.sixMinusManager.value).toFixed(1)} points. One season, {LONG_EVIDENCE.squadWindows} squads-and-starting-weeks
                that overlap: a guide, not proof.
              </p>
              <p>
                A third test asked whether to start on one gameweek instead of three. It followed squads drawn by ownership, not real
                managers&apos;, from {HORIZON_EVIDENCE.starts} starting gameweeks of {HORIZON_EVIDENCE.seasons}. There, plans for the next
                gameweek alone scored {moreOrFewer(HORIZON_EVIDENCE.oneMinusThree.value)} points over six gameweeks than plans over three
                (anywhere from {moreOrFewer(HORIZON_EVIDENCE.oneMinusThree.low)} to {moreOrFewer(HORIZON_EVIDENCE.oneMinusThree.high)}). The
                two tests point opposite ways and neither gap is big, so this starts on three.
              </p>
              <p>
                The plan adds up the XI&apos;s expected points with the highest counted twice, a tenth of what the three
                outfield substitutes are expected to score, and takes {TRANSFER_HIT} off for each paid transfer.
                {weeks.length > 1 && " The second gameweek counts 0.85 and the third 0.8, because estimates made earlier are worth less."}
                {weeks.length > EXACT_GAMEWEEKS &&
                  " In a longer look the fourth and fifth count 0.7 and the sixth 0.65, measured the same way, and the search builds a plan a transfer at a time and then improves it: quick, usually within a few tenths of a point of the best there is, not proven."}{" "}
                Counting a player twice is part of the sum, not advice on your captain: this site&apos;s tests found no
                reliable way to pick one.
              </p>
              <p>
                Free transfers roll over, five at most. Players are bought and sold at today&apos;s price, so check your
                selling prices in FPL. Injured, suspended and doubtful players are never bought, unless
                you have raised their figures in Your view. A Triple Captain or
                Bench Boost you have set counts{WILDCARD_PLAN_SHOWN ? "; a Wildcard can be put in the plan above, where its squad is picked to be held to the plan's end, and a Free Hit isn't planned for" : "; a Wildcard or Free Hit isn't planned for"}. Nothing is saved up for
                the gameweeks after the plan, so it spends a free transfer on even a small gain.
              </p>
            </div>
          </details>
        </>
      )}
    </section>
  );
}
