"use client";

// /tools/rivals/, the Mini-league hub: a team id, then one of its
// mini-leagues, then the league itself (league-hub.tsx). The team, league and
// rival are remembered in the browser, so the next visit opens on them.

import * as React from "react";
import { Band } from "@/components/layout/band";
import type { LeagueHistoryAnswer } from "@/lib/stats/league-history";
import { API_ERRORS, MAX_TEAMS, parseTeamInput, type ApiErrorCode, type EntryAnswer, type RivalsAnswer } from "@/lib/stats/rivals";
import type { RivalExample } from "@/lib/rival-example";
import { LeagueHub, type HistoryState } from "./league-hub";
import { number, type LeagueData } from "./league-ui";
import { fetchEntry, fetchLeagueHistory, fetchRivals, type Result } from "./rivals-api";
import { readLeague, readTeamId, saveLeague, saveTeamId } from "./rivals-storage";
import { ToolsDataStatus, useToolsData } from "./use-tools-data";

type Step<T> = { status: "idle" } | { status: "loading" } | { status: "error"; error: ApiErrorCode } | { status: "ready"; data: T };

const IDLE = { status: "idle" } as const;
const LOADING = { status: "loading" } as const;
const toStep = <T,>(result: Result<T>): Step<T> =>
  result.ok ? { status: "ready", data: result.data } : { status: "error", error: result.error };

/** While FPL is updating the game after a deadline, the league is asked for again this often, this many times. */
const UPDATING_RETRY_MS = 2 * 60_000;
const UPDATING_TRIES = 30;

/** Trying again can't help with these: the visitor has to change something. */
const FINAL: readonly ApiErrorCode[] = ["bad_request", "not_found", "public_league", "not_in_league"];

function ErrorPanel({ id, error, onRetry, note }: Readonly<{ id?: string; error: ApiErrorCode; onRetry: () => void; /** A sentence after the explanation. */ note?: string }>) {
  return (
    <div role="alert" className="panel flex items-start gap-3 p-[18px] text-[15.5px] leading-normal text-fg2 md:p-6">
      <span aria-hidden className="mt-0.5 grid size-5 flex-none place-items-center rounded-full bg-gold text-xs font-extrabold text-panel">
        !
      </span>
      <div className="min-w-0">
        <p id={id} className="max-w-prose">
          {API_ERRORS[error]}
          {note && ` ${note}`}
        </p>
        {!FINAL.includes(error) && (
          <button type="button" onClick={onRetry} className="btn mt-4">
            Try again
          </button>
        )}
      </div>
    </div>
  );
}

const Loading = ({ children }: Readonly<{ children: React.ReactNode }>) => (
  <p role="status" className="panel px-4 py-12 text-center text-[15px] text-subtle">
    {children}
  </p>
);

export default function RivalAnalysis({
  version,
  season,
  settled,
  kickoffs,
  example,
}: Readonly<{
  version: string;
  season: string;
  /** The newest gameweek whose points were final when the page was built; 0 before the first. */
  settled: number;
  /** The kick-offs still to come when the page was built. */
  kickoffs: readonly number[];
  example: RivalExample | null;
}>) {
  const input = React.useRef<HTMLInputElement>(null);
  const results = React.useRef<HTMLDivElement>(null);
  const changeTeam = React.useRef<HTMLButtonElement>(null);
  // Counts requests, so an answer that arrives after a newer question is dropped.
  const latest = React.useRef(0);
  const entryIdRef = React.useRef<number | null>(null);
  const [entry, setEntry] = React.useState<Step<EntryAnswer>>(IDLE);
  const [league, setLeague] = React.useState<number | null>(null);
  const [rivals, setRivals] = React.useState<Step<RivalsAnswer>>(IDLE);
  const [history, setHistory] = React.useState<HistoryState>(LOADING);
  const [rival, setRival] = React.useState<number | null>(null);
  // Whether the visitor asked to change the team, or the league.
  const [changing, setChanging] = React.useState<"team" | "league" | null>(null);

  /** The teams' seasons come after the comparison: twenty more FPL answers that the first screen doesn't need. */
  const loadHistory = React.useCallback(async (entryId: number, leagueId: number) => {
    const request = latest.current;
    setHistory(LOADING);
    const result: Result<LeagueHistoryAnswer> = await fetchLeagueHistory(entryId, leagueId);
    if (request === latest.current) setHistory(result.ok ? { status: "ready", data: result.data } : { status: "error", error: result.error });
  }, []);

  const compare = React.useCallback(
    async (entryId: number, leagueId: number, savedRival: number | null = null) => {
      const request = ++latest.current;
      setLeague(leagueId);
      setRival(savedRival);
      setChanging(null);
      setRivals(LOADING);
      const result = await fetchRivals(entryId, leagueId);
      if (request !== latest.current) return;
      setRivals(toStep(result));
      if (!result.ok) return;
      saveLeague({ entry: entryId, league: leagueId, rival: savedRival }, season);
      void loadHistory(entryId, leagueId);
    },
    [season, loadHistory],
  );

  /** After a deadline: the same league again without clearing the page, kept only if it is about a later gameweek. */
  const reread = React.useCallback(async () => {
    if (rivals.status !== "ready" || league === null) return;
    const request = latest.current;
    const { you, gameweek } = rivals.data;
    const result = await fetchRivals(you.entry, league);
    if (request !== latest.current || !result.ok || result.data.gameweek <= gameweek) return;
    setRivals(toStep(result));
    void loadHistory(you.entry, league);
  }, [rivals, league, loadHistory]);

  // FPL is between gameweeks: nothing the visitor can change, so the page asks again by itself for a while.
  const updating = rivals.status === "error" && rivals.error === "fpl_updating" && league !== null;
  const retries = React.useRef(0);
  React.useEffect(() => {
    if (!updating) return;
    if (retries.current >= UPDATING_TRIES) return;
    const timer = window.setTimeout(() => {
      const id = entryIdRef.current;
      if (document.visibilityState !== "visible" || id === null || league === null) return;
      retries.current++;
      void compare(id, league, rival);
    }, UPDATING_RETRY_MS);
    return () => window.clearTimeout(timer);
  }, [updating, league, rival, compare]);

  // The page is static, so what was saved is read once it runs in the browser: the id fills the box, and a saved league opens.
  const started = React.useRef(false);
  React.useEffect(() => {
    if (started.current) return;
    started.current = true;
    const id = readTeamId(season);
    if (input.current && !input.current.value) input.current.value = id;
    const saved = readLeague(season);
    if (!saved || String(saved.entry) !== id) return;
    const reopen = async () => {
      // Both at once: the comparison doesn't wait for the list of leagues.
      const team = fetchEntry(saved.entry);
      void compare(saved.entry, saved.league, saved.rival);
      const request = latest.current;
      setEntry(LOADING);
      const result = await team;
      if (request === latest.current) setEntry(toStep(result));
    };
    void reopen();
  }, [season, compare]);

  const findTeam = async () => {
    const id = parseTeamInput(input.current?.value ?? "");
    const request = ++latest.current;
    setLeague(null);
    setRivals(IDLE);
    if (id === null) {
      setEntry({ status: "error", error: "bad_request" });
      return;
    }
    setEntry(LOADING);
    const result = await fetchEntry(id);
    if (request !== latest.current) return;
    if (result.ok) {
      saveTeamId(id, season);
      setChanging(null);
      results.current?.focus({ preventScroll: true });
    }
    setEntry(toStep(result));
  };

  const pickRival = (id: number) => {
    setRival(id);
    if (entryId !== null && league !== null) saveLeague({ entry: entryId, league, rival: id }, season);
  };

  // The comparison can arrive before the team's own answer, or without it.
  const entryId = rivals.status === "ready" ? rivals.data.you.entry : entry.status === "ready" ? entry.data.id : null;
  React.useEffect(() => {
    entryIdRef.current = entryId ?? parseTeamInput(readTeamId(season));
  });
  const teamName = rivals.status === "ready" ? rivals.data.you.team : entry.status === "ready" ? entry.data.team : null;
  const badId = entry.status === "error" && (entry.error === "bad_request" || entry.error === "not_found");
  const opening = entry.status === "loading" && league !== null;
  const showForm = changing === "team" || (teamName === null && !opening);
  const choosing = entry.status === "ready" && (league === null || changing === "league" || rivals.status === "error");

  /** "Try again" goes away with its own press, so the keyboard waits where the answer will be. */
  const waitHere = () => results.current?.focus({ preventScroll: true });

  const askForTeam = () => {
    setChanging("team");
    // Once the form is there.
    requestAnimationFrame(() => input.current?.focus());
  };

  return (
    <>
      <Band
        title="Mini-league hub"
        lead={
          showForm
            ? "Your league in one place: the title race, who your rivals own that you don't, a head to head with any of them, a weekly recap for the group chat, and the chips everyone has left. Teams are as they stood at the last deadline: FPL keeps everyone's next moves private until the next one."
            : "Teams are as they stood at the last deadline: FPL keeps everyone's next moves private until the next one."
        }
        aside={
          showForm ? (
            // The page's one main thing, straight on the grass: a solid field and the white button.
            <section aria-labelledby="your-team">
              <h2 id="your-team" className="text-[19px] leading-tight font-[750] tracking-[-0.02em]">
                Your team
              </h2>
              <form
                className="mt-3 flex flex-wrap items-end gap-3"
                onSubmit={(event) => {
                  event.preventDefault();
                  if (entry.status !== "loading") void findTeam();
                }}
              >
                <label className="flex min-w-0 flex-[1_1_220px] flex-col gap-1.5 text-[15px] font-[650]">
                  FPL team id
                  <input
                    ref={input}
                    type="text"
                    inputMode="numeric"
                    autoComplete="off"
                    placeholder="1234567"
                    defaultValue={changing === "team" ? readTeamId(season) : undefined}
                    aria-describedby={badId ? "team-id-help team-id-error" : "team-id-help"}
                    aria-invalid={badId || undefined}
                    className="h-[60px] w-full min-w-0 rounded-[20px] bg-field px-5 text-lg font-semibold text-fg placeholder:font-normal placeholder:text-subtle"
                  />
                </label>
                <button type="submit" aria-disabled={entry.status === "loading"} className="btn btn-brand min-h-[60px] aria-disabled:opacity-70 max-sm:flex-1">
                  {entry.status === "loading" ? "Finding…" : "Find my leagues"}
                </button>
                {teamName !== null && (
                  <button
                    type="button"
                    onClick={() => {
                      setChanging(null);
                      // Once it is back in the form's place.
                      requestAnimationFrame(() => changeTeam.current?.focus());
                    }}
                    className="btn min-h-[60px]!"
                  >
                    Cancel
                  </button>
                )}
              </form>
              <p id="team-id-help" className="mt-3.5 max-w-[60ch] text-sm leading-normal text-white/90">
                To find your id, sign in on the FPL website, open the Points page and look at the address: it is the
                number after <span className="font-[650] text-white">/entry/</span>. You can paste the whole address here.
                No password is needed. This site uses the id to read the team and its leagues from FPL, and remembers it,
                with the league and rival you choose, only in this browser.
              </p>
            </section>
          ) : (
            <section aria-labelledby="your-team">
              <h2 id="your-team" className="text-[15px] font-[650] text-white/90">
                Your team
              </h2>
              <p className="mt-0.5 text-[22px] leading-tight font-[800] tracking-[-0.03em] wrap-anywhere">{teamName ?? "Opening…"}</p>
              <div className="mt-3.5 flex flex-wrap gap-2.5">
                {league !== null && entry.status === "ready" && entry.data.leagues.length > 1 && (
                  <button type="button" className="btn" aria-expanded={choosing} onClick={() => setChanging(changing === "league" ? null : "league")}>
                    Change league
                  </button>
                )}
                <button ref={changeTeam} type="button" className="btn" onClick={askForTeam}>
                  Change team
                </button>
              </div>
            </section>
          )
        }
      />
      <div ref={results} tabIndex={-1} className="flex flex-col gap-3 outline-none md:gap-[18px]">
        {entry.status === "idle" && example && <Example example={example} season={season} version={version} />}
        {entry.status === "loading" && league === null && <Loading>Looking up the team…</Loading>}
        {entry.status === "error" && league === null && (
          <ErrorPanel
            id="team-id-error"
            error={entry.error}
            onRetry={() => {
              waitHere();
              void findTeam();
            }}
          />
        )}
        {choosing && (
          <LeaguePicker
            answer={entry.data}
            selected={league}
            onPick={(id) => {
              results.current?.focus({ preventScroll: true });
              void compare(entry.data.id, id);
            }}
          />
        )}

        {rivals.status === "loading" && <Loading>Reading your rivals&apos; teams…</Loading>}
        {rivals.status === "error" && league !== null && (
          <ErrorPanel
            error={rivals.error}
            note={updating ? "This usually takes a few minutes after a deadline, and this page tries again by itself every couple of minutes." : undefined}
            onRetry={() => {
              waitHere();
              const id = entryId ?? parseTeamInput(readTeamId(season));
              if (id !== null) void compare(id, league, rival);
            }}
          />
        )}
        {rivals.status === "ready" && (
          <Results
            answer={rivals.data}
            history={history}
            version={version}
            settled={settled}
            kickoffs={kickoffs}
            rival={rival}
            onRival={pickRival}
            onRetryHistory={() => league !== null && void loadHistory(rivals.data.you.entry, league)}
            onMoved={reread}
          />
        )}
      </div>
    </>
  );
}

/** The hub with real teams: it waits for the players' names, which the tools share. */
function Results({ version, ...hub }: Readonly<{ version: string } & Omit<React.ComponentProps<typeof LeagueHub>, "data" | "example">>) {
  const state = useToolsData(version);
  const tools = state.status === "ready" ? state.data : null;
  const data = React.useMemo((): LeagueData | null => tools && { byId: tools.byId, next: tools.projections?.gameweek ?? null, elite: tools.elite, season: tools.season, version }, [tools, version]);
  return data ? <LeagueHub {...hub} data={data} /> : <ToolsDataStatus state={state} />;
}

/**
 * Before a team id is entered: the hub itself with a made-up league, which it
 * says plainly. The players are real, so the shirts and names are the ones
 * people own now.
 */
function Example({ example, season, version }: Readonly<{ example: RivalExample; season: string; version: string }>) {
  const [rival, setRival] = React.useState<number | null>(null);
  const { answer, history, players, next, points, live } = example;
  const data = React.useMemo((): LeagueData => ({ byId: new Map(players.map((p) => [p.id, p])), next, elite: null, season, points: points && new Map(points), version, example: true }), [players, next, season, points, version]);
  const state = React.useMemo((): HistoryState => ({ status: "ready", data: history }), [history]);
  return (
    <section aria-labelledby="example" className="flex flex-col gap-3 md:gap-[18px]">
      <div>
        <h2 id="example" className="sec-title">
          What you&apos;ll get
        </h2>
        <p className="mt-1.5 max-w-prose text-[15.5px] leading-normal text-fg2">
          <span className="pill mr-2">Example</span>
          Real players, but a made-up league of {number(answer.rivals.length)} rivals with made-up points. Have a look around, then enter your id above to see
          your own: up to {MAX_TEAMS} teams from any of your mini-leagues, with their points as each gameweek is played.
        </p>
      </div>
      <LeagueHub answer={answer} history={state} data={data} settled={answer.gameweek} rival={rival} onRival={setRival} example liveExample={live} />
    </section>
  );
}

function LeaguePicker({
  answer,
  selected,
  onPick,
}: Readonly<{ answer: EntryAnswer; selected: number | null; onPick: (league: number) => void }>) {
  return (
    <section aria-labelledby="pick-league" className="mb-3 md:mb-5">
      <h2 id="pick-league" className="sec-title">
        Pick a league
      </h2>
      <p className="mt-1.5 text-[15.5px] text-fg2">
        <span className="font-[650] text-fg">{answer.team}</span>
        {answer.manager && ` (${answer.manager})`}
      </p>
      {answer.leagues.length > 0 ? (
        <ul className="mt-4 flex flex-wrap gap-2.5">
          {answer.leagues.map((league) => (
            <li key={league.id} className="min-w-0">
              <button
                type="button"
                aria-pressed={league.id === selected}
                onClick={() => onPick(league.id)}
                className="fchip h-auto max-w-full flex-col items-start rounded-[18px] py-2 text-left"
              >
                <span className="max-w-full truncate">{league.name}</span>
                <span className="text-[13px] font-normal opacity-80">
                  {league.rank !== null ? `${league.rank.toLocaleString("en-GB")}${league.size ? ` of ${league.size.toLocaleString("en-GB")}` : ""}` : "No table yet"}
                </span>
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-3 text-[15px] text-subtle">This team isn&apos;t in any classic mini-leagues.</p>
      )}
      <p className="mt-4 max-w-prose text-sm leading-normal text-subtle">
        Classic leagues only.
        {answer.publicLeagues > 0 &&
          ` ${answer.publicLeagues} of FPL's own leagues (Overall, countries, clubs) ${answer.publicLeagues === 1 ? "is" : "are"} left out: they hold thousands of strangers, not rivals.`}
      </p>
    </section>
  );
}
