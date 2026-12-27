"use client";

// The Mini-league hub once a league is chosen: its key figures and six parts,
// one shown at a time. The comparison is there at once; the parts that need
// every team's season say so until it arrives. The example is the same
// component with made-up answers.

import * as React from "react";
import { CHIP_RULES_SEASON } from "@/lib/creators/chips";
import { nextRival } from "@/lib/stats/head-to-head";
import { decodeHistories, type LeagueHistoryAnswer } from "@/lib/stats/league-history";
import type { LiveFeed } from "@/lib/stats/live-feed";
import { API_ERRORS, compareRivals, leagueTrimmed, MAX_TEAMS, type ApiErrorCode, type RivalsAnswer } from "@/lib/stats/rivals";
import { LeagueChips } from "./league-chips";
import { LeagueDuel } from "./league-duel";
import { LeagueLive, useHubLive } from "./league-live";
import { LeaguePlayers } from "./league-players";
import { LeagueRecap } from "./league-recap";
import { LeagueSeason, type SeasonTeam } from "./league-season";
import { LeagueTable } from "./league-table";
import { nameOf, number, plural, STACK, type LeagueData } from "./league-ui";
import styles from "./rivals.module.css";

export type HistoryState = { status: "loading" } | { status: "error"; error: ApiErrorCode } | { status: "ready"; data: LeagueHistoryAnswer };

const PARTS = [
  { id: "league", label: "League" },
  { id: "head-to-head", label: "Head to head", short: "Rival" },
  { id: "season", label: "Season" },
  { id: "recap", label: "Recap" },
  { id: "chips", label: "Chips" },
  { id: "players", label: "Players" },
] as const;
type PartId = (typeof PARTS)[number]["id"];

const isPart = (id: string): id is PartId => PARTS.some((p) => p.id === id);
const hashPart = () => {
  const id = window.location.hash.slice(1);
  return isPart(id) ? id : null;
};
const onHash = (run: () => void) => {
  window.addEventListener("hashchange", run);
  return () => window.removeEventListener("hashchange", run);
};

/** Tabs in the WAI-ARIA pattern: the arrow keys, Home and End move between them and select. */
function Tabs({ parts, selected, onSelect, panel }: Readonly<{ parts: readonly (typeof PARTS)[number][]; selected: PartId; onSelect: (id: PartId) => void; panel: string }>) {
  const list = React.useRef<HTMLDivElement>(null);
  const onKeyDown = (event: React.KeyboardEvent, index: number) => {
    const to = { ArrowRight: (index + 1) % parts.length, ArrowLeft: (index - 1 + parts.length) % parts.length, Home: 0, End: parts.length - 1 }[event.key];
    if (to === undefined) return;
    event.preventDefault();
    onSelect(parts[to].id);
    (list.current?.children[to] as HTMLElement | undefined)?.focus();
  };
  return (
    <div ref={list} role="tablist" aria-label="Parts of the hub" className={`seg seg-page self-start max-sm:self-stretch ${styles.tabs}`}>
      {parts.map((p, i) => (
        <button
          key={p.id}
          type="button"
          role="tab"
          id={`tab-${p.id}`}
          aria-selected={p.id === selected}
          aria-controls={panel}
          tabIndex={p.id === selected ? 0 : -1}
          onClick={() => onSelect(p.id)}
          onKeyDown={(event) => onKeyDown(event, i)}
        >
          {"short" in p ? (
            <>
              <span className="max-sm:hidden">{p.label}</span>
              <span className="sm:hidden">{p.short}</span>
            </>
          ) : (
            p.label
          )}
        </button>
      ))}
    </div>
  );
}

/** "Try again" goes away with its own press, so the keyboard waits on the open part, where the answer will be. */
function fromPanel(event: React.MouseEvent, retry: () => void) {
  event.currentTarget.closest<HTMLElement>("[role=tabpanel]")?.focus({ preventScroll: true });
  retry();
}

/** What was compared, and what was left out. */
function scope(answer: RivalsAnswer): string {
  const { league, rivals, missing } = answer;
  const compared = rivals.length + missing;
  const trimmed = leagueTrimmed(answer);
  return [
    trimmed
      ? `The ${compared} teams nearest you in the table${league.size ? `, of ${number(league.size)} in the league` : ""}: at most ${MAX_TEAMS} are compared, you included.`
      : `You and ${rivals.length === 1 && missing === 0 ? "the only other team" : `all ${plural(compared, "rival")}`} in the league.`,
    missing > 0 ? `${missing === 1 ? "One rival's team" : `${missing} rivals' teams`} couldn't be read, so ${missing === 1 ? "it isn't" : "they aren't"} counted.` : "",
  ]
    .filter(Boolean)
    .join(" ");
}

const NO_KICKOFFS: readonly number[] = [];

/** After a deadline the teams are read again this soon, then this often, this many times: an hour and a half in all. */
const REREAD_FIRST_MS = 5_000;
const REREAD_MS = 2 * 60_000;
const REREAD_TRIES = 45;

export function LeagueHub({
  answer,
  history,
  data,
  settled,
  kickoffs = NO_KICKOFFS,
  rival: wanted,
  onRival,
  onRetryHistory,
  onMoved,
  example = false,
  liveExample,
}: Readonly<{
  answer: RivalsAnswer;
  history: HistoryState;
  data: LeagueData;
  /** The newest gameweek whose points are final, as this build knew it. */
  settled: number;
  /** The kick-offs still to come when the page was built (openKickoffs). */
  kickoffs?: readonly number[];
  /** The rival chosen before; anyone not in the league any more is ignored. */
  rival: number | null;
  onRival: (entry: number) => void;
  onRetryHistory?: () => void;
  /** Reads the teams again, quietly: asked for when the live feed is on a later gameweek than they are. */
  onMoved?: () => void;
  example?: boolean;
  /** The example's made-up gameweek in play, in place of the live feed. */
  liveExample?: LiveFeed | null;
}>) {
  const comparison = React.useMemo(() => compareRivals(answer), [answer]);
  const rival = answer.rivals.some((r) => r.entry === wanted) ? wanted : nextRival(answer.you, answer.rivals);
  const parts = PARTS.filter((p) => p.id !== "chips" || data.season === CHIP_RULES_SEASON);

  // The part is in the address, so a link or a reload opens the same one.
  const linked = React.useSyncExternalStore(onHash, hashPart, () => null) ?? "league";
  const part = parts.some((p) => p.id === linked) ? linked : "league";
  // Replacing the address fires no event: draw again to read it.
  const [, redraw] = React.useReducer((n: number) => n + 1, 0);
  const show = (id: PartId) => {
    window.history.replaceState(window.history.state, "", `#${id}`);
    redraw();
  };
  const tabs = React.useRef<HTMLDivElement>(null);
  const panel = React.useRef<HTMLDivElement>(null);
  const compare = (entry: number) => {
    onRival(entry);
    show("head-to-head");
    // From far down the table to the top of another part: take the reader and the keyboard there.
    panel.current?.focus({ preventScroll: true });
    tabs.current?.scrollIntoView({ block: "start" });
  };

  const seasons = React.useMemo(() => {
    if (history.status !== "ready") return null;
    const byEntry = decodeHistories(history.data);
    const teams = [answer.you, ...answer.rivals]
      .flatMap((t): SeasonTeam[] => {
        const found = byEntry.get(t.entry);
        return found ? [{ entry: t.entry, team: t.team, rank: t.rank, yours: t === answer.you, history: found }] : [];
      })
      .sort((a, b) => a.rank - b.rank || Number(b.yours) - Number(a.yours));
    return { teams, from: history.data.from, gameweek: history.data.gameweek, settled: Math.min(settled, history.data.gameweek), missing: answer.rivals.length + 1 - teams.length };
  }, [history, answer, settled]);

  // The gameweek as it is being played: above everything during it, in the League part otherwise.
  const live = useHubLive(answer, data, seasons, kickoffs, liveExample);
  const liveNow = <LeagueLive live={live} answer={answer} data={data} seasonStatus={history.status} example={example} rereads={Boolean(onMoved)} />;

  // A deadline has passed since these teams were read: FPL shows the new ones a while later, so ask again now and then.
  const moved = live.status === "moved";
  React.useEffect(() => {
    if (!moved || !onMoved) return;
    let tries = 0;
    let timer = window.setTimeout(function again() {
      if (document.visibilityState === "visible") {
        tries++;
        onMoved();
      }
      if (tries < REREAD_TRIES) timer = window.setTimeout(again, REREAD_MS);
    }, REREAD_FIRST_MS);
    return () => window.clearTimeout(timer);
  }, [moved, onMoved]);

  const captain = comparison.captains.find((c) => c.yours);
  const threat = comparison.theyHave[0];
  const figures = [
    { label: "Your place", value: number(answer.you.rank), note: `${number(answer.you.total)} points` },
    { label: "Your differentials", value: String(comparison.youHave.length), note: "Owned by few rivals" },
    { label: "Biggest threat", value: threat ? nameOf(data, threat.id) : "None", note: threat ? `${threat.share}% of rivals own` : "You own them all" },
    { label: "Your captain", value: captain ? nameOf(data, captain.id) : "None", note: captain ? `Same as ${plural(captain.rivals, "rival")}` : "Neither armband played" },
  ];
  const freeHits = [answer.you, ...answer.rivals].filter((t) => t.chip === "freehit").length;

  const needsSeason = (render: (s: NonNullable<typeof seasons>) => React.ReactNode) =>
    seasons ? (
      render(seasons)
    ) : (
      <SeasonStatus history={history} onRetry={onRetryHistory} />
    );
  const panelId = "hub-part";
  return (
    <div className={STACK}>
      <div role={example ? undefined : "status"}>
        {example ? (
          <h3 className="sr-only">The example league</h3>
        ) : (
          <h2 className="sec-title">
            {answer.league.name}: Gameweek {answer.gameweek}
          </h2>
        )}
        {!example && (
          <p className="mt-1.5 max-w-prose text-[15px] leading-normal text-subtle">
            {scope(answer)}
            {freeHits > 0 && ` ${freeHits === 1 ? "One team is" : `${freeHits} teams are`} on a Free Hit, which lasts this gameweek only.`}
          </p>
        )}
      </div>

      {live.top && liveNow}

      <dl className="strip">
        {figures.map((f) => (
          <div key={f.label}>
            <dt>{f.label}</dt>
            <dd>{f.value}</dd>
            <dd className="truncate">{f.note}</dd>
          </div>
        ))}
      </dl>

      <div ref={tabs} className="flex flex-col">
        <Tabs parts={parts} selected={part} onSelect={show} panel={panelId} />
      </div>

      <div ref={panel} id={panelId} role="tabpanel" aria-labelledby={`tab-${part}`} tabIndex={-1} className={`${STACK} outline-none`}>
        {seasons && seasons.missing > 0 && part !== "league" && part !== "players" && (
          <div className="panel flex flex-wrap items-center justify-between gap-3 p-[18px] text-[15px] text-fg2">
            <p>{`${plural(seasons.missing, "team's season", "teams' seasons")} couldn't be read, so ${seasons.missing === 1 ? "it isn't" : "they aren't"} in the season figures.`}</p>
            {onRetryHistory && (
              <button type="button" className="btn" onClick={(event) => fromPanel(event, onRetryHistory)}>
                Try again
              </button>
            )}
          </div>
        )}
        {part === "league" && (
          <div className={example ? STACK : "grid items-start gap-3 md:gap-[18px] lg:grid-cols-2"}>
            <LeagueTable comparison={comparison} answer={answer} data={data} selected={rival} onCompare={compare} />
            {!example && !live.top && liveNow}
          </div>
        )}
        {part === "head-to-head" && (
          <>
            <LeagueDuel answer={answer} data={data} rival={rival} onRival={onRival} season={seasons} />
            {!seasons && <SeasonStatus history={history} onRetry={onRetryHistory} />}
          </>
        )}
        {part === "season" && needsSeason((s) => <LeagueSeason {...s} rival={rival} />)}
        {part === "recap" && needsSeason((s) => <LeagueRecap {...s} answer={answer} data={data} live={live.state} />)}
        {part === "chips" && needsSeason((s) => <LeagueChips {...s} season={data.season} />)}
        {part === "players" && <LeaguePlayers comparison={comparison} data={data} gameweek={answer.gameweek} inPlay={live.facts !== null && !live.facts.over} />}
      </div>
    </div>
  );
}

function SeasonStatus({ history, onRetry }: Readonly<{ history: HistoryState; onRetry?: () => void }>) {
  if (history.status === "loading") {
    return (
      <p role="status" className="panel px-4 py-12 text-center text-[15px] text-subtle">
        Reading every team&apos;s season…
      </p>
    );
  }
  if (history.status !== "error") return null;
  return (
    <div role="alert" className="panel px-4 py-10 text-center text-[15px] text-fg2">
      <p>The teams&apos; seasons couldn&apos;t be read. {API_ERRORS[history.error]}</p>
      {onRetry && (
        <button type="button" onClick={(event) => fromPanel(event, onRetry)} className="btn mt-4">
          Try again
        </button>
      )}
    </div>
  );
}
