"use client";

// The comparison itself: the visitor's saved squad beside what a group of
// managers owns, and the planner's own team import for a visitor without one
// (or with an old one). Fetched when they ask for it (squad-vs-elite.tsx).

import * as React from "react";
import Link from "next/link";
import { Shirt } from "@/components/common/shirt";
import { PROSE_LINK_CLASS } from "@/components/common/styles";
import { savedLine } from "@/components/features/squad/squad-words";
import { useSavedPlan } from "@/components/features/squad/use-saved-plan";
import { nextSavedPlan, putPlan, type SavedPlan } from "@/components/features/tools/planner-storage";
import { TeamImport } from "@/components/features/tools/team-import";
import { useToolsData } from "@/components/features/tools/use-tools-data";
import { playerPath } from "@/lib/site";
import { compareWithElite, rarelyOwned, type ComparedPlayer } from "@/lib/stats/squad-vs-elite";
import { fieldedTeam, type TeamAnswer } from "@/lib/stats/team-import";
import { decodePlannerState, encodePlannerState, resultingSquad, SQUAD_SIZE, TOOLS_PATHS, type PlannerState, type ToolsData } from "@/lib/stats/tools";
import type { ComparisonGroup, SquadVsEliteProps } from "./squad-vs-elite";

/** The `pos-*` class by FPL position id (1 goalkeeper to 4 forward). */
const POS_CLASS = ["", "pos-gk", "pos-def", "pos-mid", "pos-fwd"];
/** Up to this many managers are counted one by one ("12 of 28"); a bigger group is a share. */
const COUNTED = 100;

function PlayerList({ title, note, players, data, of }: { title: string; note: string; players: ComparedPlayer[]; data: ToolsData; of: number }) {
  return (
    <div className="well min-w-0 p-4">
      <h3 className="kicker">{title}</h3>
      <p className="cr-note">{note}</p>
      {players.length ? (
        <ul className="cr-rows">
          {players.map((p) => {
            const player = data.byId.get(p.id);
            return (
              <li key={p.id} className={player ? POS_CLASS[player.position] : undefined}>
                <span className="shirt-tile">
                  <Shirt club={player?.team ?? ""} />
                </span>
                <span>
                  {player ? (
                    <Link href={playerPath(player)} prefetch={false}>
                      {player.name}
                    </Link>
                  ) : (
                    `Player ${p.id}`
                  )}{" "}
                  <small>{player?.team}</small>
                </span>
                <span>
                  {of <= COUNTED ? p.owned : p.share === 0 ? "<1%" : `${p.share}%`}
                  <small>{of <= COUNTED ? `of ${of}` : "own him"}</small>
                </span>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="cr-note mt-2">None.</p>
      )}
    </div>
  );
}

function Against({ squad, captain, data, group }: { squad: number[]; captain: number | null; data: ToolsData; group: ComparisonGroup }) {
  const { ownership, whose } = group;
  const { managers } = ownership;
  const result = compareWithElite(squad, captain, ownership);
  const name = (id: number) => data.byId.get(id)?.name ?? `Player ${id}`;
  const share = (n: number) => (managers <= COUNTED ? `${n} of ${managers}` : `${n > 0 && n / managers < 0.005 ? "under 1" : Math.round((n / managers) * 100)}% of them`);
  const rare = rarelyOwned(managers);
  return (
    <>
      <p className="text-base text-fg2">
        {result.shared.length} of your {result.squad} players are in most of {whose}.
        {result.captain && (
          <>
            {" "}
            Your captain, {name(result.captain.id)}, has the armband in {share(result.captain.captained)}.
          </>
        )}
        {result.theirCaptain && (
          <>
            {" "}
            Their most-captained player is {name(result.theirCaptain.id)} ({share(result.theirCaptain.captained)}).
          </>
        )}
      </p>
      <div className="cr-three mt-4">
        <PlayerList title="They have, you don't" note="In most of their teams, not in yours." players={result.missing} data={data} of={managers} />
        <PlayerList
          title="You have, they don't"
          note={managers <= COUNTED ? `At most ${rare === 1 ? "one of them owns" : `${rare} of them own`} these.` : "Hardly any of them own these: 3% at most."}
          players={result.alone}
          data={data}
          of={managers}
        />
        <PlayerList title="In common" note="Yours, and in most of their teams." players={result.shared} data={data} of={managers} />
      </div>
    </>
  );
}

const planner = (text: string) => (
  <Link href={TOOLS_PATHS.planner} className={PROSE_LINK_CLASS}>
    {text}
  </Link>
);

function Comparison({ data, season, deadlines, groups }: { data: ToolsData } & Omit<SquadVsEliteProps, "title" | "version">) {
  const stored = useSavedPlan(season);
  // A squad this browser wouldn't keep (storage blocked) still counts until the page is left.
  const [held, setHeld] = React.useState<SavedPlan | null>(null);
  const [undo, setUndo] = React.useState<{ plan: SavedPlan | null; team: string } | null>(null);
  const [undone, setUndone] = React.useState(0);
  const [groupId, setGroupId] = React.useState(groups[0].id);
  const [now] = React.useState(() => Date.now());
  const saved = held ?? stored.saved;
  const otherSeason = saved !== null && saved.search !== "" && saved.season !== season;
  const { state: plan, dropped } = React.useMemo(() => decodePlannerState(otherSeason ? "" : (saved?.search ?? ""), data.byId), [saved, otherSeason, data]);
  const squad = resultingSquad(plan);
  const group = groups.find((g) => g.id === groupId) ?? groups[0];

  const keep = (next: SavedPlan | null) => setHeld(putPlan(next) ? null : next);
  const onImport = (next: PlannerState, team: string, answer: TeamAnswer) => {
    setUndo({ plan: saved, team });
    const players = next.squad.map((id) => [id, data.byId.get(id)?.price ?? 0] as const);
    keep(nextSavedPlan(saved, { season, search: encodePlannerState(next, season), players, team: fieldedTeam(answer) }, new Date().toISOString()));
  };

  const box = React.useRef<HTMLDivElement>(null);
  const takeBack = () => {
    if (!undo) return;
    keep(undo.plan);
    setUndo(null);
    setUndone((n) => n + 1);
    // The button is gone, and so is what the import said: start again from the top of the card.
    box.current?.focus();
  };

  return (
    <div ref={box} tabIndex={-1} className="flex flex-col gap-5 outline-none">
      {squad.length === 0 && (
        <p className="text-base text-fg2">
          {otherSeason ? "The squad saved in this browser is from another season, when its player ids meant other players." : "No squad is saved in this browser yet."} Load
          yours here, or {planner("build it in the squad planner")} and come back.
        </p>
      )}
      <TeamImport key={undone} season={season} players={data.byId} plan={plan} onImport={onImport} place="page" />
      {squad.length > 0 && (
        <div>
          {undo?.plan && undo.plan.search !== "" && (
            <p className="mb-4 text-[15px] text-fg2">
              {undo.team} took the place of the squad you had saved.{" "}
              <button type="button" className="more" onClick={takeBack}>
                Undo
              </button>
            </p>
          )}
          {groups.length > 1 && (
            <div className="seg mb-4" role="group" aria-label="Compare with">
              {groups.map((g) => (
                <button key={g.id} type="button" aria-pressed={g.id === group.id} onClick={() => setGroupId(g.id)}>
                  {g.name}
                </button>
              ))}
            </div>
          )}
          <Against squad={squad} captain={plan.captain} data={data} group={group} />
          <p className="cr-note mt-4">
            {savedLine(saved?.at, deadlines, now)}
            {dropped > 0 && ` ${dropped === 1 ? "One player in it isn't" : `${dropped} players in it aren't`} in this season's data and ${dropped === 1 ? "is" : "are"} left out.`}
            {squad.length < SQUAD_SIZE && ` It has ${squad.length} of ${SQUAD_SIZE} players.`} The comparison is with their teams at the Gameweek {group.ownership.gameweek}{" "}
            deadline. You can change your squad in the {planner("squad planner")}.
          </p>
          {held && <p className="cr-note mt-2">This browser isn&apos;t letting the site keep anything, so your squad is forgotten when you leave the page.</p>}
        </div>
      )}
    </div>
  );
}

export function SquadComparison({ version, ...props }: Readonly<Omit<SquadVsEliteProps, "title">>) {
  const state = useToolsData(version);
  // The page's ids are this build's season's: a newer build's file may be from the next one.
  if (state.status === "ready" && state.data.season !== props.season) {
    return <p className="text-base text-fg2">This page is from an earlier season. Reload it to compare your squad.</p>;
  }
  if (state.status === "ready") return <Comparison data={state.data} {...props} />;
  if (state.status === "loading") {
    return (
      <p role="status" className="cr-note">
        Loading player data…
      </p>
    );
  }
  return (
    <div role="alert" className="text-base text-fg2">
      <p>{state.message}</p>
      <button type="button" onClick={state.retry} className="btn mt-2">
        Try again
      </button>
    </div>
  );
}
