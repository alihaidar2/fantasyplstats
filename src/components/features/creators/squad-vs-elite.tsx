"use client";

// "Your squad against these managers" on the Elite teams page. Nothing loads
// until the visitor asks: then the planner's player data is fetched (the same
// static file the planner uses) and their saved squad is compared in the
// browser. FPL is never called.

import * as React from "react";
import Link from "next/link";
import { Shirt } from "@/components/common/shirt";
import { PROSE_LINK_CLASS } from "@/components/common/styles";
import { readSavedPlan, savedPlanFromOtherSeason } from "@/components/features/tools/planner-storage";
import { useToolsData } from "@/components/features/tools/use-tools-data";
import { playerPath } from "@/lib/site";
import { compareWithElite, type ComparedPlayer, type EliteOwnership } from "@/lib/stats/squad-vs-elite";
import { decodePlannerState, resultingSquad, TOOLS_PATHS, type ToolsData } from "@/lib/stats/tools";
import "./creators.css";

/** The `pos-*` class by FPL position id (1 goalkeeper to 4 forward). */
const POS_CLASS = ["", "pos-gk", "pos-def", "pos-mid", "pos-fwd"];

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
                  {p.owned}
                  <small>of {of}</small>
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

function Comparison({ data, elite }: { data: ToolsData; elite: EliteOwnership }) {
  // Mounted only in the browser, once the data has loaded, so reading storage here can't cause a hydration mismatch.
  const [plan] = React.useState(() => decodePlannerState(readSavedPlan(data.season), data.byId).state);
  const squad = resultingSquad(plan);
  if (squad.length === 0) {
    return (
      <p className="text-base text-fg2">
        {savedPlanFromOtherSeason(data.season)
          ? "The squad saved in this browser is from another season, when its player ids meant other players."
          : "No squad is saved in this browser yet."}{" "}
        <Link href={TOOLS_PATHS.planner} className={PROSE_LINK_CLASS}>
          Build yours in the squad planner
        </Link>
        , then come back.
      </p>
    );
  }
  const result = compareWithElite(squad, plan.captain, elite);
  const name = (id: number) => data.byId.get(id)?.name ?? `Player ${id}`;
  return (
    <>
      <p className="text-base text-fg2">
        {result.shared.length} of your {result.squad} players are in most of these teams.
        {result.captain && (
          <>
            {" "}
            Your captain, {name(result.captain.id)}, has the armband in {result.captain.captained} of {elite.managers}.
          </>
        )}
        {result.theirCaptain && (
          <>
            {" "}
            Their most-captained player is {name(result.theirCaptain.id)} ({result.theirCaptain.captained} of {elite.managers}).
          </>
        )}
      </p>
      <div className="cr-three mt-4">
        <PlayerList title="They have, you don't" note="In most of their teams, not in yours." players={result.missing} data={data} of={elite.managers} />
        <PlayerList title="You have, they don't" note="At most one of them owns these." players={result.alone} data={data} of={elite.managers} />
        <PlayerList title="In common" note="Yours, and in most of their teams." players={result.shared} data={data} of={elite.managers} />
      </div>
      <p className="cr-note mt-4">
        From the squad saved in this browser by the{" "}
        <Link href={TOOLS_PATHS.planner} className={PROSE_LINK_CLASS}>
          squad planner
        </Link>
        . Nothing is sent anywhere.
      </p>
    </>
  );
}

function Loader({ version, elite }: { version: string; elite: EliteOwnership }) {
  const state = useToolsData(version);
  if (state.status === "loading") {
    return (
      <p role="status" className="cr-note">
        Loading player data…
      </p>
    );
  }
  if (state.status === "error") {
    return (
      <div role="alert" className="text-base text-fg2">
        <p>{state.message}</p>
        <button type="button" onClick={state.retry} className="btn mt-2">
          Try again
        </button>
      </div>
    );
  }
  return <Comparison data={state.data} elite={elite} />;
}

export default function SquadVsElite({ version, elite }: Readonly<{ version: string; elite: EliteOwnership }>) {
  const [open, setOpen] = React.useState(false);
  return (
    <section aria-labelledby="your-squad" className="cr-sec">
      <header>
        <h2 id="your-squad" className="sec-title">
          Your squad against these {elite.managers}
        </h2>
      </header>
      <div className="panel cr-card">
        {open ? (
          <Loader version={version} elite={elite} />
        ) : (
          <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-4">
            <p className="max-w-prose text-base text-fg2">
              See who they own that you don&apos;t, and where you&apos;ve gone your own way, using the squad saved in your
              squad planner.
            </p>
            <button type="button" onClick={() => setOpen(true)} className="btn btn-brand max-md:w-full">
              Compare my squad
            </button>
          </div>
        )}
      </div>
    </section>
  );
}
