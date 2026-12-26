"use client";

// /tools/season/, "Your season": a team id, then where that team's points
// were won and lost. The season comes from the site's own API
// (GET /api/season/{id}; FPL is never called from the browser) and every
// player's points from the build's file; the review itself is worked out here
// by src/lib/stats/season-review.ts, the same code that builds the example.

import * as React from "react";
import Link from "next/link";
import { Band } from "@/components/layout/band";
import { playerPath } from "@/lib/site";
import type { SeasonPage } from "@/lib/season-pages";
import type { ApiErrorCode } from "@/lib/stats/rivals";
import { parseTeamInput } from "@/lib/stats/rivals";
import { SEASON_MATCHES } from "@/lib/stats/players-hub/suspensions";
import {
  buildSeasonReview,
  headlineTone,
  isSeasonAnswer,
  isSeasonData,
  reviewProblemText,
  seasonContext,
  SEASON_DATA_PATH,
  SEASON_ERRORS,
  signed,
  type CaptainRow,
  type PlayerRef,
  type SeasonData,
  type SeasonReview,
  type TransferRow,
  type WeekRow,
} from "@/lib/stats/season-review";
import { createVersionedRequest } from "@/lib/stats/versioned-request";
import { call } from "./rivals-api";
import { readTeamId, saveTeamId } from "./rivals-storage";
import { SeasonCard } from "./season-card";
import styles from "./your-season.module.css";

type State =
  | { status: "idle" }
  | { status: "loading" }
  | { status: "error"; text: string; retry: boolean; field: boolean }
  | { status: "ready"; review: SeasonReview };

/** Trying again can't help with these: the visitor has to change something. */
const FINAL: readonly ApiErrorCode[] = ["bad_request", "not_found", "no_team_yet"];

/** One request per build for the points file, shared by every look-up on the page. */
const seasonData = createVersionedRequest<SeasonData>(async (version) => {
  const response = await fetch(`${SEASON_DATA_PATH}?v=${encodeURIComponent(version)}`);
  const body: unknown = response.ok ? await response.json() : null;
  if (!isSeasonData(body)) throw new Error("not the season's data");
  return body;
});

const HORIZON_LABELS = { 1: "1 GW", 3: "3 GWs", 6: "6 GWs" } as const;
const HORIZON_WORDS = { 1: "first gameweek", 3: "first 3 gameweeks", 6: "first 6 gameweeks" } as const;
const HORIZON_LIST = [1, 3, 6] as const;
const number = (n: number) => n.toLocaleString("en-GB");

export default function YourSeason({ season, version, benchmark, example }: Readonly<SeasonPage>) {
  const input = React.useRef<HTMLInputElement>(null);
  const results = React.useRef<HTMLDivElement>(null);
  const changeTeam = React.useRef<HTMLButtonElement>(null);
  // Counts requests, so an answer that arrives after a newer question is dropped.
  const latest = React.useRef(0);
  const [state, setState] = React.useState<State>({ status: "idle" });
  const [changing, setChanging] = React.useState(false);
  // Whether the saved team has had its go: it opened, failed, or the visitor asked for the form instead.
  const opened = React.useRef(false);

  const load = React.useCallback(
    async (id: number, focus: boolean) => {
      const request = ++latest.current;
      setState({ status: "loading" });
      const [answer, data] = await Promise.all([call(`/api/season/${id}`, isSeasonAnswer), seasonData.load(version).catch(() => null)]);
      if (request !== latest.current) return;
      if (!answer.ok) {
        const field = answer.error === "bad_request" || answer.error === "not_found";
        setState({ status: "error", text: SEASON_ERRORS[answer.error], retry: !FINAL.includes(answer.error), field });
        return;
      }
      if (!data) {
        setState({ status: "error", text: "Couldn't load the players' points. Check your connection and try again.", retry: true, field: false });
        return;
      }
      const result = buildSeasonReview(answer.data, seasonContext(data), benchmark);
      if (!result.ok) {
        setState({ status: "error", text: reviewProblemText(result.problem, season), retry: false, field: false });
        return;
      }
      saveTeamId(id, season);
      setChanging(false);
      setState({ status: "ready", review: result.review });
      if (focus) results.current?.focus({ preventScroll: true });
    },
    [version, benchmark, season],
  );

  // The room held for a saved team (seasonTeamScript) is given up in the same paint its season, or an error, arrives in.
  const settled = state.status === "ready" || state.status === "error";
  React.useLayoutEffect(() => {
    const { dataset } = document.documentElement;
    if (settled) opened.current = true;
    // Arriving by a link inside the site, the script hasn't run.
    if (!opened.current && parseTeamInput(readTeamId(season)) !== null) dataset.seasonTeam = "";
    else delete dataset.seasonTeam;
    return () => void delete dataset.seasonTeam;
  }, [settled, season]);

  // The page is static, so the saved team is read once it runs in the browser, and opened.
  const started = React.useRef(false);
  React.useEffect(() => {
    if (started.current) return;
    started.current = true;
    const saved = parseTeamInput(readTeamId(season));
    if (saved === null) return;
    if (input.current && !input.current.value) input.current.value = String(saved);
    // After this render, as any answer would arrive.
    void Promise.resolve().then(() => load(saved, false));
  }, [season, load]);

  const submit = () => {
    const id = parseTeamInput(input.current?.value ?? "");
    if (id === null) {
      latest.current++;
      setState({ status: "error", text: SEASON_ERRORS.bad_request, retry: false, field: true });
      input.current?.focus();
      return;
    }
    void load(id, true);
  };

  /** "Try again" goes away with its own press, so the keyboard waits where the answer will be. */
  const retry = () => {
    results.current?.focus({ preventScroll: true });
    submit();
  };

  const cancel = () => {
    opened.current = true;
    latest.current++;
    delete document.documentElement.dataset.seasonTeam;
    setState({ status: "idle" });
    requestAnimationFrame(() => input.current?.focus());
  };

  const review = state.status === "ready" ? state.review : null;
  const showForm = changing || !review;
  const loading = state.status === "loading";

  return (
    <>
      <Band
        title="Your season"
        lead="Where your points were won and lost so far: your captains, your transfers, your bench, your hits and your chips, each set against something fair. Only gameweeks whose points are final are counted."
        aside={
          showForm ? (
            <>
              {/* In the form's place while a saved team opens, and as tall as the block that follows it. */}
              <div className={styles.opening}>
                <p className="text-[15px] font-[650] text-white/90">Your team</p>
                <p className="mt-0.5 text-[22px] leading-tight font-[800] tracking-[-0.03em]">Opening your season…</p>
                <div className="mt-3.5 flex flex-wrap gap-2.5">
                  <button type="button" className="btn" onClick={cancel}>
                    Change team
                  </button>
                </div>
              </div>
              <section aria-labelledby="your-team" className={styles.form}>
                <h2 id="your-team" className="text-[19px] leading-tight font-[750] tracking-[-0.02em]">
                  Your team
                </h2>
                <form
                  className="mt-3 flex flex-wrap items-end gap-3"
                  noValidate
                  onSubmit={(event) => {
                    event.preventDefault();
                    if (!loading) submit();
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
                      defaultValue={changing ? readTeamId(season) : undefined}
                      aria-describedby={state.status === "error" && state.field ? "team-id-help team-id-error" : "team-id-help"}
                      aria-invalid={(state.status === "error" && state.field) || undefined}
                      className="h-[60px] w-full min-w-0 rounded-[20px] bg-field px-5 text-lg font-semibold text-fg placeholder:font-normal placeholder:text-subtle"
                    />
                  </label>
                  <button type="submit" aria-disabled={loading} className="btn btn-brand min-h-[60px] aria-disabled:opacity-70 max-sm:flex-1">
                    {loading ? "Reading…" : "Review my season"}
                  </button>
                  {review && (
                    <button
                      type="button"
                      onClick={() => {
                        setChanging(false);
                        requestAnimationFrame(() => changeTeam.current?.focus());
                      }}
                      className="btn min-h-[60px]!"
                    >
                      Cancel
                    </button>
                  )}
                </form>
                <p id="team-id-help" className="mt-3.5 max-w-[60ch] text-sm leading-normal text-white/90">
                  To find your id, sign in on the FPL website, open the Points page and look at the address: it is the number
                  after <span className="font-[650] text-white">/entry/</span>. You can paste the whole address here. No password is
                  needed. This site uses the id to read the team&apos;s gameweeks from FPL, and remembers it only in this browser.
                </p>
              </section>
            </>
          ) : (
            <section aria-labelledby="your-team">
              <h2 id="your-team" className="text-[15px] font-[650] text-white/90">
                Your team
              </h2>
              <p className="mt-0.5 text-[22px] leading-tight font-[800] tracking-[-0.03em] wrap-anywhere">{review.team}</p>
              <div className="mt-3.5 flex flex-wrap gap-2.5">
                <button
                  ref={changeTeam}
                  type="button"
                  className="btn"
                  onClick={() => {
                    setChanging(true);
                    requestAnimationFrame(() => input.current?.focus());
                  }}
                >
                  Change team
                </button>
              </div>
            </section>
          )
        }
      />
      <div ref={results} tabIndex={-1} className={`${styles.results} flex flex-col gap-3 outline-none md:gap-[18px]`}>
        {/* Always here, so a look-up changes its words and never the page's height above the results. */}
        <p role="status" className={loading ? "panel px-4 py-3 text-[15px] text-fg2" : "sr-only"}>
          {loading ? "Reading your season from FPL: one request for each gameweek, so the first look can take a few seconds." : ""}
        </p>
        {state.status === "error" && (
          <div role="alert" className="panel flex items-start gap-3 p-[18px] text-[15.5px] leading-normal text-fg2 md:p-6">
            <span aria-hidden className="mt-0.5 grid size-5 flex-none place-items-center rounded-full bg-gold text-xs font-extrabold text-panel">
              !
            </span>
            <div className="min-w-0">
              <p id="team-id-error" className="max-w-prose">{state.text}</p>
              {state.retry && (
                <button type="button" onClick={retry} className="btn mt-4">
                  Try again
                </button>
              )}
            </div>
          </div>
        )}
        {review ? (
          <Review review={review} season={season} onRetry={retry} />
        ) : (
          example && (
            <div className={styles.example}>
              <Review review={example} season={season} example />
            </div>
          )
        )}
      </div>
    </>
  );
}

// ─── The review ─────────────────────────────────────────────────────────────

const PANEL = "panel min-w-0 p-[18px] md:p-6";
const NOTE = "mt-1.5 max-w-prose text-[15px] leading-normal text-fg2";
const SMALL = "text-sm leading-normal text-subtle";

function Section({ id, title, text, children }: Readonly<{ id: string; title: string; text?: string; children?: React.ReactNode }>) {
  return (
    <section aria-labelledby={id} className={PANEL}>
      <h3 id={id} className="kicker">
        {title}
      </h3>
      {text && <p className={NOTE}>{text}</p>}
      {children && <div className="mt-4">{children}</div>}
    </section>
  );
}

/** A player's name, linked to his page when the build has one. */
function Name({ player }: Readonly<{ player: PlayerRef }>) {
  return player.code > 0 ? (
    <Link href={playerPath(player)} prefetch={false} className="font-[650] underline-offset-[3px] hover:underline">
      {player.name}
    </Link>
  ) : (
    <span className="text-fg2">{player.name}</span>
  );
}

const Names = ({ players }: Readonly<{ players: readonly PlayerRef[] }>) => (
  <>
    {players.map((p, i) => (
      <React.Fragment key={p.id}>
        {i > 0 && ", "}
        <Name player={p} />
      </React.Fragment>
    ))}
  </>
);

/** Whether the season ends before moves made for a gameweek have had `horizon` gameweeks. */
const endsFirst = (gameweek: number, horizon: number) => gameweek + horizon - 1 > SEASON_MATCHES;

/** A gain or a loss in points, signed, or a dash before it can be counted. */
function Gain({ value, never = false, className = "" }: Readonly<{ value: number | null | undefined; /** The season ends before it can be counted. */ never?: boolean; className?: string }>) {
  if (value == null) {
    return (
      <span className={`text-subtle ${className}`}>
        <span aria-hidden>–</span>
        <span className="sr-only">{never ? "the season ends first" : "not final yet"}</span>
      </span>
    );
  }
  return <span className={`font-[750] tabular-nums ${value > 0 ? styles.up : value < 0 ? styles.down : ""} ${className}`}>{signed(value)}</span>;
}

function Review({ review, season, example = false, onRetry }: Readonly<{ review: SeasonReview; season: string; example?: boolean; onRetry?: () => void }>) {
  const { captains, transfers, bench, hits, chips, weeks, compare } = review;
  return (
    <section aria-labelledby="review" className="flex flex-col gap-3 md:gap-[18px]">
      <div>
        <h2 id="review" className="sec-title">
          {example ? "What you'll get" : review.team}
        </h2>
        <p className="mt-1.5 max-w-prose text-[15.5px] leading-normal text-fg2">
          {example && <span className="pill mr-2">Example</span>}
          {example
            ? `A made-up team: real players and their real points, but a squad, captains, transfers, chips and ranks that nobody had. Enter your id above to see your own season. `
            : ""}
          {review.counted === 1 ? `Gameweek ${review.through} is counted.` : `${review.counted} gameweeks are counted, up to Gameweek ${review.through}.`}
          {review.total !== null && ` ${number(review.total)} points so far${review.rank === null ? "" : `, ranked ${number(review.rank)} overall`}.`}
          {review.pending !== null && ` Gameweek ${review.pending} isn't final yet, so it is left out.`}
        </p>
        {review.missing > 0 && (
          <p className="mt-3 flex max-w-prose flex-wrap items-center gap-x-4 gap-y-2 rounded-[14px] bg-sunk px-3.5 py-3 text-[15px] text-fg2">
            <span className="min-w-0 flex-[1_1_240px]">
              FPL didn&apos;t give {review.missing === 1 ? "one gameweek's team" : `${review.missing} gameweeks' teams`} in time, so{" "}
              {review.missing === 1 ? "its" : "their"} captains and transfers are missing below.
            </span>
            {onRetry && (
              <button type="button" className="btn" onClick={onRetry}>
                Try again
              </button>
            )}
          </p>
        )}
      </div>

      <section aria-labelledby="headline" className={PANEL}>
        <h3 id="headline" className="kicker">
          Where the points went
        </h3>
        <p className="mt-1.5 max-w-prose text-[16.5px] leading-normal font-[650] text-fg">{review.verdict}</p>
        <dl className="mt-4 grid gap-2.5 sm:grid-cols-2 xl:grid-cols-4">
          {review.headline.map((h) => (
            <div key={h.key} className="well min-w-0 px-4 py-3.5">
              <dt className="text-[15px] font-[650] text-fg2">{h.label}</dt>
              <dd className="text-[32px] leading-[1.15] font-[850] tracking-[-0.04em]">
                {h.value === null ? <span className="text-subtle">–</span> : headlineTone(h) === "flat" ? (
                  signed(h.value)
                ) : (
                  <Gain value={h.value} className="font-[850]!" />
                )}
              </dd>
              <dd className={SMALL}>{h.basis}</dd>
              <dd className="mt-2 text-[15px] leading-normal text-fg2">{h.text}</dd>
            </div>
          ))}
        </dl>
        <p className={`mt-4 max-w-prose ${SMALL}`}>
          Each figure is in points. They can&apos;t be added together: a transfer can also change who you captain or bench. Over a few
          gameweeks a gap of a handful of points either way is mostly chance, and nothing here rates you as a manager.
        </p>
      </section>

      <SeasonCard key={review.team} review={review} season={season} example={example} />

      {captains && (
        <Section id="captains" title="Your captains" text={captains.text}>
          <Captains rows={captains.rows} />
          <p className={`mt-3.5 max-w-prose ${SMALL}`}>
            Points are the player&apos;s own, before the armband doubles them. &ldquo;Best of your eleven&rdquo; is hindsight: the top scorer of
            the eleven you named (all fifteen on a Bench Boost). The most-captained player is the one most managers in the game
            gave the armband that week, which FPL publishes: a choice anyone could have made before the deadline. The last
            column is what the armband added on yours, less what it would have added on him.
          </p>
        </Section>
      )}

      {transfers && (
        <Section id="transfers" title="Your transfers" text={transfers.text || undefined}>
          {transfers.rows.length > 0 && <Transfers rows={transfers.rows} />}
          {transfers.rows.length > 0 && (
            <dl className="stats mt-4 max-w-md">
              {HORIZON_LIST.map((horizon) => (
                <div key={horizon}>
                  <dt>
                    Over their {HORIZON_WORDS[horizon]}
                    {transfers.totals[horizon].n > 0 && `, ${transfers.totals[horizon].n} gameweek${transfers.totals[horizon].n === 1 ? "" : "s"} of moves`}
                  </dt>
                  <dd className="whitespace-nowrap">
                    <Gain value={transfers.totals[horizon].n ? transfers.totals[horizon].total : null} />
                    {transfers.totals[horizon].n > 0 && transfers.hits[horizon] > 0 && (
                      <span className="font-normal text-subtle"> ({signed(transfers.totals[horizon].total - transfers.hits[horizon])} after hits)</span>
                    )}
                  </dd>
                </div>
              ))}
            </dl>
          )}
          <p className={`mt-3.5 max-w-prose ${SMALL}`}>
            A gameweek&apos;s moves are the players in your squad at its deadline who weren&apos;t there the deadline before. Each figure is
            the points of the players bought minus the players sold, from that gameweek on, and is filled in once every gameweek in
            it is final. A dash stays where the season ends first. Wildcard and Free Hit weeks aren&apos;t graded: the moves aren&apos;t like for like.
            {transfers.unread > 0 &&
              ` ${transfers.unread === 1 ? "One gameweek's moves" : `${transfers.unread} gameweeks' moves`} can't be worked out, because a team on one side of them is missing.`}
          </p>
        </Section>
      )}

      <div className="grid gap-3 md:gap-[18px] lg:grid-cols-2">
        {bench && <Section id="bench" title={`Bench: ${number(bench.total)} points left`} text={bench.text} />}
        <Section id="hits" title={hits.total ? `Hits: ${number(hits.total)} points spent` : "Hits: none"} text={hits.text} />
      </div>

      {chips.length > 0 && (
        <Section id="chips" title="Chips played">
          <ul className="flex flex-col">
            {chips.map((chip) => (
              <li key={`${chip.chip}${chip.gameweek}`} className="flex flex-wrap items-baseline gap-x-4 gap-y-1 border-t border-row-line py-2.5 first:border-t-0 first:pt-0 last:pb-0">
                <span className="w-44 font-[750]">
                  {chip.chip} <span className="font-normal text-subtle">GW{chip.gameweek}</span>
                </span>
                {chip.added !== null && <Gain value={chip.added} className="w-10" />}
                <span className="min-w-0 flex-[1_1_260px] text-[15px] leading-normal text-fg2">{chip.text}</span>
              </li>
            ))}
          </ul>
        </Section>
      )}

      {weeks && (
        <Section id="gameweeks" title="Gameweek by gameweek" text={weeks.text || undefined}>
          {weeks.compared > 1 && <WeeksChart rows={weeks.rows} />}
          <details className="mt-4">
            <summary className="more cursor-pointer">Every gameweek&apos;s figures</summary>
            <div className="scroll-x mt-3" role="group" tabIndex={0} aria-label="Every gameweek's figures">
              <table aria-label="Every gameweek's figures" className="tbl min-w-[520px]">
                <thead>
                  <tr>
                    <th scope="col">Gameweek</th>
                    <th scope="col" className="num">
                      Points
                    </th>
                    <th scope="col" className="num">
                      Average
                    </th>
                    <th scope="col" className="num">
                      Against it
                    </th>
                    <th scope="col" className="num">
                      Overall rank
                    </th>
                    <th scope="col" className="num">
                      Bench
                    </th>
                    <th scope="col">Chip</th>
                  </tr>
                </thead>
                <tbody>
                  {weeks.rows.map((w) => (
                    <tr key={w.gameweek}>
                      <th scope="row" className="border-t border-row-line font-normal text-fg">
                        GW{w.gameweek}
                      </th>
                      <td className="num font-[650]">
                        {w.points}
                        {w.cost > 0 && <span className="font-normal text-subtle"> (−{w.cost} hit)</span>}
                      </td>
                      <td className="num">{w.average ?? "–"}</td>
                      <td className="num">
                        <Gain value={w.over} />
                      </td>
                      <td className="num">{w.rank === null ? "–" : number(w.rank)}</td>
                      <td className="num">{w.bench ?? "–"}</td>
                      <td>{w.chip ?? ""}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </details>
          <p className={`mt-3.5 max-w-prose ${SMALL}`}>Points are after any hit.{example && " The example's ranks are invented."}</p>
        </Section>
      )}

      {compare && (
        <Section
          id="tracked"
          title="Beside the tracked managers"
          text={`The same figures for the ${compare.managers} well-known managers whose real teams this site follows, up to Gameweek ${compare.through}. They are followed for their records over several seasons, so this is a high bar, not the average manager.`}
        >
          <table aria-labelledby="tracked" className="tbl">
            <thead>
              <tr>
                <th scope="col">Figure</th>
                <th scope="col" className="num">
                  You
                </th>
                <th scope="col" className="num">
                  Them
                </th>
              </tr>
            </thead>
            <tbody>
              {compare.rows.map((row) => (
                <tr key={row.label}>
                  <th scope="row" className="border-t border-row-line py-[10px] pr-4 font-normal whitespace-normal! text-fg">
                    {row.label}
                    {row.note && <span className={`block ${SMALL}`}>{row.note}</span>}
                  </th>
                  <td className="num align-top font-[750]">{row.you}</td>
                  <td className="num align-top">{row.them}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className={`mt-3.5 max-w-prose ${SMALL}`}>
            Theirs are averages across the group, worked out by the same rules from their recorded teams. One manager&apos;s season is a
            small sample beside that, so read a gap as a question to ask, not a verdict.
          </p>
        </Section>
      )}
    </section>
  );
}

// ─── Captains ───────────────────────────────────────────────────────────────

const Triple = () => <span className="chip chip-plain ml-1.5">Triple</span>;

function Captains({ rows }: Readonly<{ rows: readonly CaptainRow[] }>) {
  // Newest first, so a phone shows the latest without scrolling.
  const ordered = [...rows].reverse();
  return (
    <>
      <table aria-labelledby="captains" className={`tbl ${styles.wide} max-sm:hidden`}>
        <thead>
          <tr>
            <th scope="col" className={styles.gw}>
              GW
            </th>
            <th scope="col">Your captain</th>
            <th scope="col">Best of your eleven (hindsight)</th>
            <th scope="col">Most-captained</th>
            <th scope="col" className={`num ${styles.fig}`}>
              Against him
            </th>
          </tr>
        </thead>
        <tbody>
          {ordered.map((row) => (
            <tr key={row.gameweek}>
              <th scope="row" className="border-t border-row-line font-normal text-fg">
                {row.gameweek}
              </th>
              <td>
                <Name player={row.captain} /> <span className="font-[750] tabular-nums">{row.points}</span>
                {row.triple && <Triple />}
                {row.replaced && <span className={`block ${SMALL}`}>for {row.replaced.name}, who didn&apos;t play</span>}
              </td>
              <td>
                {row.best.gap === 0 ? (
                  <span className="text-subtle">Your captain</span>
                ) : (
                  <>
                    <Name player={row.best.player} /> <span className="tabular-nums">{row.best.points}</span>
                  </>
                )}
              </td>
              <td>
                {row.crowd ? (
                  row.crowd.same ? (
                    <span className="text-subtle">Your captain</span>
                  ) : (
                    <>
                      <Name player={row.crowd.player} /> <span className="tabular-nums">{row.crowd.points}</span>
                      {!row.crowd.owned && <span className={`block ${SMALL}`}>not in your squad</span>}
                    </>
                  )
                ) : (
                  <span className="text-subtle">–</span>
                )}
              </td>
              <td className="num">{row.crowd ? <Gain value={row.crowd.gap} /> : <span className="text-subtle">–</span>}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <ul className={`${styles.rows} text-[15px] sm:hidden`}>
        {ordered.map((row) => (
          <li key={row.gameweek}>
            <span className="text-subtle">GW{row.gameweek}</span>
            <span className="min-w-0">
              <Name player={row.captain} /> <span className="font-[750] tabular-nums">{row.points}</span>
              {row.triple && <Triple />}
            </span>
            <span>{row.crowd ? <Gain value={row.crowd.gap} /> : null}</span>
            <span className={`${styles.detail} ${SMALL}`}>
              {row.replaced && `For ${row.replaced.name}, who didn't play. `}
              {row.best.gap === 0 ? "The best of your eleven. " : `Best of your eleven: ${row.best.player.name} ${row.best.points}. `}
              {row.crowd && (row.crowd.same ? "The most-captained too." : `Most-captained: ${row.crowd.player.name} ${row.crowd.points}${row.crowd.owned ? "" : ", not in your squad"}.`)}
            </span>
          </li>
        ))}
      </ul>
    </>
  );
}

// ─── Transfers ──────────────────────────────────────────────────────────────

function Transfers({ rows }: Readonly<{ rows: readonly TransferRow[] }>) {
  const ordered = [...rows].reverse();
  return (
    <>
      <table aria-labelledby="transfers" className={`tbl ${styles.wide} max-sm:hidden`}>
        <thead>
          <tr>
            <th scope="col" className={styles.gw}>
              GW
            </th>
            <th scope="col">Sold</th>
            <th scope="col">Bought</th>
            {HORIZON_LIST.map((horizon) => (
              <th key={horizon} scope="col" className={`num ${styles.small}`}>
                {HORIZON_LABELS[horizon]}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {ordered.map((row) => (
            <tr key={row.gameweek}>
              <th scope="row" className="border-t border-row-line font-normal text-fg">
                {row.gameweek}
              </th>
              {row.chip ? (
                <td colSpan={5} className="text-fg2">
                  {row.chip}: {row.in.length} players changed, not graded
                </td>
              ) : (
                <>
                  <td className="whitespace-normal!">
                    <Names players={row.out} />
                  </td>
                  <td className="whitespace-normal!">
                    <Names players={row.in} />
                    {row.cost > 0 && <span className={`block ${SMALL}`}>−{row.cost} hit</span>}
                  </td>
                  {HORIZON_LIST.map((horizon) => (
                    <td key={horizon} className="num">
                      <Gain value={row.gains?.[horizon]} never={endsFirst(row.gameweek, horizon)} />
                    </td>
                  ))}
                </>
              )}
            </tr>
          ))}
        </tbody>
      </table>
      <ul className={`${styles.rows} text-[15px] sm:hidden`}>
        {ordered.map((row) => (
          <li key={row.gameweek}>
            <span className="text-subtle">GW{row.gameweek}</span>
            {row.chip ? (
              <span className="col-span-2 text-fg2">
                {row.chip}: {row.in.length} players changed, not graded
              </span>
            ) : (
              <>
                <span className="min-w-0 wrap-anywhere">
                  <Names players={row.in} />
                </span>
                <span className="flex gap-2.5">
                  {HORIZON_LIST.map((horizon) => (
                    <Gain key={horizon} value={row.gains?.[horizon]} never={endsFirst(row.gameweek, horizon)} />
                  ))}
                </span>
                <span className={`${styles.detail} ${SMALL}`}>
                  For {row.out.map((p) => p.name).join(", ")}.{row.cost > 0 && ` −${row.cost} hit.`}
                </span>
              </>
            )}
          </li>
        ))}
        <li className={SMALL}>
          <span />
          <span className="col-span-2">The three figures are over 1, 3 and 6 gameweeks.</span>
        </li>
      </ul>
    </>
  );
}

// ─── Gameweeks ──────────────────────────────────────────────────────────────

function WeeksChart({ rows }: Readonly<{ rows: readonly WeekRow[] }>) {
  const compared = rows.filter((r) => r.over !== null);
  const most = Math.max(1, ...compared.map((r) => Math.abs(r.over!)));
  const first = rows[0].gameweek;
  const last = rows[rows.length - 1].gameweek;
  return (
    <figure>
      <figcaption className={SMALL}>Your points over or under the game&apos;s average, each gameweek. The tallest bar is {most} points.</figcaption>
      <div
        role="img"
        aria-label={`Points against the game's average from Gameweek ${first} to Gameweek ${last}: ${compared.map((r) => `Gameweek ${r.gameweek} ${signed(r.over!)}`).join(", ")}.`}
        className={`${styles.chart} mt-3`}
      >
        {rows.map((r) => (
          <span key={r.gameweek}>
            {r.over !== null && r.over !== 0 && <i className={r.over < 0 ? styles.under : undefined} style={{ "--h": Math.round((Math.abs(r.over) / most) * 100) } as React.CSSProperties} />}
          </span>
        ))}
      </div>
      <div aria-hidden className={`${styles.axis} mt-1.5 ${SMALL}`}>
        <span>GW{first}</span>
        <span>GW{last}</span>
      </div>
    </figure>
  );
}
