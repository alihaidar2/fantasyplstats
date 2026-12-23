"use client";

// The planner's "Best plan" panel: the transfers over the next one to three
// gameweeks with the highest expected points, searched for in the browser when
// the visitor asks (src/lib/stats/transfer-solver.ts, in a Web Worker). The
// panel sets the options, shows the plan and its close rivals, and can make
// the first gameweek's transfers in the planner.

import * as React from "react";
import Link from "next/link";
import { IntentLink } from "@/components/common/intent-link";
import { PROSE_LINK_CLASS } from "@/components/common/styles";
import { PATHS, playerPath } from "@/lib/site";
import {
  applyFirstMove,
  DEFAULT_PLAN_OPTIONS,
  lineupChange,
  planBlock,
  planInput,
  type BestPlanOptions,
} from "@/lib/stats/best-plan";
import { formatTenths, TRANSFER_HIT, type PlannerState, type ToolPlayer, type ToolsData } from "@/lib/stats/tools";
import { CLOSE_TO_EVEN, type PlanWeek, type SolvedPlans, type TransferPlan } from "@/lib/stats/transfer-plan";
import { cn } from "@/lib/utils";
import { PlannerShirt } from "./planner-shirt";
import { useBestPlan } from "./use-best-plan";

/** The test of following the plans (docs/transfer-solver.md): copy it from there when it is run again. */
const EVIDENCE = { managers: 28, from: 5, to: 15, season: "2026/27", next: "+1.4", nextThree: "-0.2", expected: "+2.6 and +7.2" } as const;

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;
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
          href={playerPath(player.id)}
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
  data,
  onKeep,
  onAvoid,
}: Readonly<{
  week: PlanWeek;
  gameweek: number;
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
        <h4 className="kicker">Gameweek {gameweek}</h4>
        <p className="text-[15px] text-subtle">
          {week.in.length === 0 ? "No transfer" : plural(week.in.length, "transfer")}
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
function Verdict({ plans, over }: Readonly<{ plans: SolvedPlans; over: string }>) {
  const { best, stay, roll, alternatives } = plans;
  const gain = best.value - stay.value;
  const strong = "font-semibold text-fg";
  let text: React.ReactNode;
  if (best.transfers === 0) {
    text = (
      <>
        <b className={strong}>Make no transfer.</b> Nothing within your options adds expected points over {over}.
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
    </p>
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
  const weeks = data.projections?.weights ? data.projections.gameweeks : [];
  /** Players whose expected points are the visitor's own (your-view.ts). */
  const own = data.players.filter((p) => p.own);
  // Only what the answer depends on: moving a player to the bench doesn't make a plan out of date.
  const asked = (next: BestPlanOptions) => JSON.stringify([plan.squad, plan.transfers, plan.mode === "transfers" && [plan.bank, plan.freeTransfers, plan.chip], next, data.generatedAt, own.map((p) => [p.id, p.xpWeeks])]);
  const key = asked(options);

  const start = (next: BestPlanOptions) => {
    const input = planInput(plan, data, next);
    if (!input) return;
    setOptions(next);
    setOpen(0);
    setApplied(null);
    solve(input, asked(next));
  };
  const change = (next: Partial<BestPlanOptions>) => {
    if (search.status === "searching") reset();
    setOptions({ ...options, ...next });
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
  const plans = result ? [result.plans.best, ...result.plans.alternatives] : [];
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
          Checks every legal set of transfers, line-ups and captains over the next {weeks.length > 1 ? `${weeks.length} gameweeks` : "gameweek"} for
          the most expected points. The search is exact; the{" "}
          <IntentLink href={PATHS.projections} className={PROSE_LINK_CLASS}>
            expected points
          </IntentLink>{" "}
          are estimates, and often wrong, so this is not a tip: tested on {EVIDENCE.to - EVIDENCE.from + 1} gameweeks,
          following it wasn&apos;t shown to beat making no transfer.
        </p>
      </div>

      {block ? (
        <p className="panel px-4 py-4 text-[15px] text-fg2 md:px-6">{block}</p>
      ) : (
        <>
          <div className="panel flex flex-col gap-4 p-4 md:p-6">
            <div className="grid grid-cols-2 items-end gap-3 lg:grid-cols-[repeat(3,minmax(0,1fr))_auto]">
              <label className="flex min-w-0 flex-col gap-1.5 text-sm text-subtle">
                Look ahead
                <select className="field" value={Math.min(options.horizon, weeks.length)} onChange={(e) => change({ horizon: Number(e.target.value) })}>
                  {weeks.map((gw, i) => (
                    <option key={gw} value={i + 1}>
                      {i === 0 ? "1 gameweek" : `${i + 1} gameweeks`}
                    </option>
                  ))}
                </select>
              </label>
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
                <button type="button" className="btn min-h-12!" onClick={reset}>
                  Cancel
                </button>
              ) : (
                <button type="button" className="btn btn-brand min-h-12!" onClick={() => start(options)}>
                  Find the best plan
                </button>
              )}
            </div>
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
                <Verdict plans={result.plans} over={over} />
              </div>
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
                          {i === 0
                            ? "Best plan"
                            : behind < 0.05
                              ? "Level with it"
                              : `${behind.toFixed(1)} behind${behind < CLOSE_TO_EVEN ? ": close to even" : ""}`}
                        </span>
                        <span className="text-[15px] leading-snug font-[650] text-fg">{firstMove(p, name)}</span>
                        <span className="mt-auto text-sm text-fg2 tabular-nums">
                          {signed(p.value - result.plans.stay.value)} expected points
                        </span>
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
                    data={data}
                    onKeep={(p) => start({ ...options, keep: [...new Set([...options.keep, p])] })}
                    onAvoid={(p) => start({ ...options, avoid: [...new Set([...options.avoid, p])] })}
                  />
                ))}
              </ol>
              {shown.weeks[0].in.length > 0 && (
                <button type="button" className="btn btn-brand self-start" onClick={apply}>
                  Apply Gameweek {planned[0]}&apos;s {shown.weeks[0].in.length === 1 ? "transfer" : "transfers"}
                </button>
              )}
            </>
          )}

          <details className="text-sm">
            <summary className="more w-fit cursor-pointer rounded font-medium">How this works, and whether it helps</summary>
            <div className="mt-2 flex max-w-prose flex-col gap-2 text-[15px] leading-normal text-fg2">
              <p>
                Following it hasn&apos;t been shown to help. We tried its first gameweek&apos;s transfers on the real
                squads of {EVIDENCE.managers} good managers before Gameweeks {EVIDENCE.from} to {EVIDENCE.to} of{" "}
                {EVIDENCE.season}: against making no transfer they came to {EVIDENCE.next} points in the next gameweek
                and {EVIDENCE.nextThree} over three, where the plans had expected {EVIDENCE.expected}. Luck alone could
                make those differences, and they did no better than the managers&apos; own transfers or this site&apos;s
                first transfer idea.
              </p>
              <p>
                The plan adds up the XI&apos;s expected points with the highest counted twice, a tenth of what the three
                outfield substitutes are expected to score, and takes {TRANSFER_HIT} off for each paid transfer.
                {weeks.length > 1 && " The second gameweek counts 0.85 and the third 0.8, because estimates made earlier are worth less."}{" "}
                Counting a player twice is part of the sum, not advice on your captain: this site&apos;s tests found no
                reliable way to pick one.
              </p>
              <p>
                Free transfers roll over, five at most. Players are bought and sold at today&apos;s price, so check your
                selling prices in FPL. Injured, suspended and doubtful players are never bought, unless
                you have raised their figures in Your view. A Triple Captain or
                Bench Boost you have set counts; a Wildcard or Free Hit isn&apos;t planned for. Nothing is saved up for
                the gameweeks after the plan, so it spends a free transfer on even a small gain.
              </p>
            </div>
          </details>
        </>
      )}
    </section>
  );
}
