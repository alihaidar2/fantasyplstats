import type { Metadata } from "next";
import Link from "next/link";
import { PROSE_LINK_CLASS } from "@/components/common/styles";
import { Empty, GameweekStateBadge } from "@/components/features/matches/bits";
import { Card, Message, Strip, md, type Figure } from "@/components/features/matches/md";
import SeasonChart from "@/components/features/matches/season-chart";
import { formatCompact, formatNumber } from "@/components/features/players/player-format";
import { getSnapshot } from "@/lib/data";
import { settledGameweeks } from "@/lib/fpl";
import { seasonOf } from "@/lib/recap/context";
import { CHIP_LABELS } from "@/lib/recap-pages";
import { PATHS } from "@/lib/site";
import {
  buildGameweekSummaries,
  firstDeadline,
  GAMEWEEK_STATE_LABELS,
  gameweekPath,
  gameweeksMetadata,
  MATCHES_PATHS,
  seasonLabel,
  seasonScores,
  type GameweekSummary,
  type PlayerRef,
} from "@/lib/stats/matches";
import { Band } from "@/components/layout/band";

export function generateMetadata(): Metadata {
  const snapshot = getSnapshot();
  const final = new Set(settledGameweeks(snapshot.bootstrap.events));
  return gameweeksMetadata(
    seasonLabel(snapshot),
    buildGameweekSummaries(snapshot)
      .filter((s) => final.has(s.gameweek))
      .sort((a, b) => b.gameweek - a.gameweek)[0],
  );
}

/** Chip columns in a fixed order; any chip FPL adds goes after these. */
const CHIP_ORDER = ["wildcard", "freehit", "bboost", "3xc"];
const CHIP_SHORT: Record<string, string> = { wildcard: "WC", freehit: "FH", bboost: "BB", "3xc": "TC" };

function chipColumns(summaries: GameweekSummary[]): string[] {
  const seen = new Set(summaries.flatMap((s) => s.chips.map((c) => c.chip)));
  const known = CHIP_ORDER.filter((c) => seen.has(c));
  const other = [...seen].filter((c) => !CHIP_ORDER.includes(c)).sort();
  return [...known, ...other];
}

function Name({ player, points }: Readonly<{ player: PlayerRef | null; points?: number }>) {
  if (!player) return <span className={md.muted0}>—</span>;
  return (
    <Link href={player.path} prefetch={false}>
      {player.name}
      {points !== undefined && <span className="font-normal text-subtle"> ({points})</span>}
    </Link>
  );
}

/** The newest gameweek's figures, for the strip under the band. */
function latestFigures(s: GameweekSummary): Figure[] {
  const name = (player: PlayerRef | null) =>
    player ? (
      <Link href={player.path} prefetch={false}>
        {player.name}
      </Link>
    ) : (
      "—"
    );
  return [
    { label: "Latest", value: `GW${s.gameweek}`, note: GAMEWEEK_STATE_LABELS[s.state] },
    { label: "Average", value: s.averageScore ?? "—", note: "points" },
    { label: "Highest", value: s.highestScore ?? "—", note: "points" },
    {
      label: "Top scorer",
      value: name(s.topScorer),
      note: s.topScorer ? `${s.topScorer.points} points` : undefined,
      word: true,
    },
    { label: "Captain", value: name(s.mostCaptained), note: s.mostCaptained?.team, word: true },
    {
      label: "Transfers",
      value: s.transfersMade === null ? "—" : formatCompact(s.transfersMade),
      note: "made by managers",
    },
  ];
}

export default function GameweeksPage() {
  const snapshot = getSnapshot();
  const summaries = buildGameweekSummaries(snapshot);
  const chart = seasonScores(summaries);
  const chips = chipColumns(summaries);
  const season = seasonLabel(snapshot);
  const latest = summaries[0];
  const chipKey = chips.map((c) => `${CHIP_SHORT[c] ?? c} = ${CHIP_LABELS[c] ?? c}`).join(", ");

  return (
    <div className={md.stack}>
      <Band
        overlap={Boolean(latest)}
        title={`Gameweeks${season ? ` ${season}` : ""}`}
        lead="Every Fantasy Premier League gameweek so far, from FPL's own figures: average and highest scores, the most captained, selected and transferred-in players, and how many managers played each chip."
        actions={
          <>
            {latest && (
              <Link href={gameweekPath(seasonOf(snapshot), latest.gameweek)} prefetch={false} className="btn btn-brand">
                Gameweek {latest.gameweek} results
              </Link>
            )}
            <Link href={MATCHES_PATHS.schedule} className="btn">
              Doubles and blanks
            </Link>
          </>
        }
      />

      {!latest ? (
        <Message title="The season hasn't started yet.">
          Gameweek stats appear here from the first deadline
          {firstDeadline(snapshot) ? ` (${firstDeadline(snapshot)})` : ""}. Meanwhile, the{" "}
          <Link href={PATHS.fixtures} className={PROSE_LINK_CLASS}>
            fixture difficulty matrix
          </Link>{" "}
          and the{" "}
          <Link href={MATCHES_PATHS.schedule} className={PROSE_LINK_CLASS}>
            double and blank planner
          </Link>{" "}
          cover the whole season.
        </Message>
      ) : (
        <>
          <Strip label={`Gameweek ${latest.gameweek} in numbers`} figures={latestFigures(latest)} />

          <Card id="season-scores" title="Average and highest score">
            {chart.length > 1 ? (
              <SeasonChart data={chart} />
            ) : (
              <Empty>The chart appears once two gameweeks have scores.</Empty>
            )}
          </Card>

          <Card
            id="by-gameweek"
            title="Gameweek by gameweek"
            note={
              <>
                Newest first. Top scorer points in brackets.
                {chips.length > 0 && ` Chips played: ${chipKey}.`} Select a gameweek for its results and team of the
                week.
              </>
            }
          >
            <ul className={md.weeklist}>
              {summaries.map((s) => (
                <li key={s.gameweek}>
                  <p className="flex flex-wrap items-center gap-x-3 gap-y-1">
                    <Link
                      href={gameweekPath(seasonOf(snapshot), s.gameweek)}
                      prefetch={false}
                      className="inline-flex min-h-11 items-center text-[19px] font-[750] tracking-[-0.02em] underline decoration-line decoration-2 underline-offset-4"
                    >
                      Gameweek {s.gameweek}
                    </Link>
                    {s.state === "in-progress" && <GameweekStateBadge state={s.state} />}
                    <span className="ml-auto text-[15px] text-subtle">
                      Average <b className="text-fg">{s.averageScore ?? "—"}</b>, highest{" "}
                      <b className="text-fg">{s.highestScore ?? "—"}</b>
                    </span>
                  </p>
                  <dl>
                    <div>
                      <dt>Top scorer</dt>
                      <dd>
                        <Name player={s.topScorer} points={s.topScorer?.points} />
                      </dd>
                    </div>
                    <div>
                      <dt>Captain</dt>
                      <dd>
                        <Name player={s.mostCaptained} />
                      </dd>
                    </div>
                  </dl>
                  <details>
                    <summary>All figures</summary>
                    <dl>
                    <div>
                      <dt>Vice-captain</dt>
                      <dd>
                        <Name player={s.mostViceCaptained} />
                      </dd>
                    </div>
                    <div>
                      <dt>Most selected</dt>
                      <dd>
                        <Name player={s.mostSelected} />
                      </dd>
                    </div>
                    <div>
                      <dt>Most transferred in</dt>
                      <dd>
                        <Name player={s.mostTransferredIn} />
                      </dd>
                    </div>
                    <div>
                      <dt>Transfers</dt>
                      <dd>{s.transfersMade === null ? "—" : formatCompact(s.transfersMade)}</dd>
                    </div>
                    {s.chips.map((c) => (
                      <div key={c.chip}>
                        <dt>{c.label}</dt>
                        <dd>{formatCompact(c.played)}</dd>
                      </div>
                    ))}
                    </dl>
                  </details>
                </li>
              ))}
            </ul>

            <div className={`scroll-x ${md.wide}`} role="group" tabIndex={0} aria-label="Gameweek by gameweek">
              <table className={`${md.table} ${md.gwt}`}>
                <caption className="sr-only">FPL stats for every gameweek that has started</caption>
                <thead>
                  <tr>
                    <th scope="col">
                      <abbr title="Gameweek">GW</abbr>
                    </th>
                    <th scope="col">Average</th>
                    <th scope="col">Highest</th>
                    <th scope="col">Top scorer</th>
                    <th scope="col">Captain</th>
                    <th scope="col">Vice</th>
                    <th scope="col">Most selected</th>
                    <th scope="col">Most transferred in</th>
                    <th scope="col">Transfers</th>
                    {chips.map((c) => (
                      <th key={c} scope="col">
                        <abbr title={CHIP_LABELS[c] ?? c}>{CHIP_SHORT[c] ?? c}</abbr>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {summaries.map((s) => {
                    const played = new Map(s.chips.map((c) => [c.chip, c.played]));
                    return (
                      <tr key={s.gameweek}>
                        <th scope="row">
                          <Link
                            href={gameweekPath(seasonOf(snapshot), s.gameweek)}
                            prefetch={false}
                            className="underline decoration-line decoration-2 underline-offset-4 hover:decoration-fg"
                          >
                            GW{s.gameweek}
                          </Link>
                          {s.state === "in-progress" && (
                            <span className="ml-2">
                              <GameweekStateBadge state={s.state} />
                            </span>
                          )}
                        </th>
                        <td>{s.averageScore ?? "—"}</td>
                        <td>{s.highestScore ?? "—"}</td>
                        <td>
                          <Name player={s.topScorer} points={s.topScorer?.points} />
                        </td>
                        <td>
                          <Name player={s.mostCaptained} />
                        </td>
                        <td>
                          <Name player={s.mostViceCaptained} />
                        </td>
                        <td>
                          <Name player={s.mostSelected} />
                        </td>
                        <td>
                          <Name player={s.mostTransferredIn} />
                        </td>
                        <td title={s.transfersMade === null ? undefined : formatNumber(s.transfersMade)}>
                          {s.transfersMade === null ? "—" : formatCompact(s.transfersMade)}
                        </td>
                        {chips.map((c) => (
                          <td
                            key={c}
                            title={played.has(c) ? `${formatNumber(played.get(c)!)} ${CHIP_LABELS[c] ?? c}` : undefined}
                          >
                            {played.has(c) ? formatCompact(played.get(c)!) : "—"}
                          </td>
                        ))}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </Card>
        </>
      )}
    </div>
  );
}
