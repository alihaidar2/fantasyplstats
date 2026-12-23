import type { Metadata } from "next";
import { AvailabilityFlag } from "@/components/features/players/availability-flag";
import { formatNumber, formatPrice } from "@/components/features/players/player-format";
import {
  BandFigures,
  EmptyState,
  HubPage,
  hubCss,
  PlayerCell,
  POSITION_CLASS,
  Section,
  SubHeading,
  TeamName,
} from "@/components/features/players-hub/hub-ui";
import { getSnapshot } from "@/lib/data";
import { pageMetadata } from "@/lib/metadata";
import {
  buildValueRankings,
  PLAYERS_HUB_PATHS,
  type ValueMetric,
  type ValueMetricId,
  type ValueRow,
} from "@/lib/stats/players-hub";
import { cn } from "@/lib/utils";

const PATH = PLAYERS_HUB_PATHS.value;

export const metadata: Metadata = pageMetadata({
  title: "FPL value rankings: points, xGI and form per £m",
  description:
    "The best-value Fantasy Premier League players by position: season points, expected goal involvements (xGI) and form per £m of price.",
  path: PATH,
});

const DESCRIPTIONS: Record<ValueMetricId, string> = {
  points: "Season total points divided by current price: who has returned the most for their money so far.",
  xgi: "Expected goal involvements (expected goals plus expected assists) divided by price: attacking output that may not have turned into points yet. Goalkeepers aren't ranked, since they have almost none.",
  form: "FPL's form (average points per match over the last 30 days) divided by price: who is good value right now.",
};

const baseFormat: Record<ValueMetricId, (n: number) => string> = {
  points: (n) => formatNumber(n),
  xgi: (n) => formatNumber(n, 2),
  form: (n) => formatNumber(n, 1),
};

function PositionList({
  metric,
  label,
  positionId,
  players,
}: Readonly<{ metric: ValueMetric; label: string; positionId: number; players: ValueRow[] }>) {
  const headingId = `${metric.id}-${label.toLowerCase()}`;
  return (
    <section aria-labelledby={`${metric.id} ${headingId}`} className={`min-w-0 ${POSITION_CLASS[positionId]}`}>
      <SubHeading id={headingId}>{label}</SubHeading>
      {players.length === 0 ? (
        <p className="text-[15px] text-subtle">No players qualify yet.</p>
      ) : (
        <table className={`tbl ${hubCss.value}`} aria-labelledby={headingId}>
          <colgroup>
            <col className="w-7" />
            <col />
            <col className="w-[62px]" />
            <col className="w-[58px]" />
            <col className="w-[66px]" />
          </colgroup>
          <thead>
            <tr>
              <th scope="col">
                <span className="sr-only">Rank</span>
                <span aria-hidden>#</span>
              </th>
              <th scope="col">Player</th>
              <th scope="col" className="num">Price</th>
              <th scope="col" className="num">{metric.baseLabel}</th>
              <th scope="col" className="num">
                <abbr title={metric.label}>Per £m</abbr>
              </th>
            </tr>
          </thead>
          <tbody>
            {players.map((p, i) => (
              <tr key={p.id}>
                <td className="z">{i + 1}</td>
                <td>
                  <PlayerCell player={p}>
                    <small>
                      <TeamName player={p} />
                      <AvailabilityFlag availability={p.availability} />
                    </small>
                  </PlayerCell>
                </td>
                <td className="num">{formatPrice(p.price)}</td>
                <td className="num">{baseFormat[metric.id](p.base)}</td>
                <td className="num sorted">{formatNumber(p.value, 2)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}

/** The best value by a measure across the positions, for the band. */
function best(metric: ValueMetric): ValueRow | undefined {
  return metric.positions
    .flatMap((p) => p.players.slice(0, 1))
    .sort((a, b) => b.value - a.value)[0];
}

export default function ValuePage() {
  const { bootstrap } = getSnapshot();
  const rankings = buildValueRankings(bootstrap);
  const ranked = rankings.metrics.some((m) => m.positions.some((p) => p.players.length > 0));

  return (
    <HubPage
      path={PATH}
      title="Value rankings"
      intro={
        <>
          <p>
            Who gives the most for their price, by position: season points, expected goal involvements (xGI) and
            form, each divided by the player&apos;s current price in £m.
          </p>
        </>
      }
      note={
        <>
            {rankings.finishedGameweeks > 0 ? (
              <>
                To keep one-off cameos out, players need at least {formatNumber(rankings.minMinutes)} minutes this
                season (half the minutes available in {rankings.finishedGameweeks} finished gameweek
                {rankings.finishedGameweeks === 1 ? "" : "s"}, and at least one full match).
              </>
            ) : (
              <>Players need at least {formatNumber(rankings.minMinutes)} minutes this season to be ranked.</>
            )}{" "}
            Players who have left their club or gone on loan are left out; injured and doubtful players stay in,
            marked with a flag.
        </>
      }
      aside={
        ranked && (
          <BandFigures
            label="Rankings"
            figures={rankings.metrics.map((m) => {
              const top = best(m);
              return {
                label: m.label,
                value: top ? formatNumber(top.value, 2) : "—",
                note: top ? `${top.name}, ${top.team}` : undefined,
                href: `#${m.id}`,
              };
            })}
          />
        )
      }
    >
      {!ranked ? (
        <EmptyState title="No value rankings yet.">
          They start once players have {formatNumber(rankings.minMinutes)} minutes, after the first gameweek.
        </EmptyState>
      ) : (
        <>
          {rankings.metrics.map((m) => (
            <Section key={m.id} id={m.id} title={m.label} description={DESCRIPTIONS[m.id]}>
              <div
                className={cn(
                  "grid grid-cols-1 gap-x-10 gap-y-6 md:grid-cols-2",
                  // Three lists fit side by side on a wide screen; four go two by two.
                  m.positions.length === 3 && "xl:grid-cols-3",
                )}
              >
                {m.positions.map((pos) => (
                  <PositionList key={pos.positionId} metric={m} label={pos.label} positionId={pos.positionId} players={pos.players} />
                ))}
              </div>
            </Section>
          ))}
        </>
      )}
    </HubPage>
  );
}
