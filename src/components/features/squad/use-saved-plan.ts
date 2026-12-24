"use client";

import * as React from "react";
import { onSavedPlan, parseSavedPlan, savedPlanText, squadState, type SavedPlan, type SquadState } from "@/components/features/tools/planner-storage";

const onServer = () => undefined;

/**
 * The squad saved in this browser, kept up to date, and what state it is in.
 * `state` is undefined in the static HTML and while hydrating (not known yet),
 * null with no squad. Keeps data-squad on <html> in step (squadScript sets it
 * before the first paint, but not when the page is reached by a link).
 */
export function useSavedPlan(season: string): { saved: SavedPlan | null; state: SquadState | null | undefined } {
  const text = React.useSyncExternalStore<string | null | undefined>(onSavedPlan, savedPlanText, onServer);
  const saved = React.useMemo(() => (text === undefined ? null : parseSavedPlan(text)), [text]);
  const state = text === undefined ? undefined : squadState(saved, season);
  React.useLayoutEffect(() => {
    if (state === undefined) return;
    const { dataset } = document.documentElement;
    if (state) dataset.squad = state;
    else delete dataset.squad;
  }, [state]);
  return { saved, state };
}

/** A part of the page fetched only when it is `wanted`. `retry` asks again after a failure. */
export function useChunk<T>(load: () => Promise<T>, wanted: boolean): { chunk: T | null; failed: boolean; retry: () => void } {
  const [chunk, setChunk] = React.useState<{ value: T } | null>(null);
  const [failed, setFailed] = React.useState(false);
  const needed = wanted && !failed && chunk === null;
  React.useEffect(() => {
    if (!needed) return;
    let here = true;
    load().then(
      (value) => here && setChunk({ value }),
      () => here && setFailed(true),
    );
    return () => {
      here = false;
    };
  }, [needed, load]);
  return { chunk: chunk?.value ?? null, failed, retry: () => setFailed(false) };
}
