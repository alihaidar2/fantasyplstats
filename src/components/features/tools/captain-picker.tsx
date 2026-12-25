"use client";

// The captain comparison (/tools/captain/): the visitor's likely starters in
// order of the site's expected points, and two or three of them side by side
// with everything known about each. The squad is the one the squad planner
// keeps in this browser, or a team imported by id (kept the same way); with
// neither, a labelled example. The sums are src/lib/stats/captain.ts. The page
// recommends nobody: captain-test.ts and the page's last section say why.

import * as React from "react";
import Link from "next/link";
import { AvailabilityFlag, availabilityDescription } from "@/components/common/availability-flag";
import { Fx } from "@/components/common/fx";
import { POS_CLASS } from "@/components/common/pos";
import { Shirt } from "@/components/common/shirt";
import { PROSE_LINK_CLASS } from "@/components/common/styles";
import { useNews, useNewsAsked } from "@/components/features/news/use-news";
import { count, savedLine } from "@/components/features/squad/squad-words";
import { useSavedPlan } from "@/components/features/squad/use-saved-plan";
import { playerPath } from "@/lib/site";
import { CAPTAIN_DATA_PATH, captainCandidates, firstCompared, isCaptainFile, matchTotals, MAX_COMPARED, type Candidate, type CandidateMatch, type CaptainFile, type VenueTuple } from "@/lib/stats/captain";
import { applyNews } from "@/lib/stats/planner-news";
import { deadlineSince, planAfterDeadline, type GameweekDeadline } from "@/lib/stats/saved-squad";
import { fieldedTeam, type TeamAnswer } from "@/lib/stats/team-import";
import { decodePlannerState, encodePlannerState, LOW_START_CHANCE, overLimitFor, positionRule, resultingSquad, SQUAD_SIZE, TOOLS_PATHS, type PlannerState, type ToolsData } from "@/lib/stats/tools";
import { createVersionedRequest } from "@/lib/stats/versioned-request";
import { nextSavedPlan, putPlan, type SavedPlan } from "./planner-storage";
import { TeamImport } from "./team-import";
import { ToolsDataStatus, useToolsData, type ToolsDataState } from "./use-tools-data";
import styles from "./captain-picker.module.css";

interface Props {
  /** The build's snapshot time: which data files to ask for. */
  version: string;
  season: string;
  deadlines: readonly GameweekDeadline[];
  /** The most-owned legal squad, shown (and labelled) when the visitor has none. */
  example: readonly number[] | null;
}

/** How long the squad waits for FPL's newest flags, so it isn't drawn twice. */
const NEWS_PATIENCE_MS = 800;
/** Candidates listed before "Show the rest". */
const LISTED = 6;

const captainFile = createVersionedRequest<CaptainFile>(async (version) => {
  const response = await fetch(`${CAPTAIN_DATA_PATH}?v=${encodeURIComponent(version)}`);
  const body: unknown = await response.json();
  if (!response.ok || !isCaptainFile(body)) throw new Error(`No captain data (HTTP ${response.status})`);
  return body;
});

type FileState = { file: CaptainFile } | { failed: true } | null;

const percent = (n: number) => `${n >= 10 || n === 0 ? Math.round(n) : n.toFixed(1)}%`;
const conceded = ([played, goals]: VenueTuple) => (goals / played).toFixed(1);
const ORDINAL = ["", "First", "Second", "Third", "Fourth", "Fifth"];

// ─── One player's facts ─────────────────────────────────────────────────────

function Opponent({ match }: Readonly<{ match: CandidateMatch }>) {
  const { opponent, there, all, xgc } = match;
  const where = match.home ? "away" : "at home";
  if (!all) return <p>{opponent} haven&apos;t played yet.</p>;
  return (
    <p>
      {there ? (
        <>
          {opponent} concede <b>{conceded(there)}</b> a match {where} ({there[0]} played, {count(there[2], "clean sheet")}).
        </>
      ) : (
        <>
          {opponent} haven&apos;t played {where} yet.
        </>
      )}{" "}
      <span className="text-subtle">
        {conceded(all)} in all{xgc === null ? "" : `, from ${xgc.toFixed(1)} expected`}.
      </span>
    </p>
  );
}

function Matches({ candidate }: Readonly<{ candidate: Candidate }>) {
  const { covered, played } = candidate;
  if (covered === null) return <p className="text-subtle">Not known</p>;
  if (covered === 0) return <p className="text-subtle">No match yet</p>;
  const { minutes, points, xg } = matchTotals(played);
  return (
    <>
      <p>
        <b>{points}</b> {points === 1 ? "point" : "points"}, {minutes} minutes, {xg.toFixed(1)} xG
      </p>
      {played.length < covered && <p className="text-subtle">Played in {played.length} of {covered}</p>}
      {played.length > 0 && (
        <details className={styles.more}>
          <summary>
            Each match<span className="sr-only"> of {candidate.player.name}</span>
          </summary>
          <ul className={styles.played}>
            {played.map(([gameweek, min, pts, x], i) => (
              <li key={i}>
                <span className="text-subtle">GW{gameweek}</span>
                <b>
                  {pts} {pts === 1 ? "pt" : "pts"}
                </b>
                <small>
                  {min} min, {x.toFixed(2)} xG
                </small>
              </li>
            ))}
          </ul>
        </details>
      )}
    </>
  );
}

function Creators({ candidate, file }: Readonly<{ candidate: Candidate; file: CaptainFile }>) {
  const named = file.creators?.filter((c) => c.captain !== null).length ?? 0;
  if (candidate.creators.length === 0) return <p className="text-subtle">None of the {named} who named one</p>;
  return (
    <>
      <p>
        <b>{candidate.creators.length}</b> of the {named} who named one
      </p>
      <ul className={styles.creators}>
        {candidate.creators.map((c) => (
          <li key={c.name}>
            <a href={c.url} target="_blank" rel="noopener noreferrer" className={PROSE_LINK_CLASS} title={c.episode}>
              {c.name}
              <span className="sr-only">, episode: {c.episode} (opens in a new tab)</span>
            </a>{" "}
            <small className="text-subtle">{c.final ? "final" : "provisional"}</small>
          </li>
        ))}
      </ul>
    </>
  );
}

// ─── Side by side ───────────────────────────────────────────────────────────

interface Measure {
  label: string;
  note?: string;
  cell: (c: Candidate) => React.ReactNode;
}

function measures(data: ToolsData, file: CaptainFile, gameweek: number): Measure[] {
  const matches = Math.max(...file.players.map((p) => p[2]), 0);
  return [
    ...(data.projections
      ? [
          {
            label: "Expected points",
            note: "the site's estimate, often wrong for one match",
            cell: (c: Candidate) => (
              <>
                <span className={styles.figure}>{(c.player.xp ?? 0).toFixed(1)}</span>
                {c.player.fresh?.flag && <p className="text-subtle">From before FPL&apos;s newest news on him</p>}
              </>
            ),
          },
          {
            label: "Start chance",
            cell: (c: Candidate) =>
              c.player.startChance == null ? (
                <p className="text-subtle">No match</p>
              ) : (
                <>
                  <span className={styles.second}>{Math.round(c.player.startChance * 100)}%</span>
                  {c.player.startChance < LOW_START_CHANCE && <p className="text-subtle">He may well not start</p>}
                </>
              ),
          },
        ]
      : []),
    {
      label: `Gameweek ${gameweek} opponent`,
      note: "and the goals they concede",
      cell: (c) => (
        <div className="flex flex-col gap-2">
          <div className="w-13">
            <Fx week={c.matches} />
          </div>
          {c.matches.map((m, i) => (
            <Opponent key={i} match={m} />
          ))}
        </div>
      ),
    },
    {
      label: "Penalties",
      note: "FPL's list of takers",
      cell: (c) => (c.penalties ? <p>{ORDINAL[c.penalties] ?? `${c.penalties}th`} in line</p> : <p className="text-subtle">Not listed</p>),
    },
    {
      label: "Injury or suspension news",
      cell: (c) => (c.player.availability ? <p>{availabilityDescription(c.player.availability)}</p> : <p className="text-subtle">None from FPL</p>),
    },
    { label: matches > 1 ? `His club's last ${matches} matches` : "His club's last match", cell: (c) => <Matches candidate={c} /> },
    {
      label: "Owned by",
      note: "of all FPL managers",
      cell: (c) => <span className={styles.second}>{percent(c.player.selected)}</span>,
    },
    ...(file.elite && data.elite
      ? [
          {
            label: `The ${file.elite.managers} managers the site tracks`,
            note: `at the Gameweek ${file.elite.gameweek} deadline`,
            cell: (c: Candidate) => (
              <p>
                <b>{c.owned}</b> own him, <b>{c.captained}</b> captained him
              </p>
            ),
          },
        ]
      : []),
    ...(file.creators && file.gameweek === gameweek
      ? [{ label: `Creators captaining him in Gameweek ${gameweek}`, note: "each links to the episode", cell: (c: Candidate) => <Creators candidate={c} file={file} /> }]
      : []),
  ];
}

function SideBySide({ compared, data, file, gameweek, captain }: Readonly<{ compared: readonly Candidate[]; data: ToolsData; file: CaptainFile; gameweek: number; captain: number | null }>) {
  if (compared.length === 0) return <p className="text-base text-fg2">Choose two or three players from the list to set them side by side.</p>;
  return (
    <table className={styles.table}>
      <caption className="sr-only">Captain options for Gameweek {gameweek}, side by side</caption>
      <thead>
        <tr>
          {compared.map(({ player }) => (
            <th key={player.id} scope="col" className={POS_CLASS[player.position]}>
              <span className="shirt-tile">
                <Shirt club={player.team} />
              </span>
              <Link href={playerPath(player)} prefetch={false} className="block font-[750] break-words underline-offset-[3px] hover:underline">
                {player.name}
              </Link>
              <small>
                {player.team}, {positionRule(player.position).short}
                {player.id === captain && ", your captain now"}
              </small>
            </th>
          ))}
        </tr>
      </thead>
      {measures(data, file, gameweek).map((m) => (
        <tbody key={m.label}>
          <tr>
            <th colSpan={compared.length} scope="rowgroup">
              {m.label}
              {m.note && <small>, {m.note}</small>}
            </th>
          </tr>
          <tr>
            {compared.map((c) => (
              <td key={c.player.id}>{m.cell(c)}</td>
            ))}
          </tr>
        </tbody>
      ))}
    </table>
  );
}

// ─── The list ───────────────────────────────────────────────────────────────

function Row({ candidate, on, full, projected, elite, creators, onToggle }: Readonly<{ candidate: Candidate; on: boolean; full: boolean; projected: boolean; elite: boolean; creators: boolean; onToggle: () => void }>) {
  const { player, matches } = candidate;
  const against = matches.map((m) => `${m.opponent} ${m.home ? "home" : "away"}`).join(" and ") || "no match";
  return (
    <li className={`${POS_CLASS[player.position]} ${styles.row}`}>
      <span className="shirt-tile shirt-tile-sm">
        <Shirt club={player.team} />
      </span>
      <span className="min-w-0">
        <span className="flex items-center gap-1.5">
          <span className="truncate font-[650]">{player.name}</span>
          <AvailabilityFlag availability={player.availability} />
        </span>
        <small className="block text-subtle">
          {against}
          {projected && player.startChance != null && `, ${Math.round(player.startChance * 100)}% to start`}
        </small>
        <small className="block text-subtle">
          {percent(player.selected)} own him
          {elite && `, ${candidate.captained} elite captained him`}
          {creators && candidate.creators.length > 0 && `, ${count(candidate.creators.length, "creator")}`}
        </small>
      </span>
      {projected && (
        <span className="text-right text-[19px] font-[850] tracking-[-0.03em] tabular-nums">
          {(player.xp ?? 0).toFixed(1)}
          <span className="sr-only"> expected points</span>
        </span>
      )}
      <button type="button" className={styles.toggle} aria-pressed={on} aria-label={`Compare ${player.name}`} disabled={full && !on} onClick={onToggle}>
        <span aria-hidden>{on ? "✓" : "+"}</span>
      </button>
    </li>
  );
}

// ─── The page ───────────────────────────────────────────────────────────────

const planner = (text: string) => (
  <Link href={TOOLS_PATHS.planner} className={PROSE_LINK_CLASS}>
    {text}
  </Link>
);

function Options({
  squad,
  captain,
  isExample,
  gone,
  data,
  file,
}: Readonly<{ squad: readonly number[]; captain: number | null; isExample: boolean; /** The gameweek's deadline has passed, and the site hasn't been built since. */ gone: boolean; data: ToolsData; file: CaptainFile }>) {
  const gameweek = data.gameweeks[0];
  const candidates = React.useMemo(() => captainCandidates(squad.flatMap((id) => data.byId.get(id) ?? []), data, file), [squad, data, file]);
  const [chosen, setChosen] = React.useState<readonly number[]>(() => firstCompared(candidates, captain));
  const [all, setAll] = React.useState(false);
  const projected = Boolean(data.projections);
  const compared = candidates.filter((c) => chosen.includes(c.player.id));
  const full = compared.length >= MAX_COMPARED;
  const listed = all ? candidates : candidates.slice(0, LISTED);
  const crowd = file.crowd && data.byId.get(file.crowd.id);
  const toggle = (id: number) => setChosen((now) => (now.includes(id) ? now.filter((x) => x !== id) : [...now, id]));
  const starters = candidates.filter((c) => c.starter).length;
  const row = (c: Candidate) => (
    <Row
      key={c.player.id}
      candidate={c}
      on={chosen.includes(c.player.id)}
      full={full}
      projected={projected}
      elite={file.elite !== null}
      creators={file.creators !== null}
      onToggle={() => toggle(c.player.id)}
    />
  );

  return (
    <section aria-labelledby="captain-options" className="flex flex-col gap-4">
      <header className="flex flex-col gap-2">
        <h2 id="captain-options" className="sec-title">
          Gameweek {gameweek} captain options
          {isExample && <span className={styles.tag}>Example squad</span>}
        </h2>
        {gone && (
          <p role="status" className="max-w-prose text-base leading-normal font-[650]">
            The Gameweek {gameweek} deadline has passed, so this captain can&apos;t be changed any more. The next gameweek&apos;s options come with the site&apos;s
            next update.
          </p>
        )}
        <p className="max-w-prose text-base leading-normal text-fg2">
          {projected
            ? "In order of the site's expected points, likely starters first. That is an order, not a recommendation: when tested, captaining the top name did not reliably beat captaining the most-owned one."
            : "The site has no expected points right now, so the order is by ownership, which is not a recommendation."}{" "}
          <a href="#captain-test" className={PROSE_LINK_CLASS}>
            What the test found
          </a>
          .{crowd && ` The whole game's most-captained player in Gameweek ${file.crowd!.gameweek} was ${crowd.name}.`}
        </p>
      </header>
      <div className={styles.columns}>
        <div className="panel min-w-0 px-4 py-3.5 md:px-5 md:py-4">
          <h3 className="kicker">Your options</h3>
          <p className="mt-1 text-sm text-subtle" role="status">
            {full ? "Three are side by side, the most there can be. Take one out to add another." : `${compared.length} side by side. Add up to ${MAX_COMPARED}.`}
          </p>
          <ul className="mt-2">{listed.slice(0, starters).map(row)}</ul>
          {all && candidates.length > starters && (
            <>
              <h4 className="mt-4 text-sm font-[650] text-subtle">Less likely to be in your best XI</h4>
              <ul>{candidates.slice(starters).map(row)}</ul>
            </>
          )}
          {candidates.length > LISTED && (
            <button type="button" className="btn mt-3 w-full" aria-expanded={all} onClick={() => setAll(!all)}>
              {all ? "Show fewer" : `Show the other ${candidates.length - LISTED}`}
            </button>
          )}
        </div>
        <div className="panel min-w-0 px-4 py-3.5 md:px-5 md:py-4">
          <h3 className="kicker mb-3">Side by side</h3>
          <SideBySide compared={compared} data={data} file={file} gameweek={gameweek} captain={captain} />
        </div>
      </div>
    </section>
  );
}

function Picker({ data: built, file, season, deadlines, example }: Readonly<Omit<Props, "version"> & { data: ToolsData; file: CaptainFile }>) {
  const news = useNews(built.season, built.generatedAt);
  const data = React.useMemo(() => applyNews(built, news?.data ?? null), [built, news]);
  const stored = useSavedPlan(season);
  // A squad this browser wouldn't keep (storage blocked) still counts until the page is left.
  const [held, setHeld] = React.useState<SavedPlan | null>(null);
  const [undo, setUndo] = React.useState<{ plan: SavedPlan | null; team: string } | null>(null);
  const [undone, setUndone] = React.useState(0);
  const [now] = React.useState(() => Date.now());
  const box = React.useRef<HTMLDivElement>(null);

  const saved = held ?? stored.saved;
  const otherSeason = saved !== null && saved.search !== "" && saved.season !== season;
  const search = otherSeason ? "" : (saved?.search ?? "");
  const passed = deadlineSince(saved?.at, deadlines, now);
  const planned = React.useMemo(() => decodePlannerState(search, built.byId).state, [search, built]);
  const plan = planAfterDeadline(planned, passed);
  const own = resultingSquad(plan);
  const isOwn = own.length === SQUAD_SIZE;
  const overLimit = isOwn ? overLimitFor(plan, built, true) : null;
  const sample = React.useMemo(() => (example ?? []).filter((id) => built.byId.has(id)), [example, built]);
  const squad = isOwn ? own : sample;

  const keep = (next: SavedPlan | null) => setHeld(putPlan(next) ? null : next);
  const onImport = (next: PlannerState, team: string, answer: TeamAnswer) => {
    setUndo({ plan: saved, team });
    const players = next.squad.map((id) => [id, data.byId.get(id)?.price ?? 0] as const);
    keep(nextSavedPlan(saved, { season, search: encodePlannerState(next, season), players, team: fieldedTeam(answer) }, new Date().toISOString()));
  };
  const takeBack = () => {
    if (!undo) return;
    keep(undo.plan);
    setUndo(null);
    setUndone((n) => n + 1);
    // The button is gone: start again from the top of the card.
    box.current?.focus();
  };

  if (data.gameweeks.length === 0) {
    return <p className="panel max-w-prose px-4 py-3.5 text-base text-fg2 md:px-5">The season&apos;s last deadline has passed, so there is no captain left to choose.</p>;
  }
  return (
    <div className="flex flex-col gap-(--stack-gap)">
      <section aria-labelledby="captain-squad" className="panel px-4 py-3.5 md:px-5 md:py-4">
        <div ref={box} tabIndex={-1} className="flex flex-col gap-3 outline-none">
          <h2 id="captain-squad" className="kicker">
            {isOwn ? "Your squad" : "No squad yet."}
          </h2>
          {isOwn ? (
            <p className="max-w-prose text-[15px] leading-normal text-fg2">
              {savedLine(saved?.at, deadlines, now)}{" "}
              {passed && planned.chip === "freehit" ? (
                "A Free Hit lasts one gameweek, so this is your squad from before it."
              ) : (
                <>Transfers planned in the {planner("squad planner")} count as made.</>
              )}
              {undo?.plan && undo.plan.search !== "" && (
                <>
                  {" "}
                  {undo.team} took the place of the squad you had saved.{" "}
                  <button type="button" className="more" onClick={takeBack}>
                    Undo
                  </button>
                </>
              )}
              {overLimit && ` ${overLimit} Who you captain doesn't depend on it.`}
            </p>
          ) : (
            <>
              <p className="max-w-prose text-[15px] leading-normal text-fg2">
                {otherSeason
                  ? "The squad saved in this browser is from another season, when its player ids meant other players. "
                  : own.length > 0
                    ? `The squad saved in this browser has ${count(own.length, "player")}, and this page needs all ${SQUAD_SIZE}. `
                    : ""}
                Load your team by its FPL id, or build it in the {planner("squad planner")} and come back.
              </p>
              {sample.length > 0 && (
                <p className={styles.example}>
                  <b>Example.</b> The options below are from the most-owned players in the game, not from your squad.
                </p>
              )}
            </>
          )}
          <TeamImport key={undone} season={season} players={data.byId} plan={isOwn ? plan : { ...plan, squad: [] }} onImport={onImport} place="page" />
          {held && <p className="text-sm text-subtle">This browser isn&apos;t letting the site keep anything, so your squad is forgotten when you leave the page.</p>}
        </div>
      </section>
      {/* Keyed by the squad: another one starts with its own first two. */}
      {squad.length > 0 && <Options key={squad.join()} squad={squad} captain={isOwn ? plan.captain : null} isExample={!isOwn} gone={deadlines.some((d) => d.gameweek === data.gameweeks[0] && Date.parse(d.time) <= now)} data={data} file={file} />}
    </div>
  );
}

export default function CaptainPicker({ version, ...props }: Readonly<Props>) {
  const tools = useToolsData(version);
  const asked = useNewsAsked(version, NEWS_PATIENCE_MS);
  const [facts, setFacts] = React.useState<FileState>(null);
  const [attempt, setAttempt] = React.useState(0);
  React.useEffect(() => {
    let here = true;
    captainFile.load(version).then(
      (file) => here && setFacts({ file }),
      () => here && setFacts({ failed: true }),
    );
    return () => {
      here = false;
    };
  }, [version, attempt]);

  if (tools.status === "ready" && asked && facts && "file" in facts) {
    // The page's ids are this build's season's: a newer build's files may be from the next one.
    if (tools.data.season !== props.season || facts.file.season !== props.season) {
      return <p className="panel px-4 py-3.5 text-base text-fg2 md:px-5">This page is from an earlier season. Reload it to compare your captains.</p>;
    }
    return <Picker data={tools.data} file={facts.file} {...props} />;
  }
  const state: ToolsDataState =
    tools.status === "error"
      ? tools
      : facts && "failed" in facts
        ? { status: "error", message: "Couldn't load the captain data. Check your connection and try again." }
        : { status: "loading" };
  const retry = () => {
    if (tools.status === "error") tools.retry();
    setFacts(null);
    setAttempt((n) => n + 1);
  };
  // As tall as a screen, so what is under it doesn't move when the figures arrive.
  return (
    <div className="min-h-screen">
      <ToolsDataStatus state={{ ...state, retry }} />
    </div>
  );
}
