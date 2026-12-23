"use client";

// "Your squad against these managers" on the Elite teams page. Nothing loads
// until the visitor asks: then the planner's player data is fetched (the same
// static file the planner uses) and their saved squad is compared in the
// browser. FPL is never called.

import * as React from "react";
import Link from "next/link";
import { PROSE_LINK_CLASS } from "@/components/common/styles";
import { readSavedPlan } from "@/components/features/tools/planner-storage";
import { useToolsData } from "@/components/features/tools/use-tools-data";
import { playerPath } from "@/lib/site";
import { compareWithElite, type ComparedPlayer, type EliteOwnership } from "@/lib/stats/squad-vs-elite";
import { decodePlannerState, resultingSquad, TOOLS_PATHS, type ToolsData } from "@/lib/stats/tools";

function PlayerList({ title, note, players, data, of }: { title: string; note: string; players: ComparedPlayer[]; data: ToolsData; of: number }) {
  return (
    <div className="min-w-0 flex-[1_1_240px]">
      <h3 className="font-mono text-[11px] text-subtle uppercase">{title}</h3>
      <p className="mt-1 text-xs text-subtle">{note}</p>
      {players.length ? (
        <dl className="stats mt-2">
          {players.map((p) => {
            const player = data.byId.get(p.id);
            return (
              <div key={p.id}>
                <dt className="min-w-0 truncate">
                  <Link href={playerPath(p.id)} prefetch={false} className="text-fg hover:underline">
                    {player?.name ?? `Player ${p.id}`}
                  </Link>{" "}
                  <span className="font-mono text-[11px] text-subtle">{player?.team}</span>
                </dt>
                <dd className="flex-none">
                  {p.owned} of {of}
                </dd>
              </div>
            );
          })}
        </dl>
      ) : (
        <p className="mt-2 text-sm text-subtle">None.</p>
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
      <p className="mt-3 text-sm text-fg2">
        No squad is saved in this browser yet.{" "}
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
      <p className="mt-3 text-sm text-fg2">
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
      <div className="mt-4 flex flex-wrap gap-x-6 gap-y-5">
        <PlayerList title="They have, you don't" note="In most of their teams, not in yours." players={result.missing} data={data} of={elite.managers} />
        <PlayerList title="You have, they don't" note="At most one of them owns these." players={result.alone} data={data} of={elite.managers} />
        <PlayerList title="In common" note="Yours, and in most of their teams." players={result.shared} data={data} of={elite.managers} />
      </div>
      <p className="mt-4 text-xs text-subtle">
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
      <p role="status" className="mt-3 text-sm text-subtle">
        Loading player data…
      </p>
    );
  }
  if (state.status === "error") {
    return (
      <div role="alert" className="mt-3 text-sm text-fg2">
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
    <section aria-labelledby="your-squad" className="panel p-4 md:p-5">
      <h2 id="your-squad" className="kicker">
        Your squad against these {elite.managers}
      </h2>
      {open ? (
        <Loader version={version} elite={elite} />
      ) : (
        <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2">
          <p className="max-w-prose text-sm text-fg2">
            See who they own that you don&apos;t, and where you&apos;ve gone your own way, using the squad saved in your
            squad planner.
          </p>
          <button type="button" onClick={() => setOpen(true)} className="btn btn-brand">
            Compare my squad
          </button>
        </div>
      )}
    </section>
  );
}
