import Link from "next/link";
import { formatCompact, formatNumber } from "@/components/features/players/player-format";
import type { GameweekSummary, PlayerRef } from "@/lib/stats/matches";
import { Card, Strip, md, type Figure } from "./md";

function Player({ player }: Readonly<{ player: PlayerRef | null }>) {
  if (!player) return <span className={md.muted0}>—</span>;
  return (
    <>
      <Link href={player.path} prefetch={false} className="hover:underline">
        {player.name}
      </Link>{" "}
      <span className="font-normal text-subtle">{player.team}</span>
    </>
  );
}

/** FPL's own headline numbers for one gameweek (bootstrap `events`), as the strip under the band. */
export function GameweekStrip({ summary }: Readonly<{ summary: GameweekSummary }>) {
  const name = (player: PlayerRef | null) =>
    player ? (
      <Link href={player.path} prefetch={false}>
        {player.name}
      </Link>
    ) : (
      "—"
    );
  const figures: Figure[] = [
    {
      label: "Average",
      value: summary.averageScore === null ? "—" : formatNumber(summary.averageScore),
      note: summary.averageScore === null ? undefined : "points",
    },
    {
      label: "Highest",
      value: summary.highestScore === null ? "—" : formatNumber(summary.highestScore),
      note: summary.highestScore === null ? "not known yet" : "points",
    },
    {
      label: "Top scorer",
      value: name(summary.topScorer),
      note: summary.topScorer ? `${summary.topScorer.team}, ${summary.topScorer.points} pts` : undefined,
      word: true,
    },
    { label: "Captain", value: name(summary.mostCaptained), note: summary.mostCaptained?.team, word: true },
    {
      label: "Transfers",
      value: summary.transfersMade === null ? "—" : formatCompact(summary.transfersMade),
      note: "made by managers",
    },
    { label: "Matches", value: `${summary.matches.played} of ${summary.matches.total}`, note: "played", word: true },
  ];
  return <Strip label="In numbers" figures={figures} />;
}

/** The rest of the gameweek's numbers: who managers picked, and the chips they played. */
export default function GameweekNumbers({ summary }: Readonly<{ summary: GameweekSummary }>) {
  return (
    <Card
      id="gameweek-numbers"
      title="How managers played it"
      corner={
        summary.state === "in-progress" ? <span className={md.note}>Live: these change until the gameweek ends</span> : undefined
      }
    >
      <dl className="stats">
        <div>
          <dt>Most vice-captained</dt>
          <dd>
            <Player player={summary.mostViceCaptained} />
          </dd>
        </div>
        <div>
          <dt>Most selected</dt>
          <dd>
            <Player player={summary.mostSelected} />
          </dd>
        </div>
        <div>
          <dt>Most transferred in</dt>
          <dd>
            {summary.gameweek === 1 ? (
              <span className="font-normal text-subtle">No transfers before GW1</span>
            ) : (
              <Player player={summary.mostTransferredIn} />
            )}
          </dd>
        </div>
        <div>
          <dt>Transfers made</dt>
          <dd>{summary.transfersMade === null ? "—" : formatNumber(summary.transfersMade)}</dd>
        </div>
      </dl>
      <h3 className="kicker mt-5 mb-2">Chips played</h3>
      {summary.chips.length === 0 ? (
        <p className={md.note}>None recorded.</p>
      ) : (
        <ul className={md.chips}>
          {summary.chips.map((c) => (
            <li key={c.chip} className="well">
              <span>{c.label}</span>
              <b>{formatNumber(c.played)}</b>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
