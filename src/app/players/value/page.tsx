import type { Metadata } from "next";
import { AvailabilityBadge } from "@/components/features/players/availability-badge";
import { formatNumber, formatPrice } from "@/components/features/players/player-format";
import {
  EmptyState,
  HubPage,
  JUMP,
  PlayerName,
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

/** The name's link takes in the cell's top padding and the club sits 4 px lower, so each is a 24 px touch target. */
const TABLE = "tbl table-fixed [&_td>span:first-child>a]:-mt-1.5 [&_td>span:first-child>a]:pt-1.5 [&_td>span+span]:mt-1";

function PositionList({
  metric,
  label,
  players,
}: Readonly<{ metric: ValueMetric; label: string; players: ValueRow[] }>) {
  const headingId = `${metric.id}-${label.toLowerCase()}`;
  return (
    <section aria-labelledby={`${metric.id} ${headingId}`} className="min-w-0">
      <SubHeading id={headingId}>{label}</SubHeading>
      {players.length === 0 ? (
        <p className="text-sm text-subtle">No players qualify yet.</p>
      ) : (
        <table className={TABLE} aria-labelledby={headingId}>
          <colgroup>
            <col className="w-7" />
            <col />
            <col className="w-14" />
            <col className="w-14" />
            <col className="w-14" />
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
                <abbr title={metric.label} className="no-underline">
                  Per £m
                </abbr>
              </th>
            </tr>
          </thead>
          <tbody>
            {players.map((p, i) => (
              <tr key={p.id}>
                <td className="font-mono text-subtle">{i + 1}</td>
                <td>
                  <PlayerName player={p} showAvailability={false} className="flex" />
                  <span className="flex items-center gap-1.5 font-mono text-[11px] text-subtle">
                    <TeamName player={p} />
                    <AvailabilityBadge availability={p.availability} className="px-1 py-0 text-[10px]" />
                  </span>
                </td>
                <td className="num text-fg2">{formatPrice(p.price)}</td>
                <td className="num text-fg2">{baseFormat[metric.id](p.base)}</td>
                <td className="num font-bold">{formatNumber(p.value, 2)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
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
          <p className="text-xs">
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
            marked with a badge.
          </p>
        </>
      }
    >
      {!ranked ? (
        <EmptyState title="No value rankings yet.">
          They start once players have {formatNumber(rankings.minMinutes)} minutes, after the first gameweek.
        </EmptyState>
      ) : (
        <>
          <nav aria-label="Rankings">
            <ul className="flex flex-wrap gap-2">
              {rankings.metrics.map((m) => (
                <li key={m.id}>
                  <a href={`#${m.id}`} className={JUMP}>
                    {m.label}
                  </a>
                </li>
              ))}
            </ul>
          </nav>
          {rankings.metrics.map((m) => (
            <Section key={m.id} id={m.id} title={m.label} description={DESCRIPTIONS[m.id]}>
              <div
                className={cn(
                  "grid grid-cols-1 gap-x-8 gap-y-6 md:grid-cols-2",
                  // Four lists side by side need a wide screen: each has four columns of figures.
                  m.positions.length === 4 ? "min-[106rem]:grid-cols-4" : "xl:grid-cols-3",
                )}
              >
                {m.positions.map((pos) => (
                  <PositionList key={pos.positionId} metric={m} label={pos.label} players={pos.players} />
                ))}
              </div>
            </Section>
          ))}
        </>
      )}
    </HubPage>
  );
}
