"use client";

// The hub's Season part: the title race gameweek by gameweek, and where each
// team gained and lost points.

import * as React from "react";
import { othersAverage, seasonSummaries, titleRace, type TeamHistory } from "@/lib/stats/league-history";
import { farBack } from "@/lib/stats/league-chart";
import { LeagueChart, WeeksTable, type LeagueLine } from "./league-chart";
import { EMPTY, number, ordinal, plural, Section, STACK } from "./league-ui";
import styles from "./rivals.module.css";

/** A team in the league and its season; the visitor's has `yours`. */
export interface SeasonTeam {
  entry: number;
  team: string;
  rank: number;
  yours: boolean;
  history: TeamHistory;
}

const KINDS = [
  { id: "gap", label: "Gap to the leader" },
  { id: "place", label: "Position" },
] as const;

function Race({ teams, from, gameweek, settled, rival }: Readonly<{ teams: readonly SeasonTeam[]; from: number; gameweek: number; settled: number; rival: number | null }>) {
  const [kind, setKind] = React.useState<(typeof KINDS)[number]["id"]>("gap");
  const { lines, gameweeks } = React.useMemo(() => {
    const race = titleRace(
      teams.map((t) => t.history),
      from,
      gameweek,
    );
    const now = (t: SeasonTeam) => race.lines.get(t.entry)?.at(-1)?.place ?? Infinity;
    const leader = [...teams].sort((a, b) => now(a) - now(b) || a.rank - b.rank)[0]?.entry;
    return {
      gameweeks: race.gameweeks,
      lines: [...teams]
        .sort((a, b) => now(a) - now(b) || a.rank - b.rank)
        .map((t): LeagueLine => ({
          id: t.entry,
          name: t.yours ? "You" : t.team,
          role: t.yours ? "you" : t.entry === rival ? "rival" : t.entry === leader ? "leader" : "other",
          values: race.lines.get(t.entry)!.map((p) => p && p[kind]),
        })),
    };
  }, [teams, from, gameweek, kind, rival]);
  const label = KINDS.find((k) => k.id === kind)!.label;
  // A team that joined late can be hundreds of points back, and would squash everyone else into the top of the chart.
  const left = React.useMemo(() => (kind === "gap" ? farBack(lines, (l) => l.role === "other") : []), [lines, kind]);
  const drawn = React.useMemo(() => lines.filter((l) => !left.includes(l.id)), [lines, left]);
  const cell = (v: number | null) => (v === null ? "–" : kind === "gap" ? (v === 0 ? "0" : `−${number(v)}`) : String(v));

  return (
    <Section
      id="title-race"
      title="The title race"
      note={
        <>
          {kind === "gap" ? "Points behind whoever led these teams after each gameweek: the leader is at the top." : "Place among these teams after each gameweek. Level teams share a place."}
          {gameweek > settled && ` Gameweek ${gameweek} isn't final yet.`}
        </>
      }
    >
      {gameweeks.length === 0 ? (
        <p className={EMPTY}>This league starts counting in Gameweek {from}.</p>
      ) : (
        <>
          <div role="group" aria-label="What the chart shows" className="seg mb-4">
            {KINDS.map((k) => (
              <button key={k.id} type="button" aria-pressed={k.id === kind} onClick={() => setKind(k.id)}>
                {k.label}
              </button>
            ))}
          </div>
          <LeagueChart
            label={label}
            lines={drawn}
            gameweeks={gameweeks}
            kind={kind}
            height={Math.max(260, Math.min(380, lines.length * 19))}
            tick={cell}
            value={(v) => (kind === "gap" ? (v === 0 ? "leading" : `${number(v)} behind`) : ordinal(v))}
          />
          {left.length > 0 && (
            <p className="mb-4 max-w-prose text-sm leading-normal text-subtle">
              {lines.filter((l) => left.includes(l.id)).map((l) => l.name).join(", ")} joined late and {left.length === 1 ? "is" : "are"} too far back to draw, but {left.length === 1 ? "is" : "are"} in the table.
            </p>
          )}
          <WeeksTable label={`${label}, every gameweek`} gameweeks={gameweeks} rows={lines.map((l) => ({ id: l.id, name: l.name, cells: l.values.map(cell) }))} />
        </>
      )}
    </Section>
  );
}

const average = (n: number | null) => (n === null ? "" : `Rivals' average ${n.toFixed(n < 10 ? 1 : 0)}`);

function GainedAndLost({ teams, from, settled }: Readonly<{ teams: readonly SeasonTeam[]; from: number; settled: number }>) {
  const rows = seasonSummaries(
    teams.map((t) => t.history),
    from,
    settled,
  );
  const byEntry = new Map(rows.map((r) => [r.entry, r]));
  const mine = teams.find((t) => t.yours);
  const you = mine && byEntry.get(mine.entry);
  const figures =
    mine && you && you.best && you.worst
      ? [
          { label: "Left on your bench", value: number(you.bench), note: average(othersAverage(rows, mine.entry, (r) => r.bench)) },
          { label: "Spent on hits", value: number(you.hits), note: average(othersAverage(rows, mine.entry, (r) => r.hits)) },
          { label: "Your best gameweek", value: number(you.best.points), note: `GW${you.best.gameweek}. Your worst: ${you.worst.points} in GW${you.worst.gameweek}` },
          { label: "Gameweeks you topped", value: number(you.topped), note: `Of ${you.played} played` },
        ]
      : null;
  if (rows.every((r) => r.played === 0)) {
    return (
      <Section id="gained-lost" title="Where points were gained and lost">
        <p className={EMPTY}>No gameweek is final yet.</p>
      </Section>
    );
  }
  return (
    <Section
      id="gained-lost"
      title="Where points were gained and lost"
      note="Final gameweeks only. Bench points are what a team's unused players scored, and hits are the points paid for extra transfers. Best and worst are after hits. Captains aren't here: FPL's season record doesn't say who had the armband."
    >
      {figures && (
        <dl aria-label="Your season" className="mb-5 grid grid-cols-2 gap-2.5 lg:grid-cols-4">
          {figures.map((f) => (
            <div key={f.label} className="well min-w-0 px-4 py-3">
              <dt className="text-sm text-subtle">{f.label}</dt>
              <dd className="text-[26px] leading-tight font-[850] tracking-[-0.04em]">{f.value}</dd>
              {f.note && <dd className="text-sm text-subtle">{f.note}</dd>}
            </div>
          ))}
        </dl>
      )}
      <table aria-label="Points gained and lost by team" className={`tbl ${styles.teams}`}>
        <thead>
          <tr>
            <th scope="col">Team</th>
            <th scope="col" className="num">
              Bench
            </th>
            <th scope="col" className="num">
              Hits
            </th>
            <th scope="col" className="num">
              Best
            </th>
            <th scope="col" className="num">
              Worst
            </th>
          </tr>
        </thead>
        <tbody>
          {teams.map((t) => {
            const row = byEntry.get(t.entry)!;
            const week = (w: typeof row.best) =>
              w ? (
                <>
                  {w.points}
                  <small>GW{w.gameweek}</small>
                </>
              ) : (
                "–"
              );
            return (
              <tr key={t.entry} className={t.yours ? "bg-nav-active" : undefined}>
                <th scope="row" className="border-t border-row-line pl-2! text-left font-[650] text-fg!">
                  {t.yours ? "You" : t.team}
                  {row.played < settled - from + 1 && <small className="font-normal">{plural(row.played, "gameweek")}</small>}
                </th>
                <td className="num">{number(row.bench)}</td>
                <td className="num">{number(row.hits)}</td>
                <td className="num">{week(row.best)}</td>
                <td className="num pr-2!">{week(row.worst)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </Section>
  );
}

export function LeagueSeason(props: Readonly<{ teams: readonly SeasonTeam[]; from: number; gameweek: number; settled: number; rival: number | null }>) {
  return (
    <div className={STACK}>
      <Race {...props} />
      <GainedAndLost teams={props.teams} from={props.from} settled={props.settled} />
    </div>
  );
}
