"use client";

// "Import your team" in the squad planner: an FPL team id (or the team's
// address on the FPL site) loads that squad from the site's own API
// (GET /api/team/{id}; FPL is never called from the browser). Open as a card
// while the squad is empty, one button otherwise. Other pages that compare a
// saved squad show the same form (`place="page"`), without the planner's advice.

import * as React from "react";
import { parseTeamInput } from "@/lib/stats/rivals";
import { IMPORT_ERRORS, importedLines, planFromTeam, problemText, type TeamAnswer } from "@/lib/stats/team-import";
import type { PlannerState, PlayerLookup } from "@/lib/stats/tools";
import { fetchTeam } from "./rivals-api";
import { readTeamId, saveTeamId } from "./rivals-storage";

type Status = { kind: "idle" } | { kind: "loading" } | { kind: "error"; text: string; field: boolean } | { kind: "loaded"; answer: TeamAnswer };

interface Props {
  season: string;
  players: PlayerLookup;
  plan: PlannerState;
  /** Replaces the squad. `team` is the FPL team's name, for the planner's own note and its Undo; `answer` is all the API said (the chip planner reads its chips). */
  onImport: (next: PlannerState, team: string, answer: TeamAnswer) => void;
  /** Where it is: in the planner, or inside a card on another page, which reads the squad the planner saves. */
  place?: "planner" | "page";
}

export function TeamImport({ season, players, plan, onImport, place = "planner" }: Readonly<Props>) {
  const empty = plan.squad.length === 0;
  // The planner is mounted only in the browser, so storage can be read here.
  const [text, setText] = React.useState(() => readTeamId(season));
  const [open, setOpen] = React.useState(empty);
  const [status, setStatus] = React.useState<Status>({ kind: "idle" });
  const id = React.useId();
  const input = React.useRef<HTMLInputElement>(null);
  const toggle = React.useRef<HTMLButtonElement>(null);
  const result = React.useRef<HTMLHeadingElement>(null);
  const opened = React.useRef(false);
  const loaded = status.kind === "loaded" ? status.answer : null;

  React.useEffect(() => {
    if (loaded) result.current?.focus();
  }, [loaded]);
  React.useEffect(() => {
    if (open && opened.current) input.current?.focus();
  }, [open]);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (status.kind === "loading") return;
    const teamId = parseTeamInput(text);
    if (teamId === null) {
      setStatus({ kind: "error", text: IMPORT_ERRORS.bad_request, field: true });
      input.current?.focus();
      return;
    }
    setStatus({ kind: "loading" });
    const answer = await fetchTeam(teamId);
    if (!answer.ok) {
      const field = answer.error === "bad_request" || answer.error === "not_found";
      setStatus({ kind: "error", text: IMPORT_ERRORS[answer.error], field });
      if (field) input.current?.focus();
      return;
    }
    // The whole answer is checked before anything in the planner changes.
    const next = planFromTeam(answer.data, players, season, plan);
    if (!next.ok) {
      setStatus({ kind: "error", text: problemText(next.problem, season), field: false });
      return;
    }
    saveTeamId(teamId, season);
    setText(String(teamId));
    onImport(next.state, answer.data.team, answer.data);
    setStatus({ kind: "loaded", answer: answer.data });
    setOpen(false);
  };

  const error = status.kind === "error" ? status : null;
  const inPlanner = place === "planner";
  // The last two lines are about the planner's budget and free transfers.
  const lines = loaded ? importedLines(loaded).slice(0, inPlanner ? undefined : -2) : [];
  const Title = inPlanner ? "h2" : "h3";
  const Loaded = inPlanner ? "h3" : "h4";

  return (
    <section aria-labelledby={`${id}-h`} className={`${inPlanner ? "panel" : "well"} flex flex-col gap-3 px-4 py-3.5 md:px-5 md:py-4`}>
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <Title id={`${id}-h`} className="kicker">
          Import your team
        </Title>
        {!open && (
          <button
            ref={toggle}
            type="button"
            className="btn"
            aria-expanded={false}
            onClick={() => {
              opened.current = true;
              setOpen(true);
            }}
          >
            {loaded ? "Import another team" : "Enter your team id"}
          </button>
        )}
      </div>

      {open && (
        <>
          <p className="max-w-prose text-[15px] text-fg2">
            {!inPlanner
              ? `Enter your FPL team id to load your squad here${empty ? "" : " in place of the one saved now"}. The squad planner, the home page and the live page use it too.`
              : empty
                ? "Skip picking 15 players by hand: enter your FPL team id and the planner loads your squad, lineup, captain and bank."
                : "Loading a team replaces the squad on the pitch. You can undo it straight after."}
          </p>
          <form onSubmit={submit} noValidate className="flex flex-wrap items-end gap-2.5">
            <label className="flex min-w-0 flex-[1_1_220px] flex-col gap-1.5 text-[15px] font-[650]">
              FPL team id or team link
              <input
                ref={input}
                type="text"
                inputMode="url"
                autoComplete="off"
                autoCapitalize="off"
                spellCheck={false}
                placeholder="1234567"
                value={text}
                onChange={(event) => {
                  setText(event.target.value);
                  if (error) setStatus({ kind: "idle" });
                }}
                aria-describedby={`${id}-help${error ? ` ${id}-error` : ""}`}
                aria-invalid={error?.field || undefined}
                className="field"
              />
            </label>
            <button type="submit" aria-disabled={status.kind === "loading"} className="btn btn-brand min-h-12 aria-disabled:opacity-70 max-sm:flex-1">
              {status.kind === "loading" ? "Loading…" : "Load my team"}
            </button>
            {!empty && (
              <button
                type="button"
                className="btn min-h-12"
                onClick={() => {
                  setOpen(false);
                  requestAnimationFrame(() => toggle.current?.focus());
                }}
              >
                Cancel
              </button>
            )}
          </form>
          <p id={`${id}-help`} className="max-w-prose text-sm leading-normal text-subtle">
            Your id is the number after <span className="font-[650] text-fg2">/entry/</span> in the address of your Points
            page on the FPL website. You can paste the whole address. No password is needed, and the id is remembered
            only in this browser.
          </p>
        </>
      )}

      <p role="status" className={status.kind === "loading" ? "text-[15px] text-fg2" : "sr-only"}>
        {status.kind === "loading" ? "Reading your team from FPL…" : ""}
      </p>

      {error && (
        <p id={`${id}-error`} role="alert" className="flex gap-2 rounded-[14px] bg-sunk px-3.5 py-3 text-[15px] font-[650] text-danger">
          <span aria-hidden>✕</span>
          <span>{error.text}</span>
        </p>
      )}

      {loaded && (
        <div className="flex flex-col gap-1.5 text-[15px]">
          <Loaded ref={result} tabIndex={-1} className="font-bold text-fg">
            {loaded.team} is loaded
          </Loaded>
          <p className="max-w-prose font-[650] text-fg">{lines[0]}</p>
          {lines.length > 1 && (
            <ul className="flex max-w-prose list-disc flex-col gap-1 pl-5 text-fg2">
              {lines.slice(1).map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
          )}
        </div>
      )}
    </section>
  );
}
