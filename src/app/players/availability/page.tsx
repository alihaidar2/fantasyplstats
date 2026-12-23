import type { Metadata } from "next";
import Link from "next/link";
import { formatNumber, formatPrice } from "@/components/features/players/player-format";
import {
  BandFigures,
  EmptyState,
  HubPage,
  HubTable,
  PlayerCell,
  Section,
  type Column,
  TeamName,
} from "@/components/features/players-hub/hub-ui";
import { formatNewsDate, formatOwnership, toMinute } from "@/components/features/players-hub/hub-format";
import { getSnapshot } from "@/lib/data";
import { formatUpdatedAt } from "@/lib/fpl";
import { pageMetadata } from "@/lib/metadata";
import { buildAvailability, PLAYERS_HUB_PATHS, type AvailabilityRow } from "@/lib/stats/players-hub";

const PATH = PLAYERS_HUB_PATHS.availability;

export const metadata: Metadata = pageMetadata({
  title: "FPL injuries, suspensions and availability",
  description:
    "Every Fantasy Premier League player flagged as injured, doubtful, suspended or unavailable, with FPL's news and chance of playing, most-owned first.",
  path: PATH,
});

function chanceText(chance: number | null): string {
  return chance === null ? "—" : `${chance}%`;
}

const COLUMNS: Column<AvailabilityRow>[] = [
  { header: "Player", cell: (p) => <PlayerCell player={p} showAvailability={false} /> },
  { header: "Club", tone: "muted", bare: true, cell: (p) => <TeamName player={p} /> },
  { header: "Pos", title: "Position", bare: true, cell: (p) => <span className="pos">{p.position}</span> },
  { header: "Price", numeric: true, cell: (p) => formatPrice(p.price) },
  {
    header: "Owned by",
    title: "Percentage of FPL managers who own the player",
    numeric: true,
    cell: (p) => formatOwnership(p.ownership),
  },
  {
    header: "Chance",
    title: "FPL's chance of the player playing in the next gameweek",
    numeric: true,
    strong: true,
    phone: "key",
    cell: (p) => chanceText(p.chance),
  },
  { header: "News", tone: "prose", wrap: true, phone: "block", bare: true, cell: (p) => p.news || "—" },
  {
    header: "Added",
    title: "When FPL last updated the news (UK time)",
    tone: "muted",
    cell: (p) =>
      // To the minute: FPL's microseconds would be written into the page twice per row.
      p.newsAdded ? <time dateTime={toMinute(p.newsAdded)}>{formatNewsDate(p.newsAdded)}</time> : "—",
  },
];

export default function AvailabilityPage() {
  const { bootstrap, generatedAt } = getSnapshot();
  const groups = buildAvailability(bootstrap);
  const total = groups.reduce((n, g) => n + g.players.length, 0);
  // Older snapshots have no news dates; drop the column rather than show a column of dashes.
  const hasDates = groups.some((g) => g.players.some((p) => p.newsAdded));
  const columns = hasDates ? COLUMNS : COLUMNS.filter((c) => c.header !== "Added");

  return (
    <HubPage
      path={PATH}
      title="Injuries and availability"
      intro={
        <>
          <p>
            Every player FPL currently flags as injured, doubtful, suspended or unavailable, most-owned first. The
            chance of playing is FPL&apos;s own estimate for the next gameweek.
          </p>
          <p>
            For players one booking from a ban, see{" "}
            <Link href={PLAYERS_HUB_PATHS.suspensions} prefetch={false}>
              Suspension watch
            </Link>
            .
          </p>
        </>
      }
      note={
        <>
          As of <time dateTime={generatedAt}>{formatUpdatedAt(generatedAt)}</time>. FPL updates its news through the
          day; the club&apos;s own team news is the final word.
        </>
      }
      aside={
        groups.length > 0 && (
          <BandFigures
            label="Statuses"
            caption={`${formatNumber(total)} flagged ${total === 1 ? "player" : "players"}`}
            figures={groups.map((g) => ({
              label: g.label,
              value: formatNumber(g.players.length),
              href: `#${g.status}`,
            }))}
          />
        )
      }
    >
      {groups.length === 0 ? (
        <EmptyState title="No flagged players right now.">
          FPL hasn&apos;t marked any player as injured, doubtful, suspended or unavailable.
        </EmptyState>
      ) : (
        <>
          {groups.map((g) => (
            <Section key={g.status} id={g.status} title={`${g.label} (${g.players.length})`}>
              <HubTable label={`${g.label} players`} columns={columns} rows={g.players} />
            </Section>
          ))}
        </>
      )}
    </HubPage>
  );
}
