"use client";

import * as React from "react";
import { formatUpdatedAt } from "@/lib/fpl/transforms";
import { feedAge, type LiveState } from "@/lib/stats/live-poller";
import { UpdatedAgo } from "./updated-ago";

const STEP = 5_000;
/** Following along, but the figures are older than this: FPL isn't answering the API. */
const BEHIND_MS = 5 * 60_000;

function subscribe(onChange: () => void) {
  const timer = window.setInterval(onChange, STEP);
  return () => window.clearInterval(timer);
}
const currentStep = () => Math.floor(Date.now() / STEP) * STEP;

/** The time, moving on every five seconds. Null in the static HTML. */
const useNow = () => React.useSyncExternalStore(subscribe, currentStep, () => null);

/** "just now", "35 seconds ago", "4 minutes ago". */
export function formatAge(ms: number): string {
  const seconds = Math.floor(ms / STEP) * 5;
  if (seconds < 5) return "just now";
  if (seconds < 90) return `${seconds} seconds ago`;
  const minutes = Math.floor(ms / 60_000);
  if (minutes < 60) return `${minutes} minute${minutes === 1 ? "" : "s"} ago`;
  const hours = Math.floor(minutes / 60);
  return `${hours} hour${hours === 1 ? "" : "s"} ago`;
}

/**
 * What the page can honestly say about its figures:
 * - following: they are being kept up to date.
 * - behind: they should be, but the API or FPL isn't answering.
 * - still: nothing is on, so they aren't moving.
 */
export function useLiveAge(state: LiveState): { mode: "following" | "behind" | "still"; ago: string | null } {
  const now = useNow();
  const age = now === null ? null : feedAge(state, Math.max(now, state.receivedAt));
  const mode =
    state.status === "failing" || (state.status === "live" && age !== null && age > BEHIND_MS)
      ? "behind"
      : state.status === "live" && state.feed
        ? "following"
        : "still";
  return { mode, ago: age === null ? null : formatAge(age) };
}

/** Red on a card or the canvas; in the text's own white on the grass, where red is hard to see. */
const Dot = ({ onBand }: { onBand?: boolean }) => (
  <span aria-hidden className={`mr-2 inline-block size-2 rounded-full align-[0.1em] ${onBand ? "bg-current" : "bg-danger"}`} />
);

/** When the figures on the page are from: the feed's time, or the build's. */
export function FiguresTime({ state, builtAt }: Readonly<{ state: LiveState; builtAt: string }>) {
  const iso = state.feed ? new Date(state.feed.fetchedAt).toISOString() : builtAt;
  return <time dateTime={iso}>{formatUpdatedAt(iso)}</time>;
}

/**
 * One line on how fresh the figures are, the same height in every state. It
 * changes on its own every few seconds, so it is never announced: a screen
 * reader finds it when it gets there.
 */
export function LiveLine({ state, builtAt, onBand }: Readonly<{ state: LiveState; builtAt: string; onBand?: boolean }>) {
  const { mode, ago } = useLiveAge(state);
  return (
    <span>
      {mode === "following" ? (
        <>
          <Dot onBand={onBand} />
          Live. Updated {ago}
        </>
      ) : mode === "behind" ? (
        <>
          Live updates aren&apos;t getting through. From {state.feed ? ago : <FiguresTime state={state} builtAt={builtAt} />}
        </>
      ) : (
        <>
          Data from <FiguresTime state={state} builtAt={builtAt} /> {state.feed ? ago && `(${ago})` : <UpdatedAgo iso={builtAt} />}
        </>
      )}
    </span>
  );
}

/** The same for the live page's band, where it is the main thing: a title, the age and what to expect, in as many lines in every state. */
export function LiveFreshness({ state, builtAt }: Readonly<{ state: LiveState; builtAt: string }>) {
  const { mode, ago } = useLiveAge(state);
  const following = mode === "following";
  const time = <FiguresTime state={state} builtAt={builtAt} />;
  return (
    <>
      <h2>
        {following ? (
          <>
            <Dot onBand />
            Live, updated
          </>
        ) : (
          "Data as of"
        )}
      </h2>
      <p className="mt-1">
        <span className="block text-[22px] font-extrabold tracking-[-0.03em]">{following ? ago : time}</span>
        <span className="block min-h-[1.4em]">{following ? time : state.feed ? ago : <UpdatedAgo iso={builtAt} />}</span>
      </p>
      <p className="mt-2 opacity-85">
        {mode === "behind"
          ? "Live updates aren't getting through right now, so these are the last figures we have. The page keeps trying."
          : "While matches are on, scores and points here update by themselves about once a minute. No need to reload."}
      </p>
    </>
  );
}
