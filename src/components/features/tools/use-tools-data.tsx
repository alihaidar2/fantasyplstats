"use client";

import * as React from "react";
import { decodeToolsData, TOOLS_DATA_PATH, type ToolsData } from "@/lib/stats/tools";
import { createVersionedRequest, stateForVersion, type Versioned } from "@/lib/stats/versioned-request";

export type ToolsDataState =
  { status: "loading" } | { status: "error"; message: string } | { status: "ready"; data: ToolsData };

/**
 * One request per data version, shared by every component that asks.
 *
 * The file is accepted even when its own `generatedAt` differs from the
 * version asked for. The host ignores the `?v=` query, so a tab opened before
 * a deploy that asks for its build's version is handed the newer build's file
 * (and a CDN mid-deploy can do the reverse). The file is complete on its own
 * (players, prices, fixtures and season), so the tools still work on it;
 * rejecting it would break them in every open tab on each deploy until a
 * reload. It stays filed under the version that was asked for, so a page from
 * another build never reuses it and fetches its own.
 */
const toolsData = createVersionedRequest<ToolsData>((version) =>
  fetch(`${TOOLS_DATA_PATH}?v=${encodeURIComponent(version)}`)
    .then((res) => {
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return res.json();
    })
    .then(decodeToolsData),
);

const LOADING: ToolsDataState = { status: "loading" };

/**
 * The tools' player and fixture data, fetched from the static data file the
 * build writes. `version` is the build's snapshot time: it keys the URL and
 * the shared request, so a page from one build never shows data that was
 * requested for another.
 */
export function useToolsData(version: string): ToolsDataState & { retry: () => void } {
  // The result is stored with the version it was asked for: after `version`
  // changes, an older result reads as loading until the new one arrives.
  const [stored, setStored] = React.useState<Versioned<ToolsDataState>>();
  const [attempt, setAttempt] = React.useState(0);

  React.useEffect(() => {
    let live = true;
    toolsData.load(version).then(
      (data) => live && setStored({ version, state: { status: "ready", data } }),
      () =>
        live &&
        setStored({
          version,
          state: { status: "error", message: "Couldn't load the player data. Check your connection and try again." },
        }),
    );
    return () => {
      live = false;
    };
  }, [version, attempt]);

  const retry = React.useCallback(() => {
    setStored(undefined);
    setAttempt((n) => n + 1);
  }, []);

  return { ...stateForVersion(stored, version, LOADING), retry };
}

export function ToolsDataStatus({ state }: Readonly<{ state: ToolsDataState & { retry: () => void } }>) {
  if (state.status === "ready") return null;
  if (state.status === "loading") {
    return (
      <p role="status" className="py-12 text-center text-sm text-gray-600 dark:text-gray-400">
        Loading player data…
      </p>
    );
  }
  return (
    <div role="alert" className="py-12 text-center text-sm text-gray-700 dark:text-gray-300">
      <p>{state.message}</p>
      <button
        type="button"
        onClick={state.retry}
        className="mt-3 rounded-md border border-emerald-600 px-3 py-1.5 font-medium text-emerald-700 hover:bg-emerald-50 dark:text-emerald-300 dark:hover:bg-emerald-900/30"
      >
        Try again
      </button>
    </div>
  );
}
