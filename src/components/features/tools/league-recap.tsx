"use client";

// The hub's Recap part: a settled gameweek of the league in a few lines, to
// copy into a group chat or send with the phone's own share sheet. The lines
// are worked out in the browser (league-recap.ts); nothing is stored or sent
// anywhere unless the visitor does it.

import * as React from "react";
import { useLive } from "@/components/features/live/use-live";
import { absoluteUrl, PATHS } from "@/lib/site";
import { projectedPoints } from "@/lib/stats/live";
import { knowsLeaders, leagueRecap, recapArmbands, recapScope, recapText, wholeLeague, type RecapLineId } from "@/lib/stats/league-recap";
import type { RivalsAnswer } from "@/lib/stats/rivals";
import type { SeasonTeam } from "./league-season";
import { EMPTY, nameOf, Section, type LeagueData } from "./league-ui";
import styles from "./rivals.module.css";

/** The feed the League part shows: asked for once, and kept when it already has been. */
const FOLLOW = { kickoffs: [], always: true };
const NOTHING = { kickoffs: [] };

const never = () => () => {};
const canShare = () => typeof navigator.share === "function";

export function LeagueRecap({
  teams,
  from,
  settled,
  answer,
  data,
}: Readonly<{ teams: readonly SeasonTeam[]; from: number; settled: number; answer: RivalsAnswer; data: LeagueData }>) {
  const select = React.useId();
  const [chosen, setChosen] = React.useState<number | null>(null);
  const [left, setLeft] = React.useState<ReadonlySet<RecapLineId>>(new Set());
  const [copied, setCopied] = React.useState<string | null>(null);
  const [failed, setFailed] = React.useState(false);
  const byHand = React.useRef<HTMLTextAreaElement>(null);
  const sharing = React.useSyncExternalStore(never, canShare, () => false);

  const gameweek = chosen !== null && chosen <= settled ? chosen : settled;
  // The hub has everyone's picks for one gameweek only, so its captains are the only ones known.
  const hasPicks = gameweek === answer.gameweek;
  const live = useLive(data.points || !hasPicks ? NOTHING : FOLLOW, data.season);
  const scores = React.useMemo(
    () => data.points ?? (live.data?.live.gameweek === answer.gameweek ? projectedPoints(live.data) : null),
    [data.points, live.data, answer.gameweek],
  );
  const armbands = React.useMemo(() => (hasPicks && scores ? recapArmbands(answer, teams, scores) : null), [hasPicks, scores, answer, teams]);
  const { lines, scope } = React.useMemo(
    () => ({
      lines: settled < from ? [] : leagueRecap({ teams, from, gameweek, armbands, playerName: (id) => nameOf(data, id), leaders: knowsLeaders(answer, teams, gameweek), whole: wholeLeague(answer, teams) }),
      scope: recapScope(answer, teams),
    }),
    [teams, from, settled, gameweek, armbands, data, answer],
  );

  const waiting = answer.gameweek > settled ? `Gameweek ${answer.gameweek}'s recap comes when FPL has confirmed its points.` : "";
  if (settled < from) {
    return (
      <Section id="league-recap" title="The weekly recap">
        <p className={EMPTY}>No gameweek is final yet. {waiting}</p>
      </Section>
    );
  }

  const sending = lines.filter((l) => !left.has(l.id));
  const text = recapText({ league: answer.league.name, gameweek, scope, lines: sending, url: absoluteUrl(PATHS.rivals) });
  const loading = hasPicks && !scores && live.status !== "failing" && live.data === null;
  const captains = !hasPicks
    ? `Captains are left out: the hub has everyone's team for Gameweek ${answer.gameweek} only.`
    : armbands
      ? "A captain's points are his own, before they were doubled."
      : loading
        ? "Loading the captains' points…"
        : scores
          ? "Captains are left out for now: FPL's figures for this gameweek don't agree with each other yet."
          : "Captains are left out: their points can't be read right now.";

  const copyByHand = () => {
    setFailed(true);
    // Once the box is there.
    requestAnimationFrame(() => {
      byHand.current?.focus();
      byHand.current?.select();
    });
  };
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(text);
      setFailed(false);
    } catch {
      copyByHand();
    }
  };
  const share = async () => {
    try {
      await navigator.share({ text });
    } catch (error) {
      // Closing the share sheet is a choice, not a failure.
      if (!(error instanceof DOMException && error.name === "AbortError")) copyByHand();
    }
  };
  const toggle = (id: RecapLineId) =>
    setLeft((now) => {
      const next = new Set(now);
      if (!next.delete(id)) next.add(id);
      return next;
    });

  return (
    <Section
      id="league-recap"
      title={`Gameweek ${gameweek} recap`}
      note={
        <>
          {waiting && `${waiting} `}Made for your group chat: untick what you don&apos;t want, then copy it. Scores are after hits. {captains}
        </>
      }
    >
      {settled > from && (
        <div className="mb-4 flex flex-wrap items-center gap-x-4 gap-y-2">
          <label htmlFor={select} className="text-[15px] font-[650]">
            Gameweek
          </label>
          <select id={select} className="field max-w-[14rem] flex-1" value={gameweek} onChange={(e) => setChosen(Number(e.target.value))}>
            {Array.from({ length: settled - from + 1 }, (_, i) => settled - i).map((gw) => (
              <option key={gw} value={gw}>
                Gameweek {gw}
              </option>
            ))}
          </select>
        </div>
      )}
      {lines.length === 0 ? (
        <p className={EMPTY}>Fewer than two of these teams played Gameweek {gameweek}, so there is nothing to compare.</p>
      ) : (
        <>
          {scope && <p className="mb-3 text-[15px] text-fg2">{scope}.</p>}
          <ul aria-label="Lines in the recap">
            {lines.map((line) => (
              <li key={line.id}>
                <label className={styles.recapLine}>
                  <input type="checkbox" checked={!left.has(line.id)} onChange={() => toggle(line.id)} />
                  <span aria-hidden className="text-xl leading-6">
                    {line.emoji}
                  </span>
                  <span className={styles.recapText}>
                    <span className="text-subtle">{line.label} </span>
                    <span className="font-[650]">{line.text}</span>
                  </span>
                </label>
              </li>
            ))}
          </ul>
          <div className="mt-4 flex flex-wrap items-center gap-2.5">
            <button type="button" className="btn btn-brand disabled:opacity-60 max-sm:flex-1" disabled={sending.length === 0} onClick={() => void copy()}>
              Copy recap
            </button>
            {sharing && (
              <button type="button" className="btn disabled:opacity-60 max-sm:flex-1" disabled={sending.length === 0} onClick={() => void share()}>
                Share…
              </button>
            )}
            <p role="status" className="text-[15px] text-fg2 max-sm:w-full">
              {sending.length === 0
                ? "Tick at least one line."
                : failed
                  ? "Your browser didn't allow that. The recap is selected below: copy it from there."
                  : copied === text
                    ? "Copied. Paste it into your chat."
                    : ""}
            </p>
          </div>
          {failed && sending.length > 0 && (
            <textarea
              ref={byHand}
              readOnly
              aria-label="The recap as text"
              value={text}
              rows={Math.min(16, sending.length + 5)}
              onFocus={(e) => e.currentTarget.select()}
              className="field mt-3 h-auto! max-w-prose resize-y py-3 leading-normal font-normal!"
            />
          )}
        </>
      )}
    </Section>
  );
}
