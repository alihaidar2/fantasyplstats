"use client";

// The head to head's last part: what the gap to the rival asks for, the chips
// both have left, and, when asked, the transfers with the most expected points
// (catch-up.ts). No chance of winning anywhere: the site's tries at one failed
// their tests (docs/league-simulator.md).

import * as React from "react";
import { IntentLink } from "@/components/common/intent-link";
import { PROSE_LINK_CLASS } from "@/components/common/styles";
import { CHIP_SETS } from "@/lib/creators/chips";
import { planBlock } from "@/lib/stats/best-plan";
import { catchUpTask, catchUpView, gapOf, savedState, sellingShortfall, stateOf, type Angle, type CatchUp, type CatchUpOption, type Move } from "@/lib/stats/catch-up";
import { isSquadBefore, playedFreeHit } from "@/lib/stats/head-to-head";
import { chipsLeft } from "@/lib/stats/league-history";
import { API_ERRORS, type RivalsAnswer, type RivalTeam } from "@/lib/stats/rivals";
import { decodePlannerState, formatTenths, MAX_FREE_TRANSFERS, MAX_PER_CLUB, resultingSquad, SQUAD_SIZE, TOOLS_PATHS, TRANSFER_HIT, type PlannerState, type ToolsData } from "@/lib/stats/tools";
import { CLOSE_TO_EVEN, clubsOverLimit } from "@/lib/stats/transfer-plan";
import type { DuelSeason } from "./league-duel";
import { CHIP_LABELS, number, Player, plural, Section, type LeagueData } from "./league-ui";
import { readSavedPlan } from "./planner-storage";
import { fetchTeam } from "./rivals-api";
import { useCatchUp } from "./use-catch-up";
import { useToolsData } from "./use-tools-data";

export const CATCH_UP_ID = "catch-up";

const FAILED = "The search didn't finish. Try again.";

/** "36 behind", "3 ahead", "level", to the nearest point: the figures are estimates. */
const about = (lead: number) => {
  const n = Math.round(Math.abs(lead));
  return n === 0 ? "level" : `${number(n)} ${lead > 0 ? "ahead" : "behind"}`;
};
const one = (n: number) => n.toFixed(1);

// ─── The gap ────────────────────────────────────────────────────────────────

function GapLine({ you, them, gameweek, settled }: Readonly<{ you: RivalTeam; them: RivalTeam; gameweek: number; settled: number | null }>) {
  const { lead, left, needed } = gapOf(you.total, them.total, gameweek);
  const [points, weeks] = [plural(Math.abs(lead), "point"), plural(left, "gameweek")];
  return (
    <>
      <p className="text-[22px] leading-tight font-[800] tracking-[-0.03em]">
        {lead === 0 ? "Level" : `${points} ${lead > 0 ? "ahead" : "behind"}`}, {left === 0 ? "no gameweeks left" : `${weeks} left`}
      </p>
      <p className="mt-1.5 max-w-prose text-[15px] leading-normal text-fg2">
        {left === 0
          ? "There is nothing left to plan for this season."
          : needed === null
            ? "Whoever scores more from here finishes in front."
            : lead < 0
              ? `To draw level you have to outscore ${them.team} by about ${one(needed)} points a gameweek, on average.`
              : `To draw level ${them.team} has to outscore you by about ${one(needed)} points a gameweek, on average.`}
        {settled !== null && gameweek > settled && ` Gameweek ${gameweek} isn't final yet, so the gap can still move.`}
      </p>
    </>
  );
}

// ─── Chips ──────────────────────────────────────────────────────────────────

function Chips({ you, them, season, name }: Readonly<{ you: RivalTeam; them: RivalTeam; season: DuelSeason; name: string }>) {
  const left = [you, them].map((t) => {
    const history = season.teams.find((s) => s.entry === t.entry)?.history;
    return history ? chipsLeft(history, season.gameweek, name) : null;
  });
  const [mine, theirs] = left;
  if (!mine || !theirs) return null;
  const words = (chips: typeof mine, to: number) => chips.filter((c) => c.to === to).map((c) => CHIP_LABELS[c.name]).join(", ") || "None";
  return (
    <div className="mt-5">
      <h4 className="text-[17px] font-[750]">Chips left</h4>
      <dl className="mt-1.5 grid gap-3 sm:grid-cols-2">
        {CHIP_SETS.filter((set) => set.to > season.gameweek).map((set) => (
          <div key={set.to} className="well min-w-0 px-4 py-3 text-[15px]">
            <dt className="text-sm text-subtle">
              For Gameweeks {Math.max(set.from, season.gameweek + 1)} to {set.to}
            </dt>
            <dd className="mt-1">
              <span className="font-[650]">You:</span> {words(mine, set.to)}
            </dd>
            <dd className="mt-0.5 wrap-anywhere">
              <span className="font-[650]">{them.team}:</span> {words(theirs, set.to)}
            </dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

// ─── The plan ───────────────────────────────────────────────────────────────

/** Where the visitor's squad and money came from, for the page to say. */
type Source = { kind: "example" } | { kind: "planner"; planned: number } | { kind: "fpl"; gameweek: number; shortfall: number } | { kind: "no-bank" };

interface Loaded {
  state: PlannerState;
  rivalSquad: number[];
  source: Source;
}

type Outcome = { status: "idle" } | { status: "failed"; message: string } | { status: "done"; view: CatchUp; loaded: Loaded; free: number; paid: boolean; overLimit: string[] };

class Problem extends Error {}

/** Both squads as they go into the next gameweek: the saved plan if it is this team, else FPL's answer for it, which has the bank. */
async function load(answer: RivalsAnswer, them: RivalTeam, tools: ToolsData, example: boolean): Promise<Loaded> {
  const { you, gameweek } = answer;
  const ids = (t: RivalTeam) => t.picks.map(([id]) => id);
  if (example) return { state: stateOf(ids(you), 0, 1), rivalSquad: ids(them), source: { kind: "example" } };

  const before = async (t: RivalTeam) => {
    const result = await fetchTeam(t.entry);
    if (!result.ok) throw new Problem(`The squad before a Free Hit couldn't be read. ${API_ERRORS[result.error]}`);
    if (!isSquadBefore(result.data, gameweek, tools.season)) throw new Problem("The squad before a Free Hit couldn't be read. Try again in a few minutes.");
    return result.data;
  };
  const rivalSquad = playedFreeHit(them) ? before(them).then((t) => t.picks) : Promise.resolve(ids(them));
  const mine = async (): Promise<Omit<Loaded, "rivalSquad">> => {
    const freeHit = playedFreeHit(you);
    const undone = freeHit ? await before(you) : null;
    const squad = undone?.picks ?? ids(you);
    const saved = savedState(decodePlannerState(readSavedPlan(tools.season), tools.byId).state, squad);
    if (saved) return { state: saved, source: { kind: "planner", planned: saved.transfers.length } };
    let team = undone;
    if (!team) {
      const result = await fetchTeam(you.entry);
      const right = result.ok && result.data.gameweek === gameweek && (result.data.season ?? tools.season) === tools.season && result.data.picks.length === SQUAD_SIZE;
      if (!right) return { state: stateOf(squad, 0, 1), source: { kind: "no-bank" } };
      team = result.data;
    }
    return { state: stateOf(team.picks, team.bank, 1), source: { kind: "fpl", gameweek: team.squadGameweek, shortfall: sellingShortfall(team, tools.byId) } };
  };
  const [own, theirs] = await Promise.all([mine(), rivalSquad]);
  return { ...own, rivalSquad: theirs };
}

const TITLES: Record<CatchUpOption["kind"], string> = { open: "Most expected points", different: "Only players they don't have", cover: "Only players they have" };

function MoveSide({ side, coming, data }: Readonly<{ side: Move["in"]; coming: boolean; data: LeagueData }>) {
  return (
    // A row on a phone, so names have room; a column beside the other side from sm.
    <div className="flex min-w-0 items-center gap-x-3 sm:block">
      <p className={`flex-none text-sm font-[650] max-sm:w-9 sm:mb-1 ${coming ? "text-brand" : "text-danger"}`}>
        <span aria-hidden className="max-sm:hidden">
          {coming ? "▲" : "▼"}{" "}
        </span>
        {coming ? "In" : "Out"}
      </p>
      <div className="min-w-0 max-sm:flex-1">
        <Player id={side.id} data={data} />
        {/* Under the name on a phone, past the shirt. */}
        <p className="text-sm leading-snug text-subtle max-sm:pl-[44px] sm:mt-1">{side.shared ? "They have him" : "They don't have him"}</p>
      </div>
    </div>
  );
}

function OptionCard({ option, view, data, note }: Readonly<{ option: CatchUpOption; view: CatchUp; data: LeagueData; note: string }>) {
  const id = React.useId();
  const weeks = [...new Set(option.moves.map((m) => m.gameweek))];
  return (
    <section aria-labelledby={id} className="well min-w-0 p-4 md:p-[18px]">
      <h4 id={id} className="text-[17px] leading-snug font-[750]">
        {TITLES[option.kind]}
      </h4>
      {option.moves.length === 0 ? (
        <p className="mt-2 text-[15px] text-fg2">No transfer.</p>
      ) : (
        <>
          <dl className="mt-2.5 grid grid-cols-2 gap-3 text-sm text-subtle">
            <div>
              <dt>For you</dt>
              <dd className="text-[22px] leading-tight font-[800] tracking-[-0.03em] text-fg">+{one(Math.max(0, option.gain))}</dd>
              <dd>expected points{option.paid > 0 && `, after ${option.paid * TRANSFER_HIT} for the hit`}</dd>
            </div>
            <div>
              <dt>The gap</dt>
              <dd className="text-[22px] leading-tight font-[800] tracking-[-0.03em] text-fg">{about(option.lead)}</dd>
              <dd>expected. Keeping your team: {about(view.keep.lead)}</dd>
            </div>
          </dl>
          {weeks.map((gw) => (
            <div key={gw} className="mt-4">
              <h5 className="text-sm font-[650] text-fg2">Gameweek {gw}</h5>
              <ul>
                {option.moves
                  .filter((m) => m.gameweek === gw)
                  .map((m) => (
                    <li key={m.out.id} className="grid gap-3 border-t border-row-line py-3 sm:grid-cols-2 first:border-t-0 last:pb-0">
                      <MoveSide side={m.out} coming={false} data={data} />
                      <MoveSide side={m.in} coming data={data} />
                    </li>
                  ))}
              </ul>
            </div>
          ))}
        </>
      )}
      <p className="mt-4 text-sm leading-normal text-fg2">
        {note} {option.moves.length > 0 && `Players only you would have: ${option.onlyYours} of ${SQUAD_SIZE}, now ${view.keep.onlyYours}.`}
      </p>
    </section>
  );
}

/** What choosing by the rival's squad gives up and brings, against the plan that ignores it. */
function angleNote({ kind, moves, cost, onlyYours }: CatchUp["angles"][number], open: CatchUpOption): string {
  const who = (kind as Angle) === "different" ? "they don't have" : "they have";
  if (moves.length === 0) return `No player ${who} is expected to add points within your budget and free transfers.`;
  const price = cost < 0.05 ? "It expects as many points as the first plan." : `It expects ${one(cost)} fewer points than the first plan${cost < CLOSE_TO_EVEN ? ", which is too close to tell apart" : ""}.`;
  const swing = onlyYours - open.onlyYours;
  return `${price}${swing > 0 ? " In return the gap can swing further, either way." : swing < 0 ? " In return the gap swings less, either way." : ""}`;
}

function sourceLines(loaded: Loaded, free: number): string[] {
  const { state, source } = loaded;
  const bank = formatTenths(state.bank);
  const list = "Players are sold at today's list price, because FPL keeps your own selling prices private";
  switch (source.kind) {
    case "example":
      return [`The example has nothing in the bank and ${plural(free, "free transfer")}.`, `${list}.`];
    case "planner":
      return [
        `Uses the squad saved in your planner, which is this team: ${bank} in the bank, ${plural(free, "free transfer")}${source.planned > 0 ? `, and the ${plural(source.planned, "transfer")} you have planned there counted as made` : ""}.`,
        `${list}. Check them before you buy.`,
      ];
    case "fpl":
      return [
        `Uses your squad and ${bank} in the bank from the Gameweek ${source.gameweek} deadline. FPL doesn't publish free transfers, so it goes by the ${free} set above: check it. Transfers you have made since aren't public either.`,
        source.shortfall > 0
          ? `${list}. At that deadline FPL valued your 15 at ${formatTenths(source.shortfall)} less than today's list prices, so you may have up to about that much less to spend.`
          : `${list}. Check them before you buy.`,
      ];
    case "no-bank":
      return [`Your bank couldn't be read, so it counts as £0.0m and players you can afford may be missing. It goes by the ${plural(free, "free transfer")} set above: check it.`, `${list}. Check them before you buy.`];
  }
}

/** For a squad a real-life move has left with more than three from a club. */
function overLimitLines(state: PlannerState, byId: ToolsData["byId"]): string[] {
  const squad = resultingSquad(state).flatMap((id) => byId.get(id) ?? []);
  return [...clubsOverLimit(squad)].map(([teamId, n]) => {
    const club = squad.find((p) => p.teamId === teamId)!.team;
    return `You have ${n} ${club} players, which is allowed when a player changes clubs. The plan can keep them all, and buys nobody from ${club} while that would leave more than ${MAX_PER_CLUB}. If FPL won't confirm a transfer that leaves all ${n}, sell one of them first.`;
  });
}

function Result({ outcome, them, data, lead }: Readonly<{ outcome: Extract<Outcome, { status: "done" }>; them: string; data: LeagueData; lead: number }>) {
  const { view, loaded, free, paid, overLimit } = outcome;
  const { gameweeks, open, angles, verdict, keep } = view;
  const over = gameweeks.length > 1 ? `Gameweeks ${gameweeks[0]} to ${gameweeks.at(-1)}` : `Gameweek ${gameweeks[0]}`;
  const same = angles.filter((a) => a.same);
  const shown = verdict === "keep" ? [] : angles.filter((a) => !a.same);
  const first = open.moves.filter((m) => m.gameweek === gameweeks[0]);
  return (
    <>
      <p className="max-w-prose text-base leading-normal text-fg2">
        <b className="font-[750] text-fg">
          {verdict === "keep" ? "Keep your team." : verdict === "close" ? "Keeping your team is about as good." : first.length === 0 ? "Wait a gameweek." : `${plural(first.length, "transfer")} for Gameweek ${gameweeks[0]}.`}
        </b>{" "}
        {verdict === "keep"
          ? `No transfer within these options adds expected points over ${over}.`
          : verdict === "close"
            ? `The best plan adds only ${one(open.gain)} expected points over ${over}, less than these estimates can tell apart.`
            : first.length === 0
              ? `The plan with the most expected points over ${over} makes no transfer yet.`
              : `The plan with the most expected points over ${over} adds ${one(open.gain)}.`}
        {paid && open.paid === 0 && ` No paid transfer is worth it: none is expected to bring back more than the ${TRANSFER_HIT} points it costs.`}
      </p>
      <p className="mt-2 max-w-prose text-[15px] leading-normal text-fg2">
        If neither of you makes a transfer, you are expected to score {one(view.you)} and {them} {one(view.them)}. That would take the gap from {about(lead)} to {about(keep.lead)}.
      </p>
      {verdict !== "keep" && (
        <>
          <div className="mt-4 grid items-start gap-3 md:grid-cols-2">
            <OptionCard
              option={open}
              view={view}
              data={data}
              note={same.length > 0 ? `Every player it buys is one ${same[0].kind === "different" ? "they don't have" : "they have"}, so ${same[0].kind === "different" ? "being different" : "covering them"} costs nothing.` : `Ignores who ${them} has.`}
            />
            {shown.map((a) => (
              <OptionCard key={a.kind} option={a} view={view} data={data} note={angleNote(a, open)} />
            ))}
          </div>
          <p className="mt-4 max-w-prose text-[15px] leading-normal text-fg2">
            <b className="font-[650] text-fg">Who else has him doesn&apos;t change the expected gap.</b> {them} gets his points whatever you do, so a transfer moves the expected gap by your own gain and no more.
            It changes the risk: a player you both have cancels out, and one only you have can swing the gap either way.{" "}
            {lead < 0 ? "Behind, bigger swings can help you catch up or leave you further back." : lead > 0 ? "Ahead, smaller swings guard the lead, and make it slower to grow." : ""}
          </p>
        </>
      )}
      <ul className="mt-4 flex max-w-prose list-disc flex-col gap-1.5 pl-5 text-sm leading-normal text-subtle">
        {[...sourceLines(loaded, free), ...overLimit].map((line) => (
          <li key={line}>{line}</li>
        ))}
        <li>Both teams field the line-up and captain with the most expected points, and play no chip. {them} may be making transfers too, which FPL keeps private until the deadline.</li>
        {open.moves.some((m) => m.gameweek !== gameweeks[0]) && <li>Transfers for later gameweeks will change as the figures do: look again before each deadline.</li>}
        <li>
          Later gameweeks count a little less and the bench a tenth, as in the planner&apos;s{" "}
          <IntentLink href={TOOLS_PATHS.planner} className={PROSE_LINK_CLASS}>
            Best plan
          </IntentLink>
          . In this site&apos;s tests on past gameweeks, one move from such a plan wasn&apos;t shown to beat making no transfer; planning again every week beat never making one, and didn&apos;t beat good managers&apos; own transfers.
        </li>
      </ul>
    </>
  );
}

function Plan({ answer, them, data, lead }: Readonly<{ answer: RivalsAnswer; them: RivalTeam; data: LeagueData; lead: number }>) {
  const tools = useToolsData(data.version);
  const solve = useCatchUp();
  /** The visitor's own setting; null until he touches it. */
  const [free, setFree] = React.useState<number | null>(null);
  const [paid, setPaid] = React.useState(false);
  const [outcome, setOutcome] = React.useState<Outcome>({ status: "idle" });
  const [working, setWorking] = React.useState(false);
  const loaded = React.useRef<Loaded | null>(null);
  const latest = React.useRef(0);
  const [saved, setSaved] = React.useState(1);
  const status = React.useRef<HTMLDivElement>(null);
  React.useEffect(() => () => void latest.current++, []);

  if (tools.status === "error") {
    return (
      <div role="alert" className="mt-5 text-[15px] text-fg2">
        <p>{tools.message}</p>
        <button type="button" className="btn mt-3" onClick={tools.retry}>
          Try again
        </button>
      </div>
    );
  }
  const ready = tools.status === "ready" ? tools.data : null;
  const gameweeks = ready?.projections?.gameweeks ?? [];
  if (ready && !(gameweeks[0] > answer.gameweek)) {
    return <p className="mt-5 text-[15px] text-subtle">There are no expected points for the next gameweek yet, so there are no transfers to weigh.</p>;
  }

  const run = async (chosen: number | null, withPaid: boolean, focus: boolean) => {
    if (!ready) return;
    const request = ++latest.current;
    setWorking(true);
    let next: Outcome;
    try {
      const teams = (loaded.current ??= await load(answer, them, ready, data.example === true));
      if (request !== latest.current) return;
      setSaved(teams.state.freeTransfers);
      const state = { ...teams.state, freeTransfers: chosen ?? teams.state.freeTransfers };
      const asked = planBlock(state, ready, "allow");
      if (asked) throw new Problem(asked);
      const made = catchUpTask(state, teams.rivalSquad, ready, { lead, maxHits: withPaid ? 1 : 0 });
      if (!made.ok) throw new Problem(`This can't be worked out for these two teams. ${made.problem}`);
      const solved = await solve(made.task);
      next = { status: "done", view: catchUpView(solved, { lead, rivalSquad: teams.rivalSquad, gameweeks }), loaded: teams, free: state.freeTransfers, paid: withPaid, overLimit: overLimitLines(state, ready.byId) };
    } catch (error) {
      next = { status: "failed", message: error instanceof Problem ? error.message : FAILED };
    }
    if (request !== latest.current) return;
    setWorking(false);
    setOutcome(next);
    if (focus) requestAnimationFrame(() => status.current?.focus({ preventScroll: true }));
  };
  // The plan can buy anyone, and the example knows only its own teams' players.
  const known = ready ? { ...data, byId: ready.byId } : data;
  // Once there is an answer, a changed setting asks again.
  const again = (chosen: number | null, withPaid: boolean) => {
    if (working || outcome.status !== "idle") void run(chosen, withPaid, false);
  };

  return (
    <div className="mt-6 border-t border-row-line pt-5">
      <h4 className="text-[17px] font-[750]">Your next transfers</h4>
      <div className="mt-3 flex flex-wrap items-end gap-x-4 gap-y-3">
        <label className="flex min-w-0 flex-col gap-1.5 text-sm text-subtle">
          Free transfers
          <select
            className="field w-[9rem]!"
            value={free ?? saved}
            onChange={(e) => {
              setFree(Number(e.target.value));
              again(Number(e.target.value), paid);
            }}
          >
            {Array.from({ length: MAX_FREE_TRANSFERS + 1 }, (_, n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </select>
        </label>
        <label className="flex min-h-12 items-center gap-2.5 text-[15px]">
          <input
            type="checkbox"
            className="size-[22px] flex-none accent-brand"
            checked={paid}
            onChange={(e) => {
              setPaid(e.target.checked);
              again(free, e.target.checked);
            }}
          />
          Allow one paid transfer (−{TRANSFER_HIT})
        </label>
        <button type="button" className="btn btn-brand min-h-12! aria-disabled:opacity-60 max-sm:w-full" aria-disabled={!ready || working} onClick={() => !working && void run(free, paid, true)}>
          Find transfers
        </button>
      </div>
      <p role="status" className="mt-3 min-h-6 text-[15px] text-subtle">
        {working ? "Working it out…" : outcome.status === "idle" ? "Searches every legal transfer for the most expected points." : ""}
      </p>
      <div ref={status} tabIndex={-1} role="group" aria-label="The plan" aria-busy={working} className="scroll-mt-24 outline-none">
        {outcome.status === "failed" && (
          <p role="alert" className="text-[15px] text-danger">
            {outcome.message}
          </p>
        )}
        {outcome.status === "done" && <Result outcome={outcome} them={them.team} data={known} lead={lead} />}
      </div>
    </div>
  );
}

export function LeagueCatchUp({ answer, them, data, season }: Readonly<{ answer: RivalsAnswer; them: RivalTeam; data: LeagueData; season: DuelSeason | null }>) {
  const { you, gameweek } = answer;
  const { lead, left } = gapOf(you.total, them.total, gameweek);
  return (
    <Section
      id={CATCH_UP_ID}
      title={lead > 0 ? "Keeping your lead" : lead < 0 ? "Closing the gap" : "Getting in front"}
      note={
        data.example && (
          <>
            <span className="pill mr-2">Example</span>Two made-up teams of real players, with this site&apos;s real expected points.
          </>
        )
      }
    >
      <GapLine you={you} them={them} gameweek={gameweek} settled={season?.settled ?? null} />
      {season && <Chips you={you} them={them} season={season} name={data.season} />}
      {left > 0 && <Plan key={them.entry} answer={answer} them={them} data={data} lead={lead} />}
    </Section>
  );
}
