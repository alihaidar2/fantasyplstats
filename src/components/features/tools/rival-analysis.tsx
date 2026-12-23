"use client";

// /tools/rivals/: a team id, then one of its mini-leagues, then the
// comparison (rival-results.tsx). Each step asks the site's API only when the
// visitor presses a button.

import * as React from "react";
import { API_ERRORS, parseTeamInput, type ApiErrorCode, type EntryAnswer, type RivalsAnswer } from "@/lib/stats/rivals";
import { RivalResults } from "./rival-results";
import { fetchEntry, fetchRivals, type Result } from "./rivals-api";
import { readTeamId, saveTeamId } from "./rivals-storage";

type Step<T> = { status: "idle" } | { status: "loading" } | { status: "error"; error: ApiErrorCode } | { status: "ready"; data: T };

const IDLE = { status: "idle" } as const;
const LOADING = { status: "loading" } as const;
const toStep = <T,>(result: Result<T>): Step<T> =>
  result.ok ? { status: "ready", data: result.data } : { status: "error", error: result.error };

/** Trying again can't help with these: the visitor has to change something. */
const FINAL: readonly ApiErrorCode[] = ["bad_request", "not_found", "public_league", "not_in_league"];

function ErrorPanel({ error, onRetry }: Readonly<{ error: ApiErrorCode; onRetry: () => void }>) {
  return (
    <div role="alert" className="panel border-gold p-4 text-sm text-fg2 md:p-5">
      <p className="max-w-prose">{API_ERRORS[error]}</p>
      {!FINAL.includes(error) && (
        <button type="button" onClick={onRetry} className="btn mt-3">
          Try again
        </button>
      )}
    </div>
  );
}

const Loading = ({ children }: Readonly<{ children: React.ReactNode }>) => (
  <p role="status" className="panel px-4 py-12 text-center text-sm text-subtle">
    {children}
  </p>
);

export default function RivalAnalysis({ version }: Readonly<{ version: string }>) {
  const input = React.useRef<HTMLInputElement>(null);
  // Counts requests, so an answer that arrives after a newer question is dropped.
  const latest = React.useRef(0);
  const [entry, setEntry] = React.useState<Step<EntryAnswer>>(IDLE);
  const [league, setLeague] = React.useState<number | null>(null);
  const [rivals, setRivals] = React.useState<Step<RivalsAnswer>>(IDLE);

  // The page is static, so the saved id is filled in once it runs in the browser.
  React.useEffect(() => {
    if (input.current && !input.current.value) input.current.value = readTeamId();
  }, []);

  const compare = async (entryId: number, leagueId: number) => {
    const request = ++latest.current;
    setLeague(leagueId);
    setRivals(LOADING);
    const result = await fetchRivals(entryId, leagueId);
    if (request === latest.current) setRivals(toStep(result));
  };

  const findTeam = async () => {
    const request = ++latest.current;
    setLeague(null);
    setRivals(IDLE);
    const id = parseTeamInput(input.current?.value ?? "");
    if (id === null) {
      setEntry({ status: "error", error: "bad_request" });
      return;
    }
    setEntry(LOADING);
    const result = await fetchEntry(id);
    if (request !== latest.current) return;
    if (result.ok) saveTeamId(id);
    setEntry(toStep(result));
  };

  const badId = entry.status === "error" && (entry.error === "bad_request" || entry.error === "not_found");

  return (
    <>
      <section aria-labelledby="your-team" className="panel p-4 md:p-5">
        <h2 id="your-team" className="kicker">
          Your team
        </h2>
        <form
          className="mt-3 flex flex-wrap items-end gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            void findTeam();
          }}
        >
          <label className="flex min-w-0 flex-[1_1_200px] flex-col gap-1.5 text-sm text-fg2 sm:max-w-xs">
            FPL team id
            <input
              ref={input}
              type="text"
              inputMode="numeric"
              autoComplete="off"
              placeholder="1234567"
              aria-describedby="team-id-help"
              aria-invalid={badId || undefined}
              className="min-h-11 w-full rounded-lg border border-line bg-panel px-3 font-mono text-base text-fg placeholder:text-subtle md:min-h-10 md:text-sm"
            />
          </label>
          <button type="submit" disabled={entry.status === "loading"} className="btn btn-brand disabled:opacity-60">
            {entry.status === "loading" ? "Finding…" : "Find my leagues"}
          </button>
        </form>
        <p id="team-id-help" className="mt-3 max-w-prose text-xs leading-normal text-subtle">
          To find your id, sign in on the FPL website, open the Points page and look at the address: it is the number
          after <span className="font-mono text-fg2">/entry/</span>. You can paste the whole address here. No password is
          needed. This site uses the id to read the team and its leagues from FPL, and remembers it only in this browser.
        </p>
      </section>

      {entry.status === "loading" && <Loading>Looking up the team…</Loading>}
      {entry.status === "error" && <ErrorPanel error={entry.error} onRetry={() => void findTeam()} />}
      {entry.status === "ready" && (
        <LeaguePicker answer={entry.data} selected={league} onPick={(id) => void compare(entry.data.id, id)} />
      )}

      {rivals.status === "loading" && <Loading>Reading your rivals&apos; teams…</Loading>}
      {rivals.status === "error" && entry.status === "ready" && league !== null && (
        <ErrorPanel error={rivals.error} onRetry={() => void compare(entry.data.id, league)} />
      )}
      {rivals.status === "ready" && <RivalResults answer={rivals.data} version={version} />}
    </>
  );
}

function LeaguePicker({
  answer,
  selected,
  onPick,
}: Readonly<{ answer: EntryAnswer; selected: number | null; onPick: (league: number) => void }>) {
  return (
    <section aria-labelledby="pick-league" className="panel p-4 md:p-5">
      <h2 id="pick-league" className="kicker">
        Pick a league
      </h2>
      <p className="mt-2 text-sm text-fg2">
        <span className="font-semibold text-fg">{answer.team}</span>
        {answer.manager && ` (${answer.manager})`}
      </p>
      {answer.leagues.length > 0 ? (
        <ul className="mt-3 flex flex-wrap gap-2">
          {answer.leagues.map((league) => (
            <li key={league.id} className="min-w-0">
              <button
                type="button"
                aria-pressed={league.id === selected}
                onClick={() => onPick(league.id)}
                className="btn h-auto max-w-full flex-col items-start gap-0.5 py-2 text-left aria-pressed:border-brand aria-pressed:bg-nav-active"
              >
                <span className="max-w-full truncate">{league.name}</span>
                <span className="font-mono text-[11px] text-subtle">
                  {league.rank !== null ? `${league.rank.toLocaleString("en-GB")}${league.size ? ` of ${league.size.toLocaleString("en-GB")}` : ""}` : "No table yet"}
                </span>
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-3 text-sm text-subtle">This team isn&apos;t in any classic mini-leagues.</p>
      )}
      <p className="mt-3 max-w-prose text-xs leading-normal text-subtle">
        Classic leagues only.
        {answer.publicLeagues > 0 &&
          ` ${answer.publicLeagues} of FPL's own leagues (Overall, countries, clubs) ${answer.publicLeagues === 1 ? "is" : "are"} left out: they hold thousands of strangers, not rivals.`}
      </p>
    </section>
  );
}
